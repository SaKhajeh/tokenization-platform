/**
 * Paying a company after its contracts (doc 10 C10): the debt-purchase price, a facility's first payment, or a later stage
 * the fund confirmed (doc 10 C14).
 *
 *   prepared  the finance officer prepares the order to a verified account of the company
 *   approved  a finance manager (or the fund manager) approves — never the preparer; the amount moves from the fund
 *             organisation's wallet to its hold (fund org_available → org_withdrawal_hold)
 *   sent      the finance officer sends it through Jibit Cobank (track id = the payout id; before the transaction)
 *   completed the worker sees it transferred: hold → collection_bank; the company is told with the track id and the
 *             request is completed — or waits for the next stage when part of the approved amount is unpaid
 *   failed    hold → back to the fund's available; the finance officer is told
 *
 * A payout may first settle (part of) another facility of the same company (doc 10 C20). `amount` stays what the fund
 * lends; only the rest is held and sent to the bank. When nothing is left for the bank, approval completes it.
 */
import { Inject, Injectable, Logger } from "@nestjs/common";
import { PAYMENT_STAGE, SERVICE_PAYOUT, firstPayment, transition, type PayoutStatus } from "@tp/domain";
import { DB, type Db, type Queryable } from "../db/db.js";
import { AuditService } from "../audit/audit.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { FundAccountsService } from "../fund/accounts.service.js";
import { LedgerService } from "../ledger/ledger.service.js";
import { ApiError, Errors } from "../common/errors.js";
import { actor, type AppRequest } from "../common/context.js";
import { uuidv7 } from "../common/ids.js";
import { closeWorkflowTasks, staffTask } from "../common/workflow.js";
import { withLease } from "../common/lease.js";
import { CONFIG } from "../common/tokens.js";
import type { AppConfig } from "../config.js";
import { COBANK, type CobankProvider, type SettlementStatus, type TransferType } from "../integrations/cobank.js";
import { RepaymentsService } from "./repayments.service.js";
import { ContractsService, err } from "./contracts.service.js";

const big = (x: unknown) => BigInt(String(x ?? "0"));
/** What goes to the company's bank account: the payout without what settles an old debt. */
const toBank = (p: any) => big(p.amount) - big(p.settle_amount);
const bankCode = (iban: string) => iban.slice(4, 7);
const E = {
  account: () => new ApiError(422, "ACCOUNT_INVALID", "Choose a verified account of the company", "یکی از حساب‌های تأییدشده‌ی شرکت را انتخاب کنید."),
  amount: (max: bigint) => new ApiError(422, "AMOUNT_INVALID", "The amount must be positive and within what is due", "مبلغ باید مثبت و حداکثر برابر مبلغ قابل پرداخت باشد.", { max: max.toString() }),
  plan: (amount: bigint, no: string) => new ApiError(422, "SETTLE_PLANNED", "This facility was approved to settle an older one first", `این تسهیلات برای تسویه‌ی ${no} تصویب شده است؛ از این پرداخت ابتدا باید همان بدهی تسویه شود.`, { amount: amount.toString() }),
  settle: (max: bigint) => new ApiError(422, "SETTLE_INVALID", "More than this payout", "مبلغ تسویه نمی‌تواند از مبلغ این پرداخت بیشتر باشد.", { max: max.toString() }),
  self: () => new ApiError(403, "SELF_APPROVAL", "The preparer cannot approve", "تهیه‌کننده‌ی دستور پرداخت نمی‌تواند آن را تأیید کند."),
  fund: () => new ApiError(409, "FUND_BALANCE", "The fund's wallet does not hold enough", "موجودی کیف پول صندوق کافی نیست."),
  noFund: () => new ApiError(409, "NO_FUND_ORG", "The fund organisation is not set up", "سازمان صندوق تعریف نشده است."),
  open: () => new ApiError(409, "PAYOUT_OPEN", "A payout for this request is already in progress", "دستور پرداخت دیگری برای این درخواست در جریان است."),
  limit: (d: bigint, m: bigint) => new ApiError(409, "TRANSFER_LIMIT", "Above the collection account's transfer limit", "مبلغ از سقف انتقال روزانه یا ماهانه‌ی حساب بیشتر است.", { daily: d.toString(), monthly: m.toString() }),
};

