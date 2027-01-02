/** Labels for the service flow screens (doc 09). */
export { SERVICE_FA, SERVICES, FACILITY_ROUTES, RATE_KIND, type ServiceKind, type FacilityRoute } from "@tp/domain/services";

export const REQUEST_FA: Record<string, [string, "neutral" | "info" | "warning" | "danger" | "success"]> = {
  letter: ["نامه — پیش‌نویس", "neutral"], limit: ["در انتظار حد اعتباری", "warning"], limit_short: ["حد کمتر از درخواست", "danger"],
  worksheet: ["کاربرگ در دست شرکت", "neutral"], cancelled: ["لغو شد", "neutral"],
  submitted: ["ارسال شد — غربالگری", "warning"], screening: ["غربالگری", "warning"], returned: ["برگشت برای رفع نقص", "neutral"], limitcheck: ["بررسی حد طرح", "warning"],
  visit: ["بازدید", "warning"], predefense: ["پیش‌دفاع", "warning"], committee: ["کمیته", "warning"], innov: ["تأییدیه‌ی صندوق نوآوری", "warning"],
  commitments: ["امضای تعهدات (شرکت)", "info"], contract: ["قرارداد — پیگیری حضوری", "info"], debt_scoring: ["خرید دین — امتیازدهی", "warning"], debt_rate: ["خرید دین — تعیین نرخ", "warning"], cheques: ["چک‌ها در دست شرکت", "neutral"], cheque_review: ["بررسی چک‌ها", "warning"],
  contract_draft: ["تنظیم قرارداد", "warning"], contract_review: ["تأیید قرارداد", "warning"], signing: ["تأیید شرکت با رمز پیامکی", "neutral"], slots: ["پیشنهاد زمان امضا", "warning"], slot_pick: ["انتخاب زمان (شرکت)", "neutral"],
  in_person: ["امضای حضوری", "warning"], activation: ["فعال‌سازی قرارداد دفعات", "warning"], payout: ["پرداخت", "warning"], stages: ["منتظر درخواست مرحله‌ی بعد", "neutral"], stage_review: ["بررسی مرحله‌ی پرداخت", "warning"], stage_approval: ["تأیید مرحله‌ی پرداخت", "warning"], deposit: ["ودیعه و کارمزد (شرکت)", "neutral"], issue: ["صدور ضمانت‌نامه", "warning"], fw_check: ["بررسی سقف قرارداد دفعات", "warning"],
  completed: ["انجام شد", "success"], rejected: ["پذیرفته نشد", "danger"],
};
/** The capability that acts at each stage (the permission matrix decides who holds it, doc 09 S29). */
export const STAGE_CAP: Record<string, string> = {
  submitted: "sr.review", screening: "sr.review", limitcheck: "sr.review", visit: "sr.visit", predefense: "sr.review",
  committee: "sr.committee", innov: "sr.contract", contract: "sr.contract",
  debt_scoring: "contract.draft", debt_rate: "contract.activate", cheque_review: "contract.draft", contract_draft: "contract.draft", contract_review: "contract.approve", slots: "contract.draft",
  in_person: "contract.draft", activation: "contract.activate", payout: "srpay.prepare", stage_review: "stage.review", stage_approval: "stage.approve", issue: "contract.draft", fw_check: "contract.draft",
};
export const INQUIRY_FA: Record<string, [string, "neutral" | "info" | "warning" | "danger" | "success"]> = {
  submitted: ["در انتظار بررسی", "warning"], done: ["خدمات باز شد", "success"], declined: ["خدمتی باز نشد", "danger"],
};
export const KB_FA: Record<string, string> = { yes: "دانش‌بنیان", no: "دانش‌بنیان نیست", in_progress: "در جریان" };
/** billion toman ⇄ rials, for the rule and ceiling inputs. */
export const bnToRials = (bn: string) => { const n = Number(bn.replace(/[٬,]/g, "").replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))); return Number.isFinite(n) && n > 0 ? (BigInt(Math.round(n * 1000)) * 10_000_000n).toString() : ""; };
export const rialsToBn = (r: string | null | undefined) => (r ? String(Number(BigInt(r) / 10_000_000n) / 1000) : "");
