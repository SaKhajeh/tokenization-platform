/**
 * Crowdfunding offerings and subscriptions (doc 09 S14–S16; plan/03 §1.10–1.11, §3.10–3.11).
 *
 *   application approved by the committee → the tokenisation officer prepares the series (terms) → sends it
 *   → the fund manager (not the preparer) publishes it: subscription_open, the application is handed to tokenisation
 *   → any verified company except the project's own subscribes: a preparer asks, an approver confirms with step-up
 *     (the same person only in single-user mode); the amount moves org_available → org_reserved[series]
 *   → the window closes (date, target reached, or the fund manager) and the under-subscription rule decides:
 *     cancel → every reservation is released; issue → waits for issuance (next round).
 *
 * Project companies see only the amount raised, never who subscribed (D16).
 */
import { Inject, Injectable } from "@nestjs/common";
import {
  CONTRACT, type ContractStatus, SERIES, SUBSCRIPTION, transition, checkSubscription, decideClose, termsHash, validateOfferingTerms, totalUnits, expectedReturnPerUnit,
  expectedMaturity, windowOpen, investorTerms, owedToInvestors, addDays, contractDebt, contractPrincipal, lateRule, scheduleFrom, jalaliYearOf, SUBSCRIPTION_ERROR_FA, type OfferingTerms, type SeriesStatus, type SubscriptionStatus,
} from "@tp/domain";
import { DB, type Db, type Queryable } from "../db/db.js";
import { AuditService } from "../audit/audit.service.js";
import { LedgerService } from "../ledger/ledger.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { ApplicationsService, tehranToday } from "../applications/applications.service.js";
import { ApiError, Errors } from "../common/errors.js";
import { actor, type AppRequest } from "../common/context.js";
import { uuidv7 } from "../common/ids.js";
import { closeWorkflowTasks, staffTask } from "../common/workflow.js";
import { withLease } from "../common/lease.js";

const err = {
  state: (what: string, s: string) => new ApiError(409, "WRONG_STATE", `${what} is not possible in state ${s}`, "این کار در وضعیت فعلی ممکن نیست.", { state: s }),
  terms: (problems: { field: string; fa: string }[]) => new ApiError(422, "TERMS_INVALID", "The offering terms are not valid", problems.map((p) => p.fa).join(" "), { problems }),
  contract: () => new ApiError(409, "CONTRACT_NOT_FINAL", "The company's contract is not signed yet", "پیش از انتشار، قرارداد شرکت باید امضا و وثایق آن تحویل شده باشد."),
  self: () => new ApiError(403, "MAKER_CHECKER", "The fund manager cannot publish terms they prepared", "تهیه‌کننده‌ی شرایط نمی‌تواند آن را منتشر کند."),
  makerChecker: () => new ApiError(403, "MAKER_CHECKER", "The approver must be someone other than the preparer (unless single-user mode)", "تأییدکننده باید فردی غیر از تهیه‌کننده باشد (مگر در حالت تک‌کاربره)."),
  subscription: (errors: string[]) => new ApiError(422, "SUBSCRIPTION_NOT_ALLOWED", errors.join(", "), errors.map((e) => SUBSCRIPTION_ERROR_FA[e] ?? e).join(" "), { errors }),
  live: () => new ApiError(409, "SUBSCRIPTION_EXISTS", "This organisation already has a live subscription in this offering", "در این فرصت یک پذیره‌نویسی فعال دارید؛ برای تغییر، آن را لغو و دوباره ثبت کنید."),
  consents: () => new ApiError(422, "CONSENTS_MISSING", "Accept the terms, the risk statement and the fund's income", "شرایط پذیره‌نویسی، ریسک و درآمد صندوق را بپذیرید."),
  termsChanged: () => new ApiError(409, "TERMS_CHANGED", "The offering terms changed; review and subscribe again", "شرایط فرصت تغییر کرده است؛ دوباره بررسی و ثبت کنید."),
};

