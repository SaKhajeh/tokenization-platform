/**
 * The fund's wallet (doc 10 C33): what belongs to the fund and what it keeps for others, every movement, and the fund's
 * own transfers.
 *
 *   prepared   the finance officer writes the order (reason; a document when it goes to someone else or records what the
 *              bank did by itself)
 *   approved   the finance manager or the fund manager approves with an SMS code — never the preparer. Money that leaves is
 *              held; `to_wallet` and the records are complete here
 *   sent       the finance officer sends it through Jibit Cobank (track id = the transfer's id; before the transaction)
 *   completed  the bank confirmed it. Between two accounts of the fund the money is «in transit» until the other account
 *              shows it
 *   failed / cancelled → the held money is back where it was; reverted → the bank sent it back after confirming
 */
import { Inject, Injectable, Logger } from "@nestjs/common";
import { FUND_TRANSFER, goesToBank, transition, type FundPocket, type FundTransferKind, type FundTransferStatus } from "@tp/domain";
import { DB, type Db, type Queryable } from "../db/db.js";
import { AuditService } from "../audit/audit.service.js";
import { LedgerService } from "../ledger/ledger.service.js";
import { ApiError, Errors } from "../common/errors.js";
import { actor, type AppRequest } from "../common/context.js";
import { uuidv7 } from "../common/ids.js";
import { normalizeIban } from "../common/validators.js";
import { tehranToday } from "../applications/applications.service.js";
import { closeWorkflowTasks, staffTask } from "../common/workflow.js";
import { withLease } from "../common/lease.js";
import { CONFIG } from "../common/tokens.js";
import type { AppConfig } from "../config.js";
import { ALLOWED_MIME } from "../documents/documents.service.js";
import { STORAGE, type ObjectStorage } from "../integrations/providers.js";
import { COBANK, type CobankProvider, type SettlementStatus, type TransferType } from "../integrations/cobank.js";
import { REGISTRY, type RegistryProvider } from "../integrations/registry.js";
import { IssuanceService } from "../offerings/issuance.service.js";
import { FundAccountsService } from "./accounts.service.js";

const big = (x: unknown) => BigInt(String(x ?? "0"));
const bankCode = (iban: string) => iban.slice(4, 7);
const E = {
  iban: () => new ApiError(422, "IBAN_INVALID", "Invalid IBAN", "شماره شبا معتبر نیست."),
  notFound: () => new ApiError(422, "IBAN_NOT_FOUND", "The bank does not know this IBAN", "بانک این شبا را نمی‌شناسد."),
  inactive: () => new ApiError(422, "IBAN_NOT_ACTIVE", "The account is not active", "این حساب در بانک فعال نیست."),
  own: () => new ApiError(422, "USE_INTERNAL", "This is an account of the fund on the platform", "این حساب، حساب خود صندوق در پلتفرم است؛ «انتقال بین حساب‌های صندوق» را انتخاب کنید."),
  account: () => new ApiError(422, "ACCOUNT_INVALID", "Choose an active account of the fund", "یکی از حساب‌های فعال صندوق را انتخاب کنید."),
  same: () => new ApiError(422, "SAME_ACCOUNT", "Choose two different accounts", "دو حساب متفاوت انتخاب کنید."),
  balance: (left: bigint) => new ApiError(409, "INSUFFICIENT_BALANCE", "Not enough money there", "موجودی برای این مبلغ کافی نیست.", { available: left.toString() }),
  bankShort: (left: bigint) => new ApiError(409, "ACCOUNT_SHORT", "The bank account does not hold enough", "موجودی این حساب بانکی کافی نیست.", { available: left.toString() }),
  document: () => new ApiError(422, "DOCUMENT_REQUIRED", "Attach a document", "سند این پرداخت را بارگذاری کنید."),
  future: () => new ApiError(422, "DATE_IN_FUTURE", "The date cannot be in the future", "تاریخ نمی‌تواند در آینده باشد."),
  self: () => new ApiError(403, "SELF_APPROVAL", "The preparer cannot approve", "ثبت‌کننده نمی‌تواند همان مورد را تأیید کند."),
  state: (s: string) => new ApiError(409, "WRONG_STATE", `Not possible in state ${s}`, "این کار در وضعیت فعلی ممکن نیست."),
  disabled: () => new ApiError(503, "TRANSFERS_DISABLED", "Transfers are off until tested with Jibit", "ارسال پول تا پایان آزمایش اتصال به جیبیت خاموش است."),
  limit: (d: bigint, m: bigint) => new ApiError(409, "TRANSFER_LIMIT", "Above the account's transfer limit", "مبلغ از سقف انتقال روزانه یا ماهانه‌ی حساب بیشتر است.", { daily: d.toString(), monthly: m.toString() }),
  mime: () => new ApiError(422, "MIME_NOT_ALLOWED", "File type not allowed", "این نوع فایل پذیرفته نمی‌شود."),
  upload: () => new ApiError(422, "UPLOAD_INCOMPLETE", "The file did not arrive", "بارگذاری فایل کامل نشد."),
};
export type PrepareInput =
  | { kind: "out"; pocket: FundPocket; amount: string; payee_iban?: string; to_account_id?: string; payee_name?: string; reason: string; reference?: string | null; document_id?: string | null }
  | { kind: "internal"; from_account_id: string; to_account_id: string; amount: string; reason: string }
  | { kind: "to_wallet"; amount: string; reason: string }
  | { kind: "record_in" | "record_out"; account_id: string; pocket?: FundPocket; amount: string; happened_on: string; reason: string; reference?: string | null; document_id: string };
