/**
 * Jibit Cobank: identified deposits into the fund's collection account (plan/04-integrations-jibit.md §2.3).
 *
 * Jibit lists incoming transfers as "waiting for verify"; we then verify them (accept), send them to "to be decided"
 * (hold for review) or refund them in full. There are no webhooks in the spec, so a job polls. Two lists exist:
 * transfers with a payment ID (`variz-pid`; Jibit creates such IDs for Parsian accounts only) and all others (`variz`).
 *
 * Amounts: Jibit returns integers; we treat them as rials (to be confirmed with Jibit, open question §7).
 */
import { JibitError, JibitHttp, JibitProduct } from "./jibit.js";

export interface DepositRecord {
  referenceNumber: string;
  accountIban: string;
  amount: bigint;
  sourceIban: string | null;
  sourceName: string | null;
  payId: string | null;
  kytStatus: "NONE" | "NOT_MATCH" | "MATCH_IBAN_AND_NATIONAL_ID" | string;
  merchantVerificationStatus: string | null;
  bankReferenceNumber: string | null;
  recordType: string | null;
  timestamp: string | null;
  raw: unknown;
}

/** `pay_id`: each company has a payment ID. `source_account`: the company is known by the account it pays from. */
export type DepositMatch = "pay_id" | "source_account";
/** The purposes Jibit accepts (API of 2026-12). It lists MODIRIRAT_… as well, a spelling of its own. */
export const TRANSFER_REASONS = ["VARIZ_HOGHOUGH", "TADIE_DOYOUN", "MOAMELAT_MANGHOUL", "MOAMELAT_GHEIR_MANGHOUL", "MODIRIRAT_NAGHDINEGI", "MODIRIAT_NAGHDINEGI", "KHARID_KALA", "KHARID_KHADAMAT"] as const;
/** No limit is set on the account: more than any amount we store. */
export const NO_LIMIT = 10n ** 18n;

export type TransferType = "NORMAL" | "ACH" | "RTGS"; // same bank | Paya | Satna
export type SettlementState =
  | "RECEIVED" | "WAITING_FOR_FEE" | "WAITING_FOR_BALANCE" | "CANCELLED" | "SOURCE_PROCESSING" | "DESTINATION_PROCESSING"
  | "TRANSFERRED" | "WAITING_FOR_AUTO_RENEW" | "FAILED" | "TRANSFERRED_REVERTED" | "FAILED_WRONG";

export interface SettlementRequest {
  /** Our withdrawal id: Jibit's idempotency key (recordTrackId). */
  trackId: string;
  transferType: TransferType;
  transferReason: string;
  sourceIban: string;
  destinationIban: string;
  amount: bigint;
  description: string;
}

export interface SettlementStatus {
  trackId: string;
  state: SettlementState;
  failReason: string | null;
  bankReferenceNumber: string | null;
  estimatedSettleAt: string | null;
  /** The account it leaves from, as Jibit has it. */
  sourceIban?: string | null;
  raw: unknown;
}

/**
 * The fund may have several accounts; `match` says which of Jibit's two deposit lists an account uses (default: the
 * server settings).
 */
export interface CobankProvider {
  /** Is this account one that Jibit serves for us, and active? */
  connected(iban: string): Promise<boolean>;
  /** The balance at the bank now; null when the bank has not answered yet. */
  balance(iban: string): Promise<bigint | null>;
  /** Remaining outgoing-transfer allowance on the collection account (plan/04 §2.5 step 1). */
  transferLimits(collectionIban: string, transferType: TransferType): Promise<{ dailyRemaining: bigint; monthlyRemaining: bigint }>;
  createSettlement(req: SettlementRequest): Promise<SettlementStatus>;
  /** null when Jibit has no settlement with this track id. */
  settlementStatus(trackId: string): Promise<SettlementStatus | null>;
  createPayId(collectionIban: string): Promise<string>;
  waitingForVerify(collectionIban: string, pageNumber: number, pageSize: number, match?: DepositMatch): Promise<{ items: DepositRecord[]; hasNext: boolean }>;
  verify(collectionIban: string, referenceNumber: string, match?: DepositMatch): Promise<void>;
  toBeDecided(collectionIban: string, referenceNumber: string, match?: DepositMatch): Promise<void>;
  fullRefund(collectionIban: string, referenceNumber: string, match?: DepositMatch): Promise<void>;
}
export const COBANK = Symbol("COBANK");

