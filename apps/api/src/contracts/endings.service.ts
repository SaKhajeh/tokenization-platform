/**
 * Ending a service request between the committee and the first payment (doc 10 C27).
 *  - The company declines alone, with OTP and a reason, until it signs the contract.
 *  - The fund proposes with a reason and another person approves, until money leaves for the company.
 * Either way the unsigned and signed contracts of the request are cancelled, the credit limit and any draw on a
 * multiple-use contract are freed, a guarantee's deposit and fee go back (it was never issued), and staff return the collateral.
 */
import { Inject, Injectable } from "@nestjs/common";
import { CHEQUE, COMPANY_MAY_END, CONTRACT, FRAMEWORK, FUND_MAY_END, GUARANTEE, transition, type ChequeStatus, type ContractStatus, type FrameworkStatus, type GuaranteeStatus, type ServiceRequestStatus } from "@tp/domain";
import { DB, type Db, type Queryable } from "../db/db.js";
import { AuditService } from "../audit/audit.service.js";
import { LedgerService } from "../ledger/ledger.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { ApiError, Errors } from "../common/errors.js";
import { actor, type AppRequest } from "../common/context.js";
import { uuidv7 } from "../common/ids.js";
import { closeWorkflowTasks, staffTask } from "../common/workflow.js";
import { ContractsService } from "./contracts.service.js";

const E = {
  state: (s: string) => new ApiError(409, "WRONG_STATE", `A request in state ${s} cannot be ended here`, "در وضعیت فعلی نمی‌توان به این درخواست پایان داد.", { state: s }),
  open: () => new ApiError(409, "ENDING_OPEN", "Ending this request was already proposed", "پیشنهاد پایان این درخواست ثبت شده و منتظر تصمیم است."),
  paying: () => new ApiError(409, "PAYOUT_OPEN", "A payout is in progress or done", "برای این درخواست دستور پرداخت ثبت شده است؛ ابتدا آن را لغو کنید."),
  self: () => new ApiError(403, "SELF_APPROVAL", "The proposer cannot approve", "پیشنهاددهنده نمی‌تواند پیشنهاد خود را تأیید کند."),
  note: () => new ApiError(422, "NOTE_REQUIRED", "Give a reason", "دلیل را بنویسید."),
};

