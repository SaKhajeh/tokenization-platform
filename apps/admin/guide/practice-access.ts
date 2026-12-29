import type { Practice } from "./practice";

type P = Extract<Practice, { key: "practice:access" }>;
/** The access practice's tasks; each one ticks itself when the sample shows it was done. */
export const MISSIONS: { title: string; how: string; tab: string; target: string; done: (p: P) => boolean }[] = [
  { title: "یک همکار تازه اضافه کنید", how: "مثلاً «سارا رضایی» با شماره‌ی ۰۹۱۲۱۱۱۱۱۱۱ و نقش «کارشناس اعتباری».", tab: "users", target: "[data-tour=add-staff]", done: ({ data, base }) => data.staff.length > base.staff.length },
  { title: "به یک نفر نقش دوم بدهید", how: "در جدول کارمندان، کنار نام او نقش دیگری را تیک بزنید.", tab: "users", target: "main .table tbody tr:nth-child(4)", done: ({ data }) => data.staff.some((u) => u.roles.length > 1) },
  { title: "تنها مدیر مالی را تعلیق کنید، نتیجه را ببینید و دوباره فعالش کنید", how: "برای «شیرین وحیدی» دلیل را بنویسید و تعلیق کنید. سپس برگه‌ی «بررسی دسترسی‌ها» را ببینید: چه چیزی متوقف شد؟ بعد او را فعال کنید.", tab: "users", target: "main .table tbody tr:nth-child(8)", done: ({ did }) => !!did.reactivated },
  { title: "یک نقش سفارشی بسازید", how: "مثلاً «کارشناس بازرسی»، با مجوزهای «حسابرس».", tab: "perm", target: "[data-tour=add-role]", done: ({ data }) => data.roles.some((r) => r.custom) },
  { title: "یک مجوز را در جدول تغییر دهید", how: "در ستون نقش تازه، یک مجوز را اضافه یا کم کنید. خانه رنگی می‌شود.", tab: "perm", target: "main .table.perm thead", done: ({ did }) => !!did.permission },
  { title: "برای یک مرخصی جانشین بگذارید", how: "فرد غایب، جانشین و بازه را انتخاب کنید و هر فایل PDF یا تصویری را به جای حکم بگذارید؛ فایل جایی فرستاده نمی‌شود.", tab: "subs", target: "main .card", done: ({ data }) => data.substitutions.length > 0 },
  { title: "مهلت یک مرحله را عوض کنید", how: "مثلاً «تأیید قرارداد» را از ۴۸ به ۲۴ ساعت برسانید و «ثبت» را بزنید.", tab: "chains", target: "main .card ol", done: ({ did }) => !!did.chain },
  { title: "یک قاعده‌ی تفکیک وظایف را روشن یا خاموش کنید", how: "مثلاً «تغییر قواعد و نرخ خدمات با تأیید کارمند دوم».", tab: "sod", target: "main .card .stack", done: ({ did }) => !!did.sod },
];