export function mapRecord(r: any): DepositRecord {
  return {
    referenceNumber: String(r.referenceNumber),
    accountIban: r.accountIban ?? "",
    amount: BigInt(r.creditAmount ?? 0),
    sourceIban: r.sourceIban ?? null,
    sourceName: r.sourceName ?? null,
    payId: r.payId ?? null,
    kytStatus: r.kytStatus ?? "NONE",
    merchantVerificationStatus: r.merchantVerificationStatus ?? null,
    bankReferenceNumber: r.bankReferenceNumber ?? null,
    recordType: r.recordType ?? null,
    timestamp: r.timestamp ?? null,
    raw: r,
  };
}

function mapSettlement(r: any): SettlementStatus {
  // A settlement has one PRIME record (plus ARCHIVE records of earlier attempts); its state is the settlement's state.
  const recs: any[] = r.records ?? [];
  const rec = recs.find((x) => x.recordType === "PRIME") ?? recs[recs.length - 1] ?? {};
  return {
    trackId: String(r.trackId),
    state: rec.state ?? "RECEIVED",
    failReason: rec.failReason ?? null,
    bankReferenceNumber: rec.bankReferenceNumber ?? null,
    estimatedSettleAt: rec.estimatedSettleAt ?? null,
    sourceIban: r.sourceIban ?? null,
    raw: r,
  };
}

export class JibitCobank implements CobankProvider {
  constructor(private readonly http: JibitHttp, private readonly product: JibitProduct, private readonly match: DepositMatch) {}
  private list(match: DepositMatch = this.match) { return match === "pay_id" ? "variz-pid" : "variz"; }

  async connected(iban: string) {
    const r = await this.http.call<any[]>(this.product, "GET", "/cobank/v1/accounts/");
    if (!Array.isArray(r)) throw new JibitError(502, null, "Cobank returned no list of accounts", r);
    return r.some((a) => a.iban === iban && a.active === true);
  }
  async balance(iban: string) {
    const r = await this.http.call<any>(this.product, "POST", `/cobank/v1/orders/balance/${iban}/submit-balance-order`);
    if (r?.state !== "SUCCESSFUL") return null; // still being asked, or the bank refused: the last known one stays
    const v = r.totalBalance ?? r.remainingBalance;
    return v === null || v === undefined ? null : BigInt(v);
  }

  /**
   * An account may have one limit, separate ones for its own bank and the others, or none at all (transferLimitMode).
   * A limit that is absent does not hold a payment back; one we cannot read does, rather than being guessed.
   */
  async transferLimits(iban: string, transferType: TransferType) {
    const r = await this.http.call<any>(this.product, "GET", `/cobank/v1/orders/augmented-transfer/limitation/${iban}`);
    const side = transferType === "NORMAL" ? "Internal" : "External";
    const left = (period: "daily" | "monthly") => [r[`${period}Limitation`], r[`${period}${side}Limitation`]].filter((x) => x !== null && x !== undefined).map((x) => {
      if (x.remainingAmount === null || x.remainingAmount === undefined) throw new JibitError(502, null, `Cobank ${period} limit has no remainingAmount`, x);
      return BigInt(x.remainingAmount);
    }).reduce((a, b) => (b < a ? b : a), NO_LIMIT);
    return { dailyRemaining: left("daily"), monthlyRemaining: left("monthly") };
  }
  async createSettlement(q: SettlementRequest) {
    const r = await this.http.call<any>(this.product, "POST", "/cobank/v1/orders/settlement", {
      recordTrackId: q.trackId,
      transferType: q.transferType,
      transferReason: q.transferReason,
      sourceIban: q.sourceIban,
      destinationIban: q.destinationIban,
      amount: Number(q.amount), // Jibit's spec types amounts as int64 JSON numbers; rials fit safely below 2^53
      requestDescription: q.description,
    });
    return mapSettlement(r);
  }
  async settlementStatus(trackId: string) {
    // The batch inquiry leaves out what it does not have, so an empty list means "never sent" (archived ones included);
    // for a single track id Jibit does not document which error means that. We ask for one id, so one answer is ours.
    const r = await this.http.call<any[]>(this.product, "POST", "/cobank/v1/orders/settlement/batch-inquiry?showArchive=true", { trackIds: [trackId] });
    if (!Array.isArray(r)) throw new JibitError(502, null, "Cobank batch inquiry returned no list", r);
    const s = r.find((x) => String(x.trackId) === trackId || (x.records ?? []).some((y: any) => String(y.trackId) === trackId)) ?? (r.length === 1 ? r[0] : null);
    if (!s && r.length) throw new JibitError(502, null, "Cobank batch inquiry returned other settlements", r);
    return s ? { ...mapSettlement(s), trackId } : null;
  }

