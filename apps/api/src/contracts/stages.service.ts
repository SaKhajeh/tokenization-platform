/**
 * A facility's payments after the first one (doc 10 C14).
 *
 *   stages        part of the approved amount is unpaid: the company may ask for the next payment (OTP) with a progress
 *                 report, what it spent of the earlier payments, and its documents
 *   stage_review  the expert confirms the progress and the amount (→ stage_approval), or returns it with a reason (→ stages)
 *   stage_approval the credit manager or the fund manager (never who confirmed) approves (→ payout, by the same finance
 *                 steps as the first), or sends it back to the expert with a note
 *   completed     everything is paid, or the credit manager / fund manager ends the remaining stages with a reason; the
 *                 credit limit and the multiple-use contract then keep only what was paid
 */
import { Inject, Injectable } from "@nestjs/common";
import { PAYMENT_STAGE, transition, type CollateralItem, type PaymentStageStatus } from "@tp/domain";
import { DB, type Db, type Queryable } from "../db/db.js";
import { AuditService } from "../audit/audit.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { ApiError, Errors } from "../common/errors.js";
import { actor, type AppRequest } from "../common/context.js";
import { uuidv7 } from "../common/ids.js";
import { closeWorkflowTasks, staffTask } from "../common/workflow.js";
import { ContractsService, err } from "./contracts.service.js";

const big = (x: unknown) => BigInt(String(x ?? "0"));
const E = {
  amount: (max: bigint) => new ApiError(422, "AMOUNT_INVALID", "The amount must be positive and within what is left", "مبلغ باید مثبت و حداکثر برابر مانده‌ی مبلغ مصوب باشد.", { max: max.toString() }),
  spent: (max: bigint) => new ApiError(422, "SPENT_INVALID", "Spent cannot be more than what was paid", "هزینه‌کرد نمی‌تواند از مبلغ دریافت‌شده بیشتر باشد.", { max: max.toString() }),
  progress: (min: number) => new ApiError(422, "PROGRESS_INVALID", "Progress cannot be less than already confirmed", "درصد پیشرفت نمی‌تواند از درصد تأییدشده‌ی مرحله‌ی قبل کمتر باشد.", { min }),
  docs: () => new ApiError(422, "DOCUMENT_INVALID", "Attach this company's uploaded documents", "دست‌کم یک مدرک بارگذاری‌شده‌ی همین شرکت را پیوست کنید."),
  above: (max: bigint) => new ApiError(422, "ABOVE_REQUEST", "Above what the company asked for", "مبلغ تأییدشده نمی‌تواند از مبلغ درخواست‌شده بیشتر باشد.", { max: max.toString() }),
  self: () => new ApiError(403, "SELF_APPROVAL", "Whoever confirmed the stage cannot approve it", "کسی که این مرحله را بررسی و تأیید کرده، نمی‌تواند تأیید نهایی را هم انجام دهد."),
  reason: () => new ApiError(422, "REASON_REQUIRED", "A reason is required", "دلیل برگشت را بنویسید."),
};
export interface StageInput { amount: string; spent: string; progress_pct: number; report: string; document_ids: string[] }
export type StageDecision =
  | { decision: "approve"; amount: string; confirmed_pct: number; note?: string | null; received?: CollateralItem[] }
  | { decision: "return"; reason?: string | null };

