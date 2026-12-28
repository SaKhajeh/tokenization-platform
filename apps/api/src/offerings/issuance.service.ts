/**
 * Issuance, disbursement, repayment and payouts (doc 09 S17–S20; PRD FR-CLS-3..5, FR-PAY-1..5). See @tp/domain/issuance.
 *
 * Every money move is a ledger posting in the same transaction as the status change; every chain action goes through
 * the outbox (create_series, mint_batch, burn_batch) and the database follows the chain when it confirms
 * (series-chain.ts). The Cobank transfer of a disbursement is sent before its transaction, like a withdrawal: the
 * disbursement id is Jibit's track id, so a lost response is resolved by asking Jibit, never by sending twice.
 */
import { Inject, Injectable, Logger } from "@nestjs/common";
import { keccak256, toUtf8Bytes } from "ethers";
import {
  DISBURSEMENT, PAYOUT_RUN, SERIES, SUBSCRIPTION, REPAYMENT_NOTICE_DAYS, addDays, buildSpreadSchedule, daysBetween, planPayout, transition,
  type DisbursementStatus, type OfferingTerms, type PayoutRunStatus, type SeriesStatus, type SubscriptionStatus, type WaterfallOrder,
} from "@tp/domain";
import { DB, type Db, type Queryable } from "../db/db.js";
import { CONFIG } from "../common/tokens.js";
import type { AppConfig } from "../config.js";
import { AuditService } from "../audit/audit.service.js";
import { LedgerService } from "../ledger/ledger.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { PricingService } from "../pricing/pricing.service.js";
import { COBANK, type CobankProvider, type SettlementStatus, type TransferType } from "../integrations/cobank.js";
import { tehranToday } from "../applications/applications.service.js";
import { ApiError, Errors } from "../common/errors.js";
import { actor, type AppRequest } from "../common/context.js";
import { uuidv7 } from "../common/ids.js";
import { closeWorkflowTasks, staffTask } from "../common/workflow.js";
import { withLease } from "../common/lease.js";

const BATCH = 200;
const err = {
  state: (what: string, s: string) => new ApiError(409, "WRONG_STATE", `${what} is not possible in state ${s}`, "این کار در وضعیت فعلی ممکن نیست.", { state: s }),
  wallets: (names: string[]) => new ApiError(409, "WALLETS_NOT_REGISTERED", "Some investors' digital IDs are not registered on-chain yet", `شناسه‌ی دیجیتال این شرکت‌ها هنوز روی زنجیره ثبت نشده است: ${names.join("، ")}. صف تراکنش‌های زنجیره را بررسی کنید.`, { orgs: names }),
  makerChecker: () => new ApiError(403, "MAKER_CHECKER", "The approver must be someone other than the preparer", "تأییدکننده باید فردی غیر از تهیه‌کننده باشد."),
  account: () => new ApiError(422, "ACCOUNT_NOT_ELIGIBLE", "Choose a verified bank account of the project company", "یکی از حساب‌های تأییدشده‌ی شرکت طرح را انتخاب کنید."),
  nothing: () => new ApiError(409, "NOTHING_TO_DISBURSE", "Nothing is left to disburse", "مبلغی برای پرداخت به شرکت باقی نمانده است."),
  limit: (d: bigint, m: bigint) => new ApiError(409, "TRANSFER_LIMIT", "Over the collection account's remaining transfer limit", "مبلغ از سقف باقی‌مانده‌ی انتقال حساب جمع‌آوری بیشتر است.", { daily_remaining: d.toString(), monthly_remaining: m.toString() }),
  partial: (collected: bigint, due: bigint) => new ApiError(409, "PARTIAL_COLLECTION", "Less than the amount due has been collected", "مبلغ وصول‌شده کمتر از بدهی سررسید است؛ صبر کنید یا نکول را اعلام کنید.", { collected: collected.toString(), due: due.toString() }),
  overpay: (remaining: bigint) => new ApiError(422, "AMOUNT_ABOVE_DUE", "More than what is still due", "مبلغ از باقی‌مانده‌ی بدهی بیشتر است.", { remaining: remaining.toString() }),
  balance: () => new ApiError(409, "INSUFFICIENT_BALANCE", "Not enough available balance", "موجودی کیف پول کافی نیست."),
  notMatured: () => new ApiError(409, "NOT_MATURED", "The series has not matured yet", "سررسید این اوراق نرسیده است."),
  holdings: () => new ApiError(409, "UNITS_NOT_CONFIRMED", "The minted units are not confirmed on-chain yet", "صدور واحدها هنوز روی زنجیره تأیید نشده است."),
};

const bankCode = (iban: string) => iban.slice(4, 7);
const disbView = (d: any) => ({
  id: d.id, series_id: d.series_id, org_id: d.org_id, amount: String(d.amount), destination_iban: d.destination_iban, status: d.status, prepared_by: d.prepared_by,
  approved_by: d.approved_by, sent_by: d.sent_by, transfer_type: d.transfer_type, jibit_state: d.jibit_state, fail_reason: d.fail_reason, bank_reference: d.bank_reference,
  closed_reason: d.closed_reason, created_at: d.created_at, sent_at: d.sent_at, completed_at: d.completed_at,
});
const toSec = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / 1000);

