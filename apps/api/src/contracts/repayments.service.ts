/**
 * Repayment of facilities (doc 10 C15; the rules are in @tp/domain/repayments).
 *
 * A loan opens with the first payment to the company, with the instalments frozen in the signed contract; a contract
 * without instalments (partnership) waits for the credit manager's schedule. The company pays from its wallet with OTP
 * (company org_available → fund org_available), or the fund holds its instalment cheques and records their outcome.
 * A cheque is collected at the fund's own bank, so it is in this register and not in the wallet ledger. Debt purchase
 * is repaid only by its purchased cheques. Money that came another way is recorded with a document and confirmed by
 * another person (C19), and a new facility's payout may settle an old one (C20). Neither moves wallet money. When nothing is left the loan is settled: the credit limit and the
 * multiple-use contract are freed and the collateral goes back.
 */
import { Inject, Injectable, Logger } from "@nestjs/common";
import { CHEQUE, facilityHolds, LOAN_ACTION, OUTSIDE_PAYMENT, type OutsideStatus, type OutsideWay, callable, contractSchedule, daysBetween, scheduleFrom, builtinRules, seriousMonths, type ContractRules, lateRule, loanState, numberWords, noticeFor, owedInstalments, seriouslyLate, transition, type ChequeStatus, type Instalment, type LoanActionKind, type LoanActionStatus, type LoanEvent, type LoanState } from "@tp/domain";
import { DB, type Db, type Queryable } from "../db/db.js";
import { AuditService } from "../audit/audit.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { LedgerService } from "../ledger/ledger.service.js";
import { ApiError, Errors } from "../common/errors.js";
import { actor, type AppRequest } from "../common/context.js";
import { uuidv7 } from "../common/ids.js";
import { staffTask } from "../common/workflow.js";
import { withLease } from "../common/lease.js";
import { CONFIG } from "../common/tokens.js";
import type { AppConfig } from "../config.js";
import { type ObjectStorage, STORAGE } from "../integrations/providers.js";
import { ALLOWED_MIME } from "../documents/documents.service.js";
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
  stages: () => new ApiError(409, "STAGES_OPEN", "End the payment stages first", "پرداخت این تسهیلات هنوز تمام نشده است؛ ابتدا مرحله‌های باقی‌مانده را پایان دهید."),
  notLate: (m: number) => new ApiError(422, "NOT_CALLABLE", "The contract does not allow calling the debt yet", m ? `طبق این قرارداد، بدهی فقط با بیش از ${numberWords(m)} ماه تأخیر در یک قسط حال می‌شود.` : "قسط سررسیدگذشته‌ای نیست.", { months: m }),
  called: () => new ApiError(409, "ALREADY_CALLED", "The debt is already called", "کل این بدهی پیش‌تر حال شده است."),
  payBy: () => new ApiError(422, "DATE_INVALID", "The date must be in the future", "تاریخ باید از فردا به بعد باشد."),
  sum: (left: bigint) => new ApiError(422, "SCHEDULE_SUM", "The new instalments must add up to the unpaid debt", "جمع قسط‌های تازه باید برابر مانده‌ی بدهی (بدون وجه التزام) باشد.", { remaining: left.toString() }),
  consent: () => new ApiError(422, "GUARANTOR_CONSENT", "The guarantors' written consent is needed", "در این نوع قرارداد، برای تغییر قسط‌ها رضایت کتبی ضامنین و وثیقه‌گذاران لازم است."),
  penalty: (max: bigint) => new ApiError(422, "WAIVER_INVALID", "More than the unpaid penalty", "مبلغ بخشش از وجه التزام پرداخت‌نشده بیشتر است.", { max: max.toString() }),
  open: () => new ApiError(409, "ACTION_OPEN", "One is already waiting", "پیشنهاد دیگری از همین نوع در جریان است."),
  addendum: () => new ApiError(409, "ADDENDUM_OPEN", "An addendum with new instalments is open", "الحاقیه‌ای با قسط‌های تازه برای این قرارداد در جریان است؛ ابتدا آن را تمام یا لغو کنید."),
  self: () => new ApiError(403, "SELF_APPROVAL", "The proposer cannot decide", "پیشنهاددهنده نمی‌تواند خودش تصمیم بگیرد."),
  stale: () => new ApiError(409, "ACTION_STALE", "The loan has changed since", "وضعیت بدهی از زمان این پیشنهاد تغییر کرده است؛ آن را لغو و دوباره پیشنهاد کنید."),
  notice: () => new ApiError(422, "DATE_INVALID", "Between the day of the call and today", "تاریخ ابلاغ باید از روز حال‌شدن بدهی تا امروز باشد."),
  note: () => new ApiError(422, "REASON_REQUIRED", "A reason is required", "دلیل رد را بنویسید."),
  paidOn: (from: string) => new ApiError(422, "DATE_INVALID", "Between the start of the loan and today", "تاریخ پرداخت باید از شروع تسهیلات تا امروز باشد.", { from }),
  doc: () => new ApiError(422, "DOCUMENT_INVALID", "Upload the payment's document first", "سند پرداخت را بارگذاری کنید."),
  mime: () => new ApiError(422, "MIME_NOT_ALLOWED", "File type not allowed", "این نوع فایل پذیرفته نمی‌شود."),
  upload: () => new ApiError(422, "UPLOAD_INCOMPLETE", "The file was not uploaded completely", "فایل کامل بارگذاری نشد."),
  planned: () => new ApiError(409, "ALREADY_PLANNED", "Another open request settles this debt", "درخواست باز دیگری برای تسویه‌ی همین بدهی علامت خورده است."),
  reserved: () => new ApiError(409, "PAYOUT_SETTLES_THIS", "A payout under way settles this debt", "یک دستور پرداخت در جریان، بخشی از این بدهی را تسویه می‌کند؛ پس از انجام یا لغو آن ادامه دهید."),
  unpaid: () => new ApiError(409, "LOAN_NOT_SETTLED", "The facility is not settled", "تا بدهی تسویه نشده، وثیقه بازگردانده نمی‌شود."),
};
/** A loan belongs to a service request, or to an application financed by crowdfunding (doc 10 C26). */
const kindOf = (r: any) => (r.service === "crowdfunding" ? "application" : "service_request") as "application" | "service_request";
const pageOf = (r: any) => (r.service === "crowdfunding" ? `/applications/${r.id}` : `/services/requests/${r.id}`);
export type LoanProposal = { reason: string } & (
  | { kind: "call"; ground: "late" | "breach"; pay_by: string }
  | { kind: "reschedule"; items: { due: string; amount: string }[]; guarantor_consent?: boolean }
  | { kind: "waive"; amount: string });
interface Loaded { actions: any[]; /** the rules of the contract's type and version (C22) */ rules: ContractRules; loan: any; request: any; rows: Instalment[]; payments: any[]; paidOut: bigint; /** taken by payouts under way that settle this debt (C20) */ reserved: bigint; replay: (extra: { on: string; amount: bigint }[]) => LoanState; state: LoanState }

