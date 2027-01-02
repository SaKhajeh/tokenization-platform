import type { TourStep } from "@tp/ui";
import { STAFF_ROLE_FA } from "@tp/ui";

/** A step of a role's tour; `caps`: only for someone who may open that page (the matrix may have changed the role). */
export type StaffStep = TourStep & { caps?: string[] };
const TABS = "main .tabs", tab = (k: string) => `main [data-tab="${k}"]`, nav = (href: string) => `aside a[href="${href}"]`;

const START: StaffStep[] = [
  { path: "/", target: "[data-tour=tasks]", title: "کار شما از اینجا شروع می‌شود", text: "هر کاری که نوبت نقش شماست، خودش اینجا می‌آید: عنوان، اولویت و موعد. روی عنوان بزنید تا همان صفحه باز شود. کار که انجام شد، از فهرست بیرون می‌رود." },
  { path: "/", target: "[data-tour=counts]", title: "چند کار باز و چند کار عقب‌افتاده", text: "کاری که از موعدش بگذرد، در داشبورد مدیر صندوق هم دیده می‌شود. هر روز اول این دو عدد را ببینید." },
];
const END: StaffStep[] = [
  { path: "/", target: nav("/guide"), title: "راهنما همیشه اینجاست", text: "این تور را دوباره ببینید، درس‌های کوتاه نقش خود را بخوانید، یا در «تمرین» یک درخواست نمونه را از اول تا آخر پیش ببرید. تمرین به اطلاعات واقعی دست نمی‌زند." },
];

