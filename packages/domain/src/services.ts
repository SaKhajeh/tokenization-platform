/**
 * The service flow (doc 09): what the fund offers a company, who may ask for what, and how a request letter meets
 * the credit limit.
 *
 * - Facilities (7 routes) need a Ghazal inquiry first: the fund's expert reads Ghazal by hand and opens the routes the
 *   company may use, each with a ceiling. The guarantee is separate and needs no inquiry.
 * - Eligibility by the last year's sales and the caps per route come from the Innovation and Prosperity Fund guidelines;
 *   the credit expert edits them (versioned).
 * - A request letter states the amount and the collateral the company can offer. After the letter the company enters
 *   the credit-limit process (or, with a valid limit, is checked at once). If the limit fits, the worksheet opens.
 */
import type { Machine } from "./stateMachines.js";

/** The Innovation and Prosperity Fund credit line (doc 10 C1): the seven routes behind the Ghazal inquiry. */
export const FACILITY_ROUTES = ["prototype", "preindustrial", "industrial", "growth", "contract", "leasing", "istisna"] as const;
export type FacilityRoute = (typeof FACILITY_ROUTES)[number];
/** doc 10 C1: the fund's own facilities (internal) and debt purchase join the credit line and the guarantee. */
export const SERVICES = [...FACILITY_ROUTES, "internal", "debt", "guarantee"] as const;
export type ServiceKind = (typeof SERVICES)[number];
/** A credit-line route: needs the Ghazal inquiry, follows the sales bands and the Innovation Fund caps. */
export const isFacility = (s: ServiceKind): s is FacilityRoute => (FACILITY_ROUTES as readonly string[]).includes(s);

/** The six families of doc 10 C1 (crowdfunding keeps its own path, doc 09 S13–S20). */
export const FAMILIES = ["credit_line", "vp", "internal", "debt", "guarantee", "crowdfunding"] as const;
export type Family = (typeof FAMILIES)[number];
export const FAMILY_FA: Record<Family, string> = {
  credit_line: "خط اعتباری صندوق نوآوری و شکوفایی", vp: "تسهیلات با معرفی‌نامه‌ی معاونت", internal: "تسهیلات داخلی صندوق",
  debt: "خرید دین", guarantee: "ضمانت‌نامه", crowdfunding: "تأمین مالی جمعی",
};
/** The family of a request: a VP letter wins over the service it names. */
export function familyOf(service: ServiceKind, vpLetter = false): Family {
  if (vpLetter) return "vp";
  return isFacility(service) ? "credit_line" : service === "internal" ? "internal" : service === "debt" ? "debt" : "guarantee";
}

/** What the company says it can offer in its letter; the committee decides the final collateral. */
export const OFFERED_COLLATERAL = ["cheque", "promissory", "property", "bank_guarantee", "securities"] as const;
export type OfferedCollateral = (typeof OFFERED_COLLATERAL)[number];

export const SERVICE_FA: Record<ServiceKind, string> = {
  prototype: "تسهیلات نمونه‌سازی", preindustrial: "تسهیلات قبل از تولید صنعتی", industrial: "تسهیلات تولید صنعتی",
  growth: "سرمایه در گردش — رشد تولید", contract: "سرمایه در گردش — تأمین مالی قرارداد", leasing: "لیزینگ (فروش اقساطی)",
  istisna: "استصناع (سفارش ساخت)", internal: "تسهیلات داخلی صندوق", debt: "خرید دین", guarantee: "ضمانت‌نامه",
};

/** Rials as strings in JSON; bigint in code. */
export interface ServiceRules {
  version: number;
  /** sales ≤ band1: every service; band1 < sales ≤ band2: all but `midExcluded`; sales > band2: none. */
  band1: string;
  band2: string;
  midExcluded: FacilityRoute[];
  /** per route: up to `free` without outside approval; up to `max` with the Innovation and Prosperity Fund's approval. */
  caps: Partial<Record<FacilityRoute, { free: string; max: string }>>;
  /** D2: a project visit may reuse the company's case visit if it is at most this many months old (default 6). */
  visitReuseMonths?: number;
}

/** Guideline values (tomans × 10 = rials). */
export const DEFAULT_SERVICE_RULES: ServiceRules = {
  version: 1,
  band1: "70000000000", band2: "700000000000", midExcluded: ["prototype"],
  caps: {
    prototype: { free: "10000000000", max: "20000000000" },
    growth: { free: "20000000000", max: "80000000000" }, contract: { free: "20000000000", max: "80000000000" },
    preindustrial: { free: "40000000000", max: "80000000000" }, industrial: { free: "40000000000", max: "80000000000" },
  },
};