@Injectable()
export class StagesService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly contracts: ContractsService,
  ) {}

  private async paid(q: Queryable, requestId: string) {
    return big((await q.query(`select coalesce(sum(amount), 0)::text as s from service_payouts where request_id = $1 and status = 'completed'`, [requestId])).rows[0].s);
  }
  private async move(q: Queryable, s: any, to: PaymentStageStatus) {
    transition("payment_stage", PAYMENT_STAGE, s.status as PaymentStageStatus, to);
    await q.query(`update payment_stages set status = $2 where id = $1`, [s.id, to]);
    s.status = to;
  }
  private async openStage(q: Queryable, requestId: string) {
    return (await q.query(`select * from payment_stages where request_id = $1 and status in ('submitted','returned','confirmed','approved') for update`, [requestId])).rows[0];
  }

  /** What was approved, paid and left, the stages the contract foresaw, and every request so far. */
  async summary(q: Queryable, r: any, staff: boolean) {
    const paid = await this.paid(q, r.id);
    const rows = (await q.query(
      `select s.*, u.full_name as reviewer, m.full_name as approver, coalesce((select json_agg(json_build_object('id', d.id, 'filename', d.filename)) from documents d where d.id = any(s.document_ids)), '[]') as files
       from payment_stages s left join users u on u.id = s.reviewed_by left join users m on m.id = s.approved_by where s.request_id = $1 order by s.seq`, [r.id])).rows;
    const planned = Number((await q.query(`select committee->>'تعداد مراحل پرداخت' as n from contracts where request_id = $1 and role = 'main' and status <> 'cancelled' limit 1`, [r.id])).rows[0]?.n) || null;
    const c = r.stages_closed;
    return {
      status: r.status, approved_amount: String(r.approved_amount ?? "0"), paid: paid.toString(), left: (big(r.approved_amount) - paid).toString(), planned,
      closed: c ? { at: c.at, reason: c.reason, unpaid: c.unpaid } : null,
      // until the manager approves, the company sees the request as under review, without the expert's figures
      stages: rows.map((s: any) => (!staff && s.status === "confirmed" ? { ...s, status: "submitted", approved_amount: null, confirmed_pct: null } : s)).map((s: any) => ({
        id: s.id, seq: s.seq, amount: String(s.amount), spent: String(s.spent), progress_pct: s.progress_pct, report: s.report, files: s.files, status: s.status,
        approved_amount: s.approved_amount === null ? null : String(s.approved_amount), confirmed_pct: s.confirmed_pct, return_reason: s.return_reason,
        requested_at: s.requested_at, reviewed_at: s.reviewed_at, ...(staff ? { review_note: s.review_note, reviewer: s.reviewer, reviewed_by: s.reviewed_by, approver: s.approver, manager_note: s.manager_note } : {}),
      })),
    };
  }
  async forCompany(req: AppRequest, requestId: string) {
    const r = (await this.db.query(`select * from service_requests where id = $1 and org_id = $2`, [requestId, req.org!.id])).rows[0];
    if (!r) throw Errors.notFound("Service request");
    return this.summary(this.db, r, false);
  }
  async forStaff(requestId: string) {
    const r = (await this.db.query(`select * from service_requests where id = $1`, [requestId])).rows[0];
    if (!r) throw Errors.notFound("Service request");
    return this.summary(this.db, r, true);
  }

  /** The company's written request for the next payment; a returned one is corrected and sent again under its number. */
  async request(req: AppRequest, requestId: string, input: StageInput) {
    return this.db.tx(async (q) => {
      const r = await this.contracts.lockRequest(q, requestId, req.org!.id);
      if (r.status !== "stages") throw err.state("Asking for the next payment", r.status);
      const paid = await this.paid(q, r.id);
      const left = big(r.approved_amount) - paid;
      const amount = big(input.amount), spent = big(input.spent);
      if (amount <= 0n || amount > left) throw E.amount(left);
      if (spent > paid) throw E.spent(paid);
      const before = Number((await q.query(`select coalesce(max(confirmed_pct), 0) as p from payment_stages where request_id = $1 and status = 'paid'`, [r.id])).rows[0].p);
      if (input.progress_pct < before) throw E.progress(before);
      const ids = [...new Set(input.document_ids)];
      const n = (await q.query(`select count(*)::int as n from documents where id = any($1::uuid[]) and org_id = $2 and status = 'uploaded'`, [ids, r.org_id])).rows[0].n;
      if (!ids.length || n !== ids.length) throw E.docs();
      const cur = await this.openStage(q, r.id);
      let id: string, seq: number;
      if (cur) {
        await this.move(q, cur, "submitted");
        ({ id, seq } = cur);
        await q.query(`update payment_stages set amount = $2, spent = $3, progress_pct = $4, report = $5, document_ids = $6, requested_by = $7, requested_at = now(), return_reason = null where id = $1`,
          [id, amount.toString(), spent.toString(), input.progress_pct, input.report, ids, req.user!.id]);
      } else {
        id = uuidv7();
        seq = Number((await q.query(`select coalesce(max(seq), 1) + 1 as n from payment_stages where request_id = $1`, [r.id])).rows[0].n);
        await q.query(`insert into payment_stages (id, org_id, request_id, seq, amount, spent, progress_pct, report, document_ids, requested_by) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
          [id, r.org_id, r.id, seq, amount.toString(), spent.toString(), input.progress_pct, input.report, ids, req.user!.id]);
      }
      await this.contracts.move(q, r, "stage_review", req.user!.id);
      await this.notifications.done(q, r.org_id, `stage:${r.id}`);
      await staffTask(q, { title: `بررسی مرحله‌ی ${seq} پرداخت ${r.request_no ?? ""}`.trim(), linkedType: "service_request", linkedId: r.id, role: "analyst", key: "stage.review", dueInHours: 72 });
      await this.audit.append(q, { ...actor(req), orgId: r.org_id, action: "stage.requested", entityType: "payment_stage", entityId: id, after: { seq, amount: amount.toString(), progress_pct: input.progress_pct } });
      return this.summary(q, r, false);
    });
  }

  /** The expert: progress and amount confirmed (the manager then approves), or returned with a reason. */
  async review(req: AppRequest, requestId: string, input: StageDecision) {
    return this.db.tx(async (q) => {
      const r = await this.contracts.lockRequest(q, requestId);
      if (r.status !== "stage_review") throw err.state("Reviewing the payment stage", r.status);
      const s = await this.openStage(q, r.id);
      await closeWorkflowTasks(q, "service_request", r.id, req.user!.id);
      if (input.decision === "return") {
        const reason = input.reason?.trim();
        if (!reason) throw E.reason();
        await this.move(q, s, "returned");
        await q.query(`update payment_stages set return_reason = $2, reviewed_by = $3, reviewed_at = now() where id = $1`, [s.id, reason, req.user!.id]);
        await this.contracts.move(q, r, "stages", req.user!.id, reason);
        await this.notifications.notify(q, { to: { orgId: r.org_id, orgRoles: ["org_admin", "approver", "preparer"] }, event: "stage.returned", params: { no: r.request_no ?? "", id: r.id, reason }, action: `stage:${r.id}` });
      } else {
        const amount = big(input.amount);
        if (amount <= 0n || amount > big(s.amount)) throw E.above(big(s.amount));
        await this.move(q, s, "confirmed");
        await q.query(`update payment_stages set approved_amount = $2, confirmed_pct = $3, review_note = $4, reviewed_by = $5, reviewed_at = now(), manager_note = null where id = $1`, [s.id, amount.toString(), input.confirmed_pct, input.note ?? null, req.user!.id]);
        const main = (await q.query(`select id from contracts where request_id = $1 and role = 'main' and status = 'final' limit 1`, [r.id])).rows[0];
        if (input.received?.length) await this.contracts.receive(q, req, r.org_id, r.id, main?.id ?? null, input.received);
        await this.contracts.move(q, r, "stage_approval", req.user!.id);
        await staffTask(q, { title: `تأیید مرحله‌ی ${s.seq} پرداخت ${r.request_no ?? ""}`.trim(), linkedType: "service_request", linkedId: r.id, role: "credit_manager", key: "stage.approve", dueInHours: 48 });
      }
      await this.audit.append(q, { ...actor(req), orgId: r.org_id, action: `stage.${input.decision === "approve" ? "confirmed" : "returned"}`, entityType: "payment_stage", entityId: s.id, after: { ...input } });
      return this.summary(q, r, true);
    });
  }

  /** The credit manager or the fund manager, never who confirmed: to finance, or back to the expert with a note. */
  async decide(req: AppRequest, requestId: string, input: { decision: "approve" | "return"; note?: string | null }) {
    return this.db.tx(async (q) => {
      const r = await this.contracts.lockRequest(q, requestId);
      if (r.status !== "stage_approval") throw err.state("Approving the payment stage", r.status);
      const s = await this.openStage(q, r.id);
      const note = input.note?.trim() || null;
      if (input.decision === "approve") {
        if (s.reviewed_by === req.user!.id) throw E.self();
        await this.move(q, s, "approved");
        await q.query(`update payment_stages set approved_by = $2, approved_at = now() where id = $1`, [s.id, req.user!.id]);
        await closeWorkflowTasks(q, "service_request", r.id, req.user!.id);
        await this.contracts.move(q, r, "payout", req.user!.id);
        await staffTask(q, { title: `دستور پرداخت مرحله‌ی ${s.seq} ${r.request_no ?? ""}`.trim(), linkedType: "service_request", linkedId: r.id, role: "finance_officer", key: "payout.prepare", dueInHours: 48 });
        await this.notifications.notify(q, { to: { orgId: r.org_id, orgRoles: ["org_admin", "approver", "preparer"] }, event: "stage.approved", params: { no: r.request_no ?? "", id: r.id, amount: String(s.approved_amount) } });
      } else {
        if (!note) throw E.reason();
        await this.move(q, s, "submitted");
        await q.query(`update payment_stages set manager_note = $2 where id = $1`, [s.id, note]);
        await closeWorkflowTasks(q, "service_request", r.id, req.user!.id);
        await this.contracts.move(q, r, "stage_review", req.user!.id, note);
        await staffTask(q, { title: `بررسی دوباره‌ی مرحله‌ی ${s.seq} پرداخت ${r.request_no ?? ""}`.trim(), linkedType: "service_request", linkedId: r.id, role: "analyst", key: "stage.review", dueInHours: 48 });
      }
      await this.audit.append(q, { ...actor(req), orgId: r.org_id, action: input.decision === "approve" ? "stage.approved" : "stage.sent_back", entityType: "payment_stage", entityId: s.id, after: { note } });
      return this.summary(q, r, true);
    });
  }

  /** No more payments (the contracts let the fund stop the remaining stages): the unpaid part leaves the limit and the ceiling. */
  async close(req: AppRequest, requestId: string, reason: string) {
    return this.db.tx(async (q) => {
      const r = await this.contracts.lockRequest(q, requestId);
      if (!["stages", "stage_review", "stage_approval"].includes(r.status)) throw err.state("Ending the payment stages", r.status);
      const paid = await this.paid(q, r.id);
      const s = await this.openStage(q, r.id);
      if (s) await this.move(q, s, "closed");
      const closed = { by: req.user!.id, at: new Date().toISOString(), reason, unpaid: (big(r.approved_amount) - paid).toString() };
      await q.query(`update service_requests set stages_closed = $2, settles_frees = case when settles_id is null then null else 0 end where id = $1`, [r.id, JSON.stringify(closed)]);
      r.stages_closed = closed;
      if (r.usage_id) await q.query(`update limit_usages set amount_rials = $2 where id = $1 and active and amount_rials > $2`, [r.usage_id, paid.toString()]);
      await q.query(`update framework_draws set amount = $2 where request_id = $1 and released_at is null and amount > $2`, [r.id, paid.toString()]);
      await this.contracts.move(q, r, "completed", req.user!.id, reason);
      await closeWorkflowTasks(q, "service_request", r.id, req.user!.id);
      await this.notifications.done(q, r.org_id, `stage:${r.id}`);
      await this.notifications.notify(q, { to: { orgId: r.org_id, orgRoles: ["org_admin", "approver"] }, event: "stage.closed", params: { no: r.request_no ?? "", id: r.id, reason } });
      await this.audit.append(q, { ...actor(req), orgId: r.org_id, action: "stage.closed", entityType: "service_request", entityId: r.id, after: closed });
      return this.summary(q, r, true);
    });
  }
}
