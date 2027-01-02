/** The service flow (doc 09): API shapes and the Farsi content the company reads before asking. */
import { SERVICE_FA, type ServiceKind } from "@tp/domain/services";

export { SERVICE_FA };
export type { ServiceKind };

export interface Opened { on: boolean; max_rials: string | null; note: string | null }
export interface Inquiry {
  id: string; kind: "first" | "again"; status: "submitted" | "done" | "declined"; request_text: string; interests: string[]; change_note: string | null;
  opened: Record<string, Opened> | null; message: string | null; created_at: string; decided_at: string | null;
  ghazal: { kb: string; kb_valid_to?: string; products: string; stage: string } | null;
}
export type Availability = "inquiry_needed" | "waiting" | "open" | "closed" | "not_eligible";
export interface ServiceRow { service: ServiceKind; status: Availability; max_rials?: string | null; note?: string | null; cap: { free: string; max: string } | null; request: { id: string; status: string; request_no: string | null } | null }
export interface Catalog { sales_last_year: string | null; sales_band: 1 | 2 | 3 | null; inquiry: Inquiry | null; services: ServiceRow[]; rates?: { version: number; bps: Record<ServiceKind, number> }; rules: { band1: string; band2: string; midExcluded: string[]; caps: Record<string, { free: string; max: string }> } }
export interface ServiceRequest { id: string; request_no: string | null; service: ServiceKind; status: string; subject: string; amount_rials: string | null; collateral_offered: string[]; signed_at: string | null; limit_capacity: string | null; approved_amount?: string | null; end_reason?: string | null; slots?: { place: string | null; items: { date: string; from: string; to: string }[] } | null; slot_chosen?: number | null; slot_at?: string | null; framework_id?: string | null; vp_letter?: boolean; created_at: string; updated_at: string; events?: { from_status: string | null; to_status: string; at: string }[] }

export const FACILITIES: ServiceKind[] = ["prototype", "preindustrial", "industrial", "growth", "contract", "leasing", "istisna"];
export const COLLATERAL_FA: Record<string, string> = { cheque: "چک", promissory: "سفته", property: "وثیقه‌ی ملکی (سند)", bank_guarantee: "ضمانت‌نامه‌ی بانکی", securities: "سهام یا اوراق بهادار" };
export const AVAIL_FA: Record<Availability, [string, string]> = {
  inquiry_needed: ["پس از بررسی غزال", "neutral"], waiting: ["در انتظار بررسی", "warning"], open: ["باز است", "success"], closed: ["برای شما باز نشده", "neutral"], not_eligible: ["شامل شرکت نمی‌شود", "danger"],
};
export const REQUEST_FA: Record<string, [string, string]> = {
  letter: ["نامه‌ی درخواست — پیش‌نویس", "neutral"], limit: ["در انتظار حد اعتباری", "warning"], limit_short: ["حد اعتباری کمتر از درخواست", "danger"],
  worksheet: ["کاربرگ را کامل کنید", "info"], cancelled: ["لغو شد", "neutral"],
  submitted: ["ارسال شد", "info"], screening: ["غربالگری", "info"], returned: ["نیاز به رفع نقص", "danger"], limitcheck: ["بررسی حد طرح", "info"],
  visit: ["بازدید", "info"], predefense: ["پیش‌دفاع", "warning"], committee: ["کمیته", "info"], innov: ["تأییدیه‌ی صندوق نوآوری", "warning"],
  commitments: ["امضای تعهدات", "warning"], contract: ["قرارداد — پیگیری حضوری", "success"], completed: ["انجام شد", "success"], rejected: ["پذیرفته نشد", "danger"],
  // debt purchase, the contract steps, payment and guarantees (doc 10)
  debt_scoring: ["امتیازدهی صندوق", "info"], debt_rate: ["تعیین نرخ", "info"], cheques: ["چک‌ها را ثبت کنید", "warning"], cheque_review: ["بررسی چک‌ها", "info"],
  contract_draft: ["تهیه‌ی قرارداد", "info"], contract_review: ["تأیید قرارداد در صندوق", "info"], signing: ["قرارداد آماده‌ی تأیید شماست", "warning"], slots: ["تعیین زمان امضای حضوری", "info"], slot_pick: ["زمان امضا را انتخاب کنید", "warning"],
  in_person: ["امضای حضوری", "info"], activation: ["فعال‌سازی قرارداد دفعات", "info"], payout: ["پرداخت", "info"], stages: ["در جریان؛ مرحله‌ی بعد با شما", "info"], stage_review: ["بررسی مرحله‌ی بعد", "info"], stage_approval: ["بررسی مرحله‌ی بعد", "info"], deposit: ["ودیعه و کارمزد را بپردازید", "warning"], issue: ["صدور ضمانت‌نامه", "info"], fw_check: ["بررسی سقف قرارداد دفعات", "info"],
};
/** What waits for the company, with the words of its one next step. */
export const COMPANY_TURN: Record<string, { title: string; label: string }> = {
  signing: { title: "قرارداد آماده‌ی تأیید شماست", label: "خواندن و تأیید" }, slot_pick: { title: "زمان امضای حضوری را انتخاب کنید", label: "انتخاب زمان" },
  cheques: { title: "چک‌های خرید دین را ثبت کنید", label: "ثبت چک‌ها" }, deposit: { title: "ودیعه و کارمزد ضمانت‌نامه را بپردازید", label: "پرداخت از کیف پول" },
};
export const JOURNEY = ["درخواست بررسی", "بررسی غزال و باز شدن خدمات", "نامه‌ی درخواست", "تعیین حد اعتباری", "تکمیل کاربرگ", "بررسی و کمیته", "قرارداد، امضا و پرداخت"];
export const GJOURNEY = ["نامه‌ی درخواست", "تعیین حد اعتباری", "فرم ضمانت‌نامه و مدارک", "بررسی و کمیته", "قرارداد و امضا", "ودیعه و صدور ضمانت‌نامه"];

