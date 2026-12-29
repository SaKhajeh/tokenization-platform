/**
 * Issuance, disbursement, repayment and payouts (doc 09 S17–S20; PRD M13–M14).
 *
 *   subscription_closed (issue) → the fund manager issues: each reservation becomes an allocation (org_reserved →
 *   series_escrow), the token is deployed and the units minted through the chain outbox → active
 *   → finance prepares the disbursement of the escrow to the project company, the fund manager approves, finance
 *     sends it through Cobank → completed (series_escrow → collection_bank)
 *   → from the payout the company owes the fund by its own contract: a facility loan with instalments (repayments.ts)
 *   → at maturity the fund pays every holder principal + return from its own wallet, whatever the company has paid:
 *     finance prepares, the fund manager approves; the tokens are burned (doc 10 C26).
 */
import type { Rial } from "./money.js";
import type { Machine } from "./stateMachines.js";
import type { IsoDate } from "./jalali.js";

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
/** What each holder gets at maturity. */
export const payoutLines = (holdings: Holding[], perUnit: Rial): PayoutLine[] => holdings.filter((h) => h.units > 0n).map((h) => ({ orgId: h.orgId, units: h.units, amount: perUnit * h.units }));

export interface Cash { due: IsoDate; amount: Rial }
/**
 * How much of the fund's wallet is really free (doc 10 C26). The instalments the fund receives early are its own, but on
 * each maturity it must hold what it owes the investors beyond what the companies will have paid by that day.
 * `income`: instalments still to come (not the overdue ones: they may never arrive).
 */
export function cashPlan(wallet: Rial, debts: Cash[], income: Cash[]): { keep: Rial; free: Rial; short: Rial } {
  const until = (rows: Cash[], d: IsoDate) => rows.reduce((a, r) => (r.due <= d ? a + r.amount : a), 0n);
  const keep = debts.reduce((a, d) => { const n = until(debts, d.due) - until(income, d.due); return n > a ? n : a; }, 0n);
  return { keep, free: wallet > keep ? wallet - keep : 0n, short: keep > wallet ? keep - wallet : 0n };
}

/** Days before maturity on which finance is told that the wallet does not cover what the investors are owed. */
export const REPAYMENT_NOTICE_DAYS = [30, 7, 1] as const;
