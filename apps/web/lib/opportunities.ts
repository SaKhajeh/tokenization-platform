/** Crowdfunding opportunities and subscriptions (doc 09 S14–S16): API shapes and labels. */
export interface Opportunity {
  series_code: string; title: string; summary: string; status: string; company: string; sector: string; location: string;
  face_value_per_unit: string; target_amount: string; min_amount: string | null; under_subscription_rule: "all_or_nothing" | "keep_raised";
  investor_rate: string; duration_days: number; subscription_open_on: string; subscription_close_on: string; close_on_target: boolean;
  min_units_per_org: number; max_units_per_org: number | null; total_units: string; remaining_units: string; raised_amount: string;
  expected_return_per_unit: string; expected_maturity: string; terms_hash: string; fund_income: { per_unit: string; total: string; percent: string; services: string[] }; investors_first: boolean; investor_text: { p: string; bold?: boolean; center?: boolean }[] | null; window_open: boolean; own: boolean; my_units?: string | null;
  subscriptions?: Subscription[];
}
export interface Subscription {
  id: string; series_code: string; title: string; units: string; amount: string; status: string; prepared_by: string; approved_by: string | null;
  reserved_at: string | null; closed_reason: string | null; series_status: string; investor_rate?: string; duration_days?: number; created_at: string;
}
export interface Quote { units: string; amount: string; eligible: boolean; errors: string[]; reasons: string[]; available: string; expected_return: string; expected_maturity: string; terms_hash: string }

export const SERIES_FA: Record<string, [string, string]> = {
  subscription_open: ["پذیره‌نویسی باز", "success"], subscription_closed: ["پذیره‌نویسی بسته شد", "info"], issued: ["منتشر شد", "info"], active: ["فعال", "info"],
  matured: ["سررسید شد", "neutral"], paid_out: ["تسویه شد", "neutral"], redeemed: ["تسویه شد", "neutral"], cancelled: ["لغو شد", "neutral"],
};
export const SUB_FA: Record<string, [string, string]> = {
  pending_approval: ["منتظر تأیید", "warning"], reserved: ["مبلغ رزرو شد", "success"], allocated: ["واحد تخصیص یافت", "success"], released: ["مبلغ برگشت", "neutral"], cancelled: ["لغو شد", "neutral"],
};
/** "0.24" → «۲۴٪» */
export const ratePct = (r: string | undefined) => (r ? `${(Number(r) * 100).toLocaleString("fa-IR", { maximumFractionDigits: 2 })}٪` : "—");

/** doc 09 S17–S20 */
export interface Obligation { series_code: string; title: string; status: string; issue_date: string | null; maturity_date: string | null; issued_amount: string; due: string; repaid: string; remaining: string; applicant_rate: string; fund_income: string; disbursement: { status: string; amount: string; completed_at: string | null } | null }
export interface Portfolio {
  holdings: { series_code: string; title: string; status: string; units: string; maturity_date: string | null; investor_rate: string; expected_payout: string | null }[];
  minting: { series_code: string; units: string }[];
  payouts: { series_code: string; kind: string; units: string; amount: string; at: string }[];
}
export const DISB_FA: Record<string, [string, string]> = { prepared: ["در حال آماده‌سازی", "info"], approved: ["تأیید شد", "info"], sent: ["ارسال به بانک", "warning"], completed: ["واریز شد", "success"], failed: ["ناموفق", "danger"], cancelled: ["لغو", "neutral"] };
Object.assign(SERIES_FA, { issued: ["در حال صدور واحدها", "info"], active: ["فعال", "success"], matured: ["سررسید شد", "warning"], paid_out: ["تسویه شد", "success"], defaulted: ["نکول", "danger"] });
