/**
 * Debt purchase (doc 10 C9): after the signed letter fits the facility ceiling (cheque class):
 *
 *   debt_scoring  the expert proposes a ceiling, the longest time to maturity (≤ 6 months) and how long the terms hold
 *   committee     the fund manager approves the amount (deducted from the limit, as for any request)
 *   debt_rate     the fund manager sets the monthly rate
 *   cheques       the company enters each cheque (Sayad number, bank, issuer, due date, amount) with its image
 *   cheque_review the expert approves, returns for a fix (with a reason) or leaves out each cheque
 *   contract_draft the debt-purchase contract (the approved cheques, face value and price) — then signing and payout
 *
 * Price = face − face × rate × days ÷ 30, per cheque (@tp/domain debtPrice).
 */
import { Inject, Injectable } from "@nestjs/common";
import { CHEQUE, SAYAD_RE, chequeDueOk, daysBetween, debtPrice, transition, type ChequeStatus } from "@tp/domain";
import { DB, type Db, type Queryable } from "../db/db.js";
import { AuditService } from "../audit/audit.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { ApiError, Errors } from "../common/errors.js";
import { actor, type AppRequest } from "../common/context.js";
import { uuidv7 } from "../common/ids.js";
import { closeWorkflowTasks, staffTask } from "../common/workflow.js";
import { tehranToday } from "../applications/applications.service.js";
import { ContractsService, err } from "./contracts.service.js";

const big = (x: unknown) => BigInt(String(x ?? "0"));
const iso = (d: unknown) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));

export interface ChequeInput { issuer: string; issuer_id?: string | null; bank: string; sayad: string; due_on: string; amount: string; image_ids: string[] }

