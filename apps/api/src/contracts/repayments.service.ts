/**
 * Repayment of facilities (doc 10 C15; the rules are in @tp/domain/repayments).
 *
 * A loan opens with the first payment to the company, with the instalments frozen in the signed contract; a contract
 * without instalments (partnership) waits for the credit manager's schedule. The company pays from its wallet with OTP
 * (company org_available → fund org_available), or the fund holds its instalment cheques and records their outcome.
 * A cheque is collected at the fund's own bank, so it is in this register and not in the wallet ledger. Debt purchase
 * is repaid only by its purchased cheques. When nothing is left the loan is settled: the credit limit and the
 * multiple-use contract are freed and the collateral goes back.
 */
import { Inject, Injectable, Logger } from "@nestjs/common";
import { CHEQUE, contractSchedule, lateRule, loanState, noticeFor, owedInstalments, seriouslyLate, transition, type ChequeStatus, type Instalment, type LoanState } from "@tp/domain";
import { DB, type Db, type Queryable } from "../db/db.js";
import { AuditService } from "../audit/audit.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { LedgerService } from "../ledger/ledger.service.js";
import { ApiError, Errors } from "../common/errors.js";
import { actor, type AppRequest } from "../common/context.js";
import { uuidv7 } from "../common/ids.js";
import { staffTask } from "../common/workflow.js";
import { withLease } from "../common/lease.js";
import { tehranToday } from "../applications/applications.service.js";
import { ContractsService, err } from "./contracts.service.js";

const big = (x: unknown) => BigInt(String(x ?? "0"));
const iso = (d: unknown) => (d instanceof Date ? d.toISOString() : String(d)).slice(0, 10);
const E = {
  noFund: () => new ApiError(409, "NO_FUND_ORG", "The fund organisation is not set up", "سازمان صندوق تعریف نشده است."),
  balance: () => new ApiError(409, "INSUFFICIENT_BALANCE", "The wallet does not hold enough", "موجودی کیف پول کافی نیست."),
  over: (max: bigint) => new ApiError(422, "OVERPAYMENT", "More than what is owed", "مبلغ از مانده‌ی بدهی بیشتر است.", { max: max.toString() }),
  future: () => new ApiError(422, "DATE_INVALID", "The date cannot be in the future, or before the cheque's due date", "تاریخ وصول باید از سررسید چک تا امروز باشد."),
  sayad: () => new ApiError(409, "CHEQUE_DUPLICATE", "This cheque is already recorded", "این چک پیش‌تر ثبت شده است."),
  reason: () => new ApiError(422, "REASON_REQUIRED", "A reason is required", "دلیل برگشت چک را بنویسید."),
  rows: () => new ApiError(422, "SCHEDULE_INVALID", "Instalments must have rising dates and amounts", "تاریخ قسط‌ها باید پشت سر هم و مبلغ هر قسط بیش از صفر باشد."),
  fixed: () => new ApiError(409, "SCHEDULE_FIXED", "The contract's instalments cannot be replaced", "قسط‌های این قرارداد از متن آن آمده یا پرداخت آن شروع شده است و تغییر نمی‌کند."),
  framework: () => new ApiError(409, "FRAMEWORK_ACTIVE", "The collateral secures an active multiple-use contract", "این وثیقه پشتوانه‌ی «قرارداد دفعات» فعال شرکت است و تا پایان آن بازگردانده نمی‌شود."),
  unpaid: () => new ApiError(409, "LOAN_NOT_SETTLED", "The facility is not settled", "تا بدهی تسویه نشده، وثیقه بازگردانده نمی‌شود."),
};
interface Loaded { loan: any; request: any; rows: Instalment[]; payments: any[]; paidOut: bigint; state: LoanState }

