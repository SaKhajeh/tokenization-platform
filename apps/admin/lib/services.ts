/** Labels for the service flow screens (doc 09). */
export { SERVICE_FA, SERVICES, FACILITY_ROUTES, RATE_KIND, type ServiceKind, type FacilityRoute } from "@tp/domain/services";

export const REQUEST_FA: Record<string, [string, "neutral" | "info" | "warning" | "danger" | "success"]> = {
  letter: ["نامه — پیش‌نویس", "neutral"], limit: ["در انتظار حد اعتباری", "warning"], limit_short: ["حد کمتر از درخواست", "danger"],
  worksheet: ["کاربرگ در دست شرکت", "neutral"], cancelled: ["لغو شد", "neutral"],
  submitted: ["ارسال شد — غربالگری", "warning"], screening: ["غربالگری", "warning"], returned: ["برگشت برای رفع نقص", "neutral"], limitcheck: ["بررسی حد طرح", "warning"],
  visit: ["بازدید", "warning"], predefense: ["پیش‌دفاع", "warning"], committee: ["کمیته", "warning"], innov: ["تأییدیه‌ی صندوق نوآوری", "warning"],
  commitments: ["امضای تعهدات (شرکت)", "info"], contract: ["قرارداد — پیگیری حضوری", "info"], completed: ["انجام شد", "success"], rejected: ["پذیرفته نشد", "danger"],
};
/** Who acts at each stage (the screen shows the action only to them). */
export const STAGE_ROLES: Record<string, string[]> = {
  submitted: ["analyst"], screening: ["analyst"], limitcheck: ["analyst"], visit: ["analyst", "technical_expert"], predefense: ["analyst", "credit_manager"],
  committee: ["fund_manager"], innov: ["credit_manager", "fund_manager"], contract: ["credit_manager", "fund_manager"],
};
export const INQUIRY_FA: Record<string, [string, "neutral" | "info" | "warning" | "danger" | "success"]> = {
  submitted: ["در انتظار بررسی", "warning"], done: ["خدمات باز شد", "success"], declined: ["خدمتی باز نشد", "danger"],
};
export const KB_FA: Record<string, string> = { yes: "دانش‌بنیان", no: "دانش‌بنیان نیست", in_progress: "در جریان" };
/** billion toman ⇄ rials, for the rule and ceiling inputs. */
export const bnToRials = (bn: string) => { const n = Number(bn.replace(/[٬,]/g, "").replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))); return Number.isFinite(n) && n > 0 ? (BigInt(Math.round(n * 1000)) * 10_000_000n).toString() : ""; };
export const rialsToBn = (r: string | null | undefined) => (r ? String(Number(BigInt(r) / 10_000_000n) / 1000) : "");