@Injectable()
export class RepaymentsService {
  private readonly log = new Logger("repayments");
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly ledger: LedgerService,
    private readonly contracts: ContractsService,
    @Inject(STORAGE) private readonly storage: ObjectStorage,
    @Inject(CONFIG) private readonly cfg: AppConfig,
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
      [r.id, r.org_id, c.id, JSON.stringify(rows.map((x) => ({ due: x.due, amount: x.amount.toString() }))), late.kind, late.rate, (await this.contracts.typeOf(q, c)).rules.late_payment === "pro_rata"]);
    if (!rows.length) await staffTask(q, { title: `ثبت جدول بازپرداخت ${r.request_no ?? ""}`.trim(), linkedType: kindOf(r), linkedId: r.id, role: "credit_manager", key: "repay.schedule", dueInHours: 72 });
  }

  /**
   * The company received the money raised for it: its debt to the fund starts, by its own contract and from the issue date.
   * An instalment a day or two past the investors' maturity (a leap year) is due on that day.
   */
  async openSeries(q: Queryable, s: any) {
    const c = (await q.query(`select c.*, a.application_no from contracts c join applications a on a.id = c.application_id where c.application_id = $1 and c.status = 'final' limit 1`, [s.application_id])).rows[0];
    if (!c || (await q.query(`select 1 from facility_loans where request_id = $1`, [s.application_id])).rows[0]) return;
    const end = iso(s.maturity_date), late = lateRule(c.committee ?? {});
    const rows = scheduleFrom(iso(s.issue_date), c.committee ?? {}, c.plan, big(s.issued_amount)).map((x) => ({ due: x.due > end && daysBetween(end, x.due) <= 3 ? end : x.due, amount: x.amount.toString() }));
    await q.query(`insert into facility_loans (request_id, application_id, org_id, contract_id, rows, source, late_kind, late_rate, pro_rata) values ($1,$1,$2,$3,$4,'series',$5,$6,$7)`,
      [s.application_id, s.applicant_org_id, c.id, JSON.stringify(rows), late.kind, late.rate, (await this.contracts.typeOf(q, c)).rules.late_payment === "pro_rata"]);
    if (rows.length) await this.notifications.notify(q, { to: { orgId: s.applicant_org_id, orgRoles: ["org_admin", "approver"] }, event: "loan.opened", params: { link: `/applications/${s.application_id}`, no: c.application_no, n: rows.length, amount: rows[0].amount, date: rows[0].due }, dedupeKey: `loan_opened:${s.application_id}` });
    else await staffTask(q, { title: `ثبت جدول بازپرداخت ${c.application_no}`, linkedType: "application", linkedId: s.application_id, role: "credit_manager", key: "repay.schedule", dueInHours: 72 });
    await this.holdNow(q, s.application_id);
  }
  /** What the companies financed by crowdfunding still have to pay, not counting what is overdue. */
  async expected(q: Queryable): Promise<Map<string, { due: string; amount: bigint }[]>> {
    const out = new Map<string, { due: string; amount: bigint }[]>();
    for (const { request_id } of (await q.query(`select request_id from facility_loans where application_id is not null and status = 'active'`)).rows)
      out.set(request_id, (await this.load(q, request_id)).state.rows.filter((r) => r.state === "due").map((r) => ({ due: r.due, amount: r.amount - r.paid })));
    return out;
  }

  private async load(q: Queryable, requestId: string, o: { orgId?: string; lock?: boolean } = {}): Promise<Loaded> {
    const loan = (await q.query(`select * from facility_loans where request_id = $1 ${o.orgId ? "and org_id = $2" : ""} ${o.lock ? "for update" : ""}`, o.orgId ? [requestId, o.orgId] : [requestId])).rows[0];
    if (!loan) throw Errors.notFound("Loan");
    const request = loan.application_id
      ? (await q.query(`select a.id, a.applicant_org_id as org_id, a.application_no as request_no, 'crowdfunding' as service, 'completed' as status, a.requested_amount as approved_amount, o.legal_name from applications a join orgs o on o.id = a.applicant_org_id where a.id = $1`, [requestId])).rows[0]
      : (await q.query(`select r.*, o.legal_name from service_requests r join orgs o on o.id = r.org_id where r.id = $1`, [requestId])).rows[0];
    const payments = (await q.query(`select p.*, o.way, o.reference, n.request_no as from_no, n.id as from_id from facility_repayments p left join outside_payments o on o.id = p.outside_id left join service_payouts s on s.id = p.payout_id left join service_requests n on n.id = s.request_id where p.request_id = $1 order by p.paid_on, p.created_at`, [requestId])).rows;
    const paidOut = big((await q.query(loan.application_id
      ? `select coalesce(sum(d.amount), 0)::text as s from disbursements d join series s on s.id = d.series_id where s.application_id = $1 and d.status = 'completed'`
      : `select coalesce(sum(amount), 0)::text as s from service_payouts where request_id = $1 and status = 'completed'`, [requestId])).rows[0].s);
    const all: Instalment[] = loan.rows.map((x: any) => ({ due: x.due, amount: big(x.amount) }));
    const rows = loan.source !== "contract" ? all : owedInstalments(all, paidOut, big(request.approved_amount));
    const actions = (await q.query(`select a.*, u.full_name as proposer, d.full_name as decider from loan_actions a left join users u on u.id = a.proposed_by left join users d on d.id = a.decided_by where a.request_id = $1 order by a.created_at`, [requestId])).rows;
    const events = actions.filter((a: any) => a.status === "done").map((a: any): LoanEvent => {
      const e = { on: iso(a.effective_on), at: new Date(a.effective_at).toISOString() }, y = a.payload;
      return a.kind === "call" ? { ...e, type: "call", pay_by: y.pay_by } : a.kind === "waive" ? { ...e, type: "waive", amount: big(y.amount) } : { ...e, type: "reschedule", items: y.items.map((r: any) => ({ due: r.due, amount: big(r.amount) })) };
    });
    const contract = (await q.query(`select template, template_version from contracts where id = $1`, [loan.contract_id])).rows[0];
    const rules = contract ? (await this.contracts.typeOf(q, contract)).rules : builtinRules("");
    const replay = (extra: { on: string; amount: bigint }[]) => loanState({ rows, events, payments: [...payments.map((p: any) => ({ on: iso(p.paid_on), at: new Date(p.created_at).toISOString(), amount: big(p.amount) })), ...extra.map((p) => ({ ...p, at: "~" }))], late: { kind: loan.late_kind, rate: loan.late_rate }, proRata: loan.pro_rata, today: tehranToday() });
    const reserved = big((await q.query(`select coalesce(sum(settle_amount), 0)::text as s from service_payouts where settle_request_id = $1 and status in ('prepared','approved','sent')`, [requestId])).rows[0].s);
    return { loan, request, rows, payments, paidOut, reserved, replay, state: replay([]), actions, rules };
  }
  /** A new payment must find something to pay, on its own date and beside what payouts under way will settle. */
  private fits(x: Loaded, amount: bigint, on = tehranToday()) {
    const over = x.replay([{ on, amount }, ...(x.reserved > 0n ? [{ on: tehranToday(), amount: x.reserved }] : [])]).unapplied - x.state.unapplied;
    if (over > 0n) throw E.over(over < amount ? amount - over : 0n);
  }
  /** The call in force: the last one, unless new dates were agreed after it. */
  private called(x: Loaded) {
    const done = x.actions.filter((a: any) => a.status === "done" && a.kind !== "waive").sort((a: any, b: any) => +new Date(a.effective_at) - +new Date(b.effective_at)).pop();
    return done?.kind === "call" ? { on: iso(done.effective_on), pay_by: done.payload.pay_by as string, reason: done.reason as string } : null;
  }
  private brief(x: Loaded) {
    const { loan, request: r, state: s, rows } = x;
    return {
      called: this.called(x), offer: x.actions.some((a: any) => a.status === "offered"),
      request_id: r.id, request_no: r.request_no, service: r.service, status: loan.status, has_schedule: rows.length > 0, total: s.total.toString(), repaid: s.repaid.toString(), remaining: s.remaining.toString(),
      overdue: s.overdue.toString(), penalty: s.penalty.toString(), outstanding: s.outstanding.toString(), days_late: Math.max(0, ...s.rows.map((x) => x.days_late)),
      next: s.next ? { seq: s.next.seq, due: s.next.due, amount: (s.next.amount - s.next.paid).toString() } : null,
    };
  }
  private async view(q: Queryable, x: Loaded, staff: boolean) {
    const cheques = (await q.query(`select * from instalment_cheques where request_id = $1 order by due_on, created_at`, [x.request.id])).rows;
    return {
      ...this.brief(x), paid_out: x.paidOut.toString(), late: { kind: x.loan.late_kind, rate: x.loan.late_rate }, penalty_paid: x.state.penalty_paid.toString(), penalty_waived: x.state.penalty_waived.toString(), source: x.loan.source, settled_at: x.loan.settled_at,
      rows: x.state.rows.map((r) => ({ ...r, amount: r.amount.toString(), paid: r.paid.toString() })),
      payments: x.payments.map((p: any) => ({ id: p.id, amount: String(p.amount), method: p.method, paid_on: iso(p.paid_on), way: p.way, reference: p.reference, from_no: p.from_no, from_id: p.from_id })).reverse(),
      reserved: x.reserved.toString(),
      cheques: cheques.map((c: any) => ({ id: c.id, bank: c.bank, sayad: c.sayad, due_on: iso(c.due_on), amount: String(c.amount), status: c.status, reason: c.reason, outcome_on: c.outcome_on ? iso(c.outcome_on) : null })),
      // the company sees what is in force and what is offered to it; proposals, refusals and waiver reasons are the fund's
      actions: x.actions.filter((a: any) => staff || a.status === "offered" || a.status === "done").map((a: any) => ({
        id: a.id, kind: a.kind, status: a.status, payload: a.kind === "reschedule" && !staff ? { items: a.payload.items } : a.kind === "call" && !staff ? { pay_by: a.payload.pay_by } : a.payload, effective_on: a.effective_on ? iso(a.effective_on) : null,
        reason: staff || a.kind !== "waive" ? a.reason : null, ...(staff ? { proposer: a.proposer, proposed_by: a.proposed_by, proposed_at: a.proposed_at, decider: a.decider, decision_note: a.decision_note, notice_on: a.notice_on ? iso(a.notice_on) : null } : {}),
      })).reverse(),
      ...(staff ? { outside: (await q.query(`select a.*, u.full_name as recorder, d.full_name as decider, f.filename from outside_payments a join users u on u.id = a.recorded_by left join users d on d.id = a.decided_by join documents f on f.id = a.document_id where a.request_id = $1 order by a.recorded_at desc`, [x.request.id])).rows.map((a: any) => ({
        id: a.id, amount: String(a.amount), paid_on: iso(a.paid_on), way: a.way, reference: a.reference, reason: a.reason, filename: a.filename, status: a.status, recorder: a.recorder, recorded_by: a.recorded_by, decider: a.decider, note: a.note })), org_name: x.request.legal_name, editable: this.editable(x), call_after_months: x.rules.call_after_months, callable: this.lateEnough(x), pre_consent: x.rules.guarantors_consented, stages_open: x.request.status !== "completed" } : {}),
    };
  }
  private lateEnough(x: Loaded) { return x.state.rows.some((r) => r.state === "overdue" && callable(x.rules, r.due, tehranToday())); }
  private editable(x: Loaded) { return !x.payments.length && !x.actions.some((a: any) => ["proposed", "offered", "done"].includes(a.status)) && (x.loan.source === "staff" || !x.loan.rows.length); }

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
    if (x.loan.status === "active") await this.hold(q, x);
    if (x.loan.status !== "active" || !x.rows.length || x.state.outstanding > 0n || x.request.status !== "completed") return x;
    await q.query(`update facility_loans set status = 'settled', settled_at = now() where request_id = $1`, [requestId]);
    await q.query(`update loan_actions set status = 'cancelled' where request_id = $1 and status in ('proposed','offered')`, [requestId]);
    await this.closeTasks(q, requestId, ["loan.decide", "loan.waive", "loan.notice"], by);
    await this.notifications.done(q, x.request.org_id, `loan_offer:${requestId}`);
    await this.free(q, x.request, "facility settled");
    if (!(await this.framework(q, requestId))) await staffTask(q, { title: `بازگرداندن وثایق ${x.request.request_no ?? ""}`.trim(), linkedType: kindOf(x.request), linkedId: requestId, role: "analyst", key: "collateral.return", dueInHours: 120 });
    await this.notifications.notify(q, { to: { orgId: x.request.org_id, orgRoles: ["org_admin", "approver"] }, event: "repayment.settled", params: { link: pageOf(x.request), no: x.request.request_no ?? "", id: requestId }, dedupeKey: `repay_settled:${requestId}` });
    await this.audit.append(q, { actorType: "system", orgId: x.request.org_id, action: "loan.settled", entityType: "service_request", entityId: requestId });
    return this.load(q, requestId);
  }
  // ------------------------------------------------------------------ the credit limit follows the debt (doc 10 C30–C31)
  private async usage(q: Queryable, x: Loaded) {
    return (await q.query(`select id, org_id, amount_rials, repaid_rials from limit_usages where source_id = $1 and active and source_type in ('service_request','application') limit 1`, [x.request.id])).rows[0];
  }
  private async hold(q: Queryable, x: Loaded) {
    const u = await this.usage(q, x);
    if (u) await q.query(`update limit_usages set repaid_rials = $2 where id = $1 and repaid_rials <> $2`, [u.id, (big(u.amount_rials) - this.holds(x, big(u.amount_rials))).toString()]);
  }
  private holds(x: Loaded, approved: bigint, remaining = x.state.remaining) {
    return x.rows.length ? facilityHolds({ approved, paidOut: x.paidOut, remaining, more: !x.loan.application_id }) : approved;
  }
  /** After a payout: more was lent, or the raised amount is less than the approved one. */
  async holdNow(q: Queryable, requestId: string) {
    if ((await q.query(`select 1 from facility_loans where request_id = $1 and status = 'active'`, [requestId])).rows[0]) await this.hold(q, await this.load(q, requestId));
  }
  /** Settling `amount` of an older debt from the new facility `r`: what may be settled, and what that frees of the limit. */
  async planSettle(q: Queryable, r: any, oldId: string, amount: bigint) {
    if (oldId === r.id) throw Errors.notFound("Loan");
    const x = await this.load(q, oldId, { orgId: r.org_id }), max = x.state.outstanding - x.reserved;
    if (x.loan.status !== "active" || !x.rows.length) throw err.state("Settling the debt", x.loan.status);
    if ((await q.query(`select 1 from service_requests where settles_id = $1 and id <> $2 and status not in ('completed','rejected','cancelled')`, [oldId, r.id])).rows[0]) throw E.planned();
    const settle = amount < max ? amount : max, u = await this.usage(q, x);
    if (settle <= 0n) return { amount: 0n, frees: 0n, request_no: x.request.request_no as string | null };
    if (!u || u.org_id !== r.org_id) return { amount: settle, frees: 0n, request_no: x.request.request_no as string | null };
    const today = tehranToday(), before = x.replay(x.reserved > 0n ? [{ on: today, amount: x.reserved }] : []), after = x.replay([{ on: today, amount: x.reserved + settle }]);
    return { amount: settle, frees: this.holds(x, big(u.amount_rials), before.remaining) - this.holds(x, big(u.amount_rials), after.remaining), request_no: x.request.request_no as string | null };
  }
  /** What the payouts of a request marked so must still settle; null when nothing (more) was planned. */
  async planLeft(q: Queryable, r: any): Promise<{ request_id: string; request_no: string | null; amount: bigint } | null> {
    if (!r.settles_id) return null;
    const x = await this.load(q, r.settles_id);
    const done = big((await q.query(`select coalesce(sum(settle_amount), 0)::text as s from service_payouts where request_id = $1 and settle_request_id = $2 and status in ('completed','sent','approved','prepared')`, [r.id, r.settles_id])).rows[0].s);
    const left = big(r.settles_amount) - done, max = x.loan.status === "active" ? x.state.outstanding - x.reserved : 0n;
    const amount = left < max ? left : max;
    return amount > 0n ? { request_id: r.settles_id, request_no: x.request.request_no, amount } : null;
  }

  /** What the request held of the credit limit and of the multiple-use contract is free again. */
  private async free(q: Queryable, r: any, reason: string) {
    if (r.usage_id) await q.query(`update limit_usages set active = false, released_at = now(), release_reason = $2 where id = $1 and active`, [r.usage_id, reason]);
    if (r.service === "crowdfunding") await q.query(`update limit_usages set active = false, released_at = now(), release_reason = $2 where source_type = 'application' and source_id = $1 and active`, [r.id, reason]);
    await q.query(`update framework_draws set released_at = now() where request_id = $1 and released_at is null`, [r.id]);
  }

  /** The company pays from its wallet; up to everything owed today. */
  async pay(req: AppRequest, requestId: string, amount: bigint) {
    return this.db.tx(async (q) => {
      const x = await this.load(q, requestId, { orgId: req.org!.id, lock: true });
      if (x.loan.status !== "active" || !x.rows.length) throw err.state("Repaying", x.loan.status);
      this.fits(x, amount);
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
      if (input.outcome === "collected") this.fits(x, big(c.amount), on);
      await q.query(`update instalment_cheques set status = $2, reason = $3, outcome_on = $4, outcome_by = $5 where id = $1`, [chequeId, input.outcome, reason, on, req.user!.id]);
      if (input.outcome === "collected") await q.query(`insert into facility_repayments (id, org_id, request_id, amount, method, paid_on, cheque_id, recorded_by) values ($1,$2,$3,$4,'cheque',$5,$6,$7)`, [uuidv7(), c.org_id, c.request_id, String(c.amount), on, chequeId, req.user!.id]);
      if (input.outcome === "bounced") await this.notifications.notify(q, { to: { orgId: c.org_id, orgRoles: ["org_admin", "approver"] }, event: "repayment.cheque_bounced", params: { link: pageOf(x.request), no: x.request.request_no ?? "", id: c.request_id, amount: String(c.amount), reason }, action: `repay:${c.request_id}`, dedupeKey: `repay_bounced:${chequeId}` });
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

  // ------------------------------------------------------------------ paid another way (doc 10 C19)
  async uploadUrl(req: AppRequest, requestId: string, input: { filename: string; mime: string; size: number }) {
    const x = await this.load(this.db, requestId);
    if (!(ALLOWED_MIME as readonly string[]).includes(input.mime)) throw E.mime();
    const id = uuidv7(), key = `orgs/${x.request.org_id}/${id}`;
    await this.db.query(`insert into documents (id, owner_type, owner_id, org_id, category, access_level, filename, mime, size_bytes, storage_key, uploaded_by) values ($1,'platform',$2,$3,'outside_payment','internal',$4,$5,$6,$7,$8)`,
      [id, requestId, x.request.org_id, input.filename, input.mime, input.size, key, req.user!.id]);
    return { document_id: id, upload_url: await this.storage.presignPut(key, input.mime, input.size, this.cfg.documentUrlTtlSec), method: "PUT", headers: { "content-type": input.mime } };
  }
  async uploadComplete(requestId: string, documentId: string, sha256: string) {
    const d = (await this.db.query(`select * from documents where id = $1 and category = 'outside_payment' and owner_id = $2`, [documentId, requestId])).rows[0];
    if (!d) throw Errors.notFound("Document");
    const head = await this.storage.head(d.storage_key);
    if (!head || head.size !== Number(d.size_bytes)) throw E.upload();
    await this.db.query(`update documents set status = 'uploaded', sha256 = $2, uploaded_at = now() where id = $1`, [documentId, sha256]);
    return { document_id: documentId, filename: d.filename };
  }
  async outsideFile(req: AppRequest, id: string) {
    const d = (await this.db.query(`select d.* from outside_payments a join documents d on d.id = a.document_id where a.id = $1`, [id])).rows[0];
    if (!d) throw Errors.notFound("File");
    await this.db.query(`insert into document_access_log (id, document_id, user_id, org_id, action, ip) values ($1,$2,$3,null,'view',$4)`, [uuidv7(), d.id, req.user!.id, req.ip ?? null]);
    return { url: await this.storage.presignGet(d.storage_key, d.filename, this.cfg.documentUrlTtlSec, { disposition: "inline", mime: d.mime }), filename: d.filename };
  }
  /** Finance records what was paid outside the wallet, on the day it was paid; the debt changes only when it is confirmed. */
  async recordOutside(req: AppRequest, requestId: string, input: { amount: string; paid_on: string; way: OutsideWay; reference?: string | null; reason: string; document_id: string }) {
    return this.db.tx(async (q) => {
      const x = await this.load(q, requestId, { lock: true });
      this.outsideOk(x, input);
      const from = await this.since(q, x);
      if (input.paid_on < from || input.paid_on > tehranToday()) throw E.paidOn(from);
      if (!(await q.query(`select 1 from documents where id = $1 and category = 'outside_payment' and owner_id = $2 and status = 'uploaded'`, [input.document_id, requestId])).rows[0]) throw E.doc();
      const id = uuidv7();
      await q.query(`insert into outside_payments (id, org_id, request_id, amount, paid_on, way, reference, reason, document_id, recorded_by) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [id, x.request.org_id, requestId, input.amount, input.paid_on, input.way, input.reference?.trim() || null, input.reason, input.document_id, req.user!.id]);
      await staffTask(q, { title: `تأیید پرداخت خارج از کیف پول ${x.request.request_no ?? ""}`.trim(), linkedType: kindOf(x.request), linkedId: requestId, role: "finance_manager", key: "repay.outside", dueInHours: 24 });
      await this.audit.append(q, { ...actor(req), orgId: x.request.org_id, action: "loan.outside_recorded", entityType: "outside_payment", entityId: id, after: { amount: input.amount, paid_on: input.paid_on, way: input.way } });
      return this.view(q, x, true);
    });
  }
  private outsideOk(x: Loaded, p: { amount: unknown; paid_on: string }) {
    if (x.loan.status !== "active" || !x.rows.length) throw err.state("Recording a payment", x.loan.status);
    this.fits(x, big(p.amount), p.paid_on);
  }
  /** The first money paid to the company, or the first instalment when that is earlier. */
  private async since(q: Queryable, x: Loaded) {
    const p = (await q.query(`select to_char(min(updated_at at time zone 'Asia/Tehran'), 'YYYY-MM-DD') as d from service_payouts where request_id = $1 and status = 'completed'`, [x.request.id])).rows[0]?.d as string | null;
    return p && p < x.rows[0].due ? p : x.rows[0].due;
  }
  private async lockOutside(q: Queryable, id: string) {
    const a0 = (await q.query(`select request_id from outside_payments where id = $1`, [id])).rows[0];
    if (!a0) throw Errors.notFound("Payment");
    const x = await this.load(q, a0.request_id, { lock: true });
    return { x, a: (await q.query(`select * from outside_payments where id = $1 for update`, [id])).rows[0] };
  }
  private async moveOutside(q: Queryable, req: AppRequest, a: any, to: OutsideStatus, note: string | null) {
    transition("outside_payment", OUTSIDE_PAYMENT, a.status as OutsideStatus, to);
    await q.query(`update outside_payments set status = $2, note = $3 ${to === "cancelled" ? "" : ", decided_by = $4, decided_at = now()"} where id = $1`, [a.id, to, note, ...(to === "cancelled" ? [] : [req.user!.id])]);
    if (!(await q.query(`select 1 from outside_payments where request_id = $1 and status = 'recorded'`, [a.request_id])).rows[0]) await this.closeTasks(q, a.request_id, ["repay.outside"], req.user!.id);
  }
  /** Another person confirms with OTP, or rejects with a reason. The payment counts from the day it was made. */
  async decideOutside(req: AppRequest, id: string, input: { decision: "approve" | "reject"; note?: string | null }) {
    return this.db.tx(async (q) => {
      const { x, a } = await this.lockOutside(q, id);
      if (a.status !== "recorded") throw err.state("Deciding", a.status);
      if (a.recorded_by === req.user!.id) throw E.self();
      const note = input.note?.trim() || null, r = x.request;
      if (input.decision === "reject") {
        if (!note) throw E.note();
        await this.moveOutside(q, req, a, "rejected", note);
      } else {
        this.outsideOk(x, { amount: a.amount, paid_on: iso(a.paid_on) });
        await this.moveOutside(q, req, a, "confirmed", note);
        await q.query(`insert into facility_repayments (id, org_id, request_id, amount, method, paid_on, outside_id, recorded_by) values ($1,$2,$3,$4,'outside',$5,$6,$7)`, [uuidv7(), r.org_id, r.id, String(a.amount), iso(a.paid_on), id, a.recorded_by]);
        await this.notifications.notify(q, { to: { orgId: r.org_id, orgRoles: ["org_admin", "approver"] }, event: "repayment.recorded", params: { link: pageOf(r), no: r.request_no ?? "", id: r.id, amount: String(a.amount), date: iso(a.paid_on), way: a.way }, dedupeKey: `repay_outside:${id}` });
      }
      await this.audit.append(q, { ...actor(req), orgId: r.org_id, action: `loan.outside_${input.decision === "approve" ? "confirmed" : "rejected"}`, entityType: "outside_payment", entityId: id, after: { note } });
      return this.view(q, input.decision === "approve" ? await this.after(q, r.id, req.user!.id) : x, true);
    });
  }
  async cancelOutside(req: AppRequest, id: string) {
    return this.db.tx(async (q) => {
      const { x, a } = await this.lockOutside(q, id);
      await this.moveOutside(q, req, a, "cancelled", null);
      await this.audit.append(q, { ...actor(req), orgId: x.request.org_id, action: "loan.outside_cancelled", entityType: "outside_payment", entityId: id });
      return this.view(q, x, true);
    });
  }

  // ------------------------------------------------------------------ settled from a new facility (doc 10 C20)
  /** The company's other open debts, with what a new facility's payout may still settle of each. */
  async settleable(q: Queryable, orgId: string, exceptId: string) {
    const out = [];
    for (const { request_id } of (await q.query(`select request_id from facility_loans where org_id = $1 and request_id <> $2 and status = 'active' order by created_at`, [orgId, exceptId])).rows) {
      const x = await this.load(q, request_id), max = x.state.outstanding - x.reserved;
      if (x.rows.length && max > 0n) out.push({ request_id, request_no: x.request.request_no, max: max.toString(), overdue: x.state.overdue.toString(), penalty: x.state.penalty.toString() });
    }
    return out;
  }
  /** Checks a settlement when it is prepared (`amount` is new) and when it is approved (it is already reserved). */
  async checkSettle(q: Queryable, orgId: string, requestId: string, amount: bigint) {
    const x = await this.load(q, requestId, { orgId, lock: true });
    if (x.loan.status !== "active" || !x.rows.length) throw err.state("Settling the debt", x.loan.status);
    this.fits(x, amount);
    return x.request;
  }
  /** The payout is done: its share is the old debt's repayment today. */
  async settleFrom(q: Queryable, p: any, fromNo: string | null) {
    const x = await this.load(q, p.settle_request_id, { lock: true }), r = x.request, held = async () => { const u = await this.usage(q, x); return u ? big(u.amount_rials) - big(u.repaid_rials) : 0n; }, before = await held();
    await q.query(`insert into facility_repayments (id, org_id, request_id, amount, method, paid_on, payout_id, recorded_by) values ($1,$2,$3,$4,'facility',$5,$6,$7)`, [uuidv7(), r.org_id, r.id, String(p.settle_amount), tehranToday(), p.id, p.prepared_by]);
    await this.notifications.notify(q, { to: { orgId: r.org_id, orgRoles: ["org_admin", "approver"] }, event: "repayment.refinanced", params: { link: pageOf(r), no: r.request_no ?? "", id: r.id, amount: String(p.settle_amount), from: fromNo ?? "" }, dedupeKey: `repay_refinanced:${p.id}` });
    await this.audit.append(q, { actorType: "system", orgId: r.org_id, action: "loan.refinanced", entityType: "service_request", entityId: r.id, after: { amount: String(p.settle_amount), from: p.request_id } });
    await this.after(q, r.id, p.approved_by);
    // the older facility gave this much back: the new one now counts for itself (C31)
    await q.query(`update service_requests set settles_frees = greatest(settles_frees - $3, 0) where id = $1 and settles_id = $2`, [p.request_id, r.id, (before - (await held())).toString()]);
  }

  // ------------------------------------------------------------------ problem loans (doc 10 C17)
  private async closeTasks(q: Queryable, requestId: string, keys: string[], by: string | null) {
    await q.query(`update tasks set status = 'done', completed_by = $2, completed_at = now(), updated_at = now() where linked_id = $1 and workflow_key = any($3) and status in ('open','in_progress')`, [requestId, by, keys]);
  }
  /** The proposal must fit the loan as it stands now — checked when proposed, when approved and when accepted. */
  private check(x: Loaded, kind: LoanActionKind, y: any) {
    if (x.loan.status !== "active" || !x.rows.length) throw err.state("Changing the loan", x.loan.status);
    const today = tehranToday();
    if (kind === "waive") { if (big(y.amount) <= 0n || big(y.amount) > x.state.penalty) throw E.penalty(x.state.penalty); if (x.state.outstanding - big(y.amount) < x.reserved) throw E.reserved(); return; }
    if (x.request.status !== "completed") throw E.stages(); // money still to be paid out would change the debt
    if (kind === "call") {
      if (this.called(x)) throw E.called();
      if (y.ground === "late" && !this.lateEnough(x)) throw E.notLate(x.rules.call_after_months);
      if (x.state.remaining === 0n) throw err.state("Calling the debt", "nothing unpaid");
      if (y.pay_by <= today) throw E.payBy();
      return;
    }
    const items: { due: string; amount: string }[] = y.items;
    if (items.some((r, i) => i > 0 && r.due <= items[i - 1].due)) throw E.rows();
    if (items[0].due <= today) throw E.payBy();
    if (items.reduce((a, r) => a + big(r.amount), 0n) !== x.state.remaining) throw E.sum(x.state.remaining);
  }
  /** The same check for a proposal made earlier: anything that no longer fits means it must be proposed again. */
  private recheck(x: Loaded, a: any) {
    try { this.check(x, a.kind, a.payload); } catch (e) { if (e instanceof ApiError && e.status === 422) throw E.stale(); throw e; }
  }
  private async moveAction(q: Queryable, a: any, to: LoanActionStatus) {
    transition("loan_action", LOAN_ACTION, a.status as LoanActionStatus, to);
    await q.query(`update loan_actions set status = $2, effective_on = $3, effective_at = case when $2 = 'done' then clock_timestamp() end where id = $1`, [a.id, to, to === "done" ? tehranToday() : null]);
  }

  async propose(req: AppRequest, requestId: string, input: LoanProposal) {
    return this.db.tx(async (q) => {
      const x = await this.load(q, requestId, { lock: true });
      const { kind, reason, ...payload } = input as any;
      if (x.actions.some((a: any) => a.kind === kind && ["proposed", "offered"].includes(a.status))) throw E.open();
      if (kind !== "waive" && (await q.query(`select 1 from contract_addenda where contract_id = $1 and items is not null and status in ('draft','review','published','signed','slot_pick','in_person')`, [x.loan.contract_id])).rows[0]) throw E.addendum();
      this.check(x, kind, payload);
      if (kind === "reschedule" && !x.rules.guarantors_consented && !payload.guarantor_consent) throw E.consent();
      const id = uuidv7();
      await q.query(`insert into loan_actions (id, org_id, request_id, kind, payload, reason, proposed_by) values ($1,$2,$3,$4,$5,$6,$7)`, [id, x.request.org_id, requestId, kind, JSON.stringify(payload), reason, req.user!.id]);
      const no = x.request.request_no ?? "";
      const title = kind === "call" ? `تصمیم: حال‌کردن کل بدهی ${no}` : kind === "waive" ? `تصمیم: بخشش وجه التزام ${no}` : `تصمیم: زمان‌بندی تازه‌ی اقساط ${no}`;
      await staffTask(q, { title: title.trim(), description: reason, linkedType: kindOf(x.request), linkedId: requestId, role: kind === "waive" ? "fund_manager" : "credit_manager", key: kind === "waive" ? "loan.waive" : "loan.decide", dueInHours: 48 });
      await this.audit.append(q, { ...actor(req), orgId: x.request.org_id, action: `loan.${kind}_proposed`, entityType: "loan_action", entityId: id, after: { ...payload, reason } });
      return this.view(q, await this.load(q, requestId), true);
    });
  }
  private async lockAction(q: Queryable, id: string, o: { orgId?: string; requestId?: string } = {}) {
    const a0 = (await q.query(`select request_id from loan_actions where id = $1`, [id])).rows[0];
    if (!a0 || (o.requestId && a0.request_id !== o.requestId)) throw Errors.notFound("Loan action");
    const x = await this.load(q, a0.request_id, { orgId: o.orgId, lock: true });
    return { x, a: (await q.query(`select * from loan_actions where id = $1 for update`, [id])).rows[0] };
  }
  private async stillOpen(q: Queryable, requestId: string, key: "loan.decide" | "loan.waive", by: string) {
    const kinds = key === "loan.waive" ? ["waive"] : ["call", "reschedule"];
    if (!(await q.query(`select 1 from loan_actions where request_id = $1 and status = 'proposed' and kind = any($2)`, [requestId, kinds])).rows[0]) await this.closeTasks(q, requestId, [key], by);
  }

  /** Another person approves with OTP, or rejects with a reason. A waiver has its own, narrower permission. */
  async decide(req: AppRequest, id: string, kinds: LoanActionKind[], input: { decision: "approve" | "reject"; note?: string | null }) {
    return this.db.tx(async (q) => {
      const { x, a } = await this.lockAction(q, id);
      if (!kinds.includes(a.kind)) throw Errors.notFound("Loan action");
      if (a.status !== "proposed") throw err.state("Deciding", a.status);
      if (a.proposed_by === req.user!.id) throw E.self();
      const note = input.note?.trim() || null, r = x.request, no = r.request_no ?? "";
      if (input.decision === "reject") {
        if (!note) throw E.note();
        await this.moveAction(q, a, "rejected");
      } else {
        this.recheck(x, a);
        await this.moveAction(q, a, a.kind === "reschedule" ? "offered" : "done");
      }
      await q.query(`update loan_actions set decided_by = $2, decided_at = now(), decision_note = $3 where id = $1`, [id, req.user!.id, note]);
      await this.stillOpen(q, r.id, a.kind === "waive" ? "loan.waive" : "loan.decide", req.user!.id);
      if (input.decision === "approve") {
        const to = { orgId: r.org_id, orgRoles: ["org_admin", "approver"] as any };
        if (a.kind === "call") {
          const left = x.state.outstanding.toString();
          await this.notifications.notify(q, { to, event: "loan.called", params: { link: pageOf(r), no, id: r.id, amount: left, date: a.payload.pay_by, reason: a.reason }, action: `repay:${r.id}`, dedupeKey: `loan_called:${id}` });
          await staffTask(q, { title: `ابلاغ کتبی حال‌شدن بدهی به شرکت و ضامنین ${no}`.trim(), linkedType: kindOf(r), linkedId: r.id, role: "analyst", key: "loan.notice", priority: "p0", dueInHours: 24 });
        } else if (a.kind === "waive") await this.notifications.notify(q, { to, event: "loan.waived", params: { link: pageOf(r), no, id: r.id, amount: String(a.payload.amount) }, dedupeKey: `loan_waived:${id}` });
        else await this.notifications.notify(q, { to, event: "loan.offer", params: { link: pageOf(r), no, id: r.id, n: a.payload.items.length }, action: `loan_offer:${r.id}`, dedupeKey: `loan_offer:${id}` });
      }
      await this.audit.append(q, { ...actor(req), orgId: r.org_id, action: `loan.${a.kind}_${input.decision === "approve" ? "approved" : "rejected"}`, entityType: "loan_action", entityId: id, after: { note } });
      return this.view(q, await this.after(q, r.id, req.user!.id), true); // forgiving the last of the penalty can settle the loan
    });
  }
  /** Taken back by the fund, before the decision or before the company answered. */
  async cancelAction(req: AppRequest, id: string) {
    return this.db.tx(async (q) => {
      const { x, a } = await this.lockAction(q, id);
      await this.moveAction(q, a, "cancelled");
      await this.stillOpen(q, x.request.id, a.kind === "waive" ? "loan.waive" : "loan.decide", req.user!.id);
      if (a.status === "offered") await this.notifications.done(q, x.request.org_id, `loan_offer:${x.request.id}`);
      await this.audit.append(q, { ...actor(req), orgId: x.request.org_id, action: `loan.${a.kind}_cancelled`, entityType: "loan_action", entityId: id });
      return this.view(q, await this.load(q, x.request.id), true);
    });
  }
  /** The written notice of a called debt, which the contracts require: its date closes the task and stays as a record. */
  async notice(req: AppRequest, id: string, on: string) {
    return this.db.tx(async (q) => {
      const { x, a } = await this.lockAction(q, id);
      if (a.kind !== "call" || a.status !== "done" || a.notice_on) throw err.state("Recording the notice", a.notice_on ? "recorded" : a.status);
      if (on > tehranToday() || on < iso(a.effective_on)) throw E.notice();
      await q.query(`update loan_actions set notice_on = $2, notice_by = $3 where id = $1`, [id, on, req.user!.id]);
      await this.closeTasks(q, x.request.id, ["loan.notice"], req.user!.id);
      await this.audit.append(q, { ...actor(req), orgId: x.request.org_id, action: "loan.call_notice_sent", entityType: "loan_action", entityId: id, after: { on } });
      return this.view(q, await this.load(q, x.request.id), true);
    });
  }
  /** The company's answer to new instalment dates; accepted with OTP, they replace the unpaid instalments today. */
  async answer(req: AppRequest, requestId: string, id: string, accept: boolean) {
    return this.db.tx(async (q) => {
      const { x, a } = await this.lockAction(q, id, { orgId: req.org!.id, requestId });
      if (a.status === "proposed" || a.status === "rejected") throw Errors.notFound("Loan action"); // the company was never told
      if (a.status !== "offered") throw err.state("Answering the offer", a.status);
      if (accept) this.recheck(x, a);
      await this.moveAction(q, a, accept ? "done" : "declined");
      await q.query(`update loan_actions set answered_by = $2, answered_at = now() where id = $1`, [id, req.user!.id]);
      await this.notifications.done(q, req.org!.id, `loan_offer:${requestId}`);
      const no = x.request.request_no ?? "";
      const cheques = (await q.query(`select 1 from instalment_cheques where request_id = $1 and status = 'held' limit 1`, [requestId])).rows[0];
      if (!accept || cheques) await staffTask(q, { title: (accept ? `قسط‌های تازه پذیرفته شد؛ چک‌ها را عوض کنید ${no}` : `شرکت زمان‌بندی تازه را نپذیرفت ${no}`).trim(), linkedType: kindOf(x.request), linkedId: requestId, role: "analyst", key: "repay.overdue", dueInHours: 72 });
      await this.audit.append(q, { ...actor(req), orgId: req.org!.id, action: `loan.reschedule_${accept ? "accepted" : "declined"}`, entityType: "loan_action", entityId: id });
      const y = await this.load(q, requestId);
      if (accept) await this.notifications.done(q, req.org!.id, `repay:${requestId}`);
      return this.view(q, y, false);
    });
  }

  // ------------------------------------------------------------------ new instalments by an addendum (doc 10 C25)
  /** The loan of a contract as an addendum sees it, or null: what is unpaid, and why its instalments cannot change now. */
  async ofContract(q: Queryable, contractId: string, lock = false) {
    const l = (await q.query(`select request_id from facility_loans where contract_id = $1`, [contractId])).rows[0];
    if (!l) return null;
    const x = await this.load(q, l.request_id, { lock });
    const why = x.loan.status !== "active" || !x.rows.length ? "این تسهیلات تسویه شده یا جدول بازپرداخت ندارد." : x.request.status !== "completed" ? "پرداخت این تسهیلات هنوز تمام نشده است." : x.actions.some((a: any) => a.kind !== "waive" && ["proposed", "offered"].includes(a.status)) ? "پیشنهاد دیگری درباره‌ی این بدهی در جریان است." : null;
    return { x, view: { request_id: l.request_id, remaining: x.state.remaining.toString(), penalty: x.state.penalty.toString(), pre_consent: x.rules.guarantors_consented, blocked: why } };
  }
  /** The items must replace exactly what is unpaid today. */
  async checkItems(q: Queryable, contractId: string, items: { due: string; amount: string }[], consent: boolean) {
    const l = await this.ofContract(q, contractId, true);
    if (!l) throw err.state("New instalments", "no loan");
    if (l.x.actions.some((a: any) => a.kind !== "waive" && ["proposed", "offered"].includes(a.status))) throw E.open();
    this.check(l.x, "reschedule", { items });
    if (!l.x.rules.guarantors_consented && !consent) throw E.consent();
  }
  /**
   * The addendum is in force: its instalments replace the unpaid ones from the moment the company signed it. What was paid
   * since then pays the new instalments. A loan settled meanwhile has nothing left to change.
   */
  async applyItems(q: Queryable, a: any, by: string) {
    const l = await this.ofContract(q, a.contract_id, true);
    if (!l || l.x.loan.status !== "active") return false;
    const x = l.x, r = x.request;
    if (x.actions.some((y: any) => y.status === "done" && y.kind !== "waive" && new Date(y.effective_at) > new Date(a.signed_at))) throw E.stale();
    await q.query(
      `insert into loan_actions (id, org_id, request_id, kind, payload, reason, status, proposed_by, decided_by, decided_at, answered_by, answered_at, effective_on, effective_at, addendum_id)
       values ($1,$2,$3,'reschedule',$4,$5,'done',$6,$7,$8,$9,$10,($10::timestamptz at time zone 'Asia/Tehran')::date,$10,$11)`,
      [uuidv7(), r.org_id, r.id, JSON.stringify({ items: a.items, addendum: a.seq, ...(a.guarantors_ok ? { guarantor_consent: true } : {}) }), `الحاقیه‌ی شماره‌ی ${a.seq}: ${a.title}`, a.prepared_by, a.approved_by, a.approved_at, a.signed_by, a.signed_at, a.id]);
    if ((await q.query(`select 1 from instalment_cheques where request_id = $1 and status = 'held' limit 1`, [r.id])).rows[0])
      await staffTask(q, { title: `الحاقیه نافذ شد؛ چک‌های اقساط را عوض کنید ${r.request_no ?? ""}`.trim(), linkedType: kindOf(r), linkedId: r.id, role: "analyst", key: "repay.overdue", dueInHours: 72 });
    await this.after(q, r.id, by);
    return true;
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
      const open = (await q.query(`select count(*) filter (where status in ('ok','bounced'))::int as n, count(*) filter (where status = 'ok' and due_on <= $2)::int as due, count(*) filter (where status = 'bounced')::int as bounced from debt_cheques where request_id = $1`, [r.id, tehranToday()])).rows[0];
      if (input.outcome === "bounced") {
        await this.notifications.notify(q, { to: { orgId: r.org_id, orgRoles: ["org_admin", "approver"] }, event: "debt.cheque_bounced", params: { no: r.request_no ?? "", id: r.id, issuer: c.issuer, amount: String(c.amount), reason }, dedupeKey: `debt_bounced:${chequeId}` });
        await staffTask(q, { title: `پیگیری چک برگشتی ${r.request_no ?? ""}`.trim(), description: `${c.issuer} — ${reason}`, linkedType: kindOf(r), linkedId: r.id, role: "credit_manager", key: "repay.serious", priority: "p0", dueInHours: 48 });
      }
      if (!open.due) await q.query(`update tasks set status = 'done', completed_by = $2, completed_at = now(), updated_at = now() where linked_id = $1 and workflow_key = 'repay.collect' and status in ('open','in_progress')`, [r.id, req.user!.id]);
      if (!open.bounced) await this.closeTasks(q, r.id, ["repay.serious"], req.user!.id);
      if (!open.n) await this.free(q, r, "purchased cheques collected");
      else await q.query(`update limit_usages set repaid_rials = least(amount_rials, (select coalesce(sum(amount), 0) from debt_cheques where request_id = $2 and status = 'collected')) where id = $1 and active`, [r.usage_id, r.id]);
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
           or exists (select 1 from guarantees g where g.request_id = r.id and g.status not in ('returned','cancelled'))
           or (r.service = 'debt' and exists (select 1 from debt_cheques d where d.request_id = r.id and d.status in ('ok','bounced'))))`, [k.request_id])).rows[0]
        : (await q.query( // its debt must be settled; before the debt starts, the offering must have been cancelled
          `select 1 from contracts c where c.id = $1 and (exists (select 1 from facility_loans l where l.request_id = c.application_id and l.status <> 'settled')
             or (exists (select 1 from series s where s.application_id = c.application_id and s.status <> 'cancelled') and not exists (select 1 from facility_loans l where l.request_id = c.application_id)))`, [k.contract_id])).rows[0];
      if (open) throw E.unpaid();
      await q.query(`update collateral_receipts set status = 'returned', returned_by = $2, returned_at = now() where id = $1`, [id, req.user!.id]);
      const owner = k.request_id ?? (await q.query(`select application_id from contracts where id = $1`, [k.contract_id])).rows[0]?.application_id;
      if (owner && !(await q.query(`select 1 from collateral_receipts where status = 'held' and (request_id = $1 or contract_id in (select id from contracts where application_id = $1))`, [owner])).rows[0])
        await q.query(`update tasks set status = 'done', completed_by = $2, completed_at = now(), updated_at = now() where linked_id = $1 and workflow_key = 'collateral.return' and status in ('open','in_progress')`, [owner, req.user!.id]);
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
            const r = x.request, marks = new Set<string>(x.loan.marks), called = this.called(x);
            // one entry for each due date: after a call everything unpaid shares one
            const byDue = new Map<string, { seq: number; due: string; left: bigint; days_late: number; state: string; what: string }>();
            for (const y of x.state.rows) if (y.state !== "paid") {
              const g = byDue.get(y.due);
              if (g) { g.left += y.amount - y.paid; g.what = "بدهی"; } else byDue.set(y.due, { seq: y.seq, due: y.due, left: y.amount - y.paid, days_late: y.days_late, state: y.state, what: called ? "بدهی" : `قسط ${y.seq}` });
            }
            for (const row of byDue.values()) {
              const n = noticeFor(row.due, today);
              if (n) {
                const late = n.startsWith("late"), mark = `${n}:${row.due}`;
                if (!marks.has(mark)) {
                  marks.add(mark); out.notices++;
                  await this.notifications.notify(q, { to: { orgId: r.org_id, orgRoles: ["org_admin", "approver"] }, event: late ? "repayment.overdue" : "repayment.due", params: { link: pageOf(r), no: r.request_no ?? "", id, what: row.what, amount: row.left.toString(), date: row.due, days: row.days_late }, action: `repay:${id}`, dedupeKey: `repay:${id}:${mark}` });
                }
              }
              if (row.state === "overdue" && !marks.has(`task:${row.due}`)) { marks.add(`task:${row.due}`); out.tasks++; await staffTask(q, { title: `پیگیری قسط معوق ${r.request_no ?? ""}`.trim(), linkedType: kindOf(r), linkedId: id, role: "analyst", key: "repay.overdue", dueInHours: 72 }); }
              if (seriouslyLate(row.due, today, x.rules) && !marks.has(`serious:${row.due}`)) { marks.add(`serious:${row.due}`); out.tasks++; await staffTask(q, { title: `بیش از ${numberWords(seriousMonths(x.rules))} ماه تأخیر: اطلاع به ضامنین و تصمیم ${r.request_no ?? ""}`.trim(), linkedType: kindOf(r), linkedId: id, role: "credit_manager", key: "repay.serious", priority: "p0", dueInHours: 48 }); }
            }
            await q.query(`update facility_loans set marks = $2 where request_id = $1`, [id, [...marks]]);
            if ((await this.after(q, id, null)).loan.status === "settled") out.settled++;
          });
        } catch (e: any) { this.log.warn(`loan ${id}: ${e?.message ?? e}`); }
      }
      // one task per request for the cheques to take to the bank
      for (const table of ["instalment_cheques", "debt_cheques"] as const) {
        const from = table === "debt_cheques" ? `service_requests r where r.id = c.request_id and c.status = 'ok' and r.status = 'completed'` : `facility_loans r where r.request_id = c.request_id and c.status = 'held'`;
        await this.db.tx(async (q) => {
          const rows = (await q.query(`update ${table} c set tasked = true from ${from} and c.due_on <= $1 and not c.tasked returning c.request_id`, [today])).rows;
          for (const rid of new Set<string>(rows.map((y: any) => y.request_id))) {
            const r = (await q.query(`select request_no as no, 'service' as service from service_requests where id = $1 union all select application_no, 'crowdfunding' from applications where id = $1`, [rid])).rows[0];
            out.tasks++; await staffTask(q, { title: `وصول چک سررسیدشده ${r?.no ?? ""}`.trim(), linkedType: kindOf(r), linkedId: rid, role: "finance_officer", key: "repay.collect", dueInHours: 24 });
          }
        });
      }
      return out;
    });
  }
}