@Injectable()
export class DebtService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly contracts: ContractsService,
  ) {}

  private view(c: any) {
    return { id: c.id, issuer: c.issuer, issuer_id: c.issuer_id, bank: c.bank, sayad: c.sayad, due_on: iso(c.due_on), amount: String(c.amount), image_ids: c.image_ids, status: c.status, reason: c.reason };
  }
  private async cheques(q: Queryable, requestId: string) {
    return (await q.query(`select * from debt_cheques where request_id = $1 order by due_on, created_at`, [requestId])).rows;
  }
  private async setCheque(q: Queryable, c: any, to: ChequeStatus) {
    transition("cheque", CHEQUE, c.status as ChequeStatus, to);
    await q.query(`update debt_cheques set status = $2 where id = $1`, [c.id, to]);
    c.status = to;
  }

  /** The terms and the cheques with their price as of today (both sides; the company sees no internal notes). */
  async summary(q: Queryable, r: any) {
    const rate = Number(r.debt?.rate_bps ?? 0);
    const today = tehranToday();
    const cs = await this.cheques(q, r.id);
    let face = 0n, price = 0n;
    const items = cs.map((c: any) => {
      const days = Math.max(0, daysBetween(today, iso(c.due_on)));
      const p = rate ? debtPrice(big(c.amount), rate, days) : null;
      if (c.status === "ok") { face += big(c.amount); price += p?.price ?? 0n; }
      return { ...this.view(c), days, price: p ? p.price.toString() : null };
    });
    const signed = (await q.query(`select terms from contracts where request_id = $1 and status in ('review','published','signed','final') and terms is not null limit 1`, [r.id])).rows[0]?.terms ?? null;
    return { contract: signed, terms: r.debt ? { ceiling: r.debt.ceiling, max_months: r.debt.max_months, valid_to: r.debt.valid_to, rate_bps: r.debt.rate_bps ?? null } : null, approved_amount: r.approved_amount ? String(r.approved_amount) : null, cheques: items, approved_face: face.toString(), approved_price: price.toString() };
  }

  async companyGet(req: AppRequest, requestId: string) {
    const r = (await this.db.query(`select * from service_requests where id = $1 and org_id = $2 and service = 'debt'`, [requestId, req.org!.id])).rows[0];
    if (!r) throw Errors.notFound("Service request");
    return { status: r.status, ...(await this.summary(this.db, r)) };
  }
  async staffGet(requestId: string) {
    const r = (await this.db.query(`select * from service_requests where id = $1 and service = 'debt'`, [requestId])).rows[0];
    if (!r) throw Errors.notFound("Service request");
    return { status: r.status, note: r.debt?.note ?? null, letter_amount: String(r.amount_rials), ...(await this.summary(this.db, r)) };
  }

  /** The expert's scoring: the ceiling, the longest maturity and how long the terms are valid. */
  async scoring(req: AppRequest, requestId: string, input: { ceiling: string; max_months: number; valid_to: string; note?: string | null }) {
    return this.db.tx(async (q) => {
      const r = await this.contracts.lockRequest(q, requestId);
      if (r.status !== "debt_scoring") throw err.state("Scoring", r.status);
      const ceiling = big(input.ceiling);
      if (ceiling <= 0n || ceiling > big(r.amount_rials)) throw new ApiError(422, "CEILING_INVALID", "The ceiling must be positive and within the letter", "سقف باید مثبت و حداکثر برابر مبلغ نامه‌ی درخواست باشد.");
      if (input.valid_to <= tehranToday()) throw new ApiError(422, "VALID_TO_PAST", "The terms must be valid in the future", "تاریخ اعتبار شرایط باید در آینده باشد.");
      const debt = { ceiling: ceiling.toString(), max_months: input.max_months, valid_to: input.valid_to, note: input.note ?? null, by: req.user!.id, at: new Date().toISOString() };
      await q.query(`update service_requests set debt = $2, worksheet_amount = $3, updated_at = now() where id = $1`, [r.id, JSON.stringify(debt), ceiling.toString()]);
      await q.query(`update service_requests set review = review || jsonb_build_object('debt_scoring', $2::jsonb) where id = $1`, [r.id, JSON.stringify(debt)]);
      await this.contracts.move(q, r, "committee", req.user!.id);
      await closeWorkflowTasks(q, "service_request", r.id, req.user!.id);
      await staffTask(q, { title: `کمیته‌ی ${r.request_no ?? ""}`.trim(), linkedType: "service_request", linkedId: r.id, role: "fund_manager", key: "worksheet.committee", dueInHours: 120 });
      await this.audit.append(q, { ...actor(req), orgId: r.org_id, action: "debt.scored", entityType: "service_request", entityId: r.id, after: debt });
      return { id: r.id, status: r.status, debt };
    });
  }

  /** The fund manager's monthly rate (basis points a month); the company then enters its cheques. */
  async setRate(req: AppRequest, requestId: string, monthlyBps: number) {
    return this.db.tx(async (q) => {
      const r = await this.contracts.lockRequest(q, requestId);
      if (r.status !== "debt_rate") throw err.state("Setting the rate", r.status);
      const debt = { ...(r.debt ?? {}), rate_bps: monthlyBps, rate_by: req.user!.id };
      await q.query(`update service_requests set debt = $2, updated_at = now() where id = $1`, [r.id, JSON.stringify(debt)]);
      await this.contracts.move(q, r, "cheques", req.user!.id);
      await closeWorkflowTasks(q, "service_request", r.id, req.user!.id);
      await this.notifications.notify(q, { to: { orgId: r.org_id, orgRoles: ["org_admin", "preparer", "approver"] }, event: "debt.rate_set", params: { no: r.request_no ?? "", id: r.id }, action: `debt.cheques:${r.id}` });
      await this.audit.append(q, { ...actor(req), orgId: r.org_id, action: "debt.rate_set", entityType: "service_request", entityId: r.id, after: { monthly_bps: monthlyBps } });
      return { id: r.id, status: r.status, debt };
    });
  }

  private async checkImages(q: Queryable, orgId: string, ids: string[]) {
    if (!ids.length) throw new ApiError(422, "CHEQUE_IMAGE_REQUIRED", "The cheque's image is required", "تصویر چک را بارگذاری کنید.");
    const n = (await q.query(`select count(*)::int as n from documents where id = any($1::uuid[]) and org_id = $2 and status = 'uploaded'`, [ids, orgId])).rows[0].n;
    if (n !== new Set(ids).size) throw new ApiError(422, "DOCUMENT_INVALID", "Images must be this company's uploaded documents", "تصاویر باید از مدارک بارگذاری‌شده‌ی همین شرکت باشند.");
  }

  /** The company adds a cheque, or edits one in draft or returned for a fix. */
  async saveCheque(req: AppRequest, requestId: string, chequeId: string | null, input: ChequeInput) {
    return this.db.tx(async (q) => {
      const r = await this.contracts.lockRequest(q, requestId, req.org!.id);
      if (r.status !== "cheques") throw err.state("Entering cheques", r.status);
      if (!SAYAD_RE.test(input.sayad)) throw new ApiError(422, "SAYAD_INVALID", "The Sayad number has 16 digits", "شناسه‌ی صیادی چک ۱۶ رقم است.");
      const max = Number(r.debt?.max_months ?? 6);
      if (!chequeDueOk(input.due_on, tehranToday(), max)) throw new ApiError(422, "DUE_OUT_OF_RANGE", `Due date must be after today and within ${max} months`, `سررسید چک باید بعد از امروز و حداکثر ${max} ماه دیگر باشد.`);
      if (r.debt?.valid_to && tehranToday() > r.debt.valid_to) throw new ApiError(409, "TERMS_EXPIRED", "The terms have expired", "مهلت اعتبار شرایط خرید دین گذشته است.");
      await this.checkImages(q, r.org_id, input.image_ids);
      if (chequeId) {
        const c = (await q.query(`select * from debt_cheques where id = $1 and request_id = $2 for update`, [chequeId, r.id])).rows[0];
        if (!c) throw Errors.notFound("Cheque");
        if (!["draft", "fix"].includes(c.status)) throw err.state("Editing the cheque", c.status);
        // a cheque returned for a fix is fixed once edited (its reason is cleared; sending it again is the company's call)
        await q.query(`update debt_cheques set issuer=$2, issuer_id=$3, bank=$4, sayad=$5, due_on=$6, amount=$7, image_ids=$8, reason = null where id = $1`, [c.id, input.issuer, input.issuer_id ?? null, input.bank, input.sayad, input.due_on, input.amount, input.image_ids]);
        return this.view((await q.query(`select * from debt_cheques where id = $1`, [c.id])).rows[0]);
      }
      const dup = (await q.query(`select 1 from debt_cheques where request_id = $1 and sayad = $2`, [r.id, input.sayad])).rows[0];
      if (dup) throw new ApiError(409, "CHEQUE_DUPLICATE", "This cheque is already entered", "این چک قبلاً ثبت شده است.");
      const id = uuidv7();
      await q.query(
        `insert into debt_cheques (id, request_id, org_id, issuer, issuer_id, bank, sayad, due_on, amount, image_ids) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [id, r.id, r.org_id, input.issuer, input.issuer_id ?? null, input.bank, input.sayad, input.due_on, input.amount, input.image_ids],
      );
      return this.view((await q.query(`select * from debt_cheques where id = $1`, [id])).rows[0]);
    });
  }

  async deleteCheque(req: AppRequest, requestId: string, chequeId: string) {
    return this.db.tx(async (q) => {
      const r = await this.contracts.lockRequest(q, requestId, req.org!.id);
      if (r.status !== "cheques") throw err.state("Removing a cheque", r.status);
      const c = (await q.query(`select * from debt_cheques where id = $1 and request_id = $2 for update`, [chequeId, r.id])).rows[0];
      if (!c) throw Errors.notFound("Cheque");
      if (c.status !== "draft") throw err.state("Removing the cheque", c.status);
      await q.query(`delete from debt_cheques where id = $1`, [c.id]);
      return { deleted: true };
    });
  }

  /** The company sends its cheques (OTP): their face value must fit the approved amount. */
  async sendCheques(req: AppRequest, requestId: string) {
    return this.db.tx(async (q) => {
      const r = await this.contracts.lockRequest(q, requestId, req.org!.id);
      if (r.status !== "cheques") throw err.state("Sending the cheques", r.status);
      const cs = (await q.query(`select * from debt_cheques where request_id = $1 for update`, [r.id])).rows;
      const open = cs.filter((c: any) => ["draft", "fix"].includes(c.status));
      if (!open.length) throw new ApiError(422, "NO_CHEQUES", "Enter at least one cheque", "دست‌کم یک چک ثبت کنید.");
      if (cs.some((c: any) => c.status === "fix" && c.reason)) throw new ApiError(422, "CHEQUE_FIX_PENDING", "Fix the returned cheques first", "ابتدا چک‌های برگشتی را اصلاح کنید.");
      const face = cs.filter((c: any) => c.status !== "out").reduce((a: bigint, c: any) => a + big(c.amount), 0n);
      if (face > big(r.approved_amount)) throw new ApiError(422, "FACE_ABOVE_APPROVED", "The cheques exceed the approved amount", "جمع مبلغ چک‌ها از مبلغ مصوب بیشتر است.", { approved: String(r.approved_amount), face: face.toString() });
      for (const c of open) await this.setCheque(q, c, "sent");
      await this.contracts.move(q, r, "cheque_review", req.user!.id);
      await this.notifications.done(q, r.org_id, `debt.cheques:${r.id}`);
      await staffTask(q, { title: `بررسی چک‌های ${r.request_no ?? ""}`.trim(), linkedType: "service_request", linkedId: r.id, role: "analyst", key: "debt.cheques", dueInHours: 48 });
      await this.audit.append(q, { ...actor(req), orgId: r.org_id, action: "debt.cheques_sent", entityType: "service_request", entityId: r.id, after: { count: open.length, face: face.toString() } });
      return { id: r.id, status: r.status };
    });
  }

  /**
   * The expert's review of each sent cheque. Any fix sends them back to the company; otherwise the approved cheques make
   * the contract (none approved: the request is rejected and the limit usage released).
   */
  async review(req: AppRequest, requestId: string, items: { id: string; decision: "ok" | "fix" | "out"; reason?: string | null }[]) {
    return this.db.tx(async (q) => {
      const r = await this.contracts.lockRequest(q, requestId);
      if (r.status !== "cheque_review") throw err.state("Reviewing the cheques", r.status);
      const sent = (await q.query(`select * from debt_cheques where request_id = $1 and status = 'sent' for update`, [r.id])).rows;
      if (sent.some((c: any) => !items.find((i) => i.id === c.id))) throw new ApiError(422, "REVIEW_INCOMPLETE", "Decide every sent cheque", "برای همه‌ی چک‌های ارسالی تصمیم بگیرید.");
      for (const it of items) {
        const c = sent.find((x: any) => x.id === it.id);
        if (!c) throw Errors.notFound("Cheque");
        if (it.decision !== "ok" && !it.reason?.trim()) throw new ApiError(422, "REASON_REQUIRED", "A reason is required", "دلیل را بنویسید.");
        await this.setCheque(q, c, it.decision);
        await q.query(`update debt_cheques set reason = $2, reviewed_by = $3 where id = $1`, [c.id, it.decision === "ok" ? null : it.reason, req.user!.id]);
      }
      await closeWorkflowTasks(q, "service_request", r.id, req.user!.id);
      const fix = items.filter((i) => i.decision === "fix").length;
      if (fix) {
        await this.contracts.move(q, r, "cheques", req.user!.id);
        await this.notifications.notify(q, { to: { orgId: r.org_id, orgRoles: ["org_admin", "preparer", "approver"] }, event: "debt.cheques_reviewed", params: { no: r.request_no ?? "", id: r.id, fix }, action: `debt.cheques:${r.id}` });
      } else {
        const ok = (await q.query(`select coalesce(sum(amount), 0)::text as face from debt_cheques where request_id = $1 and status = 'ok'`, [r.id])).rows[0];
        const face = big(ok.face);
        if (face === 0n) {
          await q.query(`update limit_usages set active = false, released_by = $2, released_at = now(), release_reason = 'no cheque approved' where id = $1`, [r.usage_id, req.user!.id]);
          await this.contracts.move(q, r, "rejected", req.user!.id, "no cheque approved");
          await this.notifications.notify(q, { to: { orgId: r.org_id, orgRoles: ["org_admin", "approver"] }, event: "worksheet.rejected", params: { no: r.request_no ?? "", note: "هیچ‌یک از چک‌ها پذیرفته نشد.", id: r.id } });
        } else {
          // the limit holds only what was bought: the usage shrinks to the approved face value
          if (r.usage_id) await q.query(`update limit_usages set amount_rials = $2 where id = $1 and amount_rials > $2`, [r.usage_id, face.toString()]);
          await this.contracts.createForCommittee(q, req, r, face, { values: r.review?.committee?.contract_values ?? {} }, undefined, false, r.review?.committee?.contract_type ?? { id: "debt", version: 1 });
          await this.contracts.openDraft(q, r, req.user!.id);
          await this.notifications.notify(q, { to: { orgId: r.org_id, orgRoles: ["org_admin", "approver"] }, event: "debt.cheques_reviewed", params: { no: r.request_no ?? "", id: r.id, fix: 0 } });
        }
      }
      await this.audit.append(q, { ...actor(req), orgId: r.org_id, action: "debt.cheques_reviewed", entityType: "service_request", entityId: r.id, after: { items } });
      return { id: r.id, status: r.status, ...(await this.summary(q, r)) };
    });
  }
}
