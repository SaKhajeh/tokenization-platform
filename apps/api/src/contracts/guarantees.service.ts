/**
 * Guarantees after the contract (doc 10 C11):
 *
 *   deposit   the company pays the deposit (held: org_available → org_guarantee_deposit) and the fee
 *             (org_available → fund_revenue_services) from its wallet with OTP
 *   issue     the expert records the guarantee's number → completed (a draw on the multiple-use contract, if any)
 *   returned  the beneficiary returned it: the deposit goes back to the company's wallet, the limit usage and the draw
 *             are released
 *
 * Under an active multiple-use guarantee contract (gm) a later guarantee skips the letter, the worksheet and the
 * contract: request form → fw_check (the expert checks the ceiling and the limit) → deposit and fee → issue.
 */
import { Inject, Injectable } from "@nestjs/common";
import { GUARANTEE, NOT_LIVE, frameworkFits, jalaliYearOf, transition, worksheetMissing, type GuaranteeStatus, type Worksheet } from "@tp/domain";
import { DB, type Db, type Queryable } from "../db/db.js";
import { AuditService } from "../audit/audit.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { LedgerService } from "../ledger/ledger.service.js";
import { LimitsService } from "../cases/limits.service.js";
import { ApiError, Errors } from "../common/errors.js";
import { actor, type AppRequest } from "../common/context.js";
import { uuidv7 } from "../common/ids.js";
import { closeWorkflowTasks, staffTask } from "../common/workflow.js";
import { tehranToday } from "../applications/applications.service.js";
import { ContractsService, err } from "./contracts.service.js";

const big = (x: unknown) => BigInt(String(x ?? "0"));
const E = {
  balance: (need: bigint) => new ApiError(409, "INSUFFICIENT_BALANCE", "The wallet does not hold the deposit and the fee", "موجودی کیف پول برای ودیعه و کارمزد کافی نیست.", { need: need.toString() }),
  framework: () => new ApiError(409, "FRAMEWORK_NOT_ACTIVE", "No active multiple-use guarantee contract", "قرارداد ضمانت‌نامه به دفعات فعالی ندارید."),
  fits: (why: string) => new ApiError(422, why === "over_ceiling" ? "ABOVE_FRAMEWORK_CEILING" : "ABOVE_LIMIT", why, why === "over_ceiling" ? "مبلغ از مانده‌ی سقف قرارداد دفعات بیشتر است." : "مبلغ از حد اعتباری در دسترس بیشتر است."),
};