  async createPayId(iban: string) {
    const r = await this.http.call<{ paymentId: string }>(this.product, "POST", `/cobank/v1/accounts/${iban}/pay-id/random`);
    if (!r.paymentId) throw new Error("Cobank returned no paymentId");
    return String(r.paymentId);
  }
  async waitingForVerify(iban: string, pageNumber: number, pageSize: number, match?: DepositMatch) {
    const q = new URLSearchParams({ pageNumber: String(pageNumber), pageSize: String(pageSize) });
    const r = await this.http.call<any>(this.product, "GET", `/cobank/v1/orders/aug-statement/${iban}/${this.list(match)}/waitingForVerify?${q}`);
    return { items: (r.elements ?? []).map(mapRecord), hasNext: r.hasNext === true };
  }
  async verify(iban: string, ref: string, match?: DepositMatch) {
    await this.http.call(this.product, "GET", `/cobank/v1/orders/aug-statement/${iban}/${this.list(match)}/${ref}/verify`);
  }
  async toBeDecided(iban: string, ref: string, match?: DepositMatch) {
    await this.http.call(this.product, "GET", `/cobank/v1/orders/aug-statement/${iban}/${this.list(match)}/${ref}/to-be-decided`);
  }
  async fullRefund(iban: string, ref: string, match?: DepositMatch) {
    await this.http.call(this.product, "POST", `/cobank/v1/orders/aug-statement/${iban}/${this.list(match)}/${ref}/full-refund`);
  }
}

type MockState = "WAITING" | "VERIFIED" | "TO_BE_DECIDED" | "REFUNDED";

/** Dev/test Cobank. `deposit()` simulates an incoming bank transfer; actions move it between states. */
export class MockCobank implements CobankProvider {
  readonly settlements = new Map<string, SettlementStatus & { req: SettlementRequest }>();
  limits = { dailyRemaining: 100_000_000_000n, monthlyRemaining: 1_000_000_000_000n };
  /** Test hook: the next createSettlement reaches Jibit but the response is lost (timeout after success). */
  loseNextSettlementResponse = false;

  /** Test hooks: accounts Jibit does not serve, and balances at the bank. */
  readonly unconnected = new Set<string>();
  readonly balances = new Map<string, bigint>();
  async connected(iban: string) { return !this.unconnected.has(iban); }
  async balance(iban: string) { return this.balances.get(iban) ?? null; }