const ROLE: Record<string, StaffStep[]> = {
  super_admin: [
    { path: "/access", target: tab("users"), press: true, caps: ["admin.users"], title: "کاربران", text: "همکار را با نام و شماره‌ی همراه اضافه کنید و نقشش را بدهید. ورود او فقط با رمز یکبارمصرف همان شماره است. هر نفر می‌تواند چند نقش داشته باشد." },
    { path: "/access", target: tab("check"), press: true, caps: ["admin.users"], title: "بررسی دسترسی‌ها", text: "سامانه خودش می‌گوید چه چیزی کار را متوقف می‌کند؛ مثلاً مجوزی که هیچ‌کس ندارد، یا کاری که تهیه و تأییدش دست یک نفر مانده است. پس از هر تغییر نقش، اینجا را ببینید." },
    { path: "/access", target: tab("perm"), press: true, caps: ["admin.users"], title: "نقش‌ها و مجوزها", text: "هر سطر یک مجوز و هر ستون یک نقش است. منو و دکمه‌های هر نفر از همین جدول ساخته می‌شود. پایین جدول می‌توانید نقش تازه بسازید." },
    { path: "/access", target: tab("subs"), press: true, caps: ["admin.users"], title: "جانشینی", text: "برای مرخصی نقش کسی را عوض نکنید. جانشین، بازه و حکم را اینجا ثبت کنید؛ در پایان بازه، دسترسی خودش تمام می‌شود." },
    { path: "/access", target: tab("chains"), press: true, caps: ["admin.users"], title: "زنجیره‌های تأیید", text: "کار هر مرحله به کدام نقش برسد و چند ساعت مهلت داشته باشد. تغییر، برای کارهای تازه اثر دارد." },
    { path: "/access", target: tab("sod"), press: true, caps: ["admin.users"], title: "تفکیک وظایف", text: "قاعده‌های قفل‌شده همیشه فعال‌اند؛ بقیه را شما تعیین می‌کنید." },
    { path: "/contract-settings", target: "main .card", caps: ["contract.settings"], title: "مشخصات صندوق در قراردادها", text: "نام صندوق، صاحبان امضا و داور از اینجا در همه‌ی قراردادها نوشته می‌شود. اگر صاحب امضا عوض شد، همین‌جا اصلاح کنید." },
    { path: "/ops", target: TABS, caps: ["ledger.view", "chain.view", "jobs.run"], title: "عملیات و ممیزی", text: "تراز دفتر کل، صف زنجیره و کارهای خودکار، و سابقه‌ی همه‌ی تغییرها با نام انجام‌دهنده." },
  ],
  fund_manager: [
    { path: "/cases", target: TABS, caps: ["cases.view"], title: "تعیین حد اعتباری", text: "پس از محاسبه‌ی کارشناس و بررسی انطباق، تصمیم حد با شماست. پرونده را باز کنید، به «محاسبه و تأیید حد» بروید و تصمیم را با تاریخ جلسه ثبت کنید." },
    { path: "/service-requests", target: tab("mine"), press: true, caps: ["sr.view"], title: "درخواست‌هایی که نوبت شماست", text: "در «کار من» مصوبه‌ی کمیته را ثبت می‌کنید: مبلغ، نوع قرارداد، اعداد آن و وثایق. این اعداد در قرارداد قفل می‌شود." },
    { path: "/payouts", target: tab("prepared"), press: true, caps: ["srpay.view"], title: "تأیید پرداخت", text: "دستور پرداخت را کارشناس مالی تهیه می‌کند. شما یا مدیر مالی با رمز یکبارمصرف تأیید می‌کنید و بعد به بانک می‌رود." },
    { path: "/investments", target: TABS, caps: ["inv.view"], title: "باز کردن تأمین مالی جمعی", text: "کارشناس توکن‌سازی طرح مناسب را پیشنهاد می‌کند؛ فقط شما می‌توانید تأمین مالی جمعی را برای شرکت باز کنید." },
    { path: "/series", target: TABS, caps: ["series.view"], title: "انتشار فرصت", text: "شرایط را کارشناس توکن‌سازی می‌نویسد و شما منتشر می‌کنید؛ پیش از آن قرارداد شرکت باید حضوری امضا شده باشد." },
    { path: "/contract-types", target: "main .card", caps: ["ctype.view"], title: "انواع قرارداد", text: "متن و قواعد هر نوع قرارداد را مدیر اعتبارات آماده می‌کند و شما با رمز یکبارمصرف تأیید می‌کنید. قرارداد پیش‌فرض هر خدمت هم با شماست." },
    { path: "/service-rules", target: tab("rates"), press: true, caps: ["param.rates"], title: "نرخ خدمات", text: "نرخ سود و کارمزد هر خدمت را فقط شما تغییر می‌دهید. شرکت‌ها همین عدد را در صفحه‌ی خدمت می‌بینند." },
    { path: "/access", target: TABS, caps: ["admin.users"], title: "کاربران و دسترسی‌ها", text: "افزودن همکار، جانشینی، زنجیره‌های تأیید و بررسی دسترسی‌ها. برای هر کدام یک درس کوتاه در راهنما هست." },
    { path: "/fund-wallet", target: tab("accounts"), press: true, caps: ["fund.view"], title: "حساب‌ها و کیف پول صندوق", text: "موجودی صندوق، پول دیگران نزد صندوق و حساب‌های بانکی. حساب تازه یا تغییر آن را شما تأیید می‌کنید." },
  ],
  credit_manager: [
    { path: "/service-requests", target: tab("mine"), press: true, caps: ["sr.view"], title: "قراردادهای منتظر تأیید شما", text: "کارشناس قرارداد را تنظیم می‌کند و شما متن و فایل Word را می‌خوانید؛ یا تأیید می‌کنید یا با توضیح برمی‌گردانید. قراردادی را که خودتان تهیه کرده‌اید، همکار دیگری تأیید می‌کند." },
    { path: "/cases", target: TABS, caps: ["cases.view"], title: "پرونده‌های اعتباری", text: "پیشرفت همه‌ی پرونده‌ها را اینجا می‌بینید و کارشناس مسئول هر کدام را تعیین می‌کنید." },
    { path: "/contracts", target: TABS, caps: ["contract.view"], title: "قراردادها و دفاتر", text: "قراردادها، سقف‌های دفعات، ضمانت‌نامه‌ها، دفتر تضامین و چک‌های خریداری‌شده، هر کدام در یک برگه." },
    { path: "/contract-types", target: "main", caps: ["ctype.prepare"], title: "انواع قرارداد", text: "با «نوع تازه» از یک قرارداد موجود رونوشت می‌گیرید، متن و قواعد را تغییر می‌دهید و برای تأیید مدیر صندوق می‌فرستید. قراردادهای قبلی با نسخه‌ی زمان خود می‌مانند." },
    { path: "/repayments", target: tab("overdue"), press: true, caps: ["repay.view"], title: "اقساط معوق", text: "تأخیر بیش از دو ماه یا چک برگشتی برای شما کار می‌سازد. حال‌کردن بدهی یا زمان‌بندی تازه را یکی پیشنهاد و دیگری تأیید می‌کند." },
    { path: "/service-rules", target: tab("rules"), press: true, caps: ["param.rules"], title: "قواعد خدمات", text: "مرزهای فروش و سقف هر خدمت. هر تغییر نسخه‌ی تازه می‌سازد و در صفحه‌های شرکت دیده می‌شود." },
    { path: "/consultations", target: tab("holidays"), press: true, caps: ["param.calendar"], title: "تعطیلات", text: "روزهای بسته‌ی صندوق را اینجا اصلاح کنید تا قرار امضا و مشاوره در آن روز پیشنهاد نشود." },
  ],
  analyst: [
    { path: "/inquiries", target: tab("submitted"), press: true, caps: ["inq.view"], title: "بررسی غزال", text: "شرکت درخواست بررسی می‌دهد. شما اطلاعات غزال را می‌بینید، نتیجه را ثبت می‌کنید و خدمت‌های مجاز را با سقف هر کدام باز می‌کنید." },
    { path: "/cases", target: TABS, caps: ["cases.view"], title: "پرونده‌ی اعتباری", text: "مدارک را یکی‌یکی می‌پذیرید یا با توضیح برمی‌گردانید، ارقام را تأیید می‌کنید، گزارش بازدید را می‌بینید و حد را محاسبه می‌کنید." },
    { path: "/service-requests", target: tab("mine"), press: true, caps: ["sr.view"], title: "درخواست‌های خدمات", text: "«کار من» فقط درخواست‌هایی است که الان نوبت شماست: غربالگری، بررسی حد طرح، بازدید و بعد از کمیته، تنظیم قرارداد." },
    { path: "/contracts", target: tab("collateral"), press: true, caps: ["contract.view"], title: "دفتر تضامین", text: "هر وثیقه‌ای که در امضای حضوری تحویل می‌گیرید اینجا ثبت می‌شود و پس از تسویه از همین‌جا برمی‌گردانید." },
    { path: "/vp-letters", target: TABS, caps: ["vp.view"], title: "معرفی‌نامه‌های معاونت", text: "نامه‌ی رسیده را با شناسه‌ی ملی شرکت ثبت می‌کنید؛ شرکت آن را در سامانه می‌بیند و ادامه می‌دهد." },
    { path: "/applications", target: TABS, caps: ["apps.view"], title: "تأمین مالی جمعی", text: "غربالگری و بررسی حد درخواست‌ها با شماست. پس از کمیته قرارداد شرکت را هم شما تنظیم می‌کنید." },
    { path: "/repayments", target: tab("overdue"), press: true, caps: ["repay.view"], title: "پیگیری اقساط معوق", text: "قسط معوق برای شما کار پیگیری می‌سازد. اگر لازم شد، زمان‌بندی تازه یا حال‌کردن بدهی را پیشنهاد کنید." },
    { path: "/tickets", target: TABS, caps: ["tickets.view"], title: "تیکت‌ها", text: "پرسش شرکت‌ها. موعد پاسخ یک روز کاری است و تیکت‌های بی‌پاسخ ارجاع می‌شود." },
  ],
  technical_expert: [
    { path: "/service-requests", target: tab("mine"), press: true, caps: ["sr.view"], title: "بازدید و مرحله‌های پرداخت", text: "درخواستی که نوبت بازدید شماست اینجا می‌آید. نتیجه‌ی بازدید را می‌نویسید و درخواست جلو می‌رود. گزارش پیشرفت هر مرحله‌ی پرداخت را هم شما بررسی می‌کنید." },
    { path: "/cases", target: TABS, caps: ["cases.view"], title: "بازدید شرکت", text: "در پرونده‌ی اعتباری، برگه‌ی «بازدید»، گزارش خود را ثبت می‌کنید و دریافت اصل مدارک را علامت می‌زنید." },
    { path: "/consultations", target: TABS, caps: ["consult.view"], title: "قرارهای مشاوره", text: "قرارهای شرکت‌ها را تأیید یا لغو می‌کنید و پس از جلسه نتیجه را می‌نویسید." },
    { path: "/tickets", target: TABS, caps: ["tickets.view"], title: "تیکت‌ها", text: "پرسش‌های فنی شرکت‌ها را اینجا پاسخ می‌دهید." },
  ],
  compliance_officer: [
    { path: "/kyb", target: tab("in_review"), press: true, caps: ["kyb.view"], title: "احراز هویت سازمان‌ها", text: "اظهار شرکت کنار اطلاعات سامانه‌ی ثبت دیده می‌شود. هشدارها فقط راهنماست؛ تأیید، رد یا درخواست اطلاعات با شماست." },
    { path: "/bank", target: "main", caps: ["kyb.view"], title: "حساب‌های بانکی", text: "حسابی که نام صاحبش با شرکت نمی‌خواند، منتظر تصمیم شما می‌ماند." },
    { path: "/deposits", target: tab("suspense"), press: true, caps: ["money.depositsView"], title: "واریزهای در انتظار", text: "پولی که معلوم نیست از کدام شرکت است اینجا نگه داشته می‌شود: یا به شرکت درست اضافه می‌کنید یا به واریزکننده برمی‌گردانید." },
    { path: "/cases", target: TABS, caps: ["cases.view"], title: "انطباق و ابلاغ حد", text: "پس از محاسبه‌ی کارشناس، پرونده را بررسی و برای تصمیم مدیر صندوق می‌فرستید؛ پس از تصمیم، حد را به شرکت ابلاغ می‌کنید." },
    { path: "/withdrawals", target: TABS, caps: ["money.view"], title: "برداشت‌ها", text: "برداشت‌های شرکت‌ها را می‌بینید و اگر مشکلی باشد رد می‌کنید." },
  ],
  finance_officer: [
    { path: "/payouts", target: TABS, caps: ["srpay.view"], title: "پرداخت‌های پس از قرارداد", text: "دستور پرداخت را در صفحه‌ی همان درخواست تهیه می‌کنید. پس از تأیید مدیر مالی، به برگه‌ی «آماده‌ی ارسال» می‌آید و شما به بانک می‌فرستید." },
    { path: "/withdrawals", target: tab("org_approved"), press: true, caps: ["money.view"], title: "برداشت شرکت‌ها", text: "برداشتی را که شرکت تأیید کرده بررسی و در صف می‌گذارید. مبلغ‌های بزرگ تأیید مدیر صندوق هم می‌خواهد." },
    { path: "/repayments", target: tab("active"), press: true, caps: ["repay.view"], title: "وصول اقساط", text: "چک‌ها، نتیجه‌ی وصول و پرداخت‌هایی را که بیرون از کیف پول انجام شده ثبت می‌کنید. پرداخت بیرون از کیف پول را نفر دیگری تأیید می‌کند." },
    { path: "/deposits", target: TABS, caps: ["money.depositsView"], title: "واریزها", text: "واریز شرکت‌ها با شناسه‌ی پرداخت خودکار به کیف پول می‌رود. آنچه شناسایی نشود اینجا منتظر می‌ماند." },
    { path: "/series", target: tab("done"), press: true, caps: ["series.view"], title: "پول لازم برای سرمایه‌گذاران", text: "در برگه‌ی «جاری و پایان‌یافته» می‌بینید چه مبلغی باید تا سررسید سرمایه‌گذاران در کیف پول صندوق بماند و چه مبلغی آزاد است." },
    { path: "/invoices", target: TABS, caps: ["fees.view"], title: "صورتحساب‌ها", text: "کارمزدهایی که شرکت‌ها پرداخته‌اند یا باید بپردازند." },
    { path: "/ops", target: TABS, caps: ["ledger.view"], title: "تراز دفتر کل", text: "جمع همه‌ی ثبت‌ها باید صفر باشد. اگر پیام مغایرت دیدید، فوری به مدیر سامانه خبر دهید." },
    { path: "/fund-wallet", target: tab("transfers"), press: true, caps: ["fund.view"], title: "کیف پول صندوق", text: "پرداخت از کیف پول صندوق، انتقال بین حساب‌ها و حساب بانکی تازه را اینجا ثبت می‌کنید. پس از تأیید، خودتان به بانک می‌فرستید." },
  ],
  finance_manager: [
    { path: "/payouts", target: tab("prepared"), press: true, caps: ["srpay.view"], title: "پرداخت‌های منتظر تأیید شما", text: "مبلغ، شبا و قرارداد را ببینید و با رمز یکبارمصرف تأیید کنید. دستوری را که خودتان تهیه کرده باشید نمی‌توانید تأیید کنید." },
    { path: "/repayments", target: tab("active"), press: true, caps: ["repay.view"], title: "پرداخت‌های بیرون از کیف پول", text: "اگر شرکت قسط را به حساب دیگری داده باشد، کارشناس مالی با سند ثبت می‌کند و شما تأیید می‌کنید." },
    { path: "/series", target: tab("done"), press: true, caps: ["series.view"], title: "پول لازم برای سرمایه‌گذاران", text: "می‌بینید چه مبلغی باید تا سررسید سرمایه‌گذاران در کیف پول صندوق بماند. ۳۰، ۷ و ۱ روز مانده، اگر کم باشد هشدار می‌آید." },
    { path: "/contracts", target: TABS, caps: ["contract.view"], title: "قراردادها", text: "قرارداد، وثایق و ودیعه‌ی هر پرداخت را از اینجا ببینید." },
    { path: "/fund-wallet", target: tab("transfers"), press: true, caps: ["fund.view"], title: "کیف پول صندوق", text: "انتقال‌هایی را که کارشناس مالی ثبت کرده با رمز پیامکی تأیید می‌کنید. در «گردش» همه‌ی ثبت‌ها را می‌بینید و فایل اکسل می‌گیرید." },
  ],
  tokenisation_officer: [
    { path: "/investments", target: tab("open"), press: true, caps: ["inv.view"], title: "طرح‌های تازه", text: "شرکت‌ها طرح خود را معرفی می‌کنند. مدارک بیشتر می‌خواهید، به اعتبارسنجی می‌فرستید، رد می‌کنید یا برای تأمین مالی جمعی به مدیر صندوق پیشنهاد می‌دهید." },
    { path: "/applications", target: tab("offer"), press: true, caps: ["apps.view"], title: "درخواست‌های تصویب‌شده", text: "پس از تصویب کمیته، درخواست را باز کنید و شرایط فرصت را بنویسید: مبلغ، سود سرمایه‌گذار، مدت و بازه‌ی پذیره‌نویسی." },
    { path: "/series", target: tab("todo"), press: true, caps: ["series.view"], title: "فرصت‌ها", text: "شرایط را برای انتشار می‌فرستید و مدیر صندوق منتشر می‌کند. نرخ و اقساط قرارداد شرکت را در متن فرصت ننویسید؛ سرمایه‌گذاران آن را نمی‌بینند." },
    { path: "/consultations", target: TABS, caps: ["consult.view"], title: "مشاوره", text: "قرارهای شرکت‌ها درباره‌ی جذب سرمایه را تأیید می‌کنید و نتیجه را می‌نویسید." },
    { path: "/ops", target: TABS, caps: ["chain.view"], title: "صف زنجیره", text: "ایجاد توکن و صدور واحدها خودکار انجام می‌شود. اگر تراکنشی ناموفق شد، «تلاش دوباره» را بزنید." },
  ],
  auditor: [
    { path: "/cases", target: TABS, caps: ["cases.view"], title: "پرونده‌ها، فقط برای دیدن", text: "همه‌ی مدارک، محاسبه‌ها و تصمیم‌ها را می‌بینید ولی چیزی تغییر نمی‌کند." },
    { path: "/contracts", target: TABS, caps: ["contract.view"], title: "قراردادها و وثایق", text: "نسخه‌ها، دفتر تضامین و ضمانت‌نامه‌ها." },
    { path: "/repayments", target: TABS, caps: ["repay.view"], title: "تسهیلات و معوقات", text: "مانده، تأخیر و وجه التزام هر قرارداد و تصمیم‌هایی که درباره‌ی آن گرفته شده است." },
    { path: "/ops", target: TABS, caps: ["ledger.view", "chain.view"], title: "دفتر کل و سابقه‌ی ممیزی", text: "تراز دفتر کل، تراکنش‌های زنجیره و «سابقه‌ی ممیزی»: چه کسی، چه زمانی، چه کرده است. با «بررسی سلامت زنجیره» مطمئن می‌شوید سابقه دست نخورده است." },
    { path: "/deposits", target: TABS, caps: ["money.depositsView"], title: "واریزها", text: "واریزهای شناسایی‌نشده و تصمیمی که برای هر کدام گرفته شده است." },
    { path: "/fund-wallet", target: TABS, caps: ["fund.view"], title: "کیف پول صندوق", text: "موجودی، حساب‌های بانکی و همه‌ی گردش‌ها، فقط برای دیدن." },
  ],
};
export const TOUR_ROLES = Object.keys(ROLE);

/** The tour for the person's roles: common start, each role's pages once, common end. A custom role gets the pages it can open. */
export function staffTour(roles: string[], can: (...caps: string[]) => boolean, title?: (role: string) => string): StaffStep[] {
  const known = roles.filter((r) => ROLE[r]), seen = new Set<string>(), body: StaffStep[] = [];
  const pool = known.length ? known.flatMap((r) => ROLE[r]) : Object.values(ROLE).flat();
  for (const s of pool) {
    const k = known.length ? `${s.path}|${s.target}` : s.path!; // without a role of its own: one step a page
    if (seen.has(k) || (s.caps && !can(...s.caps))) continue;
    seen.add(k); body.push(s);
  }
  const names = roles.map((r) => STAFF_ROLE_FA[r] ?? title?.(r) ?? "").filter(Boolean).join(" و ");
  return [
    { path: "/", title: names ? `خوش آمدید؛ شما «${names}» هستید` : "خوش آمدید", text: "در چند قدم کوتاه، صفحه‌هایی را که هر روز لازم دارید نشان می‌دهیم. هر وقت خواستید ببندید؛ بعداً از «راهنما» دوباره می‌بینید." },
    ...START, ...body, ...END,
  ];
}
