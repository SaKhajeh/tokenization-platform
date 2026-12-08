/**
 * Issuance, disbursement, repayment and payouts (doc 09 S17–S20; PRD M13–M14).
 *
 *   subscription_closed (issue) → the fund manager issues: each reservation becomes an allocation (org_reserved →
 *   series_escrow), the token is deployed and the units minted through the chain outbox → active
 *   → finance prepares the disbursement of the escrow to the project company, the fund manager approves, finance
 *     sends it through Cobank → completed (series_escrow → collection_bank)
 *   → the project company repays from its wallet (org_available → series_repayment)
 *   → at maturity, finance prepares the payout run, the fund manager approves: the waterfall (D27) splits the
 *     collection, the spread goes to the fund, each holder gets principal + return at the investor rate; tokens burned.
 *   → a shortfall blocks the maturity run; the fund manager may declare default, and recoveries are distributed in
 *     runs (cumulative waterfall, pro rata by units), the last one burning the tokens.
 */
import type { Rial } from "./money.js";
import type { Machine } from "./stateMachines.js";
import { perUnitFromPool, waterfall, type WaterfallOrder } from "./pricing.js";

export type DisbursementStatus = "prepared" | "approved" | "sent" | "completed" | "failed" | "cancelled";
export const DISBURSEMENT: Machine<DisbursementStatus> = {
  prepared: ["approved", "cancelled"],
  approved: ["sent", "cancelled"],
  sent: ["completed", "failed"],
  completed: [],
  failed: [],
  cancelled: [],
};

export type PayoutRunStatus = "prepared" | "approved" | "cancelled";
export const PAYOUT_RUN: Machine<PayoutRunStatus> = {
  prepared: ["approved", "cancelled"],
  approved: [],
  cancelled: [],
};

export interface Holding { orgId: string; units: bigint }
export interface PayoutLine { orgId: string; units: bigint; amount: Rial }
export interface PayoutPlan {
  toFund: Rial; // this run's spread to the fund
  toInvestors: Rial; // this run's total to holders (Σ lines)
  perUnit: Rial; // paid per unit in this run
  lines: PayoutLine[];
  undistributed: Rial; // rounding remainder or excess left in series_repayment
  fullyRepaid: boolean; // investors have now received everything they are owed
}

/**
 * Plans a payout run. Cumulative: `collectedTotal` is everything collected for the series so far, `paid` is what
 * earlier runs gave each side; the waterfall is applied to the total and this run pays the difference — so several
 * default-distribution runs never pay a side more than the waterfall allows.
 */
export function planPayout(i: {
  holdings: Holding[];
  investorTotalPerUnit: Rial; // face + investor return
  spreadPerUnit: Rial; // applicant return − investor return
  collectedTotal: Rial;
  paid: { fund: Rial; investors: Rial };
  order: WaterfallOrder;
}): PayoutPlan {
  const units = i.holdings.reduce((a, h) => a + h.units, 0n);
  if (units <= 0n) throw new Error("no units to pay");
  const due = { fund: i.spreadPerUnit * units, investors: i.investorTotalPerUnit * units };
  const w = waterfall(i.collectedTotal, due, i.order);
  const toFund = w.toFund - i.paid.fund;
  const investorsPool = w.toInvestors - i.paid.investors;
  if (toFund < 0n || investorsPool < 0n) throw new Error("earlier runs paid more than the waterfall allows");
  // what each unit has received so far is the same for every holder (pro rata by units)
  const paidPerUnit = i.paid.investors / units;
  const { perUnit } = perUnitFromPool(investorsPool, units, i.investorTotalPerUnit - paidPerUnit);
  const lines = i.holdings.filter((h) => h.units > 0n).map((h) => ({ orgId: h.orgId, units: h.units, amount: perUnit * h.units }));
  const toInvestors = lines.reduce((a, l) => a + l.amount, 0n);
  return {
    toFund, toInvestors, perUnit, lines,
    undistributed: i.collectedTotal - i.paid.fund - i.paid.investors - toFund - toInvestors,
    fullyRepaid: paidPerUnit + perUnit >= i.investorTotalPerUnit,
  };
}

/** Days before maturity on which the project company is reminded of its repayment (FR-PAY-1). */
export const REPAYMENT_NOTICE_DAYS = [30, 7, 1] as const;