/**
 * The fund manager's rates per service (doc 09 S25): prototyping carries a fee, the other facility routes a profit rate,
 * the guarantee an annual fee. Basis points; versioned like the rules. The evaluation fee stays in the tariff.
 */
export interface ServiceRates { version: number; bps: Record<ServiceKind, number> }
export const DEFAULT_SERVICE_RATES: ServiceRates = {
  version: 1,
  bps: { prototype: 400, preindustrial: 2000, industrial: 2000, growth: 2000, contract: 2000, leasing: 2000, istisna: 2000, internal: 2000, debt: 300, guarantee: 200 },
};
/** Rates stored before a service existed take its default (doc 10: internal, debt). */
export function withDefaultRates(r: ServiceRates): ServiceRates {
  return { version: r.version, bps: { ...DEFAULT_SERVICE_RATES.bps, ...r.bps } };
}
/** How the company reads the rate of a service: «کارمزد ۴٪» · «نرخ سود ۲۰٪» · «کارمزد ۲٪ سالانه» · «نرخ ۳٪ ماهانه». */
export const RATE_KIND: Record<ServiceKind, "fee" | "profit" | "annual_fee" | "monthly"> = {
  prototype: "fee", preindustrial: "profit", industrial: "profit", growth: "profit", contract: "profit", leasing: "profit", istisna: "profit",
  internal: "profit", debt: "monthly", guarantee: "annual_fee",
};
export function validateRates(bps: Record<string, number>): string[] {
  const p: string[] = [];
  for (const s of SERVICES) {
    const v = bps[s];
    if (!Number.isInteger(v) || v < 0 || v > 10000) p.push(`${s}: rate must be 0–10000 bps`);
  }
  for (const k of Object.keys(bps)) if (!(SERVICES as readonly string[]).includes(k)) p.push(`unknown service ${k}`);
  return p;
}

export type SalesBand = 1 | 2 | 3;
export function salesBand(salesRials: bigint, r: ServiceRules): SalesBand {
  return salesRials <= BigInt(r.band1) ? 1 : salesRials <= BigInt(r.band2) ? 2 : 3;
}

/** null when allowed; otherwise the reason (for the company, in Farsi). */
export function eligibility(service: ServiceKind, salesRials: bigint | null, r: ServiceRules): { code: string; fa: string } | null {
  if (service === "internal" || service === "debt") return null; // the fund's own services: no sales band (doc 10 C3)
  if (salesRials === null) return null; // unknown sales: the expert decides
  const b = salesBand(salesRials, r);
  if (b === 3) return { code: "SALES_ABOVE_BAND", fa: "فروش سالانه‌ی شرکت بیش از سقف دستورالعمل است؛ خدمات صندوق شامل شرکت نمی‌شود." };
  if (b === 2 && isFacility(service) && r.midExcluded.includes(service)) return { code: "SALES_MID_EXCLUDED", fa: `با فروش سالانه‌ی فعلی شرکت، «${SERVICE_FA[service]}» ارائه نمی‌شود.` };
  return null;
}

/** "free": no outside approval; "innovation_approval": needs the Innovation and Prosperity Fund; "over": not allowed. */
export function capCheck(service: ServiceKind, amount: bigint, r: ServiceRules): "free" | "innovation_approval" | "over" {
  const c = isFacility(service) ? r.caps[service] : undefined;
  if (!c) return "free";
  return amount <= BigInt(c.free) ? "free" : amount <= BigInt(c.max) ? "innovation_approval" : "over";
}

export function validateRules(r: Omit<ServiceRules, "version">): string[] {
  const p: string[] = [];
  const pos = (s: string) => /^\d{1,18}$/.test(s) && BigInt(s) > 0n;
  if (!pos(r.band1) || !pos(r.band2)) p.push("bands must be positive rials");
  else if (BigInt(r.band1) >= BigInt(r.band2)) p.push("band1 must be below band2");
  for (const k of r.midExcluded) if (!(FACILITY_ROUTES as readonly string[]).includes(k)) p.push(`unknown route ${k}`);
  for (const [k, c] of Object.entries(r.caps)) {
    if (!(FACILITY_ROUTES as readonly string[]).includes(k)) p.push(`unknown route ${k}`);
    else if (!c || !pos(c.free) || !pos(c.max)) p.push(`${k}: caps must be positive rials`);
    else if (BigInt(c.free) > BigInt(c.max)) p.push(`${k}: free must not exceed max`);
  }
  return p;
}