  async transferLimits(_iban: string, _type: TransferType) {
    return { ...this.limits };
  }
  async createSettlement(req: SettlementRequest) {
    const existing = this.settlements.get(req.trackId);
    if (existing) throw Object.assign(new Error("duplicate recordTrackId"), { status: 400 });
    const st = { trackId: req.trackId, state: "RECEIVED" as SettlementState, failReason: null, bankReferenceNumber: null, estimatedSettleAt: null, sourceIban: req.sourceIban, raw: { mock: true }, req };
    this.settlements.set(req.trackId, st);
    this.limits.dailyRemaining -= req.amount;
    this.limits.monthlyRemaining -= req.amount;
    if (this.loseNextSettlementResponse) {
      this.loseNextSettlementResponse = false;
      throw Object.assign(new Error("timeout"), { status: 504 });
    }
    return { ...st };
  }
  async settlementStatus(trackId: string) {
    const s = this.settlements.get(trackId);
    return s ? { ...s } : null;
  }
  /** Test hook: move a settlement to a new Jibit state. */
  setSettlement(trackId: string, state: SettlementState, failReason: string | null = null) {
    const s = this.settlements.get(trackId);
    if (!s) throw new Error(`no settlement ${trackId}`);
    Object.assign(s, { state, failReason, bankReferenceNumber: state === "TRANSFERRED" ? `BR${Date.now()}` : s.bankReferenceNumber });
  }

  readonly records = new Map<string, { rec: DepositRecord; state: MockState }>();
  readonly payIds = new Set<string>();
  readonly actions: string[] = [];
  /** Test hook: make the next N calls to verify() fail (simulates an outage). */
  failNextVerify = 0;
  private seq = 0;

  async createPayId(_iban: string) {
    let id: string;
    do id = String(1_000_000_000 + Math.floor(Math.random() * 8_999_999_999));
    while (this.payIds.has(id));
    this.payIds.add(id);
    return id;
  }

  deposit(input: { payId: string | null; amount: bigint; sourceIban: string | null; /** which account of the fund; default: the first one read */ accountIban?: string; kyt?: DepositRecord["kytStatus"]; sourceName?: string }): string {
    const ref = `JB${Date.now()}${++this.seq}`;
    this.records.set(ref, {
      state: "WAITING",
      rec: {
        referenceNumber: ref, accountIban: input.accountIban ?? "", amount: input.amount, sourceIban: input.sourceIban, sourceName: input.sourceName ?? "واریزکننده",
        payId: input.payId, kytStatus: input.kyt ?? "MATCH_IBAN_AND_NATIONAL_ID", merchantVerificationStatus: "SYSTEM_REVIEW",
        bankReferenceNumber: `B${this.seq}`, recordType: "VARIZ_ACH", timestamp: new Date().toISOString(), raw: { mock: true },
      },
    });
    return ref;
  }

  async waitingForVerify(iban: string, pageNumber: number, pageSize: number) {
    const all = [...this.records.values()].filter((r) => r.state === "WAITING" && (!r.rec.accountIban || r.rec.accountIban === iban)).map((r) => r.rec);
    const items = all.slice(pageNumber * pageSize, (pageNumber + 1) * pageSize);
    return { items, hasNext: (pageNumber + 1) * pageSize < all.length };
  }
  private move(ref: string, from: MockState[], to: MockState, action: string) {
    const r = this.records.get(ref);
    if (!r) throw Object.assign(new Error("record not found"), { status: 404 });
    if (r.state === to) return; // idempotent repeat
    if (!from.includes(r.state)) throw Object.assign(new Error(`cannot ${action} from ${r.state}`), { status: 400 });
    r.state = to;
    this.actions.push(`${action}:${ref}`);
  }
  async verify(_iban: string, ref: string) {
    if (this.failNextVerify > 0) {
      this.failNextVerify--;
      throw Object.assign(new Error("Jibit unavailable"), { status: 503 });
    }
    this.move(ref, ["WAITING", "TO_BE_DECIDED"], "VERIFIED", "verify");
  }
  async toBeDecided(_iban: string, ref: string) {
    this.move(ref, ["WAITING"], "TO_BE_DECIDED", "to-be-decided");
  }
  async fullRefund(_iban: string, ref: string) {
    this.move(ref, ["WAITING", "TO_BE_DECIDED"], "REFUNDED", "refund");
  }
  state(ref: string) {
    return this.records.get(ref)?.state;
  }
}