const pub = (s: any, raised: bigint) => {
  const t = s.terms as OfferingTerms;
  const units = totalUnits(t), face = BigInt(t.face_value_per_unit), sold = raised / face;
  return {
    series_code: s.series_code, title: s.title, summary: s.summary, status: s.status, company: s.legal_name, sector: s.sector, location: s.location,
    face_value_per_unit: t.face_value_per_unit, target_amount: t.target_amount, min_amount: t.min_amount, under_subscription_rule: t.under_subscription_rule,
    investor_rate: t.investor_rate, duration_days: t.duration_days, subscription_open_on: t.subscription_open_on, subscription_close_on: t.subscription_close_on,
    close_on_target: t.close_on_target, min_units_per_org: t.min_units_per_org, max_units_per_org: t.max_units_per_org,
    total_units: units.toString(), remaining_units: (units - sold).toString(), raised_amount: raised.toString(),
    expected_return_per_unit: expectedReturnPerUnit(t).toString(), expected_maturity: expectedMaturity(t), terms_hash: s.terms_hash,
    investor_text: s.investor_text,
    window_open: s.status === "subscription_open" && windowOpen(t, tehranToday()), published_at: s.published_at, closed_at: s.closed_at,
  };
};
const subView = (x: any) => ({
  id: x.id, series_id: x.series_id, series_code: x.series_code, title: x.title, units: String(x.units), amount: String(x.amount), status: x.status,
  prepared_by: x.prepared_by, approved_by: x.approved_by, single_user: x.single_user, reserved_at: x.reserved_at, closed_reason: x.closed_reason,
  series_status: x.series_status, investor_rate: x.terms?.investor_rate, duration_days: x.terms?.duration_days, created_at: x.created_at,
});

export interface SeriesInput { title: string; summary: string; terms: OfferingTerms }

