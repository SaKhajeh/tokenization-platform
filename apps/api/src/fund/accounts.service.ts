/**
 * The fund's bank accounts (doc 10 C32). The finance officer proposes an account or a change, the fund manager approves
 * with an SMS code. The account of the server settings is the first one; from then on the panel decides.
 */
import { Inject, Injectable } from "@nestjs/common";
import { FUND_ACCOUNT, bankGap, pickPayer, transition, type FundAccountStatus } from "@tp/domain";
import { DB, type Db, type Queryable } from "../db/db.js";
import { AuditService } from "../audit/audit.service.js";
import { LedgerService } from "../ledger/ledger.service.js";
import { ApiError, Errors } from "../common/errors.js";
import { actor, type AppRequest } from "../common/context.js";
import { uuidv7 } from "../common/ids.js";
import { normalizeIban } from "../common/validators.js";
import { closeWorkflowTasks, staffTask } from "../common/workflow.js";
import { withLease } from "../common/lease.js";
import { CONFIG } from "../common/tokens.js";
import type { AppConfig } from "../config.js";
import { COBANK, type CobankProvider, type DepositMatch, type SettlementStatus } from "../integrations/cobank.js";
import { REGISTRY, type RegistryProvider } from "../integrations/registry.js";

const big = (x: unknown) => BigInt(String(x ?? "0"));
const e = {
  iban: () => new ApiError(422, "IBAN_INVALID", "Invalid IBAN", "شماره شبا معتبر نیست."),
  taken: () => new ApiError(409, "IBAN_TAKEN", "Already registered", "این شبا قبلاً ثبت شده است."),
  notFound: () => new ApiError(422, "IBAN_NOT_FOUND", "The bank does not know this IBAN", "بانک این شبا را نمی‌شناسد."),
  inactive: () => new ApiError(422, "IBAN_NOT_ACTIVE", "The account is not active", "این حساب در بانک فعال نیست."),
  connected: () => new ApiError(422, "NOT_CONNECTED", "Jibit does not serve this account", "این حساب در پنل جیبیت وصل نیست؛ برای دریافت یا پرداخت ابتدا آن را در جیبیت فعال کنید."),
  self: () => new ApiError(403, "SELF_APPROVAL", "The preparer cannot approve", "ثبت‌کننده نمی‌تواند همان مورد را تأیید کند."),
  state: () => new ApiError(409, "WRONG_STATE", "Nothing to decide here", "موردی برای تصمیم روی این حساب نیست."),
  pending: () => new ApiError(409, "CHANGE_OPEN", "A change is already waiting", "تغییر دیگری روی این حساب منتظر تأیید است."),
  main: () => new ApiError(422, "MAIN_NEEDED", "One main account must remain", "همیشه یک حساب اصلی دریافت و یک حساب اصلی پرداخت لازم است؛ ابتدا حساب دیگری را اصلی کنید."),
  money: () => new ApiError(409, "ACCOUNT_NOT_EMPTY", "There is still money in this account", "این حساب هنوز موجودی یا انتقال در راه دارد؛ ابتدا موجودی را به حساب دیگری منتقل کنید."),
  uses: () => new ApiError(422, "MAIN_WITHOUT_USE", "A main account must have that use", "حساب اصلی دریافت باید «دریافت» و حساب اصلی پرداخت باید «پرداخت» داشته باشد."),
  note: () => new ApiError(422, "NOTE_REQUIRED", "Say why", "دلیل را بنویسید."),
  noFund: () => new ApiError(409, "NO_FUND_ORG", "The fund organisation is not set up", "سازمان صندوق تعریف نشده است."),
  short: () => new ApiError(409, "ACCOUNT_SHORT", "No paying account holds enough", "موجودی هیچ‌یک از حساب‌های پرداخت صندوق برای این مبلغ کافی نیست؛ ابتدا بین حساب‌ها انتقال دهید."),
};
export interface AccountUses { receives: boolean; pays: boolean; main_in: boolean; main_out: boolean }
type Change = Partial<AccountUses> & { title?: string; disable?: boolean };
/** Connected to the platform: deposits are read and money can leave. */
const onPlatform = (a: AccountUses) => a.receives || a.pays;