@Injectable()
export class RepaymentsService {
  private readonly log = new Logger("repayments");
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly ledger: LedgerService,
    private readonly contracts: ContractsService,
  ) {}

  /** Opens the loan of a facility that has been paid to the company (once). */
  async open(q: Queryable, r: any) {
    if (["debt", "guarantee"].includes(r.service)) return;
    if ((await q.query(`select 1 from facility_loans where request_id = $1`, [r.id])).rows[0]) return;
    const c = (await q.query(`select * from contracts where request_id = $1 and role = 'main' and status = 'final' limit 1`, [r.id])).rows[0];
    if (!c) return;
    const { values } = await this.contracts.current(q, c);
    const rows = contractSchedule(values as Record<string, string | string[]>, c.committee ?? {});
    const late = lateRule(c.committee ?? {});
    await q.query(`insert into facility_loans (request_id, org_id, contract_id, rows, late_kind, late_rate, pro_rata) values ($1,$2,$3,$4,$5,$6,$7) on conflict do nothing`,
      [r.id, r.org_id, c.id, JSON.stringify(rows.map((x) => ({ due: x.due, amount: x.amount.toString() }))), late.kind, late.rate, c.template === "ii"]);
    if (!rows.length) await staffTask(q, { title: `ثبت جدول بازپرداخت ${r.request_no ?? ""}`.trim(), linkedType: "service_request", linkedId: r.id, role: "credit_manager", key: "repay.schedule", dueInHours: 72 });
  }

  private async load(q: Queryable, requestId: string, o: { orgId?: string; lock?: boolean } = {}): Promise<Loaded> {
    const loan = (await q.query(`select * from facility_loans where request_id = $1 ${o.orgId ? "and org_id = $2" : ""} ${o.lock ? "for update" : ""}`, o.orgId ? [requestId, o.orgId] : [requestId])).rows[0];
    if (!loan) throw Errors.notFound("Loan");
    const request = (await q.query(`select r.*, o.legal_name from service_requests r join orgs o on o.id = r.org_id where r.id = $1`, [requestId])).rows[0];
    const payments = (await q.query(`select * from facility_repayments where request_id = $1 order by paid_on, created_at`, [requestId])).rows;
    const paidOut = big((await q.query(`select coalesce(sum(amount), 0)::text as s from service_payouts where request_id = $1 and status = 'completed'`, [requestId])).rows[0].s);
    const all: Instalment[] = loan.rows.map((x: any) => ({ due: x.due, amount: big(x.amount) }));
    const rows = loan.source === "staff" ? all : owedInstalments(all, paidOut, big(request.approved_amount));
    const state = loanState({ rows, payments: payments.map((p: any) => ({ on: iso(p.paid_on), amount: big(p.amount) })), late: { kind: loan.late_kind, rate: loan.late_rate }, proRata: loan.pro_rata, today: tehranToday() });
    return { loan, request, rows, payments, paidOut, state };
  }
  private brief({ loan, request: r, state: s, rows }: Loaded) {
    return {
      request_id: r.id, request_no: r.request_no, service: r.service, status: loan.status, has_schedule: rows.length > 0, total: s.total.toString(), repaid: s.repaid.toString(), remaining: s.remaining.toString(),
      overdue: s.overdue.toString(), penalty: s.penalty.toString(), outstanding: s.outstanding.toString(), days_late: Math.max(0, ...s.rows.map((x) => x.days_late)),
      next: s.next ? { seq: s.next.seq, due: s.next.due, amount: (s.next.amount - s.next.paid).toString() } : null,
    };
  }
  private async view(q: Queryable, x: Loaded, staff: boolean) {
    const cheques = (await q.query(`select * from instalment_cheques where request_id = $1 order by due_on, created_at`, [x.request.id])).rows;
    return {
      ...this.brief(x), paid_out: x.paidOut.toString(), late: { kind: x.loan.late_kind, rate: x.loan.late_rate }, penalty_paid: x.state.penalty_paid.toString(), source: x.loan.source, settled_at: x.loan.settled_at,
      rows: x.state.rows.map((r) => ({ ...r, amount: r.amount.toString(), paid: r.paid.toString() })),
      payments: x.payments.map((p: any) => ({ id: p.id, amount: String(p.amount), method: p.method, paid_on: iso(p.paid_on) })).reverse(),
      cheques: cheques.map((c: any) => ({ id: c.id, bank: c.bank, sayad: c.sayad, due_on: iso(c.due_on), amount: String(c.amount), status: c.status, reason: c.reason, outcome_on: c.outcome_on ? iso(c.outcome_on) : null })),
      ...(staff ? { org_name: x.request.legal_name, editable: this.editable(x) } : {}),
    };
  }
  private editable(x: Loaded) { return !x.payments.length && (x.loan.source === "staff" || !x.loan.rows.length); }

  async forCompany(req: AppRequest, requestId: string) { return this.view(this.db, await this.load(this.db, requestId, { orgId: req.org!.id }), false); }
  async forStaff(requestId: string) { return this.view(this.db, await this.load(this.db, requestId), true); }
  async companyList(req: AppRequest) {
    const ids = (await this.db.query(`select request_id from facility_loans where org_id = $1 order by created_at desc`, [req.org!.id])).rows;
    return Promise.all(ids.map(async (x: any) => this.brief(await this.load(this.db, x.request_id, { orgId: req.org!.id }))));
  }
  async staffList(status: "active" | "settled") {
    const ids = (await this.db.query(`select request_id from facility_loans where status = $1 order by created_at desc limit 500`, [status])).rows;
    const out = [];
    for (const x of ids) { const l = await this.load(this.db, x.request_id); out.push({ ...this.brief(l), org_name: l.request.legal_name }); }
    // the most overdue first, then the nearest due date
    return out.sort((a, b) => b.days_late - a.days_late || (a.next?.due ?? "9999").localeCompare(b.next?.due ?? "9999"));
  }

  /** After any payment: ticks the notices and, when nothing is left and no stage is still to come, settles the loan. */
  private async after(q: Queryable, requestId: string, by: string | null) {
    const x = await this.load(q, requestId);
    if (x.state.overdue === 0n) {
      await this.notifications.done(q, x.request.org_id, `repay:${requestId}`);
      await q.query(`update tasks set status = 'done', completed_by = $2, completed_at = now(), updated_at = now() where linked_id = $1 and workflow_key in ('repay.overdue','repay.serious') and status in ('open','in_progress')`, [requestId, by]);
    }
    if (x.loan.status !== "active" || !x.rows.length || x.state.outstanding > 0n || x.request.status !== "completed") return x;
    await q.query(`update facility_loans set status = 'settled', settled_at = now() where request_id = $1`, [requestId]);
    await this.free(q, x.request, "facility settled");
    if (!(await this.framework(q, requestId))) await staffTask(q, { title: `بازگرداندن وثایق ${x.request.request_no ?? ""}`.trim(), linkedType: "service_request", linkedId: requestId, role: "analyst", key: "collateral.return", dueInHours: 120 });
    await this.notifications.notify(q, { to: { orgId: x.request.org_id, orgRoles: ["org_admin", "approver"] }, event: "repayment.settled", params: { no: x.request.request_no ?? "", id: requestId }, dedupeKey: `repay_settled:${requestId}` });
    await this.audit.append(q, { actorType: "system", orgId: x.request.org_id, action: "loan.settled", entityType: "service_request", entityId: requestId });
    return this.load(q, requestId);
  }
  /** What the request held of the credit limit and of the multiple-use contract is free again. */
  private async free(q: Queryable, r: any, reason: string) {
    if (r.usage_id) await q.query(`update limit_usages set active = false, released_at = now(), release_reason = $2 where id = $1 and active`, [r.usage_id, reason]);
    await q.query(`update framework_draws set released_at = now() where request_id = $1 and released_at is null`, [r.id]);
  }

  /** The company pays from its wallet; up to everything owed today. */
  async pay(req: AppRequest, requestId: string, amount: bigint) {
    return this.db.tx(async (q) => {
      const x = await this.load(q, requestId, { orgId: req.org!.id, lock: true });
      if (x.loan.status !== "active" || !x.rows.length) throw err.state("Repaying", x.loan.status);
      if (amount > x.state.outstanding) throw E.over(x.state.outstanding);
      const fund = (await q.query(`select id from orgs where org_kind = 'fund' limit 1`)).rows[0];
      if (!fund) throw E.noFund();
      const from = await this.ledger.account(q, "org_available", req.org!.id);
      if ((await this.ledger.balance(q, from)) < amount) throw E.balance();
      const id = uuidv7();
      const { entryId } = await this.ledger.post(q, {
        entryType: "facility_repayment", refType: "facility_repayment", refId: id, postedBy: req.user!.id, idempotencyKey: `facility_repayment:${id}`,
        description: `بازپرداخت ${x.request.request_no ?? ""}`.trim(), lines: [{ account: from, amount }, { account: await this.ledger.account(q, "org_available", fund.id), amount: -amount }],
      });
      await q.query(`insert into facility_repayments (id, org_id, request_id, amount, method, paid_on, entry_id, recorded_by) values ($1,$2,$3,$4,'wallet',$5,$6,$7)`, [id, req.org!.id, requestId, amount.toString(), tehranToday(), entryId, req.user!.id]);
      await this.audit.append(q, { ...actor(req), orgId: req.org!.id, action: "loan.repaid", entityType: "facility_repayment", entityId: id, after: { amount: amount.toString() } });
      return this.view(q, await this.after(q, requestId, null), false);
    });
  }

  // ------------------------------------------------------------------ the fund
  async addCheques(req: AppRequest, requestId: string, items: { bank: string; sayad: string; due_on: string; amount: string }[]) {
    return this.db.tx(async (q) => {
      const x = await this.load(q, requestId, { lock: true });
      if (x.loan.status !== "active") throw err.state("Recording cheques", x.loan.status);
      for (const c of items) {
        const ok = (await q.query(`insert into instalment_cheques (id, org_id, request_id, bank, sayad, due_on, amount, recorded_by) values ($1,$2,$3,$4,$5,$6,$7,$8) on conflict (sayad) do nothing returning id`,
          [uuidv7(), x.request.org_id, requestId, c.bank, c.sayad, c.due_on, c.amount, req.user!.id])).rows[0];
        if (!ok) throw E.sayad();
      }
      await this.audit.append(q, { ...actor(req), orgId: x.request.org_id, action: "loan.cheques_received", entityType: "service_request", entityId: requestId, after: { count: items.length } });
      return this.view(q, x, true);
    });
  }

  /** Collected at the bank, bounced, or handed back to the company. A bounced cheque may still be collected later. */
  async chequeOutcome(req: AppRequest, chequeId: string, input: { outcome: "collected" | "bounced" | "returned"; on?: string | null; reason?: string | null }) {
    return this.db.tx(async (q) => {
      const c0 = (await q.query(`select request_id from instalment_cheques where id = $1`, [chequeId])).rows[0];
      if (!c0) throw Errors.notFound("Cheque");
      const x = await this.load(q, c0.request_id, { lock: true });
      const c = (await q.query(`select * from instalment_cheques where id = $1 for update`, [chequeId])).rows[0];
      if (!["held", "bounced"].includes(c.status) || (c.status === "bounced" && input.outcome === "bounced")) throw err.state("Recording the cheque's outcome", c.status);
      const on = input.on ?? tehranToday();
      const reason = input.reason?.trim() || null;
      if (input.outcome === "bounced" && !reason) throw E.reason();
      if (input.outcome !== "returned" && (on > tehranToday() || on < iso(c.due_on))) throw E.future();
      if (input.outcome === "collected" && big(c.amount) > x.state.outstanding) throw E.over(x.state.outstanding);
      await q.query(`update instalment_cheques set status = $2, reason = $3, outcome_on = $4, outcome_by = $5 where id = $1`, [chequeId, input.outcome, reason, on, req.user!.id]);
      if (input.outcome === "collected") await q.query(`insert into facility_repayments (id, org_id, request_id, amount, method, paid_on, cheque_id, recorded_by) values ($1,$2,$3,$4,'cheque',$5,$6,$7)`, [uuidv7(), c.org_id, c.request_id, String(c.amount), on, chequeId, req.user!.id]);
      if (input.outcome === "bounced") await this.notifications.notify(q, { to: { orgId: c.org_id, orgRoles: ["org_admin", "approver"] }, event: "repayment.cheque_bounced", params: { no: x.request.request_no ?? "", id: c.request_id, amount: String(c.amount), reason }, action: `repay:${c.request_id}`, dedupeKey: `repay_bounced:${chequeId}` });
      await q.query(`update tasks set status = 'done', completed_by = $2, completed_at = now(), updated_at = now() where linked_id = $1 and workflow_key = 'repay.collect' and status in ('open','in_progress') and not exists (select 1 from instalment_cheques where request_id::text = $1 and status = 'held' and due_on <= $3)`, [c.request_id, req.user!.id, tehranToday()]);
      await this.audit.append(q, { ...actor(req), orgId: c.org_id, action: `loan.cheque_${input.outcome}`, entityType: "instalment_cheque", entityId: chequeId, after: { on, reason } });
      return this.view(q, await this.after(q, c.request_id, req.user!.id), true);
    });
  }

  /** The schedule of a contract that has no instalments of its own; until the first repayment. */
  async setSchedule(req: AppRequest, requestId: string, items: { due: string; amount: string }[]) {
    return this.db.tx(async (q) => {
      const x = await this.load(q, requestId, { lock: true });
      if (!this.editable(x)) throw E.fixed();
      if (items.some((r, i) => i > 0 && r.due <= items[i - 1].due)) throw E.rows();
      await q.query(`update facility_loans set rows = $2, source = 'staff', set_by = $3 where request_id = $1`, [requestId, JSON.stringify(items), req.user!.id]);
      await q.query(`update tasks set status = 'done', completed_by = $2, completed_at = now(), updated_at = now() where linked_id = $1 and workflow_key = 'repay.schedule' and status in ('open','in_progress')`, [requestId, req.user!.id]);
      await this.audit.append(q, { ...actor(req), orgId: x.request.org_id, action: "loan.schedule_set", entityType: "service_request", entityId: requestId, after: { items } });
      return this.view(q, await this.load(q, requestId), true);
    });
  }

  /** A purchased cheque (debt purchase): collected from its issuer, or bounced — the company is told, it guarantees them. */
  async debtOutcome(req: AppRequest, chequeId: string, input: { outcome: "collected" | "bounced"; on?: string | null; reason?: string | null }) {
    return this.db.tx(async (q) => {
      const c = (await q.query(`select * from debt_cheques where id = $1 for update`, [chequeId])).rows[0];
      if (!c) throw Errors.notFound("Cheque");
      const r = await this.contracts.lockRequest(q, c.request_id);
      if (r.status !== "completed") throw err.state("Recording the cheque's outcome", r.status); // bought only once its price is paid
      transition("cheque", CHEQUE, c.status as ChequeStatus, input.outcome);
      const on = input.on ?? tehranToday(), reason = input.reason?.trim() || null;
      if (input.outcome === "bounced" && !reason) throw E.reason();
      if (on > tehranToday() || on < iso(c.due_on)) throw E.future();
      await q.query(`update debt_cheques set status = $2, reason = $3, outcome_on = $4, outcome_by = $5 where id = $1`, [chequeId, input.outcome, reason, on, req.user!.id]);
      const open = (await q.query(`select count(*) filter (where status in ('ok','bounced'))::int as n, count(*) filter (where status = 'ok' and due_on <= $2)::int as due from debt_cheques where request_id = $1`, [r.id, tehranToday()])).rows[0];
      if (input.outcome === "bounced") {
        await this.notifications.notify(q, { to: { orgId: r.org_id, orgRoles: ["org_admin", "approver"] }, event: "debt.cheque_bounced", params: { no: r.request_no ?? "", id: r.id, issuer: c.issuer, amount: String(c.amount), reason }, dedupeKey: `debt_bounced:${chequeId}` });
        await staffTask(q, { title: `پیگیری چک برگشتی ${r.request_no ?? ""}`.trim(), description: `${c.issuer} — ${reason}`, linkedType: "service_request", linkedId: r.id, role: "credit_manager", key: "repay.serious", priority: "p0", dueInHours: 48 });
      }
      if (!open.due) await q.query(`update tasks set status = 'done', completed_by = $2, completed_at = now(), updated_at = now() where linked_id = $1 and workflow_key = 'repay.collect' and status in ('open','in_progress')`, [r.id, req.user!.id]);
      if (!open.n) await this.free(q, r, "purchased cheques collected");
      await this.audit.append(q, { ...actor(req), orgId: r.org_id, action: `debt.cheque_${input.outcome}`, entityType: "debt_cheque", entityId: chequeId, after: { on, reason } });
      return { id: chequeId, status: input.outcome, outcome_on: on };
    });
  }

  private async framework(q: Queryable, requestId: string) {
    return (await q.query(`select 1 from frameworks where request_id = $1 and status = 'active' and valid_to >= $2`, [requestId, tehranToday()])).rows[0];
  }
  async returnCollateral(req: AppRequest, id: string) {
    return this.db.tx(async (q) => {
      const k = (await q.query(`select * from collateral_receipts where id = $1 for update`, [id])).rows[0];
      if (!k) throw Errors.notFound("Collateral");
      if (k.status !== "held") throw err.state("Returning the collateral", k.status);
      // the collateral of a multiple-use contract secures every later service until it ends
      if (k.request_id && (await this.framework(q, k.request_id))) throw E.framework();
      // a facility must be settled, a guarantee returned, a debt purchase collected, a request finished
      const open = k.request_id ? (await q.query(
        `select 1 from service_requests r where r.id = $1 and (r.status not in ('completed','rejected','cancelled')
           or (r.service not in ('guarantee','debt') and exists (select 1 from service_payouts p where p.request_id = r.id and p.status = 'completed') and not exists (select 1 from facility_loans l where l.request_id = r.id and l.status = 'settled'))
           or exists (select 1 from guarantees g where g.request_id = r.id and g.status <> 'returned')
           or (r.service = 'debt' and exists (select 1 from debt_cheques d where d.request_id = r.id and d.status in ('ok','bounced'))))`, [k.request_id])).rows[0]
        : (await q.query(`select 1 from contracts c join series s on s.application_id = c.application_id where c.id = $1 and s.status not in ('closed','cancelled','redeemed','paid_out')`, [k.contract_id])).rows[0];
      if (open) throw E.unpaid();
      await q.query(`update collateral_receipts set status = 'returned', returned_by = $2, returned_at = now() where id = $1`, [id, req.user!.id]);
      if (k.request_id && !(await q.query(`select 1 from collateral_receipts where request_id = $1 and status = 'held'`, [k.request_id])).rows[0])
        await q.query(`update tasks set status = 'done', completed_by = $2, completed_at = now(), updated_at = now() where linked_id = $1 and workflow_key = 'collateral.return' and status in ('open','in_progress')`, [k.request_id, req.user!.id]);
      await this.audit.append(q, { ...actor(req), orgId: k.org_id, action: "collateral.returned", entityType: "collateral_receipt", entityId: id });
      return { id, status: "returned" };
    });
  }

  /** Worker: opens missing loans, reminds and warns companies, and gives staff the overdue and the cheques that fell due. */
  async daily() {
    return withLease(this.db, "repayments.daily", 600, async () => {
      const out = { opened: 0, notices: 0, tasks: 0, settled: 0 };
      const today = tehranToday();
      for (const { id } of (await this.db.query(`select distinct r.id from service_requests r join service_payouts p on p.request_id = r.id and p.status = 'completed' where r.service not in ('debt','guarantee') and not exists (select 1 from facility_loans l where l.request_id = r.id)`)).rows) {
        await this.db.tx(async (q) => this.open(q, await this.contracts.lockRequest(q, id)));
        out.opened++;
      }
      for (const { request_id: id } of (await this.db.query(`select request_id from facility_loans where status = 'active'`)).rows) {
        try {
          await this.db.tx(async (q) => {
            const x = await this.load(q, id, { lock: true });
            const r = x.request, marks = new Set<string>(x.loan.marks);
            for (const row of x.state.rows.filter((y) => y.state !== "paid")) {
              const n = noticeFor(row.due, today);
              if (n) {
                const late = n.startsWith("late"), mark = `${n}:${row.seq}`;
                if (!marks.has(mark)) {
                  marks.add(mark); out.notices++;
                  await this.notifications.notify(q, { to: { orgId: r.org_id, orgRoles: ["org_admin", "approver"] }, event: late ? "repayment.overdue" : "repayment.due", params: { no: r.request_no ?? "", id, seq: row.seq, amount: (row.amount - row.paid).toString(), date: row.due, days: row.days_late }, action: `repay:${id}`, dedupeKey: `repay:${id}:${mark}` });
                }
              }
              if (row.state === "overdue" && !marks.has(`task:${row.seq}`)) { marks.add(`task:${row.seq}`); out.tasks++; await staffTask(q, { title: `پیگیری قسط معوق ${r.request_no ?? ""}`.trim(), linkedType: "service_request", linkedId: id, role: "analyst", key: "repay.overdue", dueInHours: 72 }); }
              if (seriouslyLate(row.due, today) && !marks.has(`serious:${row.seq}`)) { marks.add(`serious:${row.seq}`); out.tasks++; await staffTask(q, { title: `بیش از ۲ ماه تأخیر: اطلاع به ضامنین و تصمیم ${r.request_no ?? ""}`.trim(), linkedType: "service_request", linkedId: id, role: "credit_manager", key: "repay.serious", priority: "p0", dueInHours: 48 }); }
            }
            await q.query(`update facility_loans set marks = $2 where request_id = $1`, [id, [...marks]]);
            if ((await this.after(q, id, null)).loan.status === "settled") out.settled++;
          });
        } catch (e: any) { this.log.warn(`loan ${id}: ${e?.message ?? e}`); }
      }
      // one task per request for the cheques to take to the bank
      for (const table of ["instalment_cheques", "debt_cheques"] as const) {
        const ready = table === "debt_cheques" ? `c.status = 'ok' and r.status = 'completed'` : `c.status = 'held'`;
        await this.db.tx(async (q) => {
          const rows = (await q.query(`update ${table} c set tasked = true from service_requests r where r.id = c.request_id and ${ready} and c.due_on <= $1 and not c.tasked returning c.request_id, r.request_no`, [today])).rows;
          for (const [rid, no] of new Map(rows.map((y: any) => [y.request_id, y.request_no]))) { out.tasks++; await staffTask(q, { title: `وصول چک سررسیدشده ${no ?? ""}`.trim(), linkedType: "service_request", linkedId: rid as string, role: "finance_officer", key: "repay.collect", dueInHours: 24 }); }
        });
      }
      return out;
    });
  }
}
