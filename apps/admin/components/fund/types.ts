import type { FundPocket, FundTransferKind, FundTransferStatus } from "@tp/domain/fundWallet";

export interface FundAccount {
  id: string; iban: string; title: string; bank_name: string | null; owner_names: string[]; matched: boolean | null; receives: boolean; pays: boolean; main_in: boolean; main_out: boolean;
  status: "proposed" | "active" | "rejected" | "disabled"; proposed_by: string | null; decision_note: string | null; change: { title?: string; receives?: boolean; pays?: boolean; main_in?: boolean; main_out?: boolean; disable?: boolean } | null; change_by: string | null;
  books: string; on_the_way: string; bank_balance: string | null; bank_balance_at: string | null; gap: string | null;
}
export interface Overview {
  fund: { available: string; held: string; income: string; vat: string; platform: string };
  kept: { companies: string; withdrawing: string; subscriptions: string; raised: string; guarantees: string; unknown: string };
  bank: string; transit: string; investors: { owed: string; keep: string; free: string; short: string }; accounts: FundAccount[]; transfers_on: boolean;
}
export interface Transfer {
  id: string; no: number; kind: FundTransferKind; pocket: FundPocket; amount: string; from_account_id: string | null; from_title: string | null; to_account_id: string | null; to_title: string | null; payee_iban: string | null; payee_name: string | null; payee_bank: string | null; payee_owners: string[];
  reason: string; reference: string | null; happened_on: string | null; has_document: boolean; status: FundTransferStatus; prepared_by: string; prepared_name: string | null; approved_name: string | null; sent_name: string | null; created_at: string; completed_at: string | null; arrived_at: string | null;
  bank_reference: string | null; fail_reason: string | null; closed_reason: string | null;
}
export const KIND_FA: Record<FundTransferKind, string> = { out: "پرداخت به دیگران", internal: "انتقال بین حساب‌های صندوق", to_wallet: "انتقال درآمد به موجودی", record_in: "ثبت ورودی بانک", record_out: "ثبت خروجی بانک" };
export const POCKET_FA: Record<FundPocket, string> = { wallet: "موجودی صندوق", income: "درآمد کارمزدها", vat: "مالیات ارزش افزوده", platform: "سهم سامانه از کارمزدها" };
export const STATUS_FA: Record<FundTransferStatus, [string, "neutral" | "info" | "success" | "warning" | "danger"]> = {
  prepared: ["در انتظار تأیید", "warning"], approved: ["آماده‌ی ارسال", "info"], sent: ["در راه بانک", "info"], completed: ["انجام شد", "success"], failed: ["ناموفق", "danger"], cancelled: ["لغو شد", "neutral"], reverted: ["برگشت خورد", "danger"],
};
export const ENTRY_FA: Record<string, string> = {
  deposit: "واریز", deposit_suspense: "واریز در انتظار بررسی", suspense_credited: "تعیین تکلیف واریز", suspense_refunded: "برگشت واریز", withdrawal_hold: "کنار گذاشتن برداشت", withdrawal_completed: "برداشت شرکت", withdrawal_reverted: "برگشت برداشت", withdrawal_failed: "برداشت ناموفق", withdrawal_released: "آزاد شدن برداشت",
  facility_repayment: "بازپرداخت تسهیلات", service_payout_hold: "کنار گذاشتن پرداخت تسهیلات", service_payout_release: "برگشت پرداخت تسهیلات", service_payout: "پرداخت تسهیلات", invoice_payment: "کارمزد خدمات", guarantee_fee: "کارمزد ضمانت‌نامه", guarantee_fee_refund: "برگشت کارمزد ضمانت‌نامه", guarantee_deposit: "ودیعه‌ی ضمانت‌نامه", guarantee_release: "آزاد شدن ودیعه",
  subscription_reserve: "رزرو سرمایه‌گذاری", subscription_release: "برگشت رزرو", allocation: "تخصیص به فرصت", disbursement: "پرداخت جذب سرمایه به شرکت", payout: "پرداخت به سرمایه‌گذاران",
  fund_out: "پرداخت از کیف پول صندوق", fund_out_hold: "کنار گذاشتن برای پرداخت", fund_out_release: "برگشت مبلغ کنارگذاشته‌شده", fund_out_reverted: "برگشت از بانک", fund_internal: "خروج برای حساب دیگر صندوق", fund_internal_arrived: "رسیدن از حساب دیگر صندوق", fund_internal_reverted: "برگشت انتقال داخلی",
  fund_to_wallet: "انتقال درآمد به موجودی", fund_record_in: "ورودی بانک", fund_record_out: "خروجی بانک",
};