/**
 * How much a valid limit allows for a letter. The limit's ceilings come per collateral class; the property ceiling
 * (first-degree mortgage) counts only when the company offers property. The guarantee draws on what is left of the
 * limit (scaled to the class); a facility draws on what the company's facilities in use, crowdfunding included, leave of
 * the facility ceiling of that class (doc 10 C29).
 */
export interface LimitView { available: string; facility_used?: string; ceilings: { guarantee: Record<string, string>; facility: Record<string, string> } }
/** Before the committee decides, a facility of the company itself may be marked as settling an older one (doc 10 C31). */
export const MAY_SETTLE: ServiceRequestStatus[] = ["limit_short", "worksheet", "submitted", "screening", "returned", "limitcheck", "visit", "predefense", "committee"];
/** Not a guarantee or a debt purchase (nothing is lent, or its price is not known yet), and not a facility on the buyer's limit. */
export const maySettle = (r: { service: string; status: string }) => MAY_SETTLE.includes(r.status as ServiceRequestStatus) && !["guarantee", "debt", "leasing", "istisna"].includes(r.service);

/** What is left of the facility ceiling of a collateral class; never below zero. */
export function facilityLeft(l: LimitView, cls: string): bigint {
  const v = BigInt(l.ceilings?.facility?.[cls] ?? "0") - BigInt(l.facility_used ?? "0");
  return v > 0n ? v : 0n;
}
export function letterCapacity(service: ServiceKind, offered: readonly OfferedCollateral[], l: LimitView): bigint {
  // debt purchase: the cheques' face value comes off the facility ceiling of the cheque class (doc 10 C9)
  const cls = service !== "debt" && offered.includes("property") ? "mortgage_1" : "cheque";
  // a limit without ceilings (e.g. a migrated one) gives no capacity rather than failing
  if (service !== "guarantee") return facilityLeft(l, cls);
  const g = l.ceilings?.guarantee ?? {};
  const base = BigInt(g.cheque ?? "0"), x = BigInt(g[cls] ?? "0");
  const avail = BigInt(l.available);
  return base > 0n ? (avail * x) / base : avail;
}

export type InquiryStatus = "submitted" | "done" | "declined";
export const INQUIRY: Machine<InquiryStatus> = { submitted: ["done", "declined"], done: [], declined: [] };

/**
 * letter: draft, editable · limit: signed, waiting for a credit limit · limit_short: the limit does not cover it ·
 * worksheet: the limit fits, the company fills the route's worksheet · cancelled.
 * The worksheet's submission and the fund's review continue in later stages (doc 09 §5).
 */
export type ServiceRequestStatus =
  | "letter" | "limit" | "limit_short" | "worksheet" | "cancelled"
  // doc 09 S21–S24 (phase 3): after the worksheet
  | "submitted" | "screening" | "returned" | "limitcheck" | "visit" | "predefense" | "committee" | "innov" | "commitments" | "contract" | "completed" | "rejected"
  // doc 10: debt purchase before the committee and after it
  | "debt_scoring" | "debt_rate" | "cheques" | "cheque_review"
  // doc 10 C4: the contract tail that replaces commitments → contract (those two stay for older requests)
  | "contract_draft" | "contract_review" | "signing" | "slots" | "slot_pick" | "in_person" | "activation" | "payout" | "deposit" | "issue"
  // doc 10 C14: a facility's payments after the first
  | "stages" | "stage_review" | "stage_approval"
  // doc 10 C11: a guarantee under an active multiple-use contract
  | "fw_check";