@Injectable()
export class OfferingsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
    private readonly ledger: LedgerService,
    private readonly notifications: NotificationsService,
    private readonly apps: ApplicationsService,
  ) {}

  // ------------------------------------------------------------------ helpers
  private async moveSeries(q: Queryable, s: any, to: SeriesStatus, actorId: string | null, note: string | null = null) {
    transition("series", SERIES, s.status as SeriesStatus, to);
    await q.query(`update series set status = $2, updated_at = now() where id = $1`, [s.id, to]);
    await q.query(`insert into series_events (id, series_id, from_status, to_status, actor_id, note) values ($1,$2,$3,$4,$5,$6)`, [uuidv7(), s.id, s.status, to, actorId, note]);
    s.status = to;
  }
  private async moveSub(q: Queryable, x: any, to: SubscriptionStatus, sql = "", args: unknown[] = []) {
    transition("subscription", SUBSCRIPTION, x.status as SubscriptionStatus, to);
    await q.query(`update subscriptions set status = $2, updated_at = now() ${sql} where id = $1`, [x.id, to, ...args]);
    x.status = to;
  }
  private async lockSeries(q: Queryable, id: string) {
    const s = (await q.query(`select * from series where id = $1 for update`, [id])).rows[0];
    if (!s) throw Errors.notFound("Series");
    return s;
  }
  private async seriesByCode(q: Queryable, code: string, lock = false) {
    const s = (await q.query(`select * from series where series_code = $1 and published_at is not null ${lock ? "for update" : ""}`, [code])).rows[0];
    if (!s) throw Errors.notFound("Offering");
    return s;
  }
  private async raised(q: Queryable, seriesId: string): Promise<bigint> {
    return BigInt((await q.query(`select coalesce(sum(amount), 0) as a from subscriptions where series_id = $1 and status in ('reserved','allocated')`, [seriesId])).rows[0].a);
  }
  /** Releases one reservation back to the company's wallet. */
  private async release(q: Queryable, x: any, to: "released" | "cancelled", by: string | null, reason: string) {
    if (x.status === "reserved") {
      const reserved = await this.ledger.account(q, "org_reserved", x.org_id, x.series_id);
      const avail = await this.ledger.account(q, "org_available", x.org_id);
      const amount = BigInt(x.amount);
      const { entryId } = await this.ledger.post(q, {
        entryType: "subscription_release", refType: "subscription", refId: x.id, postedBy: by, idempotencyKey: `subscription-release:${x.id}`, description: reason,
        lines: [{ account: reserved, amount }, { account: avail, amount: -amount }],
      });
      await this.moveSub(q, x, to, ", release_entry_id = $3, closed_reason = $4", [entryId, reason]);
    } else {
      await this.moveSub(q, x, "cancelled", ", closed_reason = $3", [reason]);
    }
    await closeWorkflowTasks(q, "subscription", x.id, by);
  }

  // ------------------------------------------------------------------ fund side: series
  private termsOrThrow(t: OfferingTerms, requested: bigint, today?: string) {
    const problems = validateOfferingTerms(t, requested, today);
    if (problems.length) throw err.terms(problems);
  }

  async create(req: AppRequest, applicationId: string, input: SeriesInput) {
    return this.db.tx(async (q) => {
      const a = await this.apps.load(q, applicationId, undefined, true);
      if (a.status !== "approved" && a.status !== "approved_with_conditions") throw err.state("Preparing the offering", a.status);
      this.termsOrThrow(input.terms, BigInt(a.requested_amount));
      const id = uuidv7();
      const n = Number((await q.query(`select nextval('series_code_seq') as n`)).rows[0].n);
      const code = `TP${jalaliYearOf(tehranToday())}-${String(n).padStart(3, "0")}`;
      await q.query(
        `insert into series (id, series_code, application_id, initiative_id, applicant_org_id, title, summary, terms, prepared_by) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [id, code, a.id, a.initiative_id, a.applicant_org_id, input.title, input.summary, JSON.stringify(input.terms), req.user!.id],
      );
      await q.query(`insert into series_events (id, series_id, from_status, to_status, actor_id) values ($1,$2,null,'draft',$3)`, [uuidv7(), id, req.user!.id]);
      await this.apps.move(q, a, "terms_negotiation", req.user!.id, `شرایط فرصت ${code} تهیه شد`, { series_id: id });
      await this.audit.append(q, { ...actor(req), orgId: a.applicant_org_id, action: "series.created", entityType: "series", entityId: id, after: { series_code: code, terms: input.terms } });
      return this.staffOne(q, id);
    });
  }

  async update(req: AppRequest, id: string, input: SeriesInput) {
    return this.db.tx(async (q) => {
      const s = await this.lockSeries(q, id);
      if (s.status !== "draft") throw err.state("Editing the terms", s.status);
      const a = await this.apps.load(q, s.application_id);
      this.termsOrThrow(input.terms, BigInt(a.requested_amount));
      await q.query(`update series set title = $2, summary = $3, terms = $4, prepared_by = $5, updated_at = now() where id = $1`, [id, input.title, input.summary, JSON.stringify(input.terms), req.user!.id]);
      await this.audit.append(q, { ...actor(req), orgId: s.applicant_org_id, action: "series.updated", entityType: "series", entityId: id, after: { terms: input.terms } });
      return this.staffOne(q, id);
    });
  }

  /** The officer sends the terms to the fund manager (the company signed the financing contract in person, D4). */
  async submit(req: AppRequest, id: string) {
    return this.db.tx(async (q) => {
      const s = await this.lockSeries(q, id);
      const a = await this.apps.load(q, s.application_id, undefined, true);
      this.termsOrThrow(s.terms, BigInt(a.requested_amount), tehranToday());
      // what investors will accept, word for word; the hash covers it
      const names = (await q.query(`select (select legal_name from orgs where id = $1) as company, (select legal_name from orgs where org_kind = 'fund' limit 1) as fund`, [s.applicant_org_id])).rows[0];
      const text = investorTerms({ code: s.series_code, title: s.title, company: names.company, fund: names.fund ?? "صندوق پژوهش و فناوری", terms: s.terms });
      await q.query(`update series set terms_hash = $2, submitted_by = $3, submitted_at = now(), investor_text = $4 where id = $1`, [id, termsHash({ series_code: s.series_code, ...s.terms, investor_text: text }), req.user!.id, JSON.stringify(text)]);
      await this.moveSeries(q, s, "terms_signed", req.user!.id);
      if (a.status === "terms_negotiation") await this.apps.move(q, a, "terms_signed", req.user!.id, "شرایط برای انتشار فرستاده شد", { series_id: id });
      await closeWorkflowTasks(q, "series", id, req.user!.id);
      await staffTask(q, { title: `انتشار فرصت ${s.series_code}`, linkedType: "series", linkedId: id, role: "fund_manager", key: "series.publish", dueInHours: 48 });
      await this.audit.append(q, { ...actor(req), orgId: s.applicant_org_id, action: "series.submitted", entityType: "series", entityId: id });
      return this.staffOne(q, id);
    });
  }

  async returnToOfficer(req: AppRequest, id: string, note: string) {
    return this.db.tx(async (q) => {
      const s = await this.lockSeries(q, id);
      if (s.status !== "terms_signed") throw err.state("Returning the terms", s.status);
      await this.moveSeries(q, s, "draft", req.user!.id, note);
      await closeWorkflowTasks(q, "series", id, req.user!.id);
      await staffTask(q, { title: `اصلاح شرایط فرصت ${s.series_code}`, description: note, linkedType: "series", linkedId: id, role: "tokenisation_officer", key: "series.prepare", dueInHours: 48 });
      await this.audit.append(q, { ...actor(req), orgId: s.applicant_org_id, action: "series.returned", entityType: "series", entityId: id, after: { note } });
      return this.staffOne(q, id);
    });
  }

  async publish(req: AppRequest, id: string) {
    return this.db.tx(async (q) => {
      const s = await this.lockSeries(q, id);
      if (s.status !== "terms_signed") throw err.state("Publishing", s.status);
      if (s.prepared_by === req.user!.id || s.submitted_by === req.user!.id) throw err.self();
      const a = await this.apps.load(q, s.application_id, undefined, true);
      if (a.status !== "terms_signed") throw err.state("Publishing", a.status); // e.g. the company withdrew
      this.termsOrThrow(s.terms, BigInt(a.requested_amount), tehranToday());
      // money is raised only for a company whose contract is signed in person, with its collateral (doc 10 C1)
      if (!(await q.query(`select 1 from contracts where application_id = $1 and status = 'final'`, [s.application_id])).rows[0]) throw err.contract();
      await q.query(`update series set published_by = $2, published_at = now() where id = $1`, [id, req.user!.id]);
      await this.moveSeries(q, s, "subscription_open", req.user!.id);
      if (a.status === "terms_signed") await this.apps.move(q, a, "handed_to_tokenisation", req.user!.id, `فرصت ${s.series_code} منتشر شد`, { series_id: id });
      await closeWorkflowTasks(q, "series", id, req.user!.id);
      await this.notifications.notify(q, { to: { orgId: s.applicant_org_id, orgRoles: ["org_admin", "approver"] }, event: "offering.published", params: { code: s.series_code, title: s.title } });
      await this.audit.append(q, { ...actor(req), orgId: s.applicant_org_id, action: "series.published", entityType: "series", entityId: id, after: { terms_hash: s.terms_hash } });
      return this.staffOne(q, id);
    });
  }

  /** Closes the window and applies the under-subscription rule (PRD FR-CLS-2). */
  private async closeIn(q: Queryable, s: any, by: string | null, why: string) {
    const t = s.terms as OfferingTerms;
    // requests not yet approved by their company lapse at close
    for (const x of (await q.query(`select * from subscriptions where series_id = $1 and status = 'pending_approval' for update`, [s.id])).rows) await this.release(q, x, "cancelled", by, "پیش از تأیید شرکت، پذیره‌نویسی بسته شد");
    const raised = await this.raised(q, s.id);
    const d = decideClose({ rule: t.under_subscription_rule, faceValuePerUnit: BigInt(t.face_value_per_unit), targetAmount: BigInt(t.target_amount), minAmount: t.min_amount === null ? null : BigInt(t.min_amount), raisedAmount: raised });
    await this.moveSeries(q, s, "subscription_closed", by, why);
    const result = d.action === "issue" ? { action: "issue", issued_amount: d.issuedAmount.toString(), issued_units: d.issuedUnits.toString(), fully_funded: d.fullyFunded } : { action: "cancel", reason: d.reason };
    await q.query(`update series set closed_at = now(), close_result = $2 where id = $1`, [s.id, JSON.stringify(result)]);
    if (d.action === "cancel") {
      for (const x of (await q.query(`select * from subscriptions where series_id = $1 and status = 'reserved' for update`, [s.id])).rows) {
        await this.release(q, x, "released", by, "مبلغ لازم جمع نشد");
        await this.notifications.notify(q, { to: { orgId: x.org_id, orgRoles: ["org_admin", "approver"] }, event: "subscription.released", params: { code: s.series_code, amount: String(x.amount) } });
      }
      await this.moveSeries(q, s, "cancelled", by, "مبلغ لازم جمع نشد");
      await q.query(`update series set cancel_reason = $2 where id = $1`, [s.id, d.reason]);
      await this.failed(q, s, by, "مبلغ لازم جمع نشد");
    } else {
      await staffTask(q, { title: `تأیید انتشار اوراق ${s.series_code}`, description: `${result.issued_units} واحد`, linkedType: "series", linkedId: s.id, role: "fund_manager", key: "series.issue", dueInHours: 72 });
    }
    await this.notifications.notify(q, { to: { orgId: s.applicant_org_id, orgRoles: ["org_admin", "approver"] }, event: "offering.closed", params: { code: s.series_code, raised: raised.toString() } });
    await this.audit.append(q, { actorType: by ? "staff" : "system", actorUserId: by ?? undefined, orgId: s.applicant_org_id, action: "series.closed", entityType: "series", entityId: s.id, after: result });
    return result;
  }

  async close(req: AppRequest, id: string) {
    return this.db.tx(async (q) => {
      const s = await this.lockSeries(q, id);
      if (s.status !== "subscription_open") throw err.state("Closing", s.status);
      await this.closeIn(q, s, req.user!.id, "بستن توسط مدیر صندوق");
      return this.staffOne(q, id);
    });
  }

  async cancel(req: AppRequest, id: string, reason: string) {
    return this.db.tx(async (q) => {
      const s = await this.lockSeries(q, id);
      if (!["draft", "terms_signed", "subscription_open"].includes(s.status)) throw err.state("Cancelling", s.status);
      for (const x of (await q.query(`select * from subscriptions where series_id = $1 and status in ('pending_approval','reserved') for update`, [s.id])).rows) {
        const was = x.status;
        await this.release(q, x, was === "reserved" ? "released" : "cancelled", req.user!.id, `لغو فرصت توسط صندوق: ${reason}`);
        if (was === "reserved") await this.notifications.notify(q, { to: { orgId: x.org_id, orgRoles: ["org_admin", "approver"] }, event: "subscription.released", params: { code: s.series_code, amount: String(x.amount) } });
      }
      await this.moveSeries(q, s, "cancelled", req.user!.id, reason);
      await q.query(`update series set cancel_reason = $2 where id = $1`, [id, reason]);
      await closeWorkflowTasks(q, "series", id, req.user!.id);
      await this.failed(q, s, req.user!.id, reason);
      await this.audit.append(q, { ...actor(req), orgId: s.applicant_org_id, action: "series.cancelled", entityType: "series", entityId: id, after: { reason } });
      return this.staffOne(q, id);
    });
  }

  /** Doc 10 C28: the offering ended without money. The application waits for the fund manager; its limit stays used until then. */
  private async failed(q: Queryable, s: any, by: string | null, why: string) {
    const a = await this.apps.load(q, s.application_id, undefined, true);
    await this.apps.move(q, a, "offering_failed", by, `فرصت ${s.series_code} لغو شد: ${why}`, { series_id: s.id });
    await staffTask(q, { title: `فرصت ${s.series_code} لغو شد؛ فرصت تازه یا پایان درخواست ${a.application_no}`, description: why, linkedType: "application", linkedId: a.id, role: "fund_manager", key: "application.reoffer", dueInHours: 72 });
    await this.notifications.notify(q, { to: { orgId: s.applicant_org_id, orgRoles: ["org_admin", "approver"] }, event: "offering.cancelled", params: { code: s.series_code, no: a.application_no, id: a.id, why } });
  }

  /** The fund manager's choice after a cancelled offering, or before one was prepared: a new offering, or the end of the application. */
  async afterOffering(req: AppRequest, applicationId: string, input: { action: "again" | "close"; reason: string }) {
    return this.db.tx(async (q) => {
      const a = await this.apps.load(q, applicationId, undefined, true);
      if (input.action === "again" ? a.status !== "offering_failed" : !["offering_failed", "approved", "approved_with_conditions"].includes(a.status)) throw err.state("This decision", a.status);
      await this.apps.move(q, a, input.action === "again" ? "approved" : "closed", req.user!.id, input.reason);
      const no = a.application_no, to = { orgId: a.applicant_org_id, orgRoles: ["org_admin", "approver"] as any };
      await q.query(`update tasks set status = 'done', completed_by = $2, completed_at = now(), updated_at = now() where linked_type = 'application' and linked_id = $1 and source = 'workflow' and status in ('open','in_progress') and ($3 or workflow_key = 'application.reoffer')`, [a.id, req.user!.id, input.action === "close"]);
      if (input.action === "again") {
        await staffTask(q, { title: `تهیه‌ی شرایط فرصت تازه — ${no}`, description: input.reason, linkedType: "application", linkedId: a.id, role: "tokenisation_officer", key: "series.prepare", dueInHours: 72 });
      } else {
        // the company got no money, so by the contract's own condition it owes nothing; its collateral goes back
        for (const c of (await q.query(`select id, status from contracts where application_id = $1 and status <> 'cancelled' for update`, [a.id])).rows) {
          transition("contract", CONTRACT, c.status as ContractStatus, "cancelled");
          await q.query(`update contracts set status = 'cancelled', updated_at = now() where id = $1`, [c.id]);
          if ((await q.query(`select 1 from collateral_receipts where contract_id = $1 and status = 'held'`, [c.id])).rows[0])
            await staffTask(q, { title: `بازگرداندن وثایق ${no}`, linkedType: "application", linkedId: a.id, role: "analyst", key: "collateral.return", dueInHours: 120 });
        }
        await this.notifications.notify(q, { to, event: "application.closed", params: { no, id: a.id, reason: input.reason } });
      }
      await this.audit.append(q, { ...actor(req), orgId: a.applicant_org_id, action: `application.after_offering_${input.action}`, entityType: "application", entityId: a.id, after: { reason: input.reason } });
      return { id: a.id, status: a.status };
    });
  }

  /** Worker: closes offerings whose window ended (Tehran date). */
  async closeDue() {
    return withLease(this.db, "series.close", 300, async () => {
      const today = tehranToday();
      const due = (await this.db.query(`select id from series where status = 'subscription_open' and terms->>'subscription_close_on' < $1`, [today])).rows;
      for (const { id } of due) {
        await this.db.tx(async (q) => {
          const s = await this.lockSeries(q, id);
          if (s.status === "subscription_open") await this.closeIn(q, s, null, "پایان مهلت پذیره‌نویسی");
        });
      }
      return { closed: due.length };
    });
  }

  async staffList(status?: string) {
    const rows = (await this.db.query(
      `select s.*, o.legal_name, a.application_no, (select coalesce(sum(amount),0) from subscriptions x where x.series_id = s.id and x.status in ('reserved','allocated')) as raised
       from series s join orgs o on o.id = s.applicant_org_id join applications a on a.id = s.application_id
       where ($1::text is null or s.status = $1) order by s.created_at desc limit 300`, [status ?? null])).rows;
    return rows.map((s: any) => ({ id: s.id, series_code: s.series_code, title: s.title, status: s.status, legal_name: s.legal_name, application_no: s.application_no, target_amount: s.terms.target_amount, raised_amount: String(s.raised), subscription_close_on: s.terms.subscription_close_on, prepared_by: s.prepared_by }));
  }

  async staffOne(q: Queryable, id: string) {
    const s = (await q.query(`select s.*, o.legal_name, a.application_no, a.requested_amount, a.status as application_status from series s join orgs o on o.id = s.applicant_org_id join applications a on a.id = s.application_id where s.id = $1`, [id])).rows[0];
    if (!s) throw Errors.notFound("Series");
    const raised = await this.raised(q, id);
    const subs = (await q.query(`select x.*, o.legal_name from subscriptions x join orgs o on o.id = x.org_id where x.series_id = $1 order by coalesce(x.reserved_at, x.created_at)`, [id])).rows;
    const events = (await q.query(`select from_status, to_status, actor_id, note, at from series_events where series_id = $1 order by at, id`, [id])).rows;
    return {
      id: s.id, series_code: s.series_code, application_id: s.application_id, application_no: s.application_no, application_status: s.application_status, requested_amount: String(s.requested_amount),
      applicant_org_id: s.applicant_org_id, legal_name: s.legal_name, status: s.status, title: s.title, summary: s.summary, terms: s.terms, terms_hash: s.terms_hash, investor_text: s.investor_text,
      company_debt: await this.companyDebt(q, s, raised),
      prepared_by: s.prepared_by, submitted_by: s.submitted_by, published_by: s.published_by, published_at: s.published_at, closed_at: s.closed_at, close_result: s.close_result, cancel_reason: s.cancel_reason,
      raised_amount: raised.toString(),
      subscriptions: subs.map((x: any) => ({ id: x.id, org_id: x.org_id, legal_name: x.legal_name, units: String(x.units), amount: String(x.amount), status: x.status, reserved_at: x.reserved_at })),
      events,
    };
  }
  /**
   * For the fund only (never the investors): what the company will pay by its own contract next to what the fund owes the
   * investors, for the amount raised so far or, before that, the target.
   */
  private async companyDebt(q: Queryable, s: any, raised: bigint) {
    const c = (await q.query(`select committee, plan, status, contract_no from contracts where application_id = $1 and status <> 'cancelled' limit 1`, [s.application_id])).rows[0];
    const t = s.terms as OfferingTerms;
    const base = s.issued_amount ? BigInt(s.issued_amount) : ["draft", "terms_signed", "subscription_open"].includes(s.status) ? BigInt(t.target_amount) : raised;
    const investors = s.issued_units ? BigInt(s.investor_total_per_unit) * BigInt(s.issued_units) : owedToInvestors(t, base);
    if (!c?.committee || !contractDebt(c.committee)) return { contract_no: c?.contract_no ?? null, investors: investors.toString(), company: null, income: null, rows: [], after_maturity: false };
    const day = (d: any) => (d instanceof Date ? d.toISOString() : String(d)).slice(0, 10);
    const start = s.issue_date ? day(s.issue_date) : addDays(t.subscription_close_on, 1), end = s.maturity_date ? day(s.maturity_date) : expectedMaturity(t);
    const rows = scheduleFrom(start, c.committee, c.plan, base), principal = contractPrincipal(c.committee);
    const company = rows.length ? rows.reduce((a, r) => a + r.amount, 0n) : principal ? (contractDebt(c.committee) * base) / principal : contractDebt(c.committee);
    return {
      contract_no: c.contract_no, investors: investors.toString(), company: company.toString(), income: (company - investors).toString(), late: lateRule(c.committee),
      rows: rows.map((r) => ({ due: r.due, amount: r.amount.toString() })), after_maturity: rows.some((r) => r.due > addDays(end, 3)),
    };
  }

  async staffGet(id: string) { return this.staffOne(this.db, id); }

  // ------------------------------------------------------------------ company side: opportunities
  async opportunities(req: AppRequest) {
    const rows = (await this.db.query(
      `select s.*, o.legal_name, i.sector, i.location from series s join orgs o on o.id = s.applicant_org_id join initiatives i on i.id = s.initiative_id
       where s.status in ('subscription_open','subscription_closed','issued','active','matured','paid_out','redeemed')
          or (s.status = 'cancelled' and s.published_at is not null and s.updated_at > now() - interval '30 days')
       order by (s.status = 'subscription_open') desc, s.published_at desc limit 200`)).rows;
    const mine = (await this.db.query(`select series_id, sum(units) as units from subscriptions where org_id = $1 and status in ('pending_approval','reserved','allocated') group by series_id`, [req.org!.id])).rows;
    const m = new Map(mine.map((r: any) => [r.series_id, String(r.units)]));
    const out = [];
    for (const s of rows) out.push({ ...pub(s, await this.raised(this.db, s.id)), own: s.applicant_org_id === req.org!.id, my_units: m.get(s.id) ?? null });
    return out;
  }

  async opportunity(req: AppRequest, code: string) {
    const s = (await this.db.query(
      `select s.*, o.legal_name, i.sector, i.location from series s join orgs o on o.id = s.applicant_org_id join initiatives i on i.id = s.initiative_id
       where s.series_code = $1 and s.published_at is not null`, [code])).rows[0];
    if (!s) throw Errors.notFound("Offering");
    const mine = (await this.db.query(`select x.*, s.series_code, s.title, s.status as series_status, s.terms from subscriptions x join series s on s.id = x.series_id where x.series_id = $1 and x.org_id = $2 order by x.created_at desc`, [s.id, req.org!.id])).rows;
    return { ...pub(s, await this.raised(this.db, s.id)), own: s.applicant_org_id === req.org!.id, subscriptions: mine.map(subView) };
  }

  private async eligibility(q: Queryable, req: AppRequest, s: any, units: bigint) {
    const t = s.terms as OfferingTerms;
    const orgId = req.org!.id;
    const org = (await q.query(`select status, kyb_expires_at from orgs where id = $1`, [orgId])).rows[0];
    const held = BigInt((await q.query(`select coalesce(sum(units),0) as u from subscriptions where series_id = $1 and org_id = $2 and status in ('reserved','allocated')`, [s.id, orgId])).rows[0].u);
    const raised = await this.raised(q, s.id);
    const avail = await this.ledger.balance(q, await this.ledger.account(q, "org_available", orgId));
    const chk = checkSubscription({
      units, faceValuePerUnit: BigInt(t.face_value_per_unit), available: avail, alreadyHeldUnits: held, minUnitsPerOrg: BigInt(t.min_units_per_org),
      maxUnitsPerOrg: t.max_units_per_org === null ? null : BigInt(t.max_units_per_org), remainingUnits: totalUnits(t) - raised / BigInt(t.face_value_per_unit),
      kybApproved: !!org.kyb_expires_at && new Date(org.kyb_expires_at) > new Date(), orgFrozen: org.status !== "active",
      seriesOpen: s.status === "subscription_open" && windowOpen(t, tehranToday()), consentsAccepted: true,
    });
    const errors: string[] = [...chk.errors];
    if (s.applicant_org_id === orgId) errors.unshift("OWN_PROJECT");
    return { ok: errors.length === 0, amount: chk.amount, errors, available: avail };
  }

  async quote(req: AppRequest, code: string, units: bigint) {
    const s = await this.seriesByCode(this.db, code);
    const e = await this.eligibility(this.db, req, s, units);
    const t = s.terms as OfferingTerms;
    return {
      series_code: code, units: units.toString(), amount: e.amount.toString(), eligible: e.ok, errors: e.errors, reasons: e.errors.map((x) => SUBSCRIPTION_ERROR_FA[x] ?? x),
      available: e.available.toString(), expected_return: (expectedReturnPerUnit(t) * units).toString(), expected_maturity: expectedMaturity(t), terms_hash: s.terms_hash,
    };
  }

  /** A preparer asks; nothing is reserved until an approver confirms. */
  async subscribe(req: AppRequest, input: { series_code: string; units: bigint; terms_hash: string; accept_terms: boolean; accept_risk: boolean }) {
    if (!input.accept_terms || !input.accept_risk) throw err.consents();
    return this.db.tx(async (q) => {
      const s = await this.seriesByCode(q, input.series_code, true);
      if (s.terms_hash !== input.terms_hash) throw err.termsChanged();
      const e = await this.eligibility(q, req, s, input.units);
      // the balance is checked again at approval, when the money is reserved
      const blocking = e.errors.filter((x) => x !== "INSUFFICIENT_BALANCE");
      if (blocking.length) throw err.subscription(blocking);
      if ((await q.query(`select 1 from subscriptions where series_id = $1 and org_id = $2 and status in ('pending_approval','reserved')`, [s.id, req.org!.id])).rows[0]) throw err.live();
      const id = uuidv7();
      await q.query(
        `insert into subscriptions (id, series_id, org_id, units, amount, status, terms_hash, prepared_by) values ($1,$2,$3,$4,$5,'pending_approval',$6,$7)`,
        [id, s.id, req.org!.id, input.units.toString(), e.amount.toString(), s.terms_hash, req.user!.id],
      );
      await this.notifications.notify(q, { to: { orgId: req.org!.id, orgRoles: ["approver", "org_admin"] }, event: "subscription.approval_needed", params: { code: s.series_code, amount: e.amount.toString(), id } });
      await this.audit.append(q, { ...actor(req), orgId: req.org!.id, action: "subscription.created", entityType: "subscription", entityId: id, after: { series_code: s.series_code, units: input.units.toString() } });
      return this.subOne(q, req.org!.id, id);
    });
  }

  /** The approver confirms (step-up): the money is reserved, first come first served. */
  async approve(req: AppRequest, id: string) {
    const orgId = req.org!.id;
    return this.db.tx(async (q) => {
      const x = (await q.query(`select * from subscriptions where id = $1 and org_id = $2 for update`, [id, orgId])).rows[0];
      if (!x) throw Errors.notFound("Subscription");
      if (x.status !== "pending_approval") throw err.state("Approving", x.status);
      const self = x.prepared_by === req.user!.id;
      if (self && !req.org!.singleUserMode) throw err.makerChecker();
      const s = await this.lockSeries(q, x.series_id); // serialises capacity
      if (s.terms_hash !== x.terms_hash) throw err.termsChanged();
      const e = await this.eligibility(q, req, s, BigInt(x.units));
      if (!e.ok) throw err.subscription(e.errors);
      const avail = await this.ledger.account(q, "org_available", orgId);
      const reserved = await this.ledger.account(q, "org_reserved", orgId, s.id);
      const amount = BigInt(x.amount);
      const { entryId } = await this.ledger.post(q, {
        entryType: "subscription_reserve", refType: "subscription", refId: x.id, postedBy: req.user!.id, idempotencyKey: `subscription-reserve:${x.id}`,
        description: `پذیره‌نویسی ${s.series_code}`, lines: [{ account: avail, amount }, { account: reserved, amount: -amount }],
      });
      await this.moveSub(q, x, "reserved", ", approved_by = $3, single_user = $4, reserved_at = clock_timestamp(), journal_entry_id = $5", [req.user!.id, self, entryId]);
      await this.audit.append(q, { ...actor(req), orgId, action: "subscription.reserved", entityType: "subscription", entityId: id, after: { amount: amount.toString() } });
      const t = s.terms as OfferingTerms;
      if (t.close_on_target && (await this.raised(q, s.id)) >= BigInt(t.target_amount)) await this.closeIn(q, s, null, "target reached");
      return this.subOne(q, orgId, id);
    });
  }

  /** While the window is open the company may cancel; reserved money returns to its wallet. */
  async cancelSubscription(req: AppRequest, id: string) {
    const orgId = req.org!.id;
    return this.db.tx(async (q) => {
      const x = (await q.query(`select * from subscriptions where id = $1 and org_id = $2 for update`, [id, orgId])).rows[0];
      if (!x) throw Errors.notFound("Subscription");
      const s = await this.lockSeries(q, x.series_id);
      if (s.status !== "subscription_open") throw err.state("Cancelling after the window closed", s.status);
      if (!["pending_approval", "reserved"].includes(x.status)) throw err.state("Cancelling", x.status);
      await this.release(q, x, "cancelled", req.user!.id, "لغو توسط شرکت");
      await this.audit.append(q, { ...actor(req), orgId, action: "subscription.cancelled", entityType: "subscription", entityId: id });
      return this.subOne(q, orgId, id);
    });
  }

  private async subOne(q: Queryable, orgId: string, id: string) {
    const x = (await q.query(`select x.*, s.series_code, s.title, s.status as series_status, s.terms from subscriptions x join series s on s.id = x.series_id where x.id = $1 and x.org_id = $2`, [id, orgId])).rows[0];
    if (!x) throw Errors.notFound("Subscription");
    return subView(x);
  }

  async mySubscriptions(req: AppRequest) {
    return (await this.db.query(`select x.*, s.series_code, s.title, s.status as series_status, s.terms from subscriptions x join series s on s.id = x.series_id where x.org_id = $1 order by x.created_at desc`, [req.org!.id])).rows.map(subView);
  }
}
