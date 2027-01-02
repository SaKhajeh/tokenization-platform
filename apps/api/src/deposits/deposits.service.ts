/**
 * Deposits into the fund's collection account through Jibit Cobank (plan/04 §2.3).
 *
 * Each org transfers from its own verified bank account using its payment ID (شناسه پرداخت). The poll job reads
 * Jibit's "waiting for verify" list and decides each record:
 *
 *   accept  — known payment ID, org KYB valid and active, source IBAN is one of the org's verified accounts,
 *             and Jibit's KYT says the source account belongs to the payer → verify → credit org_available.
 *   hold    — known payment ID but any other check fails → "to be decided" at Jibit → suspense + compliance task.
 *   refund  — unknown payment ID → full refund to the sender. Nothing is credited.
 *
 * Where the collection account has no payment IDs (cfg.collection.match = source_account), the company is found by the
 * verified account the money came from, with the same checks; a transfer from an unknown account is held for a person
 * who picks the company or sends it back. Nothing is sent back by itself.
 *
 * The decision is stored first, then Jibit is called, then the ledger is posted. If Jibit or the DB fails midway,
 * the next poll finishes the same decision; ledger posting is idempotent per Jibit reference number.
 */
import { Inject, Injectable, Logger } from "@nestjs/common";
import { DB, type Db, type Queryable } from "../db/db.js";
import { CONFIG } from "../common/tokens.js";
import type { AppConfig } from "../config.js";
import { AuditService } from "../audit/audit.service.js";
import { FundAccountsService } from "../fund/accounts.service.js";
import { LedgerService } from "../ledger/ledger.service.js";
import { COBANK, type CobankProvider, DepositRecord } from "../integrations/cobank.js";
import { ApiError, Errors } from "../common/errors.js";
import { actor, type AppRequest } from "../common/context.js";
import { uuidv7 } from "../common/ids.js";
import { closeWorkflowTasks, staffTask } from "../common/workflow.js";
import { withLease } from "../common/lease.js";
import { NotificationsService } from "../notifications/notifications.service.js";

const PAGE = 50;
const MAX_PAGES = 20;

export const kybRequired = () =>
  new ApiError(403, "KYB_REQUIRED", "Company verification (KYB) must be approved first", "ابتدا احراز هویت شرکت باید تأیید شود.");

const maskIban = (iban: string | null) => (iban ? `${iban.slice(0, 4)}…${iban.slice(-4)}` : null);