export const SERVICE_REQUEST: Machine<ServiceRequestStatus> = {
  letter: ["limit", "worksheet", "debt_scoring", "limit_short", "cancelled"],
  limit: ["worksheet", "debt_scoring", "limit_short", "cancelled"],
  limit_short: ["worksheet", "debt_scoring", "limit", "cancelled"],
  worksheet: ["submitted", "cancelled"],
  submitted: ["screening"],
  // a VP letter with the collateral specified skips the limit check (doc 09 S28)
  screening: ["returned", "limitcheck", "visit", "rejected"],
  returned: ["submitted", "cancelled"],
  limitcheck: ["visit", "rejected"],
  // the visit may reuse a recent case visit (D2); routes without a pre-defense go straight to the committee
  visit: ["predefense", "committee", "rejected"],
  predefense: ["committee", "returned", "rejected"],
  committee: ["innov", "contract_draft", "debt_rate", "commitments", "rejected"],
  innov: ["contract_draft", "commitments", "rejected", "cancelled"],
  commitments: ["contract", "cancelled"],
  contract: ["completed"],
  // debt purchase (doc 10 C9)
  debt_scoring: ["committee", "rejected", "cancelled"],
  debt_rate: ["cheques", "cancelled"],
  cheques: ["cheque_review", "cancelled"],
  cheque_review: ["cheques", "contract_draft", "rejected", "cancelled"],
  // the contract tail (doc 10 C4, C7, C8, C6, C10, C11)
  contract_draft: ["contract_review", "cancelled"],
  contract_review: ["contract_draft", "signing", "cancelled"],
  signing: ["slots", "cancelled"],
  slots: ["slot_pick", "cancelled"],
  slot_pick: ["in_person", "slots", "cancelled"],
  in_person: ["activation", "payout", "deposit", "completed", "cancelled"],
  activation: ["payout", "deposit", "completed", "cancelled"],
  payout: ["stages", "completed", "cancelled"],
  stages: ["stage_review", "completed"],
  stage_review: ["stage_approval", "stages", "completed"],
  stage_approval: ["payout", "stage_review", "completed"],
  deposit: ["issue", "cancelled"],
  issue: ["completed", "cancelled"],
  fw_check: ["deposit", "rejected", "cancelled"],
  completed: [],
  rejected: [],
  cancelled: [],
};
/** Where a request sits on the company's tracker (doc 09 S24; doc 10 C4). */
export const REVIEW_STAGES: ServiceRequestStatus[] = ["submitted", "screening", "limitcheck", "visit", "predefense", "committee", "innov", "commitments", "contract"];
export const DEBT_STAGES: ServiceRequestStatus[] = ["debt_scoring", "committee", "debt_rate", "cheques", "cheque_review"];
export const CONTRACT_STAGES: ServiceRequestStatus[] = ["contract_draft", "contract_review", "signing", "slots", "slot_pick", "in_person", "activation", "payout", "stages", "stage_review", "stage_approval", "deposit", "issue"];
/** Doc 10 C27: the company may decline until it signs the contract; not while the fund is reviewing. */
export const COMPANY_MAY_END: readonly ServiceRequestStatus[] = ["worksheet", "returned", "innov", "debt_rate", "cheques", "cheque_review", "contract_draft", "contract_review", "signing", "fw_check"];
/** The fund may end it (one proposes, another approves) from the committee to the first payment. */
export const FUND_MAY_END: readonly ServiceRequestStatus[] = ["innov", "debt_rate", "cheques", "cheque_review", "contract_draft", "contract_review", "signing", "slots", "slot_pick", "in_person", "activation", "payout", "deposit", "issue"];
/** Statuses in which a request still counts as live for "one request per service" (doc 09 S21). */
export const NOT_LIVE: ServiceRequestStatus[] = ["contract", "completed", "rejected", "cancelled", ...CONTRACT_STAGES];
export const LIVE_UNTIL_CONTRACT = (s: ServiceRequestStatus) => !NOT_LIVE.includes(s);

/**
 * An investment request (doc 09 D7): the company introduces a project; the fund rejects it, asks for more documents,
 * sends the company to credit scoring, or opens crowdfunding (the tokenised application) for it. The rest of the
 * investment assessment happens outside the system.
 */
export type InvestmentStatus = "submitted" | "more_docs" | "scoring" | "crowdfunding" | "rejected" | "withdrawn";
export const INVESTMENT: Machine<InvestmentStatus> = {
  submitted: ["more_docs", "scoring", "crowdfunding", "rejected", "withdrawn"],
  more_docs: ["submitted", "withdrawn"],
  scoring: ["crowdfunding", "rejected", "more_docs"],
  crowdfunding: [],
  rejected: [],
  withdrawn: [],
};
export const INVESTMENT_DECISIONS = ["more_docs", "scoring", "crowdfunding", "rejected"] as const;
export type InvestmentDecision = (typeof INVESTMENT_DECISIONS)[number];
export const INVESTMENT_STAGES = ["idea", "prototype", "pilot", "sales", "growth"] as const;