@Injectable()
export class EndingsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
    private readonly ledger: LedgerService,
    private readonly notifications: NotificationsService,
    private readonly contracts: ContractsService,
  ) {}

  private async check(q: Queryable, r: any, allowed: readonly ServiceRequestStatus[]) {
    if (!allowed.includes(r.status)) throw E.state(r.status);
    if ((await q.query(`select 1 from service_payouts where request_id = $1 and status not in ('failed','cancelled')`, [r.id])).rows[0]) throw E.paying();
  }

  /** The company does not want to go on. */
  async decline(req: AppRequest, id: string, reason: string) {
    return this.db.tx(async (q) => {
      const r = await this.contracts.lockRequest(q, id, req.org!.id);
      await this.check(q, r, COMPANY_MAY_END);
      await this.end(q, req, r, reason);
      await this.audit.append(q, { ...actor(req), orgId: r.org_id, action: "service_request.declined", entityType: "service_request", entityId: id, after: { reason } });
      return { id, status: r.status };
    });
  }

  /** For the staff page: whether it can still be ended, and the proposals so far. */
  async list(id: string) {
    const r = (await this.db.query(`select status from service_requests where id = $1`, [id])).rows[0];
    if (!r) throw Errors.notFound("Service request");
    const paying = !!(await this.db.query(`select 1 from service_payouts where request_id = $1 and status not in ('failed','cancelled')`, [id])).rows[0];
    const items = (await this.db.query(
      `select e.id, e.reason, e.status, e.proposed_by, p.full_name as proposer, e.proposed_at, d.full_name as decider, e.decided_at, e.note from request_endings e
       join users p on p.id = e.proposed_by left join users d on d.id = e.decided_by where e.request_id = $1 order by e.proposed_at desc`, [id])).rows;
    return { can: FUND_MAY_END.includes(r.status) && !paying, items };
  }

  async propose(req: AppRequest, id: string, reason: string) {
    return this.db.tx(async (q) => {
      const r = await this.contracts.lockRequest(q, id);
      await this.check(q, r, FUND_MAY_END);
      if ((await q.query(`select 1 from request_endings where request_id = $1 and status = 'proposed'`, [id])).rows[0]) throw E.open();
      const eid = uuidv7();
      await q.query(`insert into request_endings (id, org_id, request_id, reason, proposed_by) values ($1,$2,$3,$4,$5)`, [eid, r.org_id, id, reason, req.user!.id]);
      // the credit manager decides; their own proposal goes to the fund manager
      const role = req.user!.staffRoles.includes("credit_manager") ? "fund_manager" : "credit_manager";
      await staffTask(q, { title: `تصمیم: پایان درخواست ${r.request_no ?? ""}`.trim(), description: reason, linkedType: "service_request", linkedId: id, role, key: "request.end", dueInHours: 48 });
      await this.audit.append(q, { ...actor(req), orgId: r.org_id, action: "service_request.end_proposed", entityType: "service_request", entityId: id, after: { reason } });
      return { id: eid, status: "proposed" };
    });
  }

  async decide(req: AppRequest, endingId: string, input: { decision: "approve" | "reject"; note?: string | null }) {
    return this.db.tx(async (q) => {
      const e0 = (await q.query(`select request_id from request_endings where id = $1`, [endingId])).rows[0];
      if (!e0) throw Errors.notFound("Ending");
      const r = await this.contracts.lockRequest(q, e0.request_id);
      const e = (await q.query(`select * from request_endings where id = $1 for update`, [endingId])).rows[0];
      if (e.status !== "proposed") throw E.state(e.status);
      if (e.proposed_by === req.user!.id) throw E.self();
      if (input.decision === "reject" && !input.note?.trim()) throw E.note();
      if (input.decision === "approve") await this.check(q, r, FUND_MAY_END);
      await q.query(`update request_endings set status = $2, decided_by = $3, decided_at = now(), note = $4 where id = $1`, [endingId, input.decision === "approve" ? "approved" : "rejected", req.user!.id, input.note?.trim() || null]);
      await this.closeEndTask(q, r.id, req.user!.id);
      if (input.decision === "approve") {
        await this.end(q, req, r, e.reason);
        await this.notifications.notify(q, { to: { orgId: r.org_id, orgRoles: ["org_admin", "approver"] }, event: "service.ended", params: { no: r.request_no ?? "", id: r.id, reason: e.reason } });
      }
      await this.audit.append(q, { ...actor(req), orgId: r.org_id, action: `service_request.end_${input.decision === "approve" ? "approved" : "rejected"}`, entityType: "service_request", entityId: r.id, after: { reason: e.reason, note: input.note ?? null } });
      return { id: endingId, status: input.decision === "approve" ? "approved" : "rejected", request_status: r.status };
    });
  }

  private async closeEndTask(q: Queryable, requestId: string, by: string) {
    await q.query(`update tasks set status = 'done', completed_by = $2, completed_at = now(), updated_at = now() where linked_type = 'service_request' and linked_id = $1 and workflow_key = 'request.end' and status in ('open','in_progress')`, [requestId, by]);
  }

  private async end(q: Queryable, req: AppRequest, r: any, reason: string) {
    const by = req.user!.id;
    await q.query(`update request_endings set status = 'cancelled', decided_at = now() where request_id = $1 and status = 'proposed'`, [r.id]);
    // a multiple-use contract already in force serves other requests: it stays, with its collateral
    const fws = (await q.query(`select * from frameworks where request_id = $1 for update`, [r.id])).rows;
    const kept = new Set(fws.filter((f: any) => f.status === "active").map((f: any) => f.contract_id));
    for (const f of fws.filter((f: any) => f.status === "pending" || f.status === "signed")) {
      transition("framework", FRAMEWORK, f.status as FrameworkStatus, "closed");
      await q.query(`update frameworks set status = 'closed' where id = $1`, [f.id]);
    }
    for (const c of (await q.query(`select * from contracts where request_id = $1 and status <> 'cancelled' for update`, [r.id])).rows) {
      if (kept.has(c.id)) continue;
      transition("contract", CONTRACT, c.status as ContractStatus, "cancelled");
      await q.query(`update contracts set status = 'cancelled', updated_at = now() where id = $1`, [c.id]);
    }
    for (const c of (await q.query(`select * from debt_cheques where request_id = $1 and status in ('sent','ok','fix') for update`, [r.id])).rows) {
      transition("debt_cheque", CHEQUE, c.status as ChequeStatus, "out");
      await q.query(`update debt_cheques set status = 'out', reason = $2 where id = $1`, [c.id, "پایان درخواست"]);
    }
    const g = (await q.query(`select * from guarantees where request_id = $1 and status in ('pending_payment','paid') for update`, [r.id])).rows[0];
    if (g) await this.refundGuarantee(q, g, r, by);
    if (r.usage_id) await q.query(`update limit_usages set active = false, released_by = $2, released_at = now(), release_reason = $3 where id = $1 and active`, [r.usage_id, by, `پایان درخواست: ${reason}`]);
    await q.query(`update framework_draws set released_at = now() where request_id = $1 and released_at is null`, [r.id]);
    await q.query(`update service_requests set end_reason = $2 where id = $1`, [r.id, reason]);
    await this.contracts.move(q, r, "cancelled", by, reason);
    await closeWorkflowTasks(q, "service_request", r.id, by);
    if (!kept.size && (await q.query(`select 1 from collateral_receipts where request_id = $1 and status = 'held'`, [r.id])).rows[0])
      await staffTask(q, { title: `بازگرداندن وثایق ${r.request_no ?? ""}`.trim(), linkedType: "service_request", linkedId: r.id, role: "analyst", key: "collateral.return", dueInHours: 120 });
  }

  /** Never issued: the deposit and the fee both go back to the company's wallet. */
  private async refundGuarantee(q: Queryable, g: any, r: any, by: string) {
    const avail = await this.ledger.account(q, "org_available", g.org_id);
    if (g.status === "paid") {
      const back = async (entryType: string, from: string, amount: bigint, what: string) => {
        if (amount > 0n) await this.ledger.post(q, { entryType, refType: "guarantee", refId: g.id, postedBy: by, idempotencyKey: `guarantee:${g.id}:${entryType}`, description: `برگشت ${what} ضمانت‌نامه ${r.request_no ?? ""}`.trim(), lines: [{ account: from, amount }, { account: avail, amount: -amount }] });
      };
      await back("guarantee_release", await this.ledger.account(q, "org_guarantee_deposit", g.org_id), BigInt(g.deposit), "ودیعه‌ی");
      await back("guarantee_fee_refund", await this.ledger.account(q, "fund_revenue_services"), BigInt(g.fee), "کارمزد");
    }
    transition("guarantee", GUARANTEE, g.status as GuaranteeStatus, "cancelled");
    await q.query(`update guarantees set status = 'cancelled' where id = $1`, [g.id]);
  }
}
