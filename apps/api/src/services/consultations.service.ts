/**
 * Consultation (doc 09 S27): a company books a slot on the fund's calendar; an expert confirms (the expert becomes the
 * consultant), cancels with a reason, and records the meeting as done or missed. A reminder goes out the day before.
 * Holidays close days on the calendar; Thursdays and Fridays are always closed.
 */
import { Inject, Injectable } from "@nestjs/common";
import {
  BOOKING_WINDOW_DAYS, CONSULTATION, CONSULT_SLOTS, SLOT_FA, addDays, dayOff, formatJalali, isoFromUtcDate, jalaliYearOf, transition,
  type ConsultMode, type ConsultSlot, type ConsultTopic, type ConsultationStatus,
} from "@tp/domain";
import { DB, type Db, type Queryable } from "../db/db.js";
import { AuditService } from "../audit/audit.service.js";
import { ApiError, Errors } from "../common/errors.js";
import { actor, type AppRequest } from "../common/context.js";
import { uuidv7 } from "../common/ids.js";
import { closeWorkflowTasks, staffTask } from "../common/workflow.js";
import { withLease } from "../common/lease.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { tehranToday } from "../applications/applications.service.js";

const OFF_FA: Record<string, string> = {
  past: "این روز گذشته است؛ نزدیک‌ترین وقت از فردا است.", weekend: "پنجشنبه و جمعه جلسه برگزار نمی‌شود.", holiday: "این روز تعطیل رسمی است.",
  too_far: `وقت مشاوره را حداکثر تا ${BOOKING_WINDOW_DAYS} روز آینده می‌توانید بگیرید.`,
};
const err = {
  day: (why: string) => new ApiError(422, "DAY_CLOSED", `The day is closed (${why})`, OFF_FA[why] ?? "این روز قابل رزرو نیست."),
  taken: () => new ApiError(409, "SLOT_TAKEN", "The slot is taken", "این ساعت پیش‌تر رزرو شده است؛ ساعت دیگری انتخاب کنید."),
  open: () => new ApiError(409, "CONSULTATION_OPEN", "The company already has an open booking", "یک وقت مشاوره‌ی باز دارید؛ ابتدا آن را برگزار یا لغو کنید."),
  state: (s: string) => new ApiError(409, "WRONG_STATE", `Not possible in state ${s}`, "این کار در وضعیت فعلی ممکن نیست.", { state: s }),
  reason: () => new ApiError(422, "REASON_REQUIRED", "A reason is required", "ذکر دلیل الزامی است."),
  early: () => new ApiError(409, "NOT_YET", "The meeting has not taken place yet", "زمان جلسه هنوز نرسیده است."),
};
const iso = (d: any) => (typeof d === "string" ? d.slice(0, 10) : isoFromUtcDate(d));
const when = (c: any) => `${formatJalali(iso(c.date))} ساعت ${SLOT_FA[c.slot as ConsultSlot]}`;