const POCKET_KIND: Record<Exclude<FundPocket, "wallet">, string> = { income: "fund_revenue_services", vat: "vat_payable", platform: "platform_revenue_services" };

@Injectable()
export class FundWalletService {
  private readonly log = new Logger("fund-wallet");
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly cfg: AppConfig,
    @Inject(COBANK) private readonly cobank: CobankProvider,
    @Inject(REGISTRY) private readonly registry: RegistryProvider,
    @Inject(STORAGE) private readonly storage: ObjectStorage,
    private readonly ledger: LedgerService,
    private readonly audit: AuditService,
    private readonly accounts: FundAccountsService,
    private readonly issuance: IssuanceService,
  ) {}

  private async pocket(q: Queryable, p: FundPocket) {
    return p === "wallet" ? this.ledger.account(q, "org_available", (await this.accounts.fundOrg(q)).id) : this.ledger.account(q, POCKET_KIND[p]);
  }
  private async hold(q: Queryable) { return this.ledger.account(q, "org_withdrawal_hold", (await this.accounts.fundOrg(q)).id); }

  // ------------------------------------------------------------------ what there is
  async overview() {
    const fund = await this.accounts.fundOrg();
    const accounts = await this.accounts.list();
    const r = (await this.db.query(
      `select a.kind, (a.owner_id is not distinct from $1::uuid) as own, coalesce(sum(b.balance), 0)::text as s from ledger_accounts a left join account_balances b on b.account_id = a.id group by 1, 2`, [fund.id])).rows;
    const of = (kind: string, own?: boolean) => r.filter((x: any) => x.kind === kind && (own === undefined || x.own === own)).reduce((n: bigint, x: any) => n + big(x.s), 0n);
    const inv = await this.issuance.investorDebts();
    const owned = { available: -of("org_available", true), held: -of("org_withdrawal_hold", true), income: -of("fund_revenue_services") - of("fund_revenue_spread"), vat: -of("vat_payable"), platform: -of("platform_revenue_services") };
    const kept = {
      companies: -of("org_available", false), withdrawing: -of("org_withdrawal_hold", false), subscriptions: -of("org_reserved"), raised: -of("series_escrow") - of("series_repayment"),
      guarantees: -of("org_guarantee_deposit"), unknown: -of("suspense"),
    };
    const s = (x: Record<string, bigint>) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, v.toString()]));
    return {
      fund: s(owned), kept: s(kept), bank: of("collection_bank").toString(), transit: of("bank_transit").toString(),
      investors: { owed: inv.owed, keep: inv.keep, free: inv.free, short: inv.short }, accounts,
      transfers_on: this.cfg.withdrawals.enabled,
    };
  }

  /** Every movement of one pocket or one bank account, newest first, with the balance after each. */
  async entries(f: { of: string; from?: string; to?: string; type?: string; q?: string; before?: string; limit: number }) {
    const fund = await this.accounts.fundOrg();
    const where = f.of === "wallet" ? [`a.kind = 'org_available' and a.owner_id = $1`, fund.id] : f.of === "held" ? [`a.kind = 'org_withdrawal_hold' and a.owner_id = $1`, fund.id]
      : f.of === "transit" ? [`a.kind = 'bank_transit' and $1::text is not null`, "x"] : f.of in POCKET_KIND ? [`a.kind = $1`, POCKET_KIND[f.of as keyof typeof POCKET_KIND]] : [`a.fund_account_id = $1::uuid`, f.of];
    const args = [where[1], f.from ?? null, f.to ?? null, f.type ?? null, f.q?.trim() ? `%${f.q.trim().replace(/[\\%_]/g, "\\$&")}%` : null];
    const base = `with l as (
        select l.id, l.entry_id, (case when a.normal_side = 'debit' then l.amount else -l.amount end) as amount,
               sum(case when a.normal_side = 'debit' then l.amount else -l.amount end) over (order by l.id) as balance
        from journal_lines l join ledger_accounts a on a.id = l.account_id where ${where[0]}),
      x as (select l.*, e.entry_type, e.description, e.ref_type, e.ref_id, e.posted_at, (e.posted_at at time zone 'Asia/Tehran')::date as day, coalesce(u.full_name, u.mobile) as by_name,
               (select string_agg(distinct coalesce(o.legal_name, fa.title), '، ') from journal_lines l2 join ledger_accounts a2 on a2.id = l2.account_id left join orgs o on o.id = a2.owner_id and a2.owner_type = 'org' and o.org_kind <> 'fund' left join fund_accounts fa on fa.id = a2.fund_account_id
                 where l2.entry_id = l.entry_id and l2.id <> l.id) as other
            from l join journal_entries e on e.id = l.entry_id left join users u on u.id = e.posted_by),
      y as (select * from x where ($2::date is null or day >= $2::date) and ($3::date is null or day <= $3::date) and ($4::text is null or entry_type = $4) and ($5::text is null or description ilike $5 or other ilike $5))`;
    const rows = (await this.db.query(`${base} select * from y where ($6::bigint is null or id < $6::bigint) order by id desc limit $7`, [...args, f.before ?? null, f.limit + 1])).rows;
    const t = (await this.db.query(`${base} select count(*)::int as n, coalesce(sum(amount) filter (where amount > 0), 0)::text as total_in, coalesce(-sum(amount) filter (where amount < 0), 0)::text as total_out from y`, args)).rows[0];
    const items = rows.slice(0, f.limit);
    return {
      count: t.n, total_in: t.total_in, total_out: t.total_out, next: rows.length > f.limit ? String(items[items.length - 1].id) : null,
      items: items.map((x: any) => ({ id: String(x.id), type: x.entry_type, description: x.description, other: x.other, by: x.by_name, amount: String(x.amount), balance: String(x.balance), posted_at: x.posted_at, ref_type: x.ref_type, ref_id: x.ref_id })),
    };
  }

  // ------------------------------------------------------------------ transfers
  private view(x: any) {
    return {
      id: x.id, no: Number(x.seq), kind: x.kind, pocket: x.pocket, amount: String(x.amount), from_account_id: x.from_account_id, from_title: x.from_title ?? null, to_account_id: x.to_account_id, to_title: x.to_title ?? null,
      payee_iban: x.payee_iban, payee_name: x.payee_name, payee_bank: x.payee_bank, payee_owners: x.payee_owners, reason: x.reason, reference: x.reference, happened_on: x.happened_on ? String(x.happened_on instanceof Date ? x.happened_on.toISOString() : x.happened_on).slice(0, 10) : null,
      has_document: !!x.document_id, status: x.status, prepared_by: x.prepared_by, prepared_name: x.prepared_name ?? null, approved_name: x.approved_name ?? null, sent_name: x.sent_name ?? null, created_at: x.created_at, completed_at: x.completed_at,
      arrived_at: x.arrived_at, bank_reference: x.bank_reference, fail_reason: x.fail_reason, closed_reason: x.closed_reason, jibit_state: x.jibit_state,
    };
  }
  private readonly select = `select t.*, t.happened_on::text as happened_on, f.title as from_title, o.title as to_title, coalesce(p.full_name, p.mobile) as prepared_name, coalesce(v.full_name, v.mobile) as approved_name, coalesce(s.full_name, s.mobile) as sent_name from fund_transfers t
    left join fund_accounts f on f.id = t.from_account_id left join fund_accounts o on o.id = t.to_account_id left join users p on p.id = t.prepared_by left join users v on v.id = t.approved_by left join users s on s.id = t.sent_by`;
  async transfers(open: boolean) {
    return (await this.db.query(`${this.select} where (t.status in ('prepared','approved','sent')) = $1 order by t.seq desc limit 200`, [open])).rows.map((x: any) => this.view(x));
  }
  private async one(q: Queryable, id: string) { return this.view((await q.query(`${this.select} where t.id = $1`, [id])).rows[0]); }
  private async load(q: Queryable, id: string) {
    const x = (await q.query(`select * from fund_transfers where id = $1 for update`, [id])).rows[0];
    if (!x) throw Errors.notFound("Transfer");
    return x;
  }
  private async move(q: Queryable, x: any, to: FundTransferStatus, sql = "", args: unknown[] = []) {
    transition("fund_transfer", FUND_TRANSFER, x.status as FundTransferStatus, to);
    await q.query(`update fund_transfers set status = $2, updated_at = now() ${sql} where id = $1`, [x.id, to, ...args]);
    x.status = to;
  }

  /** Who the bank says owns an account, and whether the platform knows it. */
  async payee(raw: string) {
    const iban = normalizeIban(raw);
    if (!iban) throw E.iban();
    const own = (await this.db.query(`select id, title, (receives or pays) as on_platform from fund_accounts where iban = $1 and status = 'active'`, [iban])).rows[0] ?? null;
    const company = (await this.db.query(`select o.legal_name from bank_accounts b join orgs o on o.id = b.org_id where b.iban = $1 and b.status = 'verified' and o.org_kind <> 'fund'`, [iban])).rows[0]?.legal_name ?? null;
    const info = await this.registry.ibanInfo(iban);
    if (!info) throw E.notFound();
    if (info.status !== "ACTIVE") throw E.inactive();
    return { iban, bank: info.bank, owners: info.owners, own, company };
  }
  /** People and companies paid before, latest first. */
  async payees() {
    return (await this.db.query(`select * from (select distinct on (payee_iban) payee_iban as iban, payee_name as name, payee_bank as bank, seq from fund_transfers where kind = 'out' and to_account_id is null and status = 'completed' order by payee_iban, seq desc) x order by seq desc limit 100`)).rows
      .map((x: any) => ({ iban: x.iban, name: x.name, bank: x.bank }));
  }

  async uploadUrl(req: AppRequest, input: { filename: string; mime: string; size: number }) {
    if (!(ALLOWED_MIME as readonly string[]).includes(input.mime)) throw E.mime();
    const fund = await this.accounts.fundOrg(), id = uuidv7(), key = `orgs/${fund.id}/${id}`;
    await this.db.query(`insert into documents (id, owner_type, owner_id, org_id, category, access_level, filename, mime, size_bytes, storage_key, uploaded_by) values ($1,'platform',$2,$2,'fund_transfer','internal',$3,$4,$5,$6,$7)`,
      [id, fund.id, input.filename, input.mime, input.size, key, req.user!.id]);
    return { document_id: id, upload_url: await this.storage.presignPut(key, input.mime, input.size, this.cfg.documentUrlTtlSec), method: "PUT", headers: { "content-type": input.mime } };
  }
  async uploadComplete(documentId: string, sha256: string) {
    const d = (await this.db.query(`select * from documents where id = $1 and category = 'fund_transfer'`, [documentId])).rows[0];
    if (!d) throw Errors.notFound("Document");
    const head = await this.storage.head(d.storage_key);
    if (!head || head.size !== Number(d.size_bytes)) throw E.upload();
    await this.db.query(`update documents set status = 'uploaded', sha256 = $2, uploaded_at = now() where id = $1`, [documentId, sha256]);
    return { document_id: documentId, filename: d.filename };
  }
  async file(req: AppRequest, id: string) {
    const d = (await this.db.query(`select d.* from fund_transfers t join documents d on d.id = t.document_id where t.id = $1`, [id])).rows[0];
    if (!d) throw Errors.notFound("Document");
    await this.audit.append(this.db, { ...actor(req), action: "document.viewed", entityType: "document", entityId: d.id, after: { fund_transfer: id } });
    return { url: await this.storage.presignGet(d.storage_key, d.filename, this.cfg.documentUrlTtlSec, { disposition: "inline", mime: d.mime }) };
  }

  /** What the order needs to be possible now; checked when it is written and again when it is approved. */
  private async check(q: Queryable, x: { kind: FundTransferKind; pocket: FundPocket; amount: bigint; from_account_id: string | null }) {
    if (x.kind === "out" || x.kind === "to_wallet" || x.kind === "record_out") {
      const left = await this.ledger.balance(q, await this.pocket(q, x.pocket));
      if (left < x.amount) throw E.balance(left);
    }
    if (x.kind === "internal" || x.kind === "record_out") {
      const m = (await this.accounts.money(q)).get(x.from_account_id!)!, left = m.books - m.way;
      if (left < x.amount) throw E.bankShort(left);
    }
  }

  async prepare(req: AppRequest, input: PrepareInput) {
    await this.accounts.ensure();
    const amount = BigInt(input.amount);
    const active = async (id: string, use: (a: any) => boolean) => { const a = (await this.db.query(`select * from fund_accounts where id = $1 and status = 'active'`, [id])).rows[0]; if (!a || !use(a)) throw E.account(); return a; };
    const row: any = { kind: input.kind, pocket: "wallet", amount, from: null, to: null, iban: null, name: null, bank: null, owners: [], reason: input.reason, reference: null, on: null, doc: null };
    if (input.kind === "out") {
      row.pocket = input.pocket; row.reference = input.reference ?? null; row.doc = input.document_id ?? null;
      if (input.to_account_id) {
        const a = await active(input.to_account_id, (y) => !y.receives && !y.pays);
        Object.assign(row, { to: a.id, iban: a.iban, name: a.title, bank: a.bank_name, owners: a.owner_names });
      } else {
        const p = await this.payee(input.payee_iban ?? "");
        if (p.own?.on_platform) throw E.own();
        if (!p.own && !row.doc) throw E.document();
        Object.assign(row, { to: p.own?.id ?? null, iban: p.iban, name: input.payee_name?.trim() || p.owners[0] || p.own?.title || null, bank: p.bank, owners: p.owners });
      }
    } else if (input.kind === "internal") {
      if (input.from_account_id === input.to_account_id) throw E.same();
      const from = await active(input.from_account_id, (y) => y.pays), to = await active(input.to_account_id, (y) => y.receives || y.pays);
      Object.assign(row, { from: from.id, to: to.id, iban: to.iban, name: to.title, bank: to.bank_name, owners: to.owner_names });
    } else if (input.kind === "to_wallet") row.pocket = "income";
    else {
      if (input.happened_on > tehranToday()) throw E.future();
      const a = await active(input.account_id, (y) => y.receives || y.pays);
      Object.assign(row, { [input.kind === "record_in" ? "to" : "from"]: a.id, pocket: input.kind === "record_out" ? input.pocket ?? "wallet" : "wallet", on: input.happened_on, reference: input.reference ?? null, doc: input.document_id });
    }
    return this.db.tx(async (q) => {
      if (row.doc && !(await q.query(`select 1 from documents where id = $1 and category = 'fund_transfer' and status = 'uploaded'`, [row.doc])).rows[0]) throw E.document();
      await this.check(q, { kind: row.kind, pocket: row.pocket, amount, from_account_id: row.from });
      const id = uuidv7();
      await q.query(
        `insert into fund_transfers (id, kind, pocket, amount, from_account_id, to_account_id, payee_iban, payee_name, payee_bank, payee_owners, reason, reference, happened_on, document_id, prepared_by)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
        [id, row.kind, row.pocket, amount.toString(), row.from, row.to, row.iban, row.name, row.bank, JSON.stringify(row.owners), row.reason, row.reference, row.on, row.doc, req.user!.id]);
      await staffTask(q, { title: `تأیید انتقال کیف پول صندوق${row.name ? `: ${row.name}` : ""}`, description: row.reason, linkedType: "fund_transfer", linkedId: id, role: "finance_manager", key: "fund_transfer.approve", dueInHours: 24 });
      await this.audit.append(q, { ...actor(req), action: "fund_transfer.prepared", entityType: "fund_transfer", entityId: id, after: { kind: row.kind, pocket: row.pocket, amount: amount.toString(), iban: row.iban, reason: row.reason } });
      return this.one(q, id);
    });
  }

  private post(q: Queryable, x: any, step: string, by: string | null, lines: { account: string; amount: bigint }[], description: string) {
    return this.ledger.post(q, { entryType: `fund_${x.kind}${step}`, refType: "fund_transfer", refId: x.id, postedBy: by, idempotencyKey: `fund_transfer:${x.id}:${step || "done"}`, description, lines });
  }
  private text(x: any) { return [x.payee_name, x.reason].filter(Boolean).join(" — ").slice(0, 300); }

  async approve(req: AppRequest, id: string) {
    return this.db.tx(async (q) => {
      const x = await this.load(q, id), amount = big(x.amount);
      if (x.status !== "prepared") throw E.state(x.status);
      if (x.prepared_by === req.user!.id) throw E.self();
      await this.check(q, { kind: x.kind, pocket: x.pocket, amount, from_account_id: x.from_account_id });
      const sql = ", approved_by = $3, approved_at = now()", by = req.user!.id;
      if (goesToBank(x.kind)) {
        if (x.kind === "out") {
          const { entryId } = await this.post(q, x, "_hold", by, [{ account: await this.pocket(q, x.pocket), amount }, { account: await this.hold(q), amount: -amount }], `کنار گذاشته شد: ${this.text(x)}`);
          await q.query(`update fund_transfers set hold_entry_id = $2 where id = $1`, [id, entryId]);
        }
        await this.move(q, x, "approved", sql, [by]);
      } else {
        const pocket = await this.pocket(q, x.pocket);
        const lines = x.kind === "to_wallet" ? [{ account: pocket, amount }, { account: await this.pocket(q, "wallet"), amount: -amount }]
          : x.kind === "record_in" ? [{ account: await this.accounts.bank(q, x.to_account_id), amount }, { account: pocket, amount: -amount }]
          : [{ account: pocket, amount }, { account: await this.accounts.bank(q, x.from_account_id), amount: -amount }];
        const { entryId } = await this.post(q, x, "", by, lines, this.text(x));
        await this.move(q, x, "completed", `${sql}, completed_at = now(), final_entry_id = $4`, [by, entryId]);
      }
      await closeWorkflowTasks(q, "fund_transfer", id, by);
      if (x.status === "approved") await staffTask(q, { title: `ارسال انتقال کیف پول صندوق: ${x.payee_name ?? ""}`.trim(), linkedType: "fund_transfer", linkedId: id, role: "finance_officer", key: "fund_transfer.send", dueInHours: 24 });
      await this.audit.append(q, { ...actor(req), action: "fund_transfer.approved", entityType: "fund_transfer", entityId: id, after: { amount: x.amount } });
      return this.one(q, id);
    });
  }

  private async release(q: Queryable, x: any, by: string | null, why: string) {
    if (x.kind === "out" && x.hold_entry_id) await this.post(q, x, "_release", by, [{ account: await this.hold(q), amount: big(x.amount) }, { account: await this.pocket(q, x.pocket), amount: -big(x.amount) }], `برگشت مبلغ کنارگذاشته‌شده: ${why}`);
  }
  async cancel(req: AppRequest, id: string, reason: string) {
    return this.db.tx(async (q) => {
      const x = await this.load(q, id);
      if (!["prepared", "approved"].includes(x.status)) throw E.state(x.status);
      await this.release(q, x, req.user!.id, reason);
      await this.move(q, x, "cancelled", ", closed_reason = $3", [reason]);
      await closeWorkflowTasks(q, "fund_transfer", id, req.user!.id);
      await this.audit.append(q, { ...actor(req), action: "fund_transfer.cancelled", entityType: "fund_transfer", entityId: id, after: { reason } });
      return this.one(q, id);
    });
  }

  /** Sends through Jibit before the transaction; safe to repeat, because the track id is looked up first. */
  async send(req: AppRequest, id: string) {
    if (!this.cfg.withdrawals.enabled) throw E.disabled();
    const x = (await this.db.query(`select * from fund_transfers where id = $1`, [id])).rows[0];
    if (!x) throw Errors.notFound("Transfer");
    if (x.status !== "approved") throw E.state(x.status);
    const amount = big(x.amount);
    let st: SettlementStatus | null = await this.cobank.settlementStatus(id), type: TransferType = "NORMAL";
    const from = st ? await this.accounts.payerOf(st) : await this.accounts.payer(amount, x.from_account_id);
    if (!st) {
      type = bankCode(x.payee_iban) === bankCode(from.iban) ? "NORMAL" : amount >= this.cfg.withdrawals.satnaThreshold ? "RTGS" : "ACH";
      const lim = await this.cobank.transferLimits(from.iban, type);
      if (amount > lim.dailyRemaining || amount > lim.monthlyRemaining) throw E.limit(lim.dailyRemaining, lim.monthlyRemaining);
      try {
        st = await this.cobank.createSettlement({ trackId: id, transferType: type, transferReason: this.cfg.withdrawals.transferReason, sourceIban: from.iban, destinationIban: x.payee_iban, amount, description: `FND-${id.slice(-12)}` });
      } catch (err) {
        st = await this.cobank.settlementStatus(id).catch(() => null);
        if (!st) throw err;
      }
    }
    return this.db.tx(async (q) => {
      const cur = await this.load(q, id);
      if (cur.status === "approved") {
        await this.move(q, cur, "sent", ", sent_by = $3, sent_at = now(), transfer_type = $4, jibit_state = $5, from_account_id = $6", [req.user!.id, type, st!.state, from.id]);
        cur.from_account_id = from.id;
      }
      await closeWorkflowTasks(q, "fund_transfer", id, req.user!.id);
      await this.audit.append(q, { ...actor(req), action: "fund_transfer.sent", entityType: "fund_transfer", entityId: id, after: { from: from.iban, transfer_type: type, jibit_state: st!.state } });
      await this.apply(q, cur, st!);
      return this.one(q, id);
    });
  }

  private async apply(q: Queryable, x: any, st: SettlementStatus) {
    await q.query(`update fund_transfers set jibit_state = $2, fail_reason = coalesce($3, fail_reason), bank_reference = coalesce($4, bank_reference), updated_at = now() where id = $1`, [x.id, st.state, st.failReason, st.bankReferenceNumber]);
    const amount = big(x.amount), sys = { actorType: "system" as const, entityType: "fund_transfer", entityId: x.id };
    const alarm = (title: string) => staffTask(q, { title, description: `${st.state} ${st.failReason ?? ""}`.trim(), linkedType: "fund_transfer", linkedId: x.id, role: "finance_officer", key: "fund_transfer.failed", priority: "p0" });
    // out: what was held has left. internal: on the way until the other account shows it
    const other = async () => (x.kind === "out" ? this.hold(q) : this.ledger.account(q, "bank_transit"));
    if (st.state === "TRANSFERRED" && x.status === "sent") {
      const { entryId } = await this.post(q, x, "", null, [{ account: await other(), amount }, { account: await this.accounts.bank(q, x.from_account_id), amount: -amount }], this.text(x));
      await this.move(q, x, "completed", ", completed_at = now(), final_entry_id = $3", [entryId]);
      await this.audit.append(q, { ...sys, action: "fund_transfer.completed", after: { bank_reference: st.bankReferenceNumber } });
    } else if (["FAILED", "FAILED_WRONG", "CANCELLED"].includes(st.state) && x.status === "sent") {
      await this.release(q, x, null, `Jibit ${st.state}`);
      await this.move(q, x, "failed", ", closed_reason = $3", [`Jibit ${st.state}${st.failReason ? ` (${st.failReason})` : ""}`]);
      await alarm("انتقال کیف پول صندوق ناموفق بود");
      await this.audit.append(q, { ...sys, action: "fund_transfer.failed", after: { state: st.state } });
    } else if (st.state === "TRANSFERRED_REVERTED" && x.status === "completed") {
      const back = x.kind === "out" ? await this.pocket(q, x.pocket) : await this.ledger.account(q, "bank_transit");
      await this.post(q, x, "_reverted", null, [{ account: await this.accounts.bank(q, x.from_account_id), amount }, { account: back, amount: -amount }], `بانک برگشت داد: ${this.text(x)}`);
      await this.move(q, x, "reverted", ", closed_reason = 'bank reverted the transfer'");
      await alarm("انتقال کیف پول صندوق از بانک برگشت خورد");
      await this.audit.append(q, { ...sys, action: "fund_transfer.reverted" });
    }
  }

  /** Worker: follows sent transfers, and for 7 days the completed ones (a bank may send money back). */
  async poll() {
    return withLease(this.db, "fund_transfers.poll", 300, async () => {
      const out = { checked: 0, completed: 0, failed: 0, reverted: 0 };
      for (const r of (await this.db.query(`select id, status from fund_transfers where kind in ('out','internal') and (status = 'sent' or (status = 'completed' and completed_at > now() - interval '7 days')) order by updated_at limit 200`)).rows) {
        out.checked++;
        let st: SettlementStatus | null;
        try { st = await this.cobank.settlementStatus(r.id); } catch (err: any) { this.log.warn(`fund transfer ${r.id}: ${err?.message ?? err}`); continue; }
        if (!st) continue;
        const now = await this.db.tx(async (q) => { const cur = await this.load(q, r.id); await this.apply(q, cur, st!); return cur.status as string; });
        if (now !== r.status && now in out) out[now as "completed"]++;
      }
      return out;
    });
  }
}