/** What each service is for and what it asks for (from the fund's forms; the simulator approved on 2026-12-07). */
export const INFO: Record<ServiceKind, { need: string; fit: string; docs: string[] }> = {
  prototype: { need: "می‌خواهم نمونه‌ی محصولم را بسازم یا آن را ارتقا دهم", fit: "برای ساخت نمونه، ارتقای مشخصات فنی محصول (دست‌کم ۳۰٪) یا تولید تعداد محدود برای گرفتن تأییدیه و مجوز.",
    docs: ["گزارش مشاور فنی متخصص", "جداول هزینه‌کرد با پیش‌فاکتورها", "برنامه‌ی تولید", "برنامه‌ی نظارتی مهر و امضاشده", "تصویر محل اجرای طرح و محصول"] },
  preindustrial: { need: "نمونه دارم و می‌خواهم تولید آزمایشی و پایلوت را راه بیندازم", fit: "برای تجهیز و آماده‌سازی خط، آزمون و رفع اشکال، تولید آزمایشی و پایلوت در مقیاس محدود و بازاریابی اولیه.",
    docs: ["گزارش مشاور فنی متخصص", "جداول هزینه‌کرد با پیش‌فاکتورها", "برنامه‌ی تولید", "برنامه‌ی نظارتی", "تصویر محل اجرای طرح و محصول"] },
  industrial: { need: "می‌خواهم خط تولید را توسعه دهم یا ماشین‌آلات بخرم", fit: "برای خرید، نصب و راه‌اندازی تجهیزات تولیدی و آزمایشگاهی برای افزایش ظرفیت، کیفیت، کاهش بهای تمام‌شده یا تنوع محصول.",
    docs: ["گزارش مشاور فنی متخصص", "جداول هزینه‌کرد", "برنامه‌ی تولید", "برنامه‌ی نظارتی", "برنامه‌ی زمانی و مسیر بحرانی (CPM)", "شاخص‌های اقتصادی طرح"] },
  growth: { need: "برای افزایش تولید، هزینه‌ی جاری (مواد، دستمزد، خدمات) کم دارم", fit: "برای تأمین هزینه‌های جاری لازم برای افزایش تولید یا توسعه‌ی محصول طرح.",
    docs: ["جداول هزینه‌کرد", "برنامه‌ی تولید", "برنامه‌ی نظارتی", "تصویر محل اجرای طرح و محصول"] },
  contract: { need: "قرارداد جاری دارم و برای اجرای آن منابع کم دارم", fit: "برای تأمین کسری هزینه‌های قرارداد(های) جاری شرکت برای تولید محصول طرح.",
    docs: ["جدول قراردادهای جاری با تأیید کارفرما", "جداول هزینه‌کرد", "برنامه‌ی تولید", "برنامه‌ی نظارتی", "تصویر محصول"] },
  leasing: { need: "خریدار محصول آماده‌ی من برای خرید اقساطی به تأمین مالی نیاز دارد", fit: "برای تأمین مالی خریدار محصول دانش‌بنیانِ آماده؛ صندوق بهای محصول را می‌پردازد و خریدار اقساط را. فروشنده و خریدار هر دو حد اعتباری لازم دارند.",
    docs: ["پیش‌فاکتور یا قرارداد فروش", "تصویر محصول با شماره‌ی سریال", "جدول قیمت‌گذاری محصول", "جداول هزینه‌کرد", "تصویر محل فعالیت خریدار"] },
  istisna: { need: "خریدار ساخت محصولی را سفارش داده و ساخت آن باید تکمیل شود", fit: "برای تأمین مالی خریدار در تکمیل ساخت محصول سفارشی؛ پرداخت مرحله‌ای طبق برنامه‌ی ساخت و نظارت. فروشنده و خریدار هر دو حد اعتباری لازم دارند.",
    docs: ["پیش‌فاکتور یا قرارداد", "تصویر محصول در جریان ساخت", "برنامه‌ی اجرایی ساخت", "جدول قیمت‌گذاری", "برنامه‌ی نظارتی", "تصویر محل فعالیت خریدار"] },
  internal: { need: "برای طرحم تسهیلات از منابع خود صندوق می‌خواهم", fit: "تسهیلات داخلی صندوق (جعاله، مشارکت مدنی، فروش اقساطی یا قرض‌الحسنه) با کاربرگ عمومی و بدون استعلام غزال.",
    docs: ["جداول هزینه‌کرد با پیش‌فاکتورها", "برنامه‌ی اجرای طرح", "تصویر محل اجرای طرح"] },
  debt: { need: "چک‌های مدت‌دار مشتریانم را دارم و نقدینگی می‌خواهم", fit: "صندوق چک‌های تجاری صیادی مشتریان شما را به نرخ تنزیل ماهانه می‌خرد؛ مبلغ اسمی از سقف تسهیلات حد اعتباری کم می‌شود.",
    docs: ["تصویر چک‌های صیادی و ثبت در سامانه‌ی صیاد", "فاکتور یا قرارداد فروش مرتبط با هر چک"] },
  guarantee: { need: "کارفرما یا مناقصه‌گزار از شرکت ضمانت‌نامه خواسته است", fit: "ضمانت‌نامه‌ی شرکت در مناقصه، پیش‌پرداخت، حسن انجام تعهدات یا استرداد کسور. استعلام غزال لازم نیست؛ مبلغ با سقف ضمانت‌نامه‌ی حد اعتباری سنجیده می‌شود.",
    docs: ["قرارداد یا آگهی مناقصه", "متن ضمانت‌نامه‌ی مورد درخواست ذی‌نفع (در صورت وجود)"] },
};

