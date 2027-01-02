/**
 * The fund's own bank accounts and wallet (doc 10 C32–C33).
 *
 * An account receives deposits, pays out, or both (then it must be connected to Jibit); with neither it is an account of
 * the fund outside the platform: money from it goes to the fund's wallet, and money can be sent to it.
 */
import type { Machine } from "./stateMachines.js";

export type FundAccountStatus = "proposed" | "active" | "rejected" | "disabled";
export const FUND_ACCOUNT: Machine<FundAccountStatus> = { proposed: ["active", "rejected"], active: ["disabled"], rejected: [], disabled: [] };

/** out: to another account; internal: between two connected accounts; to_wallet: income becomes money to spend; record_*: what the bank did by itself. */
export const FUND_TRANSFER_KINDS = ["out", "internal", "to_wallet", "record_in", "record_out"] as const;
export type FundTransferKind = (typeof FUND_TRANSFER_KINDS)[number];
/** Where the money of a transfer comes from (or, for record_in, goes to). */
export const FUND_POCKETS = ["wallet", "income", "vat", "platform"] as const;
export type FundPocket = (typeof FUND_POCKETS)[number];

export type FundTransferStatus = "prepared" | "approved" | "sent" | "completed" | "failed" | "cancelled" | "reverted";
/** Only `out` and `internal` go to the bank; the others are complete once approved. */
export const FUND_TRANSFER: Machine<FundTransferStatus> = {
  prepared: ["approved", "completed", "cancelled"], approved: ["sent", "cancelled"], sent: ["completed", "failed"], completed: ["reverted"], failed: [], cancelled: [], reverted: [],
};
export const goesToBank = (k: FundTransferKind) => k === "out" || k === "internal";

export interface PayerAccount { id: string; main: boolean; /** in the books, less what is on its way out */ free: bigint }
/** The account a payment leaves from: the main one when it has enough, else the fullest that does; null when none has. */
export function pickPayer(accounts: PayerAccount[], amount: bigint): string | null {
  const able = accounts.filter((a) => a.free >= amount).sort((a, b) => (a.main !== b.main ? (a.main ? -1 : 1) : a.free < b.free ? 1 : a.free > b.free ? -1 : 0));
  return able[0]?.id ?? null;
}
/** What the bank shows minus what it should show: 0 means the books and the bank agree. Transfers on their way may already have left. */
export function bankGap(books: bigint, onTheWay: bigint, bank: bigint): bigint {
  if (bank > books) return bank - books;
  const low = books - onTheWay;
  return bank < low ? bank - low : 0n;
}