@Injectable()
export class GuaranteesService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly ledger: LedgerService,
    private readonly limits: LimitsService,
    private readonly contracts: ContractsService,
  ) {}

  view(g: any) {
    return {
      id: g.id, request_id: g.request_id, framework_id: g.framework_id, kind: g.kind, amount: String(g.amount), beneficiary: g.beneficiary,
      due_on: g.due_on ? String(g.due_on instanceof Date ? g.due_on.toISOString().slice(0, 10) : g.due_on).slice(0, 10) : null,
      deposit: String(g.deposit), fee: String(g.fee), guarantee_no: g.guarantee_no, status: g.status, issued_at: g.issued_at, returned_at: g.returned_at,
    };
  }
  private async set(q: Queryable, g: any, to: GuaranteeStatus) {
    transition("guarantee", GUARANTEE, g.status as GuaranteeStatus, to);
    await q.query(`update guarantees set status = $2 where id = $1`, [g.id, to]);
    g.status = to;
  }
  private async ofRequest(q: Queryable, requestId: string) {
    const g = (await q.query(`select * from guarantees where request_id = $1 order by created_at desc limit 1 for update`, [requestId])).rows[0];
    if (!g) throw Errors.notFound("Guarantee");
    return g;
  }

  async companyGet(req: AppRequest, requestId: string) {
    const g = (await this.db.query(`select * from guarantees where request_id = $1 and org_id = $2 order by created_at desc limit 1`, [requestId, req.org!.id])).rows[0];
    if (!g) throw Errors.notFound("Guarantee");
    return this.view(g);
  }
  async staffList(orgId?: string) {
    const rows = (await this.db.query(`select g.*, o.legal_name, r.request_no from guarantees g join orgs o on o.id = g.org_id join service_requests r on r.id = g.request_id where ($1::uuid is null or g.org_id = $1) order by g.created_at desc limit 300`, [orgId ?? null])).rows;
    return rows.map((g: any) => ({ ...this.view(g), org_name: g.legal_name, request_no: g.request_no }));
  }

  /** The company pays the deposit and the fee from its wallet (OTP). */
  async pay(req: AppRequest, requestId: string) {
    const orgId = req.org!.id;
    return this.db.tx(async (q) => {
      const r = await this.contracts.lockRequest(q, requestId, orgId);
      if (r.status !== "deposit") throw err.state("Paying the deposit", r.status);
      const g = await this.ofRequest(q, r.id);
      if (g.status !== "pending_payment") throw err.state("Paying the deposit", g.status);
      const deposit = big(g.deposit), fee = big(g.fee);
      const avail = await this.ledger.account(q, "org_available", orgId);
      if ((await this.ledger.balance(q, avail)) < deposit + fee) throw E.balance(deposit + fee);
      let depositEntry: string | null = null, feeEntry: string | null = null;
      if (deposit > 0n) depositEntry = (await this.ledger.post(q, {
        entryType: "guarantee_deposit", refType: "guarantee", refId: g.id, postedBy: req.user!.id, idempotencyKey: `guarantee:${g.id}:deposit`,
        description: `ودیعه‌ی ضمانت‌نامه ${r.request_no ?? ""}`.trim(), lines: [{ account: avail, amount: deposit }, { account: await this.ledger.account(q, "org_guarantee_deposit", orgId), amount: -deposit }],
      })).entryId;
      if (fee > 0n) feeEntry = (await this.ledger.post(q, {
        entryType: "guarantee_fee", refType: "guarantee", refId: g.id, postedBy: req.user!.id, idempotencyKey: `guarantee:${g.id}:fee`,
        description: `کارمزد ضمانت‌نامه ${r.request_no ?? ""}`.trim(), lines: [{ account: avail, amount: fee }, { account: await this.ledger.account(q, "fund_revenue_services"), amount: -fee }],
      })).entryId;
      await this.set(q, g, "paid");
      await q.query(`update guarantees set deposit_entry_id = $2, fee_entry_id = $3 where id = $1`, [g.id, depositEntry, feeEntry]);
      await this.contracts.move(q, r, "issue", req.user!.id);
      await this.notifications.done(q, orgId, `guarantee.pay:${r.id}`);
      await staffTask(q, { title: `صدور ضمانت‌نامه ${r.request_no ?? ""}`.trim(), linkedType: "service_request", linkedId: r.id, role: "analyst", key: "guarantee.issue", dueInHours: 48 });
      await this.audit.append(q, { ...actor(req), orgId, action: "guarantee.paid", entityType: "guarantee", entityId: g.id, after: { deposit: deposit.toString(), fee: fee.toString() } });
      return this.view(g);
    });
  }

  /** The expert records the guarantee's number; a draw on the multiple-use contract, if any. */
  async issue(req: AppRequest, requestId: string, guaranteeNo: string) {
    return this.db.tx(async (q) => {
      const r = await this.contracts.lockRequest(q, requestId);
      if (r.status !== "issue") throw err.state("Issuing", r.status);
      const g = await this.ofRequest(q, r.id);
      await this.set(q, g, "issued");
      await q.query(`update guarantees set guarantee_no = $2, issued_by = $3, issued_at = now() where id = $1`, [g.id, guaranteeNo, req.user!.id]);
      if (g.framework_id) await q.query(`insert into framework_draws (id, framework_id, request_id, amount) values ($1,$2,$3,$4) on conflict do nothing`, [uuidv7(), g.framework_id, r.id, String(g.amount)]);
      await this.contracts.move(q, r, "completed", req.user!.id);
      await closeWorkflowTasks(q, "service_request", r.id, req.user!.id);
      await this.notifications.notify(q, { to: { orgId: r.org_id, orgRoles: ["org_admin", "approver"] }, event: "guarantee.issued", params: { no: r.request_no ?? "", id: r.id, gno: guaranteeNo } });
      await this.audit.append(q, { ...actor(req), orgId: r.org_id, action: "guarantee.issued", entityType: "guarantee", entityId: g.id, after: { guarantee_no: guaranteeNo } });
      return this.view({ ...g, guarantee_no: guaranteeNo });
    });
  }

  /** The guarantee came back: the deposit returns to the company; the limit usage and the draw are released. */
  async returned(req: AppRequest, guaranteeId: string, note: string | null) {
    return this.db.tx(async (q) => {
      const g = (await q.query(`select * from guarantees where id = $1 for update`, [guaranteeId])).rows[0];
      if (!g) throw Errors.notFound("Guarantee");
      if (g.status !== "issued") throw err.state("Returning", g.status);
      const deposit = big(g.deposit);
      let entry: string | null = null;
      if (deposit > 0n) entry = (await this.ledger.post(q, {
        entryType: "guarantee_release", refType: "guarantee", refId: g.id, postedBy: req.user!.id, idempotencyKey: `guarantee:${g.id}:release`,
        description: `آزادسازی ودیعه‌ی ضمانت‌نامه ${g.guarantee_no ?? ""}`.trim(), lines: [{ account: await this.ledger.account(q, "org_guarantee_deposit", g.org_id), amount: deposit }, { account: await this.ledger.account(q, "org_available", g.org_id), amount: -deposit }],
      })).entryId;
      await this.set(q, g, "returned");
      await q.query(`update guarantees set release_entry_id = $2, returned_by = $3, returned_at = now() where id = $1`, [g.id, entry, req.user!.id]);
      const r = (await q.query(`select usage_id, request_no from service_requests where id = $1`, [g.request_id])).rows[0];
      if (r?.usage_id) await q.query(`update limit_usages set active = false, released_by = $2, released_at = now(), release_reason = 'guarantee returned' where id = $1 and active`, [r.usage_id, req.user!.id]);
      await q.query(`update framework_draws set released_at = now() where request_id = $1 and released_at is null`, [g.request_id]);
      await this.notifications.notify(q, { to: { orgId: g.org_id, orgRoles: ["org_admin", "approver"] }, event: "guarantee.returned", params: { gno: g.guarantee_no ?? "", deposit: deposit.toString() } });
      await this.audit.append(q, { ...actor(req), orgId: g.org_id, action: "guarantee.returned", entityType: "guarantee", entityId: g.id, after: { note } });
      return this.view(g);
    });
  }

  // ------------------------------------------------------------------ a later guarantee under a multiple-use contract
  async frameworksOf(req: AppRequest) {
    const rows = (await this.db.query(`select * from frameworks where org_id = $1 order by created_at desc`, [req.org!.id])).rows;
    const out = [];
    for (const f of rows) out.push({ ...this.contracts.frameworkView(f), used: (await this.used(this.db, f.id)).toString() });
    return out;
  }
  private async used(q: Queryable, frameworkId: string) {
    return big((await q.query(`select coalesce(sum(amount), 0)::text as s from framework_draws where framework_id = $1 and released_at is null`, [frameworkId])).rows[0].s);
  }

  /** The company asks for a guarantee under its active gm contract: the fund's guarantee form, then the fund's check. */
  async requestUnder(req: AppRequest, frameworkId: string, w: Worksheet) {
    const orgId = req.org!.id;
    return this.db.tx(async (q) => {
      const f = (await q.query(`select * from frameworks where id = $1 and org_id = $2 for update`, [frameworkId, orgId])).rows[0];
      if (!f || f.kind !== "guarantee" || f.status !== "active") throw E.framework();
      if (String(f.valid_to instanceof Date ? f.valid_to.toISOString().slice(0, 10) : f.valid_to) < tehranToday()) throw E.framework();
      const missing = worksheetMissing("guarantee", w);
      if (missing.length) throw new ApiError(422, "WORKSHEET_INCOMPLETE", `${missing.length} item(s) missing`, `${missing.length} مورد ناقص است: ${missing.slice(0, 5).map((x) => x.fa).join("، ")}`, { missing });
      const live = (await q.query(`select request_no from service_requests where org_id = $1 and service = 'guarantee' and status <> all($2::text[]) limit 1`, [orgId, NOT_LIVE])).rows[0];
      if (live) throw new ApiError(409, "REQUEST_ACTIVE", "One guarantee request at a time", `درخواست ضمانت‌نامه‌ی ${live.request_no ?? "دیگری"} هنوز در بررسی است؛ پس از آن درخواست بعدی را بفرستید.`);
      const amount = big(w.gAmount);
      const used = await this.used(q, f.id);
      if (used + amount > big(f.ceiling)) throw E.fits("over_ceiling");
      const id = uuidv7();
      const n = Number((await q.query(`select nextval('service_request_no_seq') as n`)).rows[0].n);
      const no = `SR-${jalaliYearOf(tehranToday())}-${String(n).padStart(5, "0")}`;
      await q.query(
        `insert into service_requests (id, org_id, service, status, subject, amount_rials, collateral_offered, worksheet, worksheet_amount, framework_id, request_no, created_by, signed_by, signed_at)
         values ($1,$2,'guarantee','fw_check',$3,$4,'{}',$5,$4,$6,$7,$8,$8,now())`,
        [id, orgId, String(w.project ?? "ضمانت‌نامه"), amount.toString(), JSON.stringify(w), f.id, no, req.user!.id],
      );
      await q.query(`insert into service_request_events (id, request_id, from_status, to_status, actor_id, note) values ($1,$2,null,'fw_check',$3,'under the multiple-use contract')`, [uuidv7(), id, req.user!.id]);
      await staffTask(q, { title: `بررسی ضمانت‌نامه ذیل قرارداد دفعات ${no}`, linkedType: "service_request", linkedId: id, role: "analyst", key: "guarantee.fw_check", dueInHours: 24 });
      await this.audit.append(q, { ...actor(req), orgId, action: "guarantee.requested_under_framework", entityType: "service_request", entityId: id, after: { framework_id: f.id, amount: amount.toString() } });
      return { id, request_no: no, status: "fw_check" };
    });
  }

  /** The expert checks the amount against the contract's ceiling and the limit; it is deducted from both. */
  async fwCheck(req: AppRequest, requestId: string) {
    return this.db.tx(async (q) => {
      const r = await this.contracts.lockRequest(q, requestId);
      if (r.status !== "fw_check") throw err.state("Checking under the contract", r.status);
      const f = (await q.query(`select * from frameworks where id = $1 for update`, [r.framework_id])).rows[0];
      if (!f || f.status !== "active") throw E.framework();
      const amount = big(r.worksheet_amount);
      const lim = await this.limits.limitStatus(q, r.org_id, false);
      const fit = frameworkFits({ ceiling: big(f.ceiling), used: await this.used(q, f.id), limitAvailable: lim ? big(lim.available) : 0n, amount });
      if (fit !== "ok") throw E.fits(fit);
      const usageId = uuidv7();
      await q.query(
        `insert into limit_usages (id, org_id, source_type, source_id, description, amount_rials, ra, re, created_by) values ($1,$2,'service_request',$3,$4,$5,1,1,$6)`,
        [usageId, r.org_id, r.id, `ضمانت‌نامه ذیل قرارداد دفعات ${r.request_no ?? ""}`.trim(), amount.toString(), req.user!.id],
      );
      await q.query(`update service_requests set approved_amount = $2, usage_id = $3 where id = $1`, [r.id, amount.toString(), usageId]);
      r.approved_amount = amount.toString();
      await closeWorkflowTasks(q, "service_request", r.id, req.user!.id);
      await this.contracts.move(q, r, "deposit", req.user!.id);
      await this.contracts.openGuarantee(q, r);
      await this.audit.append(q, { ...actor(req), orgId: r.org_id, action: "guarantee.fw_checked", entityType: "service_request", entityId: r.id, after: { amount: amount.toString() } });
      return { id: r.id, status: r.status };
    });
  }
}