export function stepsOf(s: ServiceKind): string[] {
  if (s === "guarantee") return ["نامه‌ی درخواست: مبلغ و وثایق قابل ارائه (بدون استعلام غزال)", "تعیین حد اعتباری (یک بار برای شرکت)", "فرم ضمانت‌نامه و مدارک", "بررسی کارشناس و کمیته: مبلغ مصوب و وثایق", "قرارداد: تأیید با رمز پیامکی، سپس امضای حضوری در زمانی که انتخاب می‌کنید", "پرداخت ودیعه و کارمزد از کیف پول و صدور ضمانت‌نامه"];
  if (s === "debt") return ["نامه‌ی درخواست: جمع مبلغ اسمی چک‌ها", "تعیین حد اعتباری (یک بار برای شرکت)", "امتیازدهی و کمیته: سقف خرید و مدت", "تعیین نرخ ماهانه", "ثبت چک‌ها و تصویر آن‌ها؛ کارشناس هر چک را بررسی می‌کند", "قرارداد: تأیید با رمز پیامکی، سپس امضای حضوری و تحویل چک‌ها", "پرداخت بهای چک‌ها به حساب شما"];
  if (s === "internal") return ["نامه‌ی درخواست: مبلغ و وثایق قابل ارائه", "تعیین حد اعتباری (یک بار برای شرکت)", "کاربرگ عمومی: طرح، هزینه‌ها و مدارک", "بررسی کارشناسی، بازدید و کمیته", "قرارداد: تأیید با رمز پیامکی، سپس امضای حضوری", "پرداخت مرحله‌ی اول به حساب شما"];
  return ["درخواست بررسی غزال و تعیین خدمات قابل دریافت (یک بار)", "نامه‌ی درخواست: مبلغ و وثایق قابل ارائه", s === "leasing" || s === "istisna" ? "حد اعتباری فروشنده (شما) و خریدار" : "تعیین حد اعتباری (یک بار برای شرکت)",
    "تکمیل کاربرگ و مدارک", "بررسی کارشناسی و بازدید", "کمیته: مبلغ مصوب و وثایق", "قرارداد: تأیید با رمز پیامکی، سپس امضای حضوری", "پرداخت مرحله‌ی اول به حساب شما"];
}