@Injectable()
export class IssuanceService {
  private readonly log = new Logger("issuance");
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly cfg: AppConfig,
    @Inject(COBANK) private readonly cobank: CobankProvider,
    private readonly ledger: LedgerService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly pricing: PricingService,
  ) {}

  // ------------------------------------------------------------------ helpers
  private async lockSeries(q: Queryable, id: string) {
    const s = (await q.query(`select * from series where id = $1 for update`, [id])).rows[0];
    if (!s) throw Errors.notFound("Series");
    return s;
  }
  private async moveSeries(q: Queryable, s: any, to: SeriesStatus, actorId: string | null, note: string | null = null) {
    transition("series", SERIES, s.status as SeriesStatus, to);
    await q.query(`update series set status = $2, updated_at = now() where id = $1`, [s.id, to]);
    await q.query(`insert into series_events (id, series_id, from_status, to_status, actor_id, note) values ($1,$2,$3,$4,$5,$6)`, [uuidv7(), s.id, s.status, to, actorId, note]);
    s.status = to;
  }
  private async queueChain(q: Queryable, seriesId: string, call: any, key: string) {
    const id = uuidv7();
    const r = await q.query(
      `insert into chain_txs (id, purpose, ref_type, ref_id, payload, idempotency_key) values ($1,$2,'series',$3,$4,$5) on conflict (idempotency_key) do nothing returning id`,
      [id, call.kind, seriesId, JSON.stringify(call), key],
    );
    return (r.rows[0]?.id ?? (await q.query(`select id from chain_txs where idempotency_key = $1`, [key])).rows[0].id) as string;
  }
  private async escrow(q: Queryable, seriesId: string) { return this.ledger.account(q, "series_escrow", seriesId, seriesId); }
  private async repayAcct(q: Queryable, seriesId: string) { return this.ledger.account(q, "series_repayment", seriesId, seriesId); }
  private due(s: any) { return BigInt(s.applicant_total_per_unit) * BigInt(s.issued_units); }
  private async repaid(q: Queryable, seriesId: string) {
    return BigInt((await q.query(`select coalesce(sum(amount),0) as a from repayments where series_id = $1`, [seriesId])).rows[0].a);
  }

  // ------------------------------------------------------------------ issuance (FR-CLS-3)
  /**
   * The fund manager confirms issuance after a successful close: every reservation becomes an allocation
   * (org_reserved → series_escrow), the issue and maturity dates and both per-unit amounts are fixed, and the token
   * deployment and the mint are queued. The series becomes active when the mint is confirmed.
   */
  async issue(req: AppRequest, id: string) {
    return this.db.tx(async (q) => {
      const s = await this.lockSeries(q, id);
      if (s.status !== "subscription_closed" || s.close_result?.action !== "issue") throw err.state("Issuance", s.status);
      const t = s.terms as OfferingTerms;
      const subs = (await q.query(
        `select x.*, o.legal_name, w.address, w.registry_status from subscriptions x join orgs o on o.id = x.org_id left join wallets w on w.org_id = x.org_id
         where x.series_id = $1 and x.status = 'reserved' order by x.reserved_at for update of x`, [id])).rows;
      const missing = subs.filter((x: any) => !x.address || x.registry_status !== "registered").map((x: any) => x.legal_name);
      if (missing.length) throw err.wallets([...new Set<string>(missing)]);
      const issueDate = tehranToday();
      const maturity = addDays(issueDate, t.duration_days);
      const row = buildSpreadSchedule({ faceValuePerUnit: BigInt(t.face_value_per_unit), applicantRate: t.applicant_rate, investorRate: t.investor_rate, rateBasis: "annual", issueDate, maturityDate: maturity })[0];
      const policy = await this.pricing.policy(q);
      const order: WaterfallOrder = t.repayment_order ?? policy?.waterfall_order ?? "fund_first"; // what the investors accepted
      const units = subs.reduce((a: bigint, x: any) => a + BigInt(x.units), 0n);
      const amount = subs.reduce((a: bigint, x: any) => a + BigInt(x.amount), 0n);
      const hash = keccak256(toUtf8Bytes(`tp-series:${s.series_code}`));
      const symbol = s.series_code.replace(/-/g, "");
      await q.query(
        `update series set issue_date = $2, maturity_date = $3, issued_units = $4, issued_amount = $5, investor_total_per_unit = $6, applicant_total_per_unit = $7,
           spread_per_unit = $8, waterfall_order = $9, series_id_hash = $10, token_symbol = $11, issued_by = $12, issued_at = now() where id = $1`,
        [id, issueDate, maturity, units.toString(), amount.toString(), row.investorTotalPerUnit.toString(), row.applicantTotalPerUnit.toString(), row.spreadPerUnit.toString(), order, hash, symbol, req.user!.id],
      );
      const escrow = await this.escrow(q, id);
      for (const x of subs) {
        const reserved = await this.ledger.account(q, "org_reserved", x.org_id, id);
        const a = BigInt(x.amount);
        const { entryId } = await this.ledger.post(q, {
          entryType: "allocation", refType: "subscription", refId: x.id, postedBy: req.user!.id, idempotencyKey: `allocation:${x.id}`,
          description: `تخصیص ${s.series_code}`, lines: [{ account: reserved, amount: a }, { account: escrow, amount: -a }],
        });
        transition("subscription", SUBSCRIPTION, x.status as SubscriptionStatus, "allocated");
        await q.query(`update subscriptions set status = 'allocated', allocation_entry_id = $2, updated_at = now() where id = $1`, [x.id, entryId]);
      }
      await this.moveSeries(q, s, "issued", req.user!.id, `${units} units`);
      await this.queueChain(q, id, { kind: "create_series", seriesIdHash: hash, name: `TP Series ${s.series_code}`, symbol, termsHash: s.terms_hash, maturity: toSec(maturity), maxSupply: units.toString() }, `create_series:${id}`);
      // one mint per company; batches of 200 recipients
      const per = new Map<string, { address: string; units: bigint }>();
      for (const x of subs) per.set(x.org_id, { address: x.address, units: (per.get(x.org_id)?.units ?? 0n) + BigInt(x.units) });
      const all = [...per.entries()];
      let supply = 0n;
      for (let i = 0; i < all.length; i += BATCH) {
        const part = all.slice(i, i + BATCH);
        supply += part.reduce((a, [, v]) => a + v.units, 0n);
        const txId = await this.queueChain(q, id, { kind: "mint_batch", seriesIdHash: hash, to: part.map(([, v]) => v.address), amounts: part.map(([, v]) => v.units.toString()), supplyAfter: supply.toString() }, `mint:${id}:${i / BATCH}`);
        for (const [orgId, v] of part) {
          await q.query(`insert into unit_movements (id, series_id, org_id, delta, kind, ref_type, ref_id, chain_tx_id) values ($1,$2,$3,$4,'mint','series',$2,$5)`, [uuidv7(), id, orgId, v.units.toString(), txId]);
        }
      }
      await closeWorkflowTasks(q, "series", id, req.user!.id);
      await staffTask(q, { title: `پرداخت وجوه ${s.series_code} به شرکت طرح`, linkedType: "series", linkedId: id, role: "finance_officer", key: "series.disburse", dueInHours: 48 });
      await this.notifications.notify(q, { to: { orgId: s.applicant_org_id, orgRoles: ["org_admin", "approver"] }, event: "series.issued", params: { code: s.series_code, amount: amount.toString(), maturity } });
      await this.audit.append(q, { ...actor(req), orgId: s.applicant_org_id, action: "series.issued", entityType: "series", entityId: id, after: { units: units.toString(), issue_date: issueDate, maturity_date: maturity } });
      return { id, status: s.status, issue_date: issueDate, maturity_date: maturity, issued_units: units.toString() };
    });
  }

  // ------------------------------------------------------------------ disbursement (FR-CLS-4)
  private async loadDisb(q: Queryable, id: string) {
    const d = (await q.query(`select * from disbursements where id = $1 for update`, [id])).rows[0];
    if (!d) throw Errors.notFound("Disbursement");
    return d;
  }
  private async moveDisb(q: Queryable, d: any, to: DisbursementStatus, sql = "", args: unknown[] = []) {
    transition("disbursement", DISBURSEMENT, d.status as DisbursementStatus, to);
    await q.query(`update disbursements set status = $2, updated_at = now() ${sql} where id = $1`, [d.id, to, ...args]);
    d.status = to;
  }

  async prepareDisbursement(req: AppRequest, seriesId: string, bankAccountId: string) {
    return this.db.tx(async (q) => {
      const s = await this.lockSeries(q, seriesId);
      if (!["issued", "active"].includes(s.status)) throw err.state("Disbursement", s.status);
      const amount = await this.ledger.balance(q, await this.escrow(q, seriesId));
      if (amount <= 0n) throw err.nothing();
      const acct = (await q.query(`select * from bank_accounts where id = $1 and org_id = $2 and status = 'verified'`, [bankAccountId, s.applicant_org_id])).rows[0];
      if (!acct) throw err.account();
      const id = uuidv7();
      await q.query(
        `insert into disbursements (id, series_id, org_id, amount, bank_account_id, destination_iban, prepared_by) values ($1,$2,$3,$4,$5,$6,$7)`,
        [id, seriesId, s.applicant_org_id, amount.toString(), acct.id, acct.iban, req.user!.id],
      );
      await closeWorkflowTasks(q, "series", seriesId, req.user!.id);
      await staffTask(q, { title: `تأیید پرداخت ${s.series_code} به شرکت طرح`, linkedType: "disbursement", linkedId: id, role: "fund_manager", key: "disbursement.approve", dueInHours: 24 });
      await this.audit.append(q, { ...actor(req), orgId: s.applicant_org_id, action: "disbursement.prepared", entityType: "disbursement", entityId: id, after: { amount: amount.toString(), iban: acct.iban } });
      return disbView((await q.query(`select * from disbursements where id = $1`, [id])).rows[0]);
    });
  }

  async approveDisbursement(req: AppRequest, id: string) {
    return this.db.tx(async (q) => {
      const d = await this.loadDisb(q, id);
      if (d.prepared_by === req.user!.id) throw err.makerChecker();
      await this.moveDisb(q, d, "approved", ", approved_by = $3, approved_at = now()", [req.user!.id]);
      await closeWorkflowTasks(q, "disbursement", id, req.user!.id);
      await staffTask(q, { title: "ارسال پرداخت به شرکت طرح", linkedType: "disbursement", linkedId: id, role: "finance_officer", key: "disbursement.send", dueInHours: 24 });
      await this.audit.append(q, { ...actor(req), orgId: d.org_id, action: "disbursement.approved", entityType: "disbursement", entityId: id });
      return disbView((await q.query(`select * from disbursements where id = $1`, [id])).rows[0]);
    });
  }

  async cancelDisbursement(req: AppRequest, id: string, reason: string) {
    return this.db.tx(async (q) => {
      const d = await this.loadDisb(q, id);
      await this.moveDisb(q, d, "cancelled", ", closed_reason = $3", [reason]);
      await closeWorkflowTasks(q, "disbursement", id, req.user!.id);
      await this.audit.append(q, { ...actor(req), orgId: d.org_id, action: "disbursement.cancelled", entityType: "disbursement", entityId: id, after: { reason } });
      return disbView((await q.query(`select * from disbursements where id = $1`, [id])).rows[0]);
    });
  }

  /** Sends the transfer to Jibit (before the transaction; safe to retry by the track id). */
  async sendDisbursement(req: AppRequest, id: string) {
    const d = (await this.db.query(`select * from disbursements where id = $1`, [id])).rows[0];
    if (!d) throw Errors.notFound("Disbursement");
    if (d.status !== "approved") throw err.state("Sending", d.status);
    const amount = BigInt(d.amount);
    const collection = this.cfg.collection.iban;
    let st: SettlementStatus | null = await this.cobank.settlementStatus(d.id);
    let transferType: TransferType = "NORMAL";
    if (!st) {
      transferType = bankCode(d.destination_iban) === bankCode(collection) ? "NORMAL" : amount >= this.cfg.withdrawals.satnaThreshold ? "RTGS" : "ACH";
      const lim = await this.cobank.transferLimits(collection, transferType);
      if (amount > lim.dailyRemaining || amount > lim.monthlyRemaining) throw err.limit(lim.dailyRemaining, lim.monthlyRemaining);
      try {
        st = await this.cobank.createSettlement({ trackId: d.id, transferType, transferReason: this.cfg.withdrawals.transferReason, sourceIban: collection, destinationIban: d.destination_iban, amount, description: `DSB-${d.id.slice(-12)}` });
      } catch (e) {
        st = await this.cobank.settlementStatus(d.id).catch(() => null);
        if (!st) throw e;
      }
    }
    return this.db.tx(async (q) => {
      const cur = await this.loadDisb(q, id);
      if (cur.status === "approved") await this.moveDisb(q, cur, "sent", ", sent_by = $3, sent_at = now(), transfer_type = $4, jibit_state = $5", [req.user!.id, transferType, st!.state]);
      await closeWorkflowTasks(q, "disbursement", id, req.user!.id);
      await this.audit.append(q, { ...actor(req), orgId: cur.org_id, action: "disbursement.sent", entityType: "disbursement", entityId: id, after: { transfer_type: transferType, jibit_state: st!.state } });
      await this.applySettlement(q, cur, st!);
      return disbView((await q.query(`select * from disbursements where id = $1`, [id])).rows[0]);
    });
  }

  private async applySettlement(q: Queryable, d: any, st: SettlementStatus) {
    await q.query(`update disbursements set jibit_state = $2, fail_reason = $3, bank_reference = coalesce($4, bank_reference), updated_at = now() where id = $1`, [d.id, st.state, st.failReason, st.bankReferenceNumber]);
    if (d.status !== "sent") return;
    if (st.state === "TRANSFERRED") {
      const amount = BigInt(d.amount);
      const { entryId } = await this.ledger.post(q, {
        entryType: "disbursement", refType: "disbursement", refId: d.id, idempotencyKey: `disbursement:${d.id}`,
        description: `پرداخت به شرکت طرح …${d.destination_iban.slice(-4)}`, lines: [{ account: await this.escrow(q, d.series_id), amount }, { account: await this.ledger.account(q, "collection_bank"), amount: -amount }],
      });
      await this.moveDisb(q, d, "completed", ", completed_at = now(), final_entry_id = $3", [entryId]);
      await this.notifications.notify(q, { to: { orgId: d.org_id, orgRoles: ["org_admin", "approver"] }, event: "disbursement.completed", params: { amount: amount.toString() }, dedupeKey: `disbursement:${d.id}` });
      await this.audit.append(q, { actorType: "system", orgId: d.org_id, action: "disbursement.completed", entityType: "disbursement", entityId: d.id, after: { bank_reference: st.bankReferenceNumber } });
    } else if (["FAILED", "FAILED_WRONG", "CANCELLED"].includes(st.state)) {
      await this.moveDisb(q, d, "failed", ", closed_reason = $3", [`Jibit ${st.state}${st.failReason ? ` (${st.failReason})` : ""}`]);
      await staffTask(q, { title: "پرداخت به شرکت طرح ناموفق بود", description: `${st.state} ${st.failReason ?? ""}`, linkedType: "disbursement", linkedId: d.id, role: "finance_officer", key: "disbursement.failed", priority: "p0" });
      await this.audit.append(q, { actorType: "system", orgId: d.org_id, action: "disbursement.failed", entityType: "disbursement", entityId: d.id, after: { state: st.state } });
    }
  }

  /** Worker: tracks sent disbursements at Jibit. */
  async pollDisbursements() {
    return withLease(this.db, "disbursements.poll", 300, async () => {
      const out = { checked: 0, completed: 0, failed: 0 };
      for (const d of (await this.db.query(`select * from disbursements where status = 'sent' order by sent_at limit 100`)).rows) {
        out.checked++;
        let st: SettlementStatus | null;
        try { st = await this.cobank.settlementStatus(d.id); } catch (e: any) { this.log.warn(`disbursement ${d.id}: ${e?.message ?? e}`); continue; }
        if (!st) continue;
        const status = await this.db.tx(async (q) => { const cur = await this.loadDisb(q, d.id); await this.applySettlement(q, cur, st!); return cur.status; });
        if (status === "completed") out.completed++;
        if (status === "failed") out.failed++;
      }
      return out;
    });
  }

  // ------------------------------------------------------------------ repayment (FR-PAY-1, FR-PAY-2)
  /** The project company pays from its wallet: org_available → series_repayment (doc 09 S19). */
  async repay(req: AppRequest, code: string, amount: bigint) {
    const orgId = req.org!.id;
    return this.db.tx(async (q) => {
      const s = (await q.query(`select * from series where series_code = $1 and applicant_org_id = $2 for update`, [code, orgId])).rows[0];
      if (!s) throw Errors.notFound("Obligation");
      if (!["issued", "active", "matured", "defaulted"].includes(s.status)) throw err.state("Repayment", s.status);
      const remaining = this.due(s) - (await this.repaid(q, s.id));
      if (amount > remaining) throw err.overpay(remaining);
      const avail = await this.ledger.account(q, "org_available", orgId);
      if ((await this.ledger.balance(q, avail)) < amount) throw err.balance();
      const id = uuidv7();
      const { entryId } = await this.ledger.post(q, {
        entryType: "repayment", refType: "repayment", refId: id, postedBy: req.user!.id, idempotencyKey: `repayment:${id}`,
        description: `بازپرداخت ${s.series_code}`, lines: [{ account: avail, amount }, { account: await this.repayAcct(q, s.id), amount: -amount }],
      });
      await q.query(`insert into repayments (id, series_id, org_id, amount, journal_entry_id, paid_by) values ($1,$2,$3,$4,$5,$6)`, [id, s.id, orgId, amount.toString(), entryId, req.user!.id]);
      if (amount === remaining && s.status === "matured") await staffTask(q, { title: `تهیه‌ی پرداخت سررسید ${s.series_code}`, linkedType: "series", linkedId: s.id, role: "finance_officer", key: "series.payout", dueInHours: 24 });
      await this.audit.append(q, { ...actor(req), orgId, action: "series.repaid", entityType: "series", entityId: s.id, after: { amount: amount.toString() } });
      return this.obligation(q, orgId, s.id);
    });
  }

  private async obligation(q: Queryable, orgId: string, seriesId: string) {
    const s = (await q.query(`select * from series where id = $1 and applicant_org_id = $2`, [seriesId, orgId])).rows[0];
    const repaid = await this.repaid(q, seriesId);
    const due = this.due(s);
    const disb = (await q.query(`select status, amount, completed_at from disbursements where series_id = $1 order by created_at desc limit 1`, [seriesId])).rows[0] ?? null;
    return {
      series_code: s.series_code, title: s.title, status: s.status, issue_date: s.issue_date ? String(s.issue_date).slice(0, 10) : null, maturity_date: s.maturity_date ? isoOf(s.maturity_date) : null,
      issued_amount: String(s.issued_amount), due: due.toString(), repaid: repaid.toString(), remaining: (due - repaid).toString(), applicant_rate: s.terms.applicant_rate, fund_income: (BigInt(s.spread_per_unit ?? 0) * BigInt(s.issued_units ?? 0)).toString(),
      disbursement: disb ? { status: disb.status, amount: String(disb.amount), completed_at: disb.completed_at } : null,
    };
  }

  async obligations(req: AppRequest) {
    const rows = (await this.db.query(`select id from series where applicant_org_id = $1 and issued_at is not null order by issued_at desc`, [req.org!.id])).rows;
    const out = [];
    for (const r of rows) out.push(await this.obligation(this.db, req.org!.id, r.id));
    return out;
  }

  /** Worker (daily): repayment notices at T-30/T-7/T-1 and maturity (active → matured). */
  async maturityJob() {
    return withLease(this.db, "series.maturity", 600, async () => {
      const today = tehranToday();
      const out = { notices: 0, matured: 0 };
      for (const r of (await this.db.query(`select id from series where status = 'active'`)).rows) {
        await this.db.tx(async (q) => {
          const s = await this.lockSeries(q, r.id);
          if (s.status !== "active") return;
          const maturity = isoOf(s.maturity_date);
          const left = daysBetween(today, maturity);
          const remaining = this.due(s) - (await this.repaid(q, s.id));
          for (const d of REPAYMENT_NOTICE_DAYS) {
            if (left <= d && left > 0 && !s.notices_sent.includes(d) && remaining > 0n) {
              await this.notifications.notify(q, { to: { orgId: s.applicant_org_id, orgRoles: ["org_admin", "approver"] }, event: "series.repayment_due", params: { code: s.series_code, days: String(left), remaining: remaining.toString(), maturity }, dedupeKey: `repay-notice:${s.id}:${d}` });
              await q.query(`update series set notices_sent = array_append(notices_sent, $2) where id = $1`, [s.id, d]);
              s.notices_sent.push(d);
              out.notices++;
            }
          }
          if (left <= 0) {
            await this.moveSeries(q, s, "matured", null, "maturity date reached");
            await staffTask(q, { title: remaining > 0n ? `سررسید ${s.series_code}: بدهی شرکت کامل وصول نشده` : `تهیه‌ی پرداخت سررسید ${s.series_code}`, linkedType: "series", linkedId: s.id, role: "finance_officer", key: "series.payout", dueInHours: 24, priority: remaining > 0n ? "p0" : undefined });
            out.matured++;
          }
        });
      }
      return out;
    });
  }

  // ------------------------------------------------------------------ payouts (FR-PAY-3..5)
  async preparePayout(req: AppRequest, seriesId: string, final: boolean) {
    return this.db.tx(async (q) => {
      const s = await this.lockSeries(q, seriesId);
      if (s.status !== "matured" && s.status !== "defaulted") throw s.status === "active" ? err.notMatured() : err.state("A payout run", s.status);
      const kind = s.status === "matured" ? "maturity" : "default_distribution";
      const collected = await this.repaid(q, seriesId);
      if (kind === "maturity" && collected < this.due(s)) throw err.partial(collected, this.due(s));
      const holdings = (await q.query(`select org_id, units from holdings where series_id = $1 and units > 0 order by org_id`, [seriesId])).rows;
      const minted = holdings.reduce((a: bigint, h: any) => a + BigInt(h.units), 0n);
      if (minted !== BigInt(s.issued_units)) throw err.holdings();
      const prev = (await q.query(`select coalesce(sum(to_fund),0) as f, coalesce(sum(to_investors),0) as i from payout_runs where series_id = $1 and status = 'approved'`, [seriesId])).rows[0];
      const plan = planPayout({
        holdings: holdings.map((h: any) => ({ orgId: h.org_id, units: BigInt(h.units) })), investorTotalPerUnit: BigInt(s.investor_total_per_unit), spreadPerUnit: BigInt(s.spread_per_unit),
        collectedTotal: collected, paid: { fund: BigInt(prev.f), investors: BigInt(prev.i) }, order: s.waterfall_order,
      });
      const id = uuidv7();
      await q.query(
        `insert into payout_runs (id, series_id, kind, final, collected_total, to_fund, to_investors, per_unit, prepared_by) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [id, seriesId, kind, kind === "maturity" || final || plan.fullyRepaid, collected.toString(), plan.toFund.toString(), plan.toInvestors.toString(), plan.perUnit.toString(), req.user!.id],
      );
      for (const l of plan.lines) await q.query(`insert into payout_lines (id, run_id, org_id, units, amount) values ($1,$2,$3,$4,$5)`, [uuidv7(), id, l.orgId, l.units.toString(), l.amount.toString()]);
      await closeWorkflowTasks(q, "series", seriesId, req.user!.id);
      await staffTask(q, { title: `تأیید پرداخت ${kind === "maturity" ? "سررسید" : "وصولی نکول"} ${s.series_code}`, linkedType: "payout_run", linkedId: id, role: "fund_manager", key: "payout.approve", dueInHours: 24 });
      await this.audit.append(q, { ...actor(req), orgId: s.applicant_org_id, action: "payout.prepared", entityType: "payout_run", entityId: id, after: { kind, to_fund: plan.toFund.toString(), to_investors: plan.toInvestors.toString(), per_unit: plan.perUnit.toString() } });
      return this.runView(q, id);
    });
  }

  private async runView(q: Queryable, id: string) {
    const r = (await q.query(`select * from payout_runs where id = $1`, [id])).rows[0];
    const lines = (await q.query(`select l.org_id, o.legal_name, l.units, l.amount from payout_lines l join orgs o on o.id = l.org_id where l.run_id = $1 order by o.legal_name`, [id])).rows;
    return { ...r, collected_total: String(r.collected_total), to_fund: String(r.to_fund), to_investors: String(r.to_investors), per_unit: String(r.per_unit), lines: lines.map((l: any) => ({ ...l, units: String(l.units), amount: String(l.amount) })) };
  }

  /** The fund manager approves: the spread to the fund, each holder credited, and (maturity or final) tokens burned. */
  async approvePayout(req: AppRequest, runId: string) {
    return this.db.tx(async (q) => {
      const r = (await q.query(`select * from payout_runs where id = $1 for update`, [runId])).rows[0];
      if (!r) throw Errors.notFound("Payout run");
      if (r.prepared_by === req.user!.id) throw err.makerChecker();
      transition("payout_run", PAYOUT_RUN, r.status as PayoutRunStatus, "approved");
      const s = await this.lockSeries(q, r.series_id);
      if ((s.status === "matured" ? "maturity" : "default_distribution") !== r.kind) throw err.state("Approving this run", s.status);
      // the collection must still match what the run was prepared on
      if ((await this.repaid(q, s.id)) !== BigInt(r.collected_total)) throw new ApiError(409, "COLLECTION_CHANGED", "More was collected since the run was prepared", "از زمان تهیه، مبلغ وصولی تغییر کرده است؛ پرداخت را دوباره تهیه کنید.");
      const pool = await this.repayAcct(q, s.id);
      let spreadEntry: string | null = null;
      if (BigInt(r.to_fund) > 0n) {
        const amt = BigInt(r.to_fund);
        spreadEntry = (await this.ledger.post(q, {
          entryType: "fund_spread", refType: "payout_run", refId: r.id, postedBy: req.user!.id, idempotencyKey: `spread:${r.id}`,
          description: `سهم صندوق ${s.series_code}`, lines: [{ account: pool, amount: amt }, { account: await this.ledger.account(q, "fund_revenue_spread"), amount: -amt }],
        })).entryId;
      }
      const lines = (await q.query(`select * from payout_lines where run_id = $1 for update`, [r.id])).rows;
      for (const l of lines) {
        const amt = BigInt(l.amount);
        if (amt <= 0n) continue;
        const { entryId } = await this.ledger.post(q, {
          entryType: "payout", refType: "payout_line", refId: l.id, postedBy: req.user!.id, idempotencyKey: `payout:${l.id}`,
          description: `${r.kind === "maturity" ? "سررسید" : "پرداخت وصولی"} ${s.series_code}`, lines: [{ account: pool, amount: amt }, { account: await this.ledger.account(q, "org_available", l.org_id), amount: -amt }],
        });
        await q.query(`update payout_lines set journal_entry_id = $2 where id = $1`, [l.id, entryId]);
        await this.notifications.notify(q, { to: { orgId: l.org_id, orgRoles: ["org_admin", "approver"] }, event: "payout.credited", params: { code: s.series_code, amount: amt.toString() }, dedupeKey: `payout:${l.id}` });
      }
      await q.query(`update payout_runs set status = 'approved', approved_by = $2, approved_at = now(), spread_entry_id = $3 where id = $1`, [r.id, req.user!.id, spreadEntry]);
      if (r.final) {
        if (s.status === "matured") await this.moveSeries(q, s, "paid_out", req.user!.id, "maturity payout approved");
        await this.queueBurn(q, s);
        // the repaid financing gives its part of the credit limit back (FR-PAY-3)
        if (r.kind === "maturity") {
          await q.query(`update limit_usages set active = false, released_by = $2, released_at = now(), release_reason = 'series repaid' where source_type = 'application' and source_id = $1 and active`, [s.application_id, req.user!.id]);
        }
      }
      await closeWorkflowTasks(q, "payout_run", r.id, req.user!.id);
      await this.audit.append(q, { ...actor(req), orgId: s.applicant_org_id, action: "payout.approved", entityType: "payout_run", entityId: r.id, after: { final: r.final } });
      return this.runView(q, r.id);
    });
  }

  private async queueBurn(q: Queryable, s: any) {
    const holdings = (await q.query(`select h.org_id, h.units, w.address from holdings h join wallets w on w.org_id = h.org_id where h.series_id = $1 and h.units > 0 order by h.org_id`, [s.id])).rows;
    let supply = BigInt(s.issued_units);
    for (let i = 0; i < holdings.length; i += BATCH) {
      const part = holdings.slice(i, i + BATCH);
      supply -= part.reduce((a: bigint, h: any) => a + BigInt(h.units), 0n);
      const txId = await this.queueChain(q, s.id, { kind: "burn_batch", seriesIdHash: s.series_id_hash, from: part.map((h: any) => h.address), amounts: part.map((h: any) => String(h.units)), supplyAfter: supply.toString() }, `burn:${s.id}:${i / BATCH}`);
      for (const h of part) await q.query(`insert into unit_movements (id, series_id, org_id, delta, kind, ref_type, ref_id, chain_tx_id) values ($1,$2,$3,$4,'burn','series',$2,$5)`, [uuidv7(), s.id, h.org_id, `-${h.units}`, txId]);
    }
  }

  async cancelPayout(req: AppRequest, runId: string) {
    return this.db.tx(async (q) => {
      const r = (await q.query(`select * from payout_runs where id = $1 for update`, [runId])).rows[0];
      if (!r) throw Errors.notFound("Payout run");
      transition("payout_run", PAYOUT_RUN, r.status as PayoutRunStatus, "cancelled");
      await q.query(`update payout_runs set status = 'cancelled' where id = $1`, [runId]);
      await closeWorkflowTasks(q, "payout_run", runId, req.user!.id);
      await this.audit.append(q, { ...actor(req), action: "payout.cancelled", entityType: "payout_run", entityId: runId });
      return this.runView(q, runId);
    });
  }

  /** FR-PAY-4/5: after maturity with a shortfall, the fund manager declares default; recoveries are paid in runs. */
  async declareDefault(req: AppRequest, seriesId: string, reason: string) {
    return this.db.tx(async (q) => {
      const s = await this.lockSeries(q, seriesId);
      if (s.status !== "matured") throw err.state("Declaring default", s.status);
      if ((await this.repaid(q, seriesId)) >= this.due(s)) throw new ApiError(409, "FULLY_REPAID", "The company has repaid in full", "بدهی شرکت کامل پرداخت شده است.");
      await q.query(`update series set defaulted_by = $2, defaulted_at = now(), default_reason = $3 where id = $1`, [seriesId, req.user!.id, reason]);
      await this.moveSeries(q, s, "defaulted", req.user!.id, reason);
      await staffTask(q, { title: `نکول ${s.series_code}: پیگیری تضامین شرکت طرح`, description: reason, linkedType: "series", linkedId: seriesId, role: "compliance_officer", key: "series.default", priority: "p0" });
      const holders = (await q.query(`select org_id from holdings where series_id = $1 and units > 0`, [seriesId])).rows;
      for (const h of holders) await this.notifications.notify(q, { to: { orgId: h.org_id, orgRoles: ["org_admin", "approver"] }, event: "series.defaulted", params: { code: s.series_code }, dedupeKey: `default:${seriesId}:${h.org_id}` });
      await this.notifications.notify(q, { to: { orgId: s.applicant_org_id, orgRoles: ["org_admin", "approver"] }, event: "series.defaulted_company", params: { code: s.series_code } });
      await this.audit.append(q, { ...actor(req), orgId: s.applicant_org_id, action: "series.defaulted", entityType: "series", entityId: seriesId, after: { reason } });
      return { id: seriesId, status: s.status };
    });
  }

  // ------------------------------------------------------------------ views
  async staffDetail(id: string) {
    const s = (await this.db.query(`select * from series where id = $1`, [id])).rows[0];
    if (!s) throw Errors.notFound("Series");
    return this.staffIssuance(this.db, s);
  }

  async staffIssuance(q: Queryable, s: any) {
    const disb = (await q.query(`select * from disbursements where series_id = $1 order by created_at desc`, [s.id])).rows;
    const runs = (await q.query(`select id from payout_runs where series_id = $1 order by created_at desc`, [s.id])).rows;
    const accounts = (await q.query(`select id, iban, bank_name from bank_accounts where org_id = $1 and status = 'verified' order by created_at`, [s.applicant_org_id])).rows;
    const chain = (await q.query(`select id, purpose, status, tx_hash, attempts, last_error from chain_txs where ref_type = 'series' and ref_id = $1 order by created_at`, [s.id])).rows;
    const holders = (await q.query(`select h.org_id, o.legal_name, h.units from holdings h join orgs o on o.id = h.org_id where h.series_id = $1 and h.units > 0 order by o.legal_name`, [s.id])).rows;
    const escrow = s.issued_at ? (await this.ledger.balance(q, await this.escrow(q, s.id))).toString() : "0";
    const pool = s.issued_at ? (await this.ledger.balance(q, await this.repayAcct(q, s.id))).toString() : "0";
    const out: any[] = [];
    for (const r of runs) out.push(await this.runView(q, r.id));
    return {
      issue_date: s.issue_date ? isoOf(s.issue_date) : null, maturity_date: s.maturity_date ? isoOf(s.maturity_date) : null, issued_units: s.issued_units ? String(s.issued_units) : null,
      issued_amount: s.issued_amount ? String(s.issued_amount) : null, investor_total_per_unit: s.investor_total_per_unit ? String(s.investor_total_per_unit) : null,
      applicant_total_per_unit: s.applicant_total_per_unit ? String(s.applicant_total_per_unit) : null, spread_per_unit: s.spread_per_unit ? String(s.spread_per_unit) : null,
      waterfall_order: s.waterfall_order, token_address: s.token_address, token_symbol: s.token_symbol, default_reason: s.default_reason,
      due: s.issued_at ? this.due(s).toString() : null, repaid: (await this.repaid(q, s.id)).toString(), escrow_balance: escrow, repayment_balance: pool,
      disbursements: disb.map((d: any) => ({ id: d.id, amount: String(d.amount), destination_iban: d.destination_iban, status: d.status, prepared_by: d.prepared_by, approved_by: d.approved_by, jibit_state: d.jibit_state, bank_reference: d.bank_reference, closed_reason: d.closed_reason, created_at: d.created_at })),
      payout_runs: out, applicant_accounts: accounts, chain_txs: chain, holders: holders.map((h: any) => ({ ...h, units: String(h.units) })),
    };
  }

  /** The company's holdings and the payouts it received (doc 09 S16, S20). */
  async portfolio(req: AppRequest) {
    const orgId = req.org!.id;
    const h = (await this.db.query(
      `select s.series_code, s.title, s.status, s.maturity_date, s.investor_total_per_unit, s.terms, h.units
       from holdings h join series s on s.id = h.series_id where h.org_id = $1 order by s.maturity_date`, [orgId])).rows;
    const pending = (await this.db.query(
      `select s.series_code, sum(m.delta) as units from unit_movements m join series s on s.id = m.series_id where m.org_id = $1 and m.kind = 'mint' and m.status = 'pending' group by s.series_code`, [orgId])).rows;
    const paid = (await this.db.query(
      `select s.series_code, r.kind, l.units, l.amount, r.approved_at from payout_lines l join payout_runs r on r.id = l.run_id join series s on s.id = r.series_id
       where l.org_id = $1 and r.status = 'approved' order by r.approved_at desc`, [orgId])).rows;
    return {
      holdings: h.map((x: any) => ({ series_code: x.series_code, title: x.title, status: x.status, units: String(x.units), maturity_date: x.maturity_date ? isoOf(x.maturity_date) : null,
        investor_rate: x.terms.investor_rate, expected_payout: x.investor_total_per_unit ? (BigInt(x.investor_total_per_unit) * BigInt(x.units)).toString() : null })),
      minting: pending.map((x: any) => ({ series_code: x.series_code, units: String(x.units) })),
      payouts: paid.map((x: any) => ({ series_code: x.series_code, kind: x.kind, units: String(x.units), amount: String(x.amount), at: x.approved_at })),
    };
  }
}

const isoOf = (d: unknown) => (d instanceof Date ? d.toISOString() : String(d)).slice(0, 10);