@Injectable()
export class FundAccountsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly cfg: AppConfig,
    @Inject(REGISTRY) private readonly registry: RegistryProvider,
    @Inject(COBANK) private readonly cobank: CobankProvider,
    private readonly ledger: LedgerService,
    private readonly audit: AuditService,
  ) {}

  async fundOrg(q: Queryable = this.db): Promise<{ id: string; national_id: string; legal_name: string }> {
    const f = (await q.query(`select id, national_id, legal_name from orgs where org_kind = 'fund' limit 1`)).rows[0];
    if (!f) throw e.noFund();
    return f;
  }

  /** The first account comes from the server settings, with the money booked until now. */
  async ensure(q: Queryable = this.db): Promise<void> {
    if (!(await q.query(`select 1 from fund_accounts limit 1`)).rows[0]) {
      const c = this.cfg.collection;
      await q.query(
        `insert into fund_accounts (id, iban, title, bank_name, owner_names, connected, deposit_match, receives, pays, main_in, main_out, status, decided_at)
         values ($1,$2,'حساب اصلی صندوق',$3,$4,true,$5,true,true,true,true,'active',now()) on conflict do nothing`,
        [uuidv7(), c.iban, c.bankName, JSON.stringify([c.holderName]), c.match]);
    }
    await q.query(`update ledger_accounts set fund_account_id = (select id from fund_accounts order by created_at, id limit 1) where kind = 'collection_bank' and fund_account_id is null`);
  }
  async get(q: Queryable, id: string) {
    const a = (await q.query(`select * from fund_accounts where id = $1`, [id])).rows[0];
    if (!a) throw Errors.notFound("Fund account");
    return a;
  }
  /** Accounts whose deposits are read: every active one on the platform (money may arrive in a paying account too). */
  async read(q: Queryable = this.db) {
    await this.ensure(q);
    return (await q.query(`select * from fund_accounts where status = 'active' and (receives or pays) order by main_in desc, created_at`)).rows;
  }
  async mainIn(q: Queryable = this.db) { return (await this.read(q)).find((a: any) => a.main_in); }
  /** The bank account in the ledger; rows from before several accounts belong to the first. */
  async bank(q: Queryable, id: string | null): Promise<string> {
    await this.ensure(q);
    return this.ledger.bank(q, id ?? (await q.query(`select id from fund_accounts order by created_at, id limit 1`)).rows[0].id);
  }

  /** Books, and what was sent from the account and is not confirmed yet. */
  async money(q: Queryable = this.db): Promise<Map<string, { books: bigint; way: bigint }>> {
    await this.ensure(q);
    const out = new Map<string, { books: bigint; way: bigint }>();
    for (const r of (await q.query(`select a.id, coalesce(b.balance, 0)::text as books from fund_accounts a left join ledger_accounts l on l.fund_account_id = a.id left join account_balances b on b.account_id = l.id order by a.created_at, a.id`)).rows) out.set(r.id, { books: big(r.books), way: 0n });
    const first = [...out.keys()][0];
    for (const r of (await q.query(
      `select from_account_id as id, sum(amount)::text as s from (
         select from_account_id, amount from withdrawals where status = 'sent' union all select from_account_id, amount from disbursements where status = 'sent'
         union all select from_account_id, amount - coalesce(settle_amount, 0) from service_payouts where status = 'sent' union all select from_account_id, amount from fund_transfers where status = 'sent') x group by 1`)).rows) {
      const m = out.get(r.id ?? first); if (m) m.way += big(r.s);
    }
    return out;
  }

  /** The account a payment leaves from, by the books. */
  async payer(amount: bigint, wanted: string | null = null): Promise<any> {
    const rows = (await this.read()).filter((a: any) => a.pays && (!wanted || a.id === wanted)), m = await this.money();
    const id = pickPayer(rows.map((a: any) => ({ id: a.id, main: a.main_out, free: m.get(a.id)!.books - m.get(a.id)!.way })), amount);
    if (!id) throw e.short();
    return rows.find((a: any) => a.id === id);
  }
  /** A transfer Jibit already has: the account it left from. */
  async payerOf(st: SettlementStatus): Promise<any> {
    const rows = await this.read();
    return (st.sourceIban && (await this.db.query(`select * from fund_accounts where iban = $1 and status in ('active','disabled') order by status limit 1`, [st.sourceIban])).rows[0]) || rows.find((a: any) => a.main_out);
  }

  view(a: any, m?: { books: bigint; way: bigint }) {
    const bank = a.bank_balance === null || a.bank_balance === undefined ? null : big(a.bank_balance);
    return {
      id: a.id, iban: a.iban, title: a.title, bank_name: a.bank_name, owner_names: a.owner_names, matched: a.matched, receives: a.receives, pays: a.pays, main_in: a.main_in, main_out: a.main_out, status: a.status,
      proposed_by: a.proposed_by, decided_at: a.decided_at, decision_note: a.decision_note, change: a.change, change_by: a.change_by,
      books: (m?.books ?? 0n).toString(), on_the_way: (m?.way ?? 0n).toString(), bank_balance: bank?.toString() ?? null, bank_balance_at: a.bank_balance_at,
      gap: bank === null || !onPlatform(a) ? null : bankGap(m?.books ?? 0n, m?.way ?? 0n, bank).toString(),
    };
  }
  async list() {
    const m = await this.money();
    return (await this.db.query(`select * from fund_accounts order by (status = 'active') desc, (status = 'proposed') desc, main_in desc, main_out desc, created_at`)).rows.map((a: any) => this.view(a, m.get(a.id)));
  }

  private uses(u: AccountUses) { if ((u.main_in && !u.receives) || (u.main_out && !u.pays)) throw e.uses(); }

  async propose(req: AppRequest, input: AccountUses & { iban: string; title: string }) {
    const iban = normalizeIban(input.iban);
    if (!iban) throw e.iban();
    this.uses(input);
    await this.ensure();
    if ((await this.db.query(`select 1 from fund_accounts where iban = $1 and status in ('proposed','active')`, [iban])).rows[0]) throw e.taken();
    const fund = await this.fundOrg();
    const info = await this.registry.ibanInfo(iban);
    if (!info) throw e.notFound();
    if (info.status !== "ACTIVE") throw e.inactive();
    const matched = await this.registry.matchIbanLegal(iban, fund.national_id);
    const connected = onPlatform(input) ? await this.cobank.connected(iban) : false;
    if (onPlatform(input) && !connected) throw e.connected();
    return this.db.tx(async (q) => {
      const id = uuidv7();
      const a = (await q.query(
        `insert into fund_accounts (id, iban, title, bank_name, deposit_number, owner_names, matched, connected, receives, pays, main_in, main_out, status, proposed_by)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'proposed',$13) on conflict do nothing returning *`,
        [id, iban, input.title, info.bank, info.depositNumber, JSON.stringify(info.owners), matched, connected, input.receives, input.pays, input.main_in, input.main_out, req.user!.id])).rows[0];
      if (!a) throw e.taken();
      await this.task(q, id, `تأیید حساب تازه‌ی صندوق: ${input.title}`);
      await this.audit.append(q, { ...actor(req), action: "fund_account.proposed", entityType: "fund_account", entityId: id, after: { ...input, iban } });
      return this.view(a);
    });
  }
  private task(q: Queryable, id: string, title: string) {
    return staffTask(q, { title, linkedType: "fund_account", linkedId: id, role: "fund_manager", key: "fund_account.approve", dueInHours: 48 });
  }

  /** Another use, another main account, a new name, or closing it: waits for the fund manager like a new account. */
  async change(req: AppRequest, id: string, input: Change) {
    const was = await this.get(this.db, id), next = { ...was, ...input };
    this.uses(next);
    if (!input.disable && onPlatform(next) && !was.connected && !(await this.cobank.connected(was.iban))) throw e.connected();
    return this.db.tx(async (q) => {
      const a = (await q.query(`select * from fund_accounts where id = $1 for update`, [id])).rows[0];
      if (a.status !== "active") throw e.state();
      if (a.change) throw e.pending();
      await this.allowed(q, a, input);
      await q.query(`update fund_accounts set change = $2, change_by = $3, updated_at = now() where id = $1`, [id, JSON.stringify(input), req.user!.id]);
      await this.task(q, id, `تأیید تغییر حساب صندوق: ${a.title}`);
      await this.audit.append(q, { ...actor(req), action: "fund_account.change_proposed", entityType: "fund_account", entityId: id, after: { ...input } });
      return this.view({ ...a, change: input, change_by: req.user!.id }, (await this.money(q)).get(id));
    });
  }
  /** A main account stays main until another takes its place; an account with money in it stays on the platform. */
  private async allowed(q: Queryable, a: any, c: Change) {
    const next = { ...a, ...c };
    if ((a.main_in && (c.disable || !next.main_in)) || (a.main_out && (c.disable || !next.main_out))) throw e.main();
    if (onPlatform(a) && (c.disable || !onPlatform(next))) { const m = (await this.money(q)).get(a.id)!; if (m.books !== 0n || m.way !== 0n) throw e.money(); }
  }

  /** The fund manager decides on a new account or on a change; never the person who proposed it. */
  async decide(req: AppRequest, id: string, input: { decision: "approve" | "reject"; note?: string | null }) {
    const note = input.note?.trim() || null;
    if (input.decision === "reject" && !note) throw e.note();
    return this.db.tx(async (q) => {
      const a = (await q.query(`select * from fund_accounts where id = $1 for update`, [id])).rows[0];
      if (!a) throw Errors.notFound("Fund account");
      const fresh = a.status === "proposed", c = a.change as Change | null;
      if (!fresh && !(a.status === "active" && c)) throw e.state();
      if ((fresh ? a.proposed_by : a.change_by) === req.user!.id) throw e.self();
      const ok = input.decision === "approve";
      if (ok) {
        const next = { ...a, ...(c ?? {}) };
        if (c) await this.allowed(q, a, c);
        // the new main account takes the place of the old one
        for (const k of ["main_in", "main_out"] as const) if (next[k] && !(c && c.disable)) await q.query(`update fund_accounts set ${k} = false, updated_at = now() where ${k} and status = 'active' and id <> $1`, [id]);
        const status: FundAccountStatus = fresh || c?.disable ? transition("fund_account", FUND_ACCOUNT, a.status as FundAccountStatus, fresh ? "active" : "disabled") : "active";
        await q.query(
          `update fund_accounts set title = $2, receives = $3, pays = $4, main_in = $5, main_out = $6, connected = connected or $3 or $4, status = $7, change = null, change_by = null,
             decided_by = case when $8 then $9::uuid else decided_by end, decided_at = now(), decision_note = $10, updated_at = now() where id = $1`,
          [id, next.title, next.receives, next.pays, next.main_in, next.main_out, status, fresh, req.user!.id, note]);
      } else if (fresh) {
        await q.query(`update fund_accounts set status = $2, decided_by = $3, decided_at = now(), decision_note = $4, updated_at = now() where id = $1`, [id, transition("fund_account", FUND_ACCOUNT, "proposed" as FundAccountStatus, "rejected"), req.user!.id, note]);
      } else await q.query(`update fund_accounts set change = null, change_by = null, decision_note = $2, updated_at = now() where id = $1`, [id, note]);
      await closeWorkflowTasks(q, "fund_account", id, req.user!.id);
      await this.audit.append(q, { ...actor(req), action: `fund_account.${fresh ? "" : "change_"}${ok ? "approved" : "rejected"}`, entityType: "fund_account", entityId: id, after: { ...(c ?? {}), note } });
      return this.view(await this.get(q, id), (await this.money(q)).get(id));
    });
  }

  /** Asks the bank for the balance and keeps it beside the books. */
  async refresh(id: string) {
    const a = await this.get(this.db, id);
    if (a.status !== "active" || !onPlatform(a)) throw e.state();
    const b = await this.cobank.balance(a.iban);
    if (b !== null) await this.db.query(`update fund_accounts set bank_balance = $2, bank_balance_at = now() where id = $1`, [id, b.toString()]);
    return { answered: b !== null, ...this.view(await this.get(this.db, id), (await this.money()).get(id)) };
  }
  /** Worker, hourly: each account about once a day. */
  async refreshAll(force = false) {
    return withLease(this.db, "fund.balances", 300, async () => {
      const out = { read: 0, waiting: 0 };
      for (const a of await this.read()) {
        if (!force && a.bank_balance_at && Date.now() - new Date(a.bank_balance_at).getTime() < 20 * 3600_000) continue;
        try { (await this.refresh(a.id)).answered ? out.read++ : out.waiting++; } catch { out.waiting++; }
      }
      return out;
    });
  }
  matchOf(a: any): DepositMatch { return a.deposit_match; }
}