@Injectable()
export class DepositsService {
  private readonly log = new Logger("deposits");

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly cfg: AppConfig,
    @Inject(COBANK) private readonly cobank: CobankProvider,
    private readonly ledger: LedgerService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly accounts: FundAccountsService,
  ) {}

  /** The org's payment ID on the collection IBAN; created once. */
  async ensurePayId(orgId: string): Promise<string | null> {
    const main = await this.accounts.mainIn();
    if (main.deposit_match !== "pay_id") return null;
    const cur = (await this.db.query(`select deposit_id from orgs where id = $1`, [orgId])).rows[0];
    if (cur?.deposit_id) return cur.deposit_id;
    const payId = await this.cobank.createPayId(main.iban);
    const set = await this.db.query(`update orgs set deposit_id = $2 where id = $1 and deposit_id is null returning deposit_id`, [orgId, payId]);
    if (set.rows[0]) {
      await this.audit.append(this.db, { actorType: "system", orgId, action: "org.payment_id_assigned", entityType: "org", entityId: orgId, after: { deposit_id: payId } });
      return payId;
    }
    return (await this.db.query(`select deposit_id from orgs where id = $1`, [orgId])).rows[0].deposit_id; // lost a race
  }

  private async kybValid(orgId: string) {
    const r = await this.db.query(`select 1 from orgs where id = $1 and status = 'active' and kyb_expires_at > now()`, [orgId]);
    return !!r.rows[0];
  }

  async instructions(req: AppRequest) {
    if (!(await this.kybValid(req.org!.id))) throw kybRequired();
    const payId = await this.ensurePayId(req.org!.id);
    const open = (await this.accounts.read()).filter((a: any) => a.receives), main = open.find((a: any) => a.main_in), name = (a: any) => (a.owner_names?.[0] as string) ?? this.cfg.collection.holderName;
    const accounts = (await this.db.query(`select iban, bank_name from bank_accounts where org_id = $1 and status = 'verified' order by created_at`, [req.org!.id])).rows;
    return {
      payment_id: payId,
      collection_iban: main.iban,
      bank_name: main.bank_name ?? this.cfg.collection.bankName,
      account_holder: name(main),
      other_accounts: open.filter((a: any) => a.id !== main.id).map((a: any) => ({ iban: a.iban, bank_name: a.bank_name, account_holder: name(a) })),
      allowed_source_accounts: accounts.map((a: any) => ({ iban: a.iban, bank_name: a.bank_name })),
      notes_fa: [
        "واریز فقط از حساب‌های تأییدشده‌ی همین شرکت پذیرفته می‌شود.",
        ...(payId ? ["شناسه پرداخت را حتماً هنگام انتقال وارد کنید؛ واریز بدون شناسه یا با شناسه‌ی نادرست برگشت داده می‌شود."] : ["شناسه‌ی پرداخت لازم نیست؛ واریز از روی شماره‌ی حساب شما شناخته می‌شود. کارت‌به‌کارت و واریز نقدی پذیرفته نمی‌شود."]),
        "واریز از حساب دیگر تا بررسی واحد تطبیق در انتظار می‌ماند.",
      ],
    };
  }

  async listForOrg(req: AppRequest) {
    const r = await this.db.query(
      `select id, amount, status, source_iban, bank_reference_number, bank_timestamp, created_at from bank_statement_lines
       where org_id = $1 order by created_at desc limit 100`,
      [req.org!.id],
    );
    return r.rows.map((x: any) => ({
      id: x.id, amount: String(x.amount), status: x.status, source_iban: maskIban(x.source_iban),
      bank_reference: x.bank_reference_number, received_at: x.bank_timestamp ?? x.created_at,
    }));
  }

  // ------------------------------------------------------------------ poll job

  async poll() {
    const res = await withLease(this.db, "cobank.deposits.poll", 300, async () => {
      const out = { seen: 0, credited: 0, held: 0, refunded: 0, pending_retry: 0 };
      let failed: unknown = null;
      for (const a of await this.accounts.read()) {
        try {
          for (let page = 0; page < MAX_PAGES; page++) {
            const { items, hasNext } = await this.cobank.waitingForVerify(a.iban, page, PAGE, a.deposit_match);
            for (const rec of items) {
              out.seen++;
              await this.record(rec, a);
            }
            if (!hasNext) break;
          }
        } catch (e: any) { failed = e; this.log.warn(`deposits of ${a.title} could not be read: ${e?.message ?? e}`); } // the other accounts are still read
      }
      // Finish every decided-but-unfinished line (new ones and leftovers from earlier failures).
      const open = (await this.db.query(`select * from bank_statement_lines where status = 'received' and decision is not null order by created_at`)).rows;
      for (const line of open) {
        const r = await this.finish(line);
        if (r === "credited") out.credited++;
        else if (r === "suspense") out.held++;
        else if (r === "refunded") out.refunded++;
        else out.pending_retry++;
      }
      if (failed && !out.seen) throw failed;
      return out;
    });
    return res ?? { skipped: "another worker holds the lease" };
  }

  /** Stores the record (once) and our decision. */
  private async record(rec: DepositRecord, a: any) {
    if (rec.amount <= 0n) return; // only credits are deposits
    const ins = await this.db.query(
      `insert into bank_statement_lines (id, jibit_reference_number, account_iban, amount, source_iban, source_name, pay_id, kyt_status,
         merchant_status, bank_reference_number, record_type, bank_timestamp, raw, fund_account_id)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) on conflict (jibit_reference_number) do nothing returning *`,
      [uuidv7(), rec.referenceNumber, rec.accountIban || a.iban, rec.amount.toString(), rec.sourceIban, rec.sourceName, rec.payId, rec.kytStatus,
        rec.merchantVerificationStatus, rec.bankReferenceNumber, rec.recordType, rec.timestamp, JSON.stringify(rec.raw ?? {}), a.id],
    );
    const line = ins.rows[0] ?? (await this.db.query(`select * from bank_statement_lines where jibit_reference_number = $1`, [rec.referenceNumber])).rows[0];
    if (line.decision) return;

    let decision: "accept" | "hold" | "refund";
    let reason: string;
    let transfer: string | null = null;
    const bySource = a.deposit_match === "source_account";
    // money from an account of the fund itself (doc 10 C32)
    const own = rec.sourceIban ? (await this.db.query(`select id, (receives or pays) as on_platform from fund_accounts where iban = $1 and status in ('active','disabled') order by status limit 1`, [rec.sourceIban])).rows[0] : null;
    // an account is registered for one company only (bank_accounts), so its owner is certain
    let org = own ? null : bySource
      ? rec.sourceIban ? (await this.db.query(`select o.id, o.status, o.kyb_expires_at from bank_accounts a join orgs o on o.id = a.org_id where a.iban = $1 and a.status = 'verified'`, [rec.sourceIban])).rows[0] : null
      : rec.payId ? (await this.db.query(`select id, status, kyb_expires_at from orgs where deposit_id = $1`, [rec.payId])).rows[0] : null;
    if (own?.on_platform) {
      transfer = await this.internal(rec.amount, a.id, own.id);
      decision = transfer ? "accept" : "hold";
      reason = transfer ? "fund_internal_transfer" : "fund_account_no_transfer";
    } else if (own) {
      org = (await this.db.query(`select id from orgs where org_kind = 'fund' limit 1`)).rows[0] ?? null;
      decision = org && rec.kytStatus === "MATCH_IBAN_AND_NATIONAL_ID" ? "accept" : "hold";
      reason = decision === "accept" ? "fund_own_account" : org ? `kyt_${String(rec.kytStatus).toLowerCase()}` : "no_fund_org";
    } else if (!org && bySource) {
      decision = "hold";
      reason = rec.sourceIban ? "unknown_source_account" : "no_source_account";
    } else if (!org) {
      decision = "refund";
      reason = rec.payId ? "unknown_payment_id" : "no_payment_id";
    } else if (!(org.status === "active" && org.kyb_expires_at && new Date(org.kyb_expires_at) > new Date())) {
      decision = "hold";
      reason = "kyb_not_valid_or_org_inactive";
    } else {
      const acct = rec.sourceIban
        ? (await this.db.query(`select 1 from bank_accounts where org_id = $1 and iban = $2 and status = 'verified'`, [org.id, rec.sourceIban])).rows[0]
        : null;
      if (!acct) {
        decision = "hold";
        reason = "source_account_not_verified";
      } else if (rec.kytStatus !== "MATCH_IBAN_AND_NATIONAL_ID") {
        decision = "hold";
        reason = `kyt_${String(rec.kytStatus).toLowerCase()}`;
      } else {
        decision = "accept";
        reason = "all_checks_passed";
      }
    }
    await this.db.query(`update bank_statement_lines set decision=$2, decision_reason=$3, org_id=$4, fund_transfer_id=$5, updated_at=now() where id=$1 and decision is null`, [
      line.id, decision, reason, org?.id ?? null, transfer,
    ]);
  }
  /** The transfer between two accounts of the fund that this money is, if one is still expected there. */
  private async internal(amount: bigint, to: string, from: string | null): Promise<string | null> {
    return (await this.db.query(
      `select t.id from fund_transfers t where t.kind = 'internal' and t.status in ('sent','completed') and t.arrived_at is null and t.to_account_id = $1 and t.amount = $2 and ($3::uuid is null or t.from_account_id = $3::uuid)
         and not exists (select 1 from bank_statement_lines l where l.fund_transfer_id = t.id) order by t.seq limit 1`, [to, amount.toString(), from])).rows[0]?.id ?? null;
  }

  /** The fund's account a deposit came into, and Jibit's list it is in. */
  private async accountOf(line: any) { return line.fund_account_id ? this.accounts.get(this.db, line.fund_account_id) : (await this.accounts.mainIn())!; }
  /** Money between two accounts of the fund has arrived. */
  private async arrive(q: Queryable, line: any, debit: string, x: { account: string; key: string; by: string | null }): Promise<string> {
    const amount = BigInt(line.amount);
    const { entryId } = await this.ledger.post(q, { entryType: "fund_internal_arrived", refType: "fund_transfer", refId: line.fund_transfer_id, postedBy: x.by, idempotencyKey: x.key, description: "رسیدن انتقال بین حساب‌های صندوق", lines: [{ account: debit, amount }, { account: x.account, amount: -amount }] });
    await q.query(`update fund_transfers set arrived_at = now(), updated_at = now() where id = $1`, [line.fund_transfer_id]);
    await this.audit.append(q, { ...(x.by ? { actorType: "staff" as const, actorId: x.by } : { actorType: "system" as const }), action: "fund_transfer.arrived", entityType: "fund_transfer", entityId: line.fund_transfer_id, after: { line: line.id } });
    return entryId;
  }

  /** Executes the stored decision at Jibit, then books it. Returns the new status, or null to retry later. */
  private async finish(line: any): Promise<string | null> {
    const { iban, deposit_match: match } = await this.accountOf(line);
    try {
      if (!line.jibit_action_done) {
        if (line.decision === "accept") await this.cobank.verify(iban, line.jibit_reference_number, match);
        else if (line.decision === "hold") await this.cobank.toBeDecided(iban, line.jibit_reference_number, match);
        else await this.cobank.fullRefund(iban, line.jibit_reference_number, match);
        await this.db.query(`update bank_statement_lines set jibit_action_done = true, updated_at = now() where id = $1`, [line.id]);
      }
    } catch (e: any) {
      this.log.warn(`Cobank ${line.decision} ${line.jibit_reference_number} failed, will retry: ${e?.message ?? e}`);
      return null;
    }
    const amount = BigInt(line.amount);
    return this.db.tx(async (q) => {
      const fresh = (await q.query(`select status from bank_statement_lines where id = $1 for update`, [line.id])).rows[0];
      if (fresh.status !== "received") return fresh.status;
      const bank = await this.accounts.bank(q, line.fund_account_id);
      if (line.decision === "accept" && line.fund_transfer_id) {
        const entryId = await this.arrive(q, line, bank, { account: await this.ledger.account(q, "bank_transit"), key: `deposit:${line.jibit_reference_number}`, by: null });
        await q.query(`update bank_statement_lines set status='credited', journal_entry_id=$2, updated_at=now() where id=$1`, [line.id, entryId]);
        return "credited";
      }
      if (line.decision === "accept") {
        const avail = await this.ledger.account(q, "org_available", line.org_id);
        const { entryId } = await this.ledger.post(q, {
          entryType: "deposit", refType: "bank_statement_line", refId: line.id, idempotencyKey: `deposit:${line.jibit_reference_number}`,
          description: `واریز شناسه‌دار ${line.bank_reference_number ?? ""}`.trim(),
          lines: [{ account: bank, amount }, { account: avail, amount: -amount }],
        });
        await q.query(`update bank_statement_lines set status='credited', journal_entry_id=$2, updated_at=now() where id=$1`, [line.id, entryId]);
        await this.notifications.notify(q, { to: { orgId: line.org_id }, event: "deposit.credited", params: { amount: String(amount) }, dedupeKey: `deposit:${line.id}` });
        await this.audit.append(q, { actorType: "system", orgId: line.org_id, action: "deposit.credited", entityType: "bank_statement_line", entityId: line.id, after: { amount: String(amount) } });
        return "credited";
      }
      if (line.decision === "hold") {
        const susp = await this.ledger.account(q, "suspense");
        const { entryId } = await this.ledger.post(q, {
          entryType: "deposit_suspense", refType: "bank_statement_line", refId: line.id, idempotencyKey: `deposit:${line.jibit_reference_number}`,
          description: `واریز در انتظار بررسی (${line.decision_reason})`,
          lines: [{ account: bank, amount }, { account: susp, amount: -amount }],
        });
        await q.query(`update bank_statement_lines set status='suspense', journal_entry_id=$2, updated_at=now() where id=$1`, [line.id, entryId]);
        await staffTask(q, {
          title: "واریز نیازمند بررسی", description: `${line.decision_reason} · مبلغ ${amount} ریال · مرجع ${line.jibit_reference_number}`,
          linkedType: "bank_statement_line", linkedId: line.id, role: "compliance_officer", key: "deposit.review", dueInHours: 24, priority: "p0",
        });
        if (line.org_id)
          await this.notifications.notify(q, { to: { orgId: line.org_id, orgRoles: ["org_admin"] }, event: "deposit.held", params: { amount: String(amount) }, dedupeKey: `deposit:${line.id}` });
        await this.audit.append(q, { actorType: "system", orgId: line.org_id, action: "deposit.held", entityType: "bank_statement_line", entityId: line.id, after: { amount: String(amount), reason: line.decision_reason } });
        return "suspense";
      }
      await q.query(`update bank_statement_lines set status='refunded', updated_at=now() where id=$1`, [line.id]);
      await this.audit.append(q, { actorType: "system", orgId: line.org_id, action: "deposit.refunded", entityType: "bank_statement_line", entityId: line.id, after: { amount: String(amount), reason: line.decision_reason } });
      return "refunded";
    });
  }

  // ------------------------------------------------------------------ compliance side

  async lines(status?: string) {
    const r = await this.db.query(
      `select l.id, l.jibit_reference_number, l.amount, l.source_iban, l.source_name, l.pay_id, l.kyt_status, l.decision, l.decision_reason,
              l.status, l.org_id, o.legal_name, l.bank_timestamp, l.created_at, l.resolved_at
       from bank_statement_lines l left join orgs o on o.id = l.org_id
       where ($1::text is null or l.status = $1) order by l.created_at desc limit 200`,
      [status ?? null],
    );
    return r.rows.map((x: any) => ({ ...x, amount: String(x.amount) }));
  }

  /** The companies a held deposit can be credited to. */
  async companies() {
    return (await this.db.query(`select id, legal_name, national_id from orgs where status = 'active' and kyb_expires_at > now() order by legal_name`)).rows;
  }

  /** Clears a held deposit: credit it to an org, or send it back. */
  async resolve(req: AppRequest, id: string, input: { action: "credit" | "refund" | "fund" | "internal"; org_id?: string; reason: string }) {
    const line = (await this.db.query(`select * from bank_statement_lines where id = $1`, [id])).rows[0];
    if (!line) throw Errors.notFound("Deposit");
    if (line.status !== "suspense") throw new ApiError(409, "NOT_IN_SUSPENSE", "Only held deposits can be resolved", "فقط واریزهای در انتظار بررسی قابل تعیین تکلیف‌اند.");
    const orgId = input.action === "fund" ? (await this.accounts.fundOrg()).id : input.org_id ?? line.org_id;
    const { iban, deposit_match: match, id: accountId } = await this.accountOf(line);
    if (input.action === "fund" || input.action === "internal") {
      // the fund's own money, or what one account of the fund sent to another (the bank did not say who sent it)
      if (input.action === "internal") { line.fund_transfer_id = await this.internal(BigInt(line.amount), accountId, null); if (!line.fund_transfer_id) throw new ApiError(422, "NO_INTERNAL_TRANSFER", "No transfer of this amount is expected here", "انتقالی با همین مبلغ به این حساب در راه نیست."); }
      await this.cobank.verify(iban, line.jibit_reference_number, match);
    } else if (input.action === "credit") {
      if (!orgId) throw new ApiError(422, "ORG_REQUIRED", "Choose the organisation to credit", "سازمان مقصد را مشخص کنید.");
      if (!(await this.kybValid(orgId))) throw kybRequired();
      await this.cobank.verify(iban, line.jibit_reference_number, match);
    } else {
      await this.cobank.fullRefund(iban, line.jibit_reference_number, match);
    }
    const amount = BigInt(line.amount);
    return this.db.tx(async (q) => {
      const fresh = (await q.query(`select status from bank_statement_lines where id = $1 for update`, [id])).rows[0];
      if (fresh.status !== "suspense") throw new ApiError(409, "NOT_IN_SUSPENSE", "Already resolved", "قبلاً تعیین تکلیف شده است.");
      const susp = await this.ledger.account(q, "suspense");
      const credited = input.action !== "refund";
      if (input.action === "internal") {
        const arrived = (await q.query(`select arrived_at from fund_transfers where id = $1 for update`, [line.fund_transfer_id])).rows[0];
        if (arrived.arrived_at) throw new ApiError(409, "WRONG_STATE", "This transfer has already arrived", "رسیدن این انتقال قبلاً ثبت شده است.");
        const entry = await this.arrive(q, line, susp, { account: await this.ledger.account(q, "bank_transit"), key: `deposit-resolve:${line.jibit_reference_number}`, by: req.user!.id });
        await q.query(`update bank_statement_lines set status='credited', fund_transfer_id=$2, resolved_by=$3, resolved_at=now(), decision_reason = decision_reason || ' → ' || $4, journal_entry_id=$5, updated_at=now() where id=$1`, [id, line.fund_transfer_id, req.user!.id, input.reason, entry]);
        await closeWorkflowTasks(q, "bank_statement_line", id, req.user!.id);
        await this.audit.append(q, { ...actor(req), action: "deposit.suspense_credited", entityType: "bank_statement_line", entityId: id, after: { amount: String(amount), reason: input.reason, fund_transfer: line.fund_transfer_id } });
        return { id, status: "credited" };
      }
      const other = credited ? await this.ledger.account(q, "org_available", orgId) : await this.accounts.bank(q, line.fund_account_id);
      const { entryId } = await this.ledger.post(q, {
        entryType: credited ? "suspense_credited" : "suspense_refunded",
        refType: "bank_statement_line", refId: id, postedBy: req.user!.id, idempotencyKey: `deposit-resolve:${line.jibit_reference_number}`,
        description: input.reason,
        lines: [{ account: susp, amount }, { account: other, amount: -amount }],
      });
      const status = credited ? "credited" : "refunded";
      await q.query(
        `update bank_statement_lines set status=$2, org_id=$3, resolved_by=$4, resolved_at=now(), decision_reason = decision_reason || ' → ' || $5,
         journal_entry_id=$6, updated_at=now() where id=$1`,
        [id, status, orgId ?? null, req.user!.id, input.reason, entryId],
      );
      await closeWorkflowTasks(q, "bank_statement_line", id, req.user!.id);
      if (orgId)
        await this.notifications.notify(q, {
          to: { orgId }, event: status === "credited" ? "deposit.credited" : "deposit.refunded", params: { amount: String(amount) }, dedupeKey: `deposit-resolved:${id}`,
        });
      await this.audit.append(q, { ...actor(req), orgId: orgId ?? null, action: `deposit.suspense_${status}`, entityType: "bank_statement_line", entityId: id, after: { amount: String(amount), reason: input.reason } });
      return { id, status };
    });
  }
}