/** Where the facilities journey stands (0-based index into JOURNEY). */
export function journeyAt(cat: Catalog | null | undefined, requests: ServiceRequest[] | null | undefined): number {
  if (!cat?.inquiry) return 0;
  const decided = cat.services.some((s) => FACILITIES.includes(s.service) && (s.status === "open" || s.status === "closed"));
  if (!decided) return 1;
  const rs = (requests ?? []).filter((r) => FACILITIES.includes(r.service) && r.status !== "cancelled");
  if (rs.some((r) => ["contract_draft", "contract_review", "signing", "slots", "slot_pick", "in_person", "activation", "payout", "stages", "stage_review", "stage_approval", "commitments", "contract"].includes(r.status))) return 6;
  if (rs.some((r) => ["submitted", "screening", "limitcheck", "visit", "predefense", "committee", "innov"].includes(r.status))) return 5;
  if (rs.some((r) => r.status === "worksheet" || r.status === "returned")) return 4;
  if (rs.some((r) => r.status === "limit" || r.status === "limit_short")) return 3;
  return 2;
}

export interface OrgProfile { kb_status: "yes" | "no" | "in_progress" | null; activity_field: string | null; province: string | null; sales_last_year: string | null; contact_email: string | null; heard_from: string | null; crowdfunding_enabled?: boolean }
export const KB_FA: [string, string][] = [["yes", "دانش‌بنیان است"], ["in_progress", "در حال اخذ تأییدیه"], ["no", "دانش‌بنیان نیست"]];
export const HEARD_FA: [string, string][] = [["site", "وبگاه صندوق"], ["vp", "معاونت علمی و فناوری"], ["park", "پارک علم و فناوری یا مرکز رشد"], ["friend", "معرفی دیگران"], ["event", "رویداد یا نمایشگاه"], ["other", "سایر"]];
export const PROVINCES = ["تهران", "البرز", "اصفهان", "خراسان رضوی", "فارس", "آذربایجان شرقی", "آذربایجان غربی", "اردبیل", "ایلام", "بوشهر", "چهارمحال و بختیاری", "خراسان جنوبی", "خراسان شمالی", "خوزستان", "زنجان", "سمنان", "سیستان و بلوچستان", "قزوین", "قم", "کردستان", "کرمان", "کرمانشاه", "کهگیلویه و بویراحمد", "گلستان", "گیلان", "لرستان", "مازندران", "مرکزی", "هرمزگان", "همدان", "یزد"];

/** The fund manager's rate for a service, as the company reads it (doc 09 S25). */
export function rateText(s: ServiceKind, bps: number | undefined): string | null {
  if (bps === undefined) return null;
  const p = `${(bps / 100).toLocaleString("fa-IR")}٪`;
  return s === "prototype" ? `کارمزد ${p}` : s === "guarantee" ? `کارمزد ${p} سالانه` : s === "debt" ? `نرخ تنزیل ${p} ماهانه` : `نرخ سود ${p}`;
}