@Injectable()
export class PayoutsService {
  private readonly log = new Logger("payouts");
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly ledger: LedgerService,
    private readonly accounts: FundAccountsService,
    private readonly contracts: ContractsService,
    private readonly repayments: RepaymentsService,
    @Inject(COBANK) private readonly cobank: CobankProvider,
    @Inject(CONFIG) private readonly cfg: AppConfig,
  ) {}

  view(p: any) {
    return {
      id: p.id, request_id: p.request_id, org_id: p.org_id, purpose: p.purpose, amount: String(p.amount), settle_amount: p.settle_amount === null ? null : String(p.settle_amount), settle_request_id: p.settle_request_id, settle_no: p.settle_no ?? null, bank_amount: toBank(p).toString(), iban: p.iban, status: p.status,
      prepared_by: p.prepared_by, approved_by: p.approved_by, sent_by: p.sent_by, jibit_state: p.jibit_state, failure: p.failure, created_at: p.created_at, updated_at: p.updated_at,
    };
  }
  private async load(q: Queryable, id: string) {
    const p = (await q.query(`select * from service_payouts where id = $1 for update`, [id])).rows[0];
    if (!p) throw Errors.notFound("Payout");
    return p;
  }
  private async move(q: Queryable, p: any, to: PayoutStatus, sql = "", args: unknown[] = []) {
    transition("service_payout", SERVICE_PAYOUT, p.status as PayoutStatus, to);
    await q.query(`update service_payouts set status = $2, updated_at = now() ${sql} where id = $1`, [p.id, to, ...args]);
    p.status = to;
  }
  private async fundOrg(q: Queryable): Promise<string> {
    const f = (await q.query(`select id from orgs where org_kind = 'fund' limit 1`)).rows[0];
    if (!f) throw E.noFund();
    return f.id;
  }

  /** What is due to the company now: the debt price of the approved cheques, or up to the approved amount. */
  async due(q: Queryable, r: any): Promise<{ max: bigint; suggested: bigint; fixed: boolean; purpose: "debt_price" | "facility_first" | "facility_stage"; stage: { id: string; seq: number } | null }> {
    const paid = big((await q.query(`select coalesce(sum(amount), 0)::text as s from service_payouts where request_id = $1 and status not in ('failed','cancelled')`, [r.id])).rows[0].s);
    if (r.service === "debt") {
      // the price in the signed contract, not today's price (it moves with the days to maturity)
      const terms = (await q.query(`select terms from contracts where request_id = $1 and status = 'final' and terms is not null limit 1`, [r.id])).rows[0]?.terms;
      const max = terms ? big(terms.price) - paid : 0n;
      return { max, suggested: max, fixed: true, purpose: "debt_price", stage: null };
    }
    // a later stage is paid as the expert confirmed it
    const s = (await q.query(`select id, seq, approved_amount from payment_stages where request_id = $1 and status = 'approved'`, [r.id])).rows[0];
    if (s) {
      const open = big((await q.query(`select coalesce(sum(amount), 0)::text as s from service_payouts where stage_id = $1 and status not in ('failed','cancelled')`, [s.id])).rows[0].s);
      const max = big(s.approved_amount) - open;
      return { max, suggested: max, fixed: true, purpose: "facility_stage", stage: { id: s.id, seq: s.seq } };
    }
    if (paid > 0n) return { max: 0n, suggested: 0n, fixed: false, purpose: "facility_first", stage: null };
    const c = (await q.query(`select committee from contracts where request_id = $1 and role = 'main' and status <> 'cancelled' limit 1`, [r.id])).rows[0]?.committee ?? {};
    return { ...firstPayment(big(r.approved_amount), c), fixed: false, purpose: "facility_first", stage: null };
  }

  async listForRequest(requestId: string) {
    const r = (await this.db.query(`select * from service_requests where id = $1`, [requestId])).rows[0];
    if (!r) throw Errors.notFound("Service request");
    const rows = (await this.db.query(`select p.*, s.request_no as settle_no from service_payouts p left join service_requests s on s.id = p.settle_request_id where p.request_id = $1 order by p.created_at desc`, [requestId])).rows;
    const d = await this.due(this.db, r);
    const accounts = (await this.db.query(`select id, iban, bank_name from bank_accounts where org_id = $1 and status = 'verified' order by created_at`, [r.org_id])).rows;
    return { due: d.max.toString(), suggested: d.suggested.toString(), accounts, fixed: d.fixed, purpose: d.purpose, stage: d.stage?.seq ?? null, loans: r.status === "payout" ? await this.repayments.settleable(this.db, r.org_id, r.id) : [], plan: await this.plan(r), payouts: rows.map((p: any) => this.view(p)) };
  }
  private async plan(r: any) { const x = r.status === "payout" ? await this.repayments.planLeft(this.db, r) : null; return x && { ...x, amount: x.amount.toString() }; }
  async queue(status?: string) {
    const rows = (await this.db.query(
      `select p.*, r.request_no, o.legal_name, s.request_no as settle_no from service_payouts p left join service_requests s on s.id = p.settle_request_id join service_requests r on r.id = p.request_id join orgs o on o.id = p.org_id
       where ($1::text is null or p.status = $1) order by p.created_at desc limit 200`, [status ?? null])).rows;
    return rows.map((p: any) => ({ ...this.view(p), request_no: p.request_no, org_name: p.legal_name }));
  }

  async prepare(req: AppRequest, requestId: string, input: { bank_account_id?: string | null; amount?: string | null; settle?: { request_id: string; amount: string } | null }) {
    return this.db.tx(async (q) => {
      const r = await this.contracts.lockRequest(q, requestId);
      if (r.status !== "payout") throw err.state("Preparing the payout", r.status);
      if ((await q.query(`select 1 from service_payouts where request_id = $1 and status in ('prepared','approved','sent')`, [r.id])).rows[0]) throw E.open();
      const d = await this.due(q, r);
      const amount = d.fixed ? d.max : big(input.amount);
      if (amount <= 0n || amount > d.max) throw E.amount(d.max);
      const settle = input.settle ? big(input.settle.amount) : 0n;
      if (settle > amount) throw E.settle(amount);
      // the limit was given on the promise that this facility settles the older one: that comes before any money to the company (C31)
      const plan = await this.repayments.planLeft(q, r), must = plan ? (plan.amount < amount ? plan.amount : amount) : 0n;
      if (plan && (input.settle?.request_id !== plan.request_id || settle < must)) throw E.plan(must, plan.request_no ?? "");
      if (input.settle) { if (input.settle.request_id === r.id) throw Errors.notFound("Loan"); await this.repayments.checkSettle(q, r.org_id, input.settle.request_id, settle); }
      const acct = settle === amount ? null : (await q.query(`select * from bank_accounts where id = $1 and org_id = $2 and status = 'verified'`, [input.bank_account_id ?? null, r.org_id])).rows[0];
      if (!acct && settle < amount) throw E.account();
      const id = uuidv7();
      await q.query(
        `insert into service_payouts (id, org_id, request_id, purpose, amount, bank_account_id, iban, prepared_by, stage_id, settle_request_id, settle_amount) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [id, r.org_id, r.id, d.purpose, amount.toString(), acct?.id ?? null, acct?.iban ?? null, req.user!.id, d.stage?.id ?? null, input.settle?.request_id ?? null, input.settle ? settle.toString() : null],
      );
      await closeWorkflowTasks(q, "service_request", r.id, req.user!.id);
      await staffTask(q, { title: `تأیید دستور پرداخت ${r.request_no ?? ""}`.trim(), linkedType: "service_payout", linkedId: id, role: "finance_manager", key: "sr_payout.approve", dueInHours: 24 });
      await this.audit.append(q, { ...actor(req), orgId: r.org_id, action: "payout.prepared", entityType: "service_payout", entityId: id, after: { amount: amount.toString(), iban: acct?.iban ?? null, purpose: d.purpose, ...(input.settle ? { settle: input.settle } : {}) } });
      return this.view((await q.query(`select * from service_payouts where id = $1`, [id])).rows[0]);
    });
  }

  /** A finance manager or the fund manager (never the preparer): the amount is held in the fund's wallet. */
  async approve(req: AppRequest, id: string) {
    return this.db.tx(async (q) => {
      const p = await this.load(q, id);
      if (p.prepared_by === req.user!.id) throw E.self();
      if (p.status !== "prepared") throw err.state("Approving the payout", p.status);
      if (p.settle_request_id) await this.repayments.checkSettle(q, p.org_id, p.settle_request_id, 0n);
      if (toBank(p) === 0n) {
        // everything settles the old debt: no money leaves the fund, so there is nothing to hold or send
        await this.move(q, p, "approved", ", approved_by = $3", [req.user!.id]);
        await closeWorkflowTasks(q, "service_payout", id, req.user!.id);
        await this.audit.append(q, { ...actor(req), orgId: p.org_id, action: "payout.approved", entityType: "service_payout", entityId: id });
        await this.move(q, p, "completed");
        p.approved_by = req.user!.id;
        await this.paid(q, p, null);
        return this.view(p);
      }
      const fund = await this.fundOrg(q);
      const avail = await this.ledger.account(q, "org_available", fund);
      const amount = toBank(p);
      if ((await this.ledger.balance(q, avail)) < amount) throw E.fund();
      const { entryId } = await this.ledger.post(q, {
        entryType: "service_payout_hold", refType: "service_payout", refId: p.id, postedBy: req.user!.id, idempotencyKey: `service_payout:${p.id}:hold`,
        description: `دستور پرداخت به شرکت …${p.iban.slice(-4)}`, lines: [{ account: avail, amount }, { account: await this.ledger.account(q, "org_withdrawal_hold", fund), amount: -amount }],
      });
      await this.move(q, p, "approved", ", approved_by = $3, hold_entry_id = $4", [req.user!.id, entryId]);
      await closeWorkflowTasks(q, "service_payout", id, req.user!.id);
      await staffTask(q, { title: "ارسال دستور پرداخت", linkedType: "service_payout", linkedId: id, role: "finance_officer", key: "sr_payout.send", dueInHours: 24 });
      await this.audit.append(q, { ...actor(req), orgId: p.org_id, action: "payout.approved", entityType: "service_payout", entityId: id });
      return this.view(p);
    });
  }

  async cancel(req: AppRequest, id: string, reason: string) {
    return this.db.tx(async (q) => {
      const p = await this.load(q, id);
      if (p.status === "approved") await this.release(q, p, `service_payout:${p.id}:cancel`);
      await this.move(q, p, "cancelled", ", failure = $3", [reason]);
      await closeWorkflowTasks(q, "service_payout", id, req.user!.id);
      await this.audit.append(q, { ...actor(req), orgId: p.org_id, action: "payout.cancelled", entityType: "service_payout", entityId: id, after: { reason } });
      const r = (await q.query(`select request_no from service_requests where id = $1`, [p.request_id])).rows[0];
      await staffTask(q, { title: `دستور پرداخت دوباره ${r?.request_no ?? ""}`.trim(), linkedType: "service_request", linkedId: p.request_id, role: "finance_officer", key: "payout.prepare", dueInHours: 48 });
      return this.view(p);
    });
  }

  private async release(q: Queryable, p: any, key: string) {
    const fund = await this.fundOrg(q);
    const amount = toBank(p);
    const { entryId } = await this.ledger.post(q, {
      entryType: "service_payout_release", refType: "service_payout", refId: p.id, idempotencyKey: key,
      description: "برگشت دستور پرداخت به موجودی صندوق", lines: [{ account: await this.ledger.account(q, "org_withdrawal_hold", fund), amount }, { account: await this.ledger.account(q, "org_available", fund), amount: -amount }],
    });
    return entryId;
  }

  /** Sends through Jibit Cobank before the transaction (retry-safe by the track id). */
  async send(req: AppRequest, id: string) {
    const p = (await this.db.query(`select * from service_payouts where id = $1`, [id])).rows[0];
    if (!p) throw Errors.notFound("Payout");
    if (p.status !== "approved") throw err.state("Sending", p.status);
    const amount = toBank(p);
    let st: SettlementStatus | null = await this.cobank.settlementStatus(p.id);
    const from = st ? await this.accounts.payerOf(st) : await this.accounts.payer(amount), collection: string = from.iban;
    let transferType: TransferType = "NORMAL";
    if (!st) {
      transferType = bankCode(p.iban) === bankCode(collection) ? "NORMAL" : amount >= this.cfg.withdrawals.satnaThreshold ? "RTGS" : "ACH";
      const lim = await this.cobank.transferLimits(collection, transferType);
      if (amount > lim.dailyRemaining || amount > lim.monthlyRemaining) throw E.limit(lim.dailyRemaining, lim.monthlyRemaining);
      try {
        st = await this.cobank.createSettlement({ trackId: p.id, transferType, transferReason: this.cfg.withdrawals.transferReason, sourceIban: collection, destinationIban: p.iban, amount, description: `SRP-${p.id.slice(-12)}` });
      } catch (e) {
        st = await this.cobank.settlementStatus(p.id).catch(() => null);
        if (!st) throw e;
      }
    }
    return this.db.tx(async (q) => {
      const cur = await this.load(q, id);
      if (cur.status === "approved") await this.move(q, cur, "sent", ", sent_by = $3, jibit_state = $4, from_account_id = $5", [req.user!.id, st!.state, from.id]);
      cur.from_account_id = cur.from_account_id ?? from.id;
      await closeWorkflowTasks(q, "service_payout", id, req.user!.id);
      await this.audit.append(q, { ...actor(req), orgId: cur.org_id, action: "payout.sent", entityType: "service_payout", entityId: id, after: { transfer_type: transferType, jibit_state: st!.state } });
      await this.apply(q, cur, st!);
      return this.view(cur);
    });
  }

  /** The money is with the company (or settled its old debt): the loan opens and the request goes on. */
  private async paid(q: Queryable, p: any, track: string | null) {
    const r = await this.contracts.lockRequest(q, p.request_id);
    if (track) await this.notifications.notify(q, { to: { orgId: p.org_id, orgRoles: ["org_admin", "approver"] }, event: "payout.sent", params: { amount: toBank(p).toString(), no: r.request_no ?? "", id: r.id, track }, dedupeKey: `service_payout:${p.id}` });
    if (r.status === "payout") {
      if (p.stage_id) {
        const s = (await q.query(`select id, status from payment_stages where id = $1 for update`, [p.stage_id])).rows[0];
        transition("payment_stage", PAYMENT_STAGE, s.status, "paid");
        await q.query(`update payment_stages set status = 'paid' where id = $1`, [s.id]);
      }
      await this.repayments.open(q, r);
      await this.repayments.holdNow(q, r.id);
      const paid = big((await q.query(`select coalesce(sum(amount), 0)::text as s from service_payouts where request_id = $1 and status = 'completed'`, [r.id])).rows[0].s);
      const left = p.purpose === "debt_price" ? 0n : big(r.approved_amount) - paid;
      await this.contracts.move(q, r, left > 0n ? "stages" : "completed", null, `paid ${p.amount}${track ? ` (${track})` : ""}`);
      if (left > 0n) await this.notifications.notify(q, { to: { orgId: p.org_id, orgRoles: ["org_admin", "approver", "preparer"] }, event: "stage.open", params: { no: r.request_no ?? "", id: r.id, left: left.toString() }, action: `stage:${r.id}`, dedupeKey: `stage_open:${p.id}` });
    }
    if (p.settle_request_id) await this.repayments.settleFrom(q, p, r.request_no);
    await this.audit.append(q, { actorType: "system", orgId: p.org_id, action: "payout.completed", entityType: "service_payout", entityId: p.id, after: { bank_reference: track, ...(p.settle_request_id ? { settled: p.settle_request_id, settle_amount: String(p.settle_amount) } : {}) } });
  }

  private async apply(q: Queryable, p: any, st: SettlementStatus) {
    await q.query(`update service_payouts set jibit_state = $2, updated_at = now() where id = $1`, [p.id, st.state]);
    if (p.status !== "sent") return;
    const fund = await this.fundOrg(q);
    const amount = toBank(p);
    if (st.state === "TRANSFERRED") {
      const { entryId } = await this.ledger.post(q, {
        entryType: "service_payout", refType: "service_payout", refId: p.id, idempotencyKey: `service_payout:${p.id}:sent`,
        description: `پرداخت به شرکت …${p.iban.slice(-4)}`, lines: [{ account: await this.ledger.account(q, "org_withdrawal_hold", fund), amount }, { account: await this.accounts.bank(q, p.from_account_id), amount: -amount }],
      });
      await this.move(q, p, "completed", ", send_entry_id = $3", [entryId]);
      await this.paid(q, p, st.bankReferenceNumber ?? p.id.slice(-12));
    } else if (["FAILED", "FAILED_WRONG", "CANCELLED"].includes(st.state)) {
      const entryId = await this.release(q, p, `service_payout:${p.id}:failed`);
      await this.move(q, p, "failed", ", fail_entry_id = $3, failure = $4", [entryId, `Jibit ${st.state}${st.failReason ? ` (${st.failReason})` : ""}`]);
      await staffTask(q, { title: "پرداخت به شرکت ناموفق بود", description: `${st.state} ${st.failReason ?? ""}`, linkedType: "service_request", linkedId: p.request_id, role: "finance_officer", key: "payout.prepare", priority: "p0" });
      await this.audit.append(q, { actorType: "system", orgId: p.org_id, action: "payout.failed", entityType: "service_payout", entityId: p.id, after: { state: st.state } });
    }
  }

  /** Worker: tracks sent payouts at Jibit. */
  async poll() {
    return withLease(this.db, "service_payouts.poll", 300, async () => {
      const out = { checked: 0, completed: 0, failed: 0 };
      for (const p of (await this.db.query(`select * from service_payouts where status = 'sent' order by updated_at limit 100`)).rows) {
        out.checked++;
        let st: SettlementStatus | null;
        try { st = await this.cobank.settlementStatus(p.id); } catch (e: any) { this.log.warn(`payout ${p.id}: ${e?.message ?? e}`); continue; }
        if (!st) continue;
        const status = await this.db.tx(async (q) => { const cur = await this.load(q, p.id); await this.apply(q, cur, st!); return cur.status; });
        if (status === "completed") out.completed++;
        if (status === "failed") out.failed++;
      }
      return out;
    });
  }

  /** The company's view: the payouts of its request, with the track id once paid. */
  async companyList(req: AppRequest, requestId: string) {
    const rows = (await this.db.query(`select p.*, s.request_no as settle_no from service_payouts p left join service_requests s on s.id = p.settle_request_id where p.request_id = $1 and p.org_id = $2 order by p.created_at desc`, [requestId, req.org!.id])).rows;
    return rows.map((p: any) => ({ id: p.id, amount: String(p.amount), bank_amount: toBank(p).toString(), settle_amount: p.settle_amount === null ? null : String(p.settle_amount), settle_no: p.settle_no, iban: p.iban, status: ["prepared", "approved"].includes(p.status) ? "in_progress" : p.status, purpose: p.purpose, updated_at: p.updated_at }));
  }
}