@Injectable()
export class ConsultationsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  private view(c: any, staff = false) {
    return {
      id: c.id, consult_no: c.consult_no, topic: c.topic, mode: c.mode, note: c.note, date: iso(c.date), slot: c.slot, status: c.status,
      staff_note: c.staff_note, confirmed_at: c.confirmed_at, outcome_note: staff ? c.outcome_note : null, cancel_reason: c.cancel_reason, created_at: c.created_at,
      expert_name: c.expert_name ?? null,
      ...(staff ? { org_id: c.org_id, legal_name: c.legal_name, booked_by_name: c.booked_by_name, booked_by_mobile: c.booked_by_mobile, expert_id: c.expert_id } : {}),
    };
  }

  private async move(q: Queryable, c: any, to: ConsultationStatus) {
    transition("consultation", CONSULTATION, c.status as ConsultationStatus, to);
    c.status = to;
    await q.query(`update consultations set status = $2, updated_at = now() where id = $1`, [c.id, to]);
  }

  private async lock(q: Queryable, id: string, orgId?: string) {
    const c = (await q.query(`select * from consultations where id = $1 ${orgId ? "and org_id = $2" : ""} for update`, orgId ? [id, orgId] : [id])).rows[0];
    if (!c) throw Errors.notFound("Consultation");
    return c;
  }

  async holidaySet(q: Queryable, from: string, to: string) {
    const rows = (await q.query(`select date, title from holidays where date between $1 and $2 order by date`, [from, to])).rows;
    return rows.map((r: any) => ({ date: iso(r.date), title: r.title as string }));
  }

  // ------------------------------------------------------------------ company
  /** Days from tomorrow through the booking window: closed days with the reason, and each open day's free slots. */
  async availability() {
    const today = tehranToday(), to = addDays(today, BOOKING_WINDOW_DAYS);
    const hol = await this.holidaySet(this.db, addDays(today, -40), addDays(to, 40));
    const set = new Set(hol.map((h) => h.date));
    const taken = (await this.db.query(`select date, slot from consultations where status in ('requested','confirmed') and date > $1 and date <= $2`, [today, to])).rows;
    const busy = new Set(taken.map((t: any) => `${iso(t.date)}:${t.slot}`));
    const days = [];
    for (let d = addDays(today, 1); d <= to; d = addDays(d, 1)) {
      const off = dayOff(d, today, set);
      days.push({ date: d, off, slots: off ? [] : CONSULT_SLOTS.map(([s]) => ({ slot: s, free: !busy.has(`${d}:${s}`) })) });
    }
    return { today, holidays: hol, days };
  }

  async mine(req: AppRequest) {
    const r = await this.db.query(`select c.*, u.full_name as expert_name from consultations c left join users u on u.id = c.expert_id where c.org_id = $1 order by c.created_at desc limit 50`, [req.org!.id]);
    return r.rows.map((c: any) => this.view(c));
  }

  async book(req: AppRequest, input: { date: string; slot: ConsultSlot; mode: ConsultMode; topic: ConsultTopic; note?: string | null }) {
    const orgId = req.org!.id;
    return this.db.tx(async (q) => {
      const today = tehranToday();
      const set = new Set((await this.holidaySet(q, input.date, input.date)).map((h) => h.date));
      const off = dayOff(input.date, today, set);
      if (off) throw err.day(off);
      await q.query(`select id from orgs where id = $1 for update`, [orgId]);
      if ((await q.query(`select 1 from consultations where org_id = $1 and status in ('requested','confirmed')`, [orgId])).rows[0]) throw err.open();
      if ((await q.query(`select 1 from consultations where date = $1 and slot = $2 and status in ('requested','confirmed')`, [input.date, input.slot])).rows[0]) throw err.taken();
      const n = Number((await q.query(`select nextval('consultation_no_seq') as n`)).rows[0].n);
      const id = uuidv7(), no = `CN-${jalaliYearOf(today)}-${String(n).padStart(5, "0")}`;
      await q.query(`insert into consultations (id, consult_no, org_id, booked_by, topic, mode, note, date, slot) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [id, no, orgId, req.user!.id, input.topic, input.mode, input.note ?? null, input.date, input.slot]);
      await staffTask(q, { title: `تأیید وقت مشاوره ${no}`, linkedType: "consultation", linkedId: id, role: input.topic === "investment" ? "tokenisation_officer" : "analyst", key: "consultation.confirm", dueInHours: 24 });
      await this.audit.append(q, { ...actor(req), orgId, action: "consultation.requested", entityType: "consultation", entityId: id, after: input });
      return this.view((await q.query(`select * from consultations where id = $1`, [id])).rows[0]);
    });
  }

  async cancelMine(req: AppRequest, id: string, reason: string | null) {
    return this.db.tx(async (q) => {
      const c = await this.lock(q, id, req.org!.id);
      if (!["requested", "confirmed"].includes(c.status)) throw err.state(c.status);
      await q.query(`update consultations set cancelled_by = $2, cancel_reason = $3 where id = $1`, [id, req.user!.id, reason?.trim() || "لغو توسط شرکت"]);
      await this.move(q, c, "cancelled");
      await closeWorkflowTasks(q, "consultation", id, req.user!.id);
      if (c.expert_id) await this.notifications.notify(q, { to: { userIds: [c.expert_id] }, event: "consultation.cancelled_by_company", params: { no: c.consult_no, when: when(c) } });
      await this.audit.append(q, { ...actor(req), orgId: c.org_id, action: "consultation.cancelled", entityType: "consultation", entityId: id, after: { by: "company", reason } });
      return { id, status: c.status };
    });
  }

  // ------------------------------------------------------------------ fund
  async staffList(status?: string) {
    const r = await this.db.query(
      `select c.*, o.legal_name, b.full_name as booked_by_name, b.mobile as booked_by_mobile, e.full_name as expert_name
         from consultations c join orgs o on o.id = c.org_id join users b on b.id = c.booked_by left join users e on e.id = c.expert_id
        ${status ? "where c.status = $1" : ""} order by c.date, c.slot limit 300`, status ? [status] : []);
    return r.rows.map((c: any) => this.view(c, true));
  }

  async confirm(req: AppRequest, id: string, note: string | null) {
    return this.db.tx(async (q) => {
      const c = await this.lock(q, id);
      await this.move(q, c, "confirmed");
      await q.query(`update consultations set expert_id = $2, staff_note = $3, confirmed_at = now() where id = $1`, [id, req.user!.id, note?.trim() || null]);
      await closeWorkflowTasks(q, "consultation", id, req.user!.id);
      await this.notifications.notify(q, { to: { userIds: [c.booked_by] }, event: "consultation.confirmed", params: { no: c.consult_no, when: when(c), note: note?.trim() ?? "" } });
      await this.audit.append(q, { ...actor(req), orgId: c.org_id, action: "consultation.confirmed", entityType: "consultation", entityId: id });
      return { id, status: c.status };
    });
  }

  async cancel(req: AppRequest, id: string, reason: string) {
    if (reason.trim().length < 5) throw err.reason();
    return this.db.tx(async (q) => {
      const c = await this.lock(q, id);
      if (!["requested", "confirmed"].includes(c.status)) throw err.state(c.status);
      await q.query(`update consultations set cancelled_by = $2, cancel_reason = $3 where id = $1`, [id, req.user!.id, reason.trim()]);
      await this.move(q, c, "cancelled");
      await closeWorkflowTasks(q, "consultation", id, req.user!.id);
      await this.notifications.notify(q, { to: { userIds: [c.booked_by] }, event: "consultation.cancelled", params: { no: c.consult_no, when: when(c), reason: reason.trim() } });
      await this.audit.append(q, { ...actor(req), orgId: c.org_id, action: "consultation.cancelled", entityType: "consultation", entityId: id, after: { by: "fund", reason } });
      return { id, status: c.status };
    });
  }

  /** After the meeting's day: held, or the company did not come. */
  async close(req: AppRequest, id: string, outcome: "done" | "no_show", note: string | null) {
    return this.db.tx(async (q) => {
      const c = await this.lock(q, id);
      if (c.status !== "confirmed") throw err.state(c.status);
      if (iso(c.date) > tehranToday()) throw err.early();
      await this.move(q, c, outcome);
      await q.query(`update consultations set outcome_note = $2, closed_by = $3, closed_at = now() where id = $1`, [id, note?.trim() || null, req.user!.id]);
      await this.audit.append(q, { ...actor(req), orgId: c.org_id, action: `consultation.${outcome}`, entityType: "consultation", entityId: id });
      return { id, status: c.status };
    });
  }

  /** The day before: a reminder to the company and to the expert. */
  async remind() {
    const res = await withLease(this.db, "consultations.remind", 300, async () => {
      const tomorrow = addDays(tehranToday(), 1);
      const rows = (await this.db.query(`select * from consultations where status = 'confirmed' and date = $1 and reminder_sent_at is null`, [tomorrow])).rows;
      for (const c of rows) {
        await this.db.tx(async (q) => {
          const r = await q.query(`update consultations set reminder_sent_at = now() where id = $1 and reminder_sent_at is null returning id`, [c.id]);
          if (!r.rows[0]) return;
          await this.notifications.notify(q, { to: { userIds: [c.booked_by, c.expert_id].filter(Boolean) }, event: "consultation.reminder", params: { no: c.consult_no, when: when(c) } });
        });
      }
      return { reminded: rows.length };
    });
    return res ?? { skipped: "another worker holds the lease" };
  }

  // ------------------------------------------------------------------ holidays
  async holidays() {
    const today = tehranToday();
    return this.holidaySet(this.db, addDays(today, -30), addDays(today, 400));
  }

  /** Adds or renames a holiday; returns the open bookings on that day so the fund can move them. */
  async setHoliday(req: AppRequest, date: string, title: string) {
    return this.db.tx(async (q) => {
      const before = (await q.query(`select title from holidays where date = $1`, [date])).rows[0] ?? null;
      await q.query(`insert into holidays (date, title, created_by) values ($1,$2,$3) on conflict (date) do update set title = excluded.title, created_by = excluded.created_by, created_at = now()`, [date, title.trim(), req.user!.id]);
      await this.audit.append(q, { ...actor(req), action: "holiday.set", entityType: "holiday", entityId: null, before, after: { date, title } });
      const affected = (await q.query(`select c.id, c.consult_no, c.slot, o.legal_name from consultations c join orgs o on o.id = c.org_id where c.date = $1 and c.status in ('requested','confirmed')`, [date])).rows;
      return { date, title: title.trim(), affected };
    });
  }

  async deleteHoliday(req: AppRequest, date: string) {
    return this.db.tx(async (q) => {
      const r = (await q.query(`delete from holidays where date = $1 returning title`, [date])).rows[0];
      if (!r) throw Errors.notFound("Holiday");
      await this.audit.append(q, { ...actor(req), action: "holiday.deleted", entityType: "holiday", entityId: null, before: { date, title: r.title } });
      return { date, deleted: true };
    });
  }
}
