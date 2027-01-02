/**
 * The guide (doc 11): which tours, lessons and practices exist and whom they are for. The texts live in the apps; the keys
 * live here because the API accepts progress only for a key it knows, and the administrators' page lists the lessons.
 */
import { BASE_STAFF_ROLES } from "./permissions.js";

/** One tour per role. A custom staff role uses `tour:custom`: the pages its permissions open. */
export const COMPANY_TOURS = ["org_admin", "preparer", "approver", "viewer"] as const;
export const tourKey = (role: string) => `tour:${(BASE_STAFF_ROLES as readonly string[]).includes(role) || (COMPANY_TOURS as readonly string[]).includes(role) ? role : "custom"}`;

/** The roles a person's tour is about: the credit manager holds every analyst permission, and has one tour, not two. */
export const tourRoles = (roles: readonly string[]): string[] => roles.filter((r) => !(r === "analyst" && roles.includes("credit_manager")));

export interface GuideLesson { key: string; fa: string; about: string; minutes: number; group: "base" | "work" | "admin"; /** for people holding one of these; empty = everyone */ caps: string[] }
const L = (key: string, group: GuideLesson["group"], minutes: number, fa: string, about: string, caps: string[] = []): GuideLesson => ({ key: `lesson:${key}`, fa, about, minutes, group, caps });
export const GUIDE_LESSONS: GuideLesson[] = [
  L("journey", "base", 4, "مسیر یک درخواست، از نامه تا پرداخت", "هر مرحله با کیست و کار بعدی چگونه به او می‌رسد."),
  L("two_people", "base", 3, "چرا هر کار دو نفر می‌خواهد؟", "تهیه و تأیید، رمز یکبارمصرف و ممیزی."),
  L("contract", "work", 4, "قرارداد، از پیش‌نویس تا امضای حضوری", "فیلدها، نسخه‌ی Word، تأیید، تغییر متن و الحاقیه.", ["contract.draft", "contract.approve", "addendum.prepare", "addendum.approve"]),
  L("endings", "work", 3, "پایان دادن به درخواست پیش از پرداخت", "انصراف شرکت، پایان با دو نفر و آنچه برمی‌گردد.", ["request.end", "request.endApprove", "apps.committee"]),
  L("repayment", "work", 4, "اقساط، تأخیر و وجه التزام", "وصول، پرداخت بیرون از کیف پول و تسهیلات مشکل‌دار.", ["repay.collect", "repay.outside", "repay.confirm", "loan.propose", "loan.decide", "loan.waive"]),
  L("fund_wallet", "work", 4, "کیف پول و حساب‌های صندوق", "حساب بانکی تازه، پرداخت از کیف پول، گردش و تطبیق با بانک.", ["fund.view"]),
  L("crowdfunding", "work", 5, "تأمین مالی جمعی: دو بدهی جدا", "از معرفی طرح تا سررسید سرمایه‌گذاران.", ["inv.decide", "inv.recommend", "apps.committee", "series.prepare", "series.publish", "payout.prepare", "payout.approve"]),
  L("users", "admin", 3, "کاربران و نقش‌ها", "افزودن همکار، چند نقش برای یک نفر، تعلیق.", ["admin.users"]),
  L("permissions", "admin", 4, "مجوزها، نقش سفارشی و بررسی دسترسی‌ها", "ماتریس مجوزها و پیدا کردن آنچه کار را متوقف می‌کند.", ["admin.users"]),
  L("substitutes", "admin", 2, "جانشینی در مرخصی", "کار فرد غایب با حکم، بدون دادن نقش دائمی.", ["admin.users"]),
  L("chains", "admin", 3, "زنجیره‌های تأیید و مهلت‌ها", "کار هر مرحله به چه نقشی می‌رسد و چه مهلتی دارد.", ["admin.users"]),
  L("sod", "admin", 2, "تفکیک وظایف", "کدام قاعده همیشه فعال است و کدام با شماست.", ["admin.users"]),
  L("contract_types", "admin", 4, "انواع قرارداد", "نوع تازه، ویرایش متن و قواعد، تأیید و پیش‌فرض.", ["ctype.prepare", "ctype.approve"]),
  L("parameters", "admin", 4, "نرخ‌ها، قواعد و تعرفه", "هر عدد کجاست، چه کسی تغییرش می‌دهد و از کی اثر دارد.", ["param.rules", "param.rates", "param.tariff", "param.method", "param.approve"]),
  L("calendar", "admin", 2, "تقویم، تعطیلات و مشخصات صندوق", "روزهای بسته، صاحبان امضا و داور در متن قراردادها.", ["param.calendar", "contract.settings"]),
  L("audit", "admin", 3, "عملیات و ممیزی", "تراز دفتر کل، صف زنجیره و سابقه‌ای که پاک نمی‌شود.", ["ledger.view", "chain.view", "jobs.run"]),
];

export interface GuidePractice { key: string; fa: string; about: string; minutes: number; caps: string[] }
export const GUIDE_PRACTICES: GuidePractice[] = [
  { key: "practice:request", fa: "یک درخواست کامل، از بررسی تا واریز", about: "به جای هر نقش می‌نشینید و درخواست یک شرکت نمونه را از غربالگری تا پرداخت پیش می‌برید.", minutes: 12, caps: [] },
  { key: "practice:access", fa: "مدیریت کاربران و دسترسی‌ها", about: "همکار تازه، نقش سفارشی، جانشینی، مهلت و تفکیک وظایف؛ هر چه بخواهید امتحان کنید.", minutes: 8, caps: ["admin.users"] },
];

export const GUIDE_KEYS: ReadonlySet<string> = new Set([
  ...[...BASE_STAFF_ROLES, ...COMPANY_TOURS, "custom"].map((r) => `tour:${r}`), ...GUIDE_LESSONS.map((l) => l.key), ...GUIDE_PRACTICES.map((p) => p.key),
]);
export const lessonsFor = (caps: readonly string[]) => GUIDE_LESSONS.filter((l) => !l.caps.length || l.caps.some((c) => caps.includes(c)));
export const practicesFor = (caps: readonly string[]) => GUIDE_PRACTICES.filter((l) => !l.caps.length || l.caps.some((c) => caps.includes(c)));
