/**
 * Staff administration (doc 09 S11, phase 5): capabilities and the routes each one covers, the approval chains (who
 * receives each workflow step's task and its deadline), parameters and their owners, and separation-of-duty rules.
 *
 * Every staff route keeps its built-in roles as the default (a read route: every role that may read anything in its
 * capability, so a page and its menu item agree); the permission matrix grants or revokes a capability per
 * role, which changes every route of that capability. Custom roles start from a role's capabilities.
 */

export const BASE_STAFF_ROLES = ["super_admin", "compliance_officer", "finance_officer", "tokenisation_officer", "analyst", "technical_expert", "credit_manager", "fund_manager", "finance_manager", "auditor"] as const;

export interface Capability { key: string; fa: string; group: string; routes: string[] }
const C = (key: string, fa: string, group: string, routes: string[]): Capability => ({ key, fa, group, routes });

export const CAPABILITIES: Capability[] = [
  // credit cases
  C("cases.view", "دیدن پرونده‌های اعتباری", "پرونده‌ی اعتباری", ["GET admin/cases", "GET admin/cases/:id", "GET admin/cases/:id/files/:fileId/:action", "GET admin/cases/:id/report", "GET admin/cases/:id/visit", "GET admin/cases/:id/rounds"]),
  C("limit.view", "دیدن حد اعتباری شرکت‌ها", "پرونده‌ی اعتباری", ["GET admin/orgs/:id/credit-limit"]),
  C("cases.comment", "پیام و یادداشت داخلی روی پرونده", "پرونده‌ی اعتباری", ["POST admin/cases/:id/comments"]),
  C("cases.assign", "تخصیص پرونده", "پرونده‌ی اعتباری", ["POST admin/cases/:id/assign"]),
  C("cases.docs", "بررسی مدارک و برگرداندن پرونده", "پرونده‌ی اعتباری", ["POST admin/cases/:id/start-review", "POST admin/cases/:id/items/:itemId/review", "POST admin/cases/:id/sections/:section/review", "POST admin/cases/:id/requests", "POST admin/cases/:id/return", "POST admin/cases/:id/documents-complete", "POST admin/cases/:id/inquiries", "POST admin/cases/:id/items/:itemId/original-received"]),
  C("cases.fin", "راستی‌آزمایی و قفل ارقام", "پرونده‌ی اعتباری", ["PUT admin/cases/:id/financials/:year/:field", "POST admin/cases/:id/financials/lock"]),
  C("cases.visit", "پیشنهاد زمان بازدید", "پرونده‌ی اعتباری", ["POST admin/cases/:id/visit"]),
  C("cases.visitReport", "گزارش بازدید", "پرونده‌ی اعتباری", ["POST admin/cases/:id/visit/report"]),
  C("cases.score", "محاسبه‌ی حد، ارسال و دفتر مصرف حد", "پرونده‌ی اعتباری", ["POST admin/cases/:id/scoring", "POST admin/cases/:id/scoring/submit", "POST admin/orgs/:id/limit-usages", "POST admin/limit-usages/:id/release"]),
  C("cases.compliance", "بررسی انطباق و ابلاغ", "پرونده‌ی اعتباری", ["POST admin/cases/:id/to-ceo", "POST admin/cases/:id/send-back", "POST admin/cases/:id/release"]),
  C("cases.decide", "تصمیم حد اعتباری (کمیته)", "پرونده‌ی اعتباری", ["POST admin/cases/:id/ceo-decision"]),
  C("cases.adjust", "اصلاح حد و معافیت کارمزد", "پرونده‌ی اعتباری", ["POST admin/orgs/:id/credit-limit/adjust", "POST admin/orgs/:id/fee-exemptions", "DELETE admin/orgs/:id/fee-exemptions/:exemptionId"]),
  // services
  C("inq.view", "دیدن استعلام‌های غزال", "خدمات", ["GET admin/service-inquiries", "GET admin/service-inquiries/:id"]),
  C("inq.ghazal", "بررسی غزال و باز کردن خدمات", "خدمات", ["POST admin/service-inquiries/:id/ghazal", "POST admin/service-inquiries/:id/decision"]),
  C("sr.view", "دیدن درخواست‌های خدمات و کاربرگ", "خدمات", ["GET admin/service-requests", "GET admin/service-requests/:id", "GET admin/service-requests/:id/files/:docId/:action"]),
  C("sr.review", "غربالگری، بررسی حد طرح، بازدید و پیش‌دفاع", "خدمات", ["POST admin/service-requests/:id/screening", "POST admin/service-requests/:id/limit-check", "POST admin/service-requests/:id/reject", "POST admin/service-requests/:id/visit", "POST admin/service-requests/:id/predefense"]),
  C("sr.committee", "مصوبه‌ی کمیته‌ی درخواست خدمت", "خدمات", ["POST admin/service-requests/:id/committee"]),
  C("sr.contract", "تأییدیه‌ی صندوق نوآوری و قرارداد", "خدمات", ["POST admin/service-requests/:id/innov", "POST admin/service-requests/:id/complete"]),
  // contracts after the committee (doc 10)
  C("contract.view", "دیدن قراردادها، دفاتر و چک‌ها", "قرارداد و پرداخت", ["GET admin/service-requests/:id/contracts", "GET admin/contracts/:id/preview", "GET admin/contracts/:id/file", "GET admin/service-requests/:id/contract-options", "GET admin/applications/:id/contract", "GET admin/contract-settings", "GET admin/contract-types", "GET admin/contract-types/:id", "GET admin/contract-types/:id/versions/:version/text", "GET admin/contract-types/:id/versions/:version/file", "GET admin/frameworks", "GET admin/registers", "GET admin/service-requests/:id/debt", "GET admin/service-requests/:id/payouts", "GET admin/service-requests/:id/stages", "GET admin/guarantees"]),
  C("contract.draft", "تنظیم قرارداد، زمان امضا، امضای حضوری، خرید دین و صدور ضمانت‌نامه", "قرارداد و پرداخت", ["PUT admin/contracts/:id", "POST admin/contracts/:id/versions", "POST admin/service-requests/:id/contracts/submit", "POST admin/applications/:id/contract/submit", "POST admin/applications/:id/contract/in-person", "POST admin/service-requests/:id/slots", "POST admin/service-requests/:id/in-person", "POST admin/service-requests/:id/debt-scoring", "POST admin/service-requests/:id/cheques/review", "POST admin/service-requests/:id/fw-check", "POST admin/service-requests/:id/guarantee/issue", "POST admin/guarantees/:id/return"]),
  C("contract.approve", "تأیید یا برگرداندن قرارداد", "قرارداد و پرداخت", ["POST admin/service-requests/:id/contracts/decision", "POST admin/applications/:id/contract/decision"]),
  C("contract.activate", "فعال‌سازی قرارداد دفعات، نرخ خرید دین و اعداد قرارداد تأمین مالی جمعی", "قرارداد و پرداخت", ["POST admin/frameworks/:id/activate", "POST admin/applications/:id/contract", "POST admin/service-requests/:id/debt-rate"]),
  C("contract.settings", "مشخصات صندوق و پیش‌فرض‌های قرارداد", "قرارداد و پرداخت", ["PUT admin/contract-settings"]),
  C("ctype.prepare", "افزودن و ویرایش انواع قرارداد", "قرارداد و پرداخت", ["POST admin/contract-types", "POST admin/contract-types/:id/versions", "PUT admin/contract-types/:id/draft", "POST admin/contract-types/:id/draft/edits", "POST admin/contract-types/:id/draft/upload-url", "POST admin/contract-types/:id/draft/upload-complete", "POST admin/contract-types/:id/draft/submit", "POST admin/contract-types/:id/draft/discard"]),
  C("ctype.approve", "تأیید انواع قرارداد و تعیین پیش‌فرض‌ها", "قرارداد و پرداخت", ["POST admin/contract-types/:id/decision", "POST admin/contract-types/:id/default", "POST admin/contract-types/:id/retire"]),
  C("stage.review", "بررسی درخواست مرحله‌های بعدی پرداخت", "قرارداد و پرداخت", ["POST admin/service-requests/:id/stages/review"]),
  C("stage.approve", "تأیید مرحله‌ی پرداخت پس از کارشناس", "قرارداد و پرداخت", ["POST admin/service-requests/:id/stages/decision"]),
  C("stage.close", "پایان دادن به مرحله‌های باقی‌مانده‌ی پرداخت", "قرارداد و پرداخت", ["POST admin/service-requests/:id/stages/close"]),
  C("repay.view", "دیدن بازپرداخت تسهیلات", "قرارداد و پرداخت", ["GET admin/repayments", "GET admin/service-requests/:id/repayments", "GET admin/outside-payments/:id/file"]),
  C("repay.schedule", "ثبت جدول بازپرداخت قرارداد بدون قسط", "قرارداد و پرداخت", ["PUT admin/service-requests/:id/repayments/schedule"]),
  C("repay.cheques", "ثبت چک‌های اقساط", "قرارداد و پرداخت", ["POST admin/service-requests/:id/repayments/cheques"]),
  C("repay.collect", "ثبت وصول، برگشت یا عودت چک", "قرارداد و پرداخت", ["POST admin/instalment-cheques/:id/outcome", "POST admin/debt-cheques/:id/outcome"]),
  C("repay.outside", "ثبت پرداخت خارج از کیف پول", "قرارداد و پرداخت", ["POST admin/service-requests/:id/outside-payments", "POST admin/service-requests/:id/outside-payments/upload-url", "POST admin/service-requests/:id/outside-payments/upload-complete", "POST admin/outside-payments/:id/cancel"]),
  C("repay.confirm", "تأیید پرداخت خارج از کیف پول", "قرارداد و پرداخت", ["POST admin/outside-payments/:id/decision"]),
  C("loan.propose", "پیشنهاد حال‌کردن بدهی، زمان‌بندی تازه یا بخشش وجه التزام", "قرارداد و پرداخت", ["POST admin/service-requests/:id/loan-actions", "POST admin/loan-actions/:id/cancel", "POST admin/loan-actions/:id/notice"]),
  C("loan.decide", "تأیید حال‌کردن بدهی و زمان‌بندی تازه", "قرارداد و پرداخت", ["POST admin/loan-actions/:id/decision"]),
  C("loan.waive", "تأیید بخشش وجه التزام", "قرارداد و پرداخت", ["POST admin/loan-actions/:id/waiver-decision"]),
  C("collateral.return", "بازگرداندن وثایق", "قرارداد و پرداخت", ["POST admin/collateral/:id/return"]),
  C("srpay.prepare", "آماده‌سازی و ارسال دستور پرداخت", "قرارداد و پرداخت", ["GET admin/service-payouts", "POST admin/service-requests/:id/payouts", "POST admin/service-payouts/:id/send", "POST admin/service-payouts/:id/cancel"]),
  C("srpay.approve", "تأیید دستور پرداخت (مدیر مالی)", "قرارداد و پرداخت", ["POST admin/service-payouts/:id/approve"]),
  C("vp.view", "دیدن معرفی‌نامه‌های معاونت", "خدمات", ["GET admin/vp-letters", "GET admin/vp-letters/:id", "GET admin/vp-letters/:id/files/:docId/:action"]),
  C("vp.letters", "ثبت معرفی‌نامه، پرونده‌ی کوتاه و بهبوددهنده", "خدمات", ["POST admin/vp-letters/upload-url", "POST admin/vp-letters/upload-complete", "POST admin/vp-letters", "POST admin/vp-letters/:id/short", "POST admin/vp-letters/:id/improver", "POST admin/vp-letters/:id/cancel"]),
  C("vp.notice", "اعلام رد به معاونت", "خدمات", ["POST admin/vp-letters/:id/notice"]),
  C("consult.view", "دیدن قرارهای مشاوره", "خدمات", ["GET admin/consultations"]),
  C("consult.act", "تأیید، لغو و ثبت نتیجه‌ی مشاوره", "خدمات", ["POST admin/consultations/:id/confirm", "POST admin/consultations/:id/cancel", "POST admin/consultations/:id/close"]),
  // crowdfunding
  C("apps.view", "دیدن درخواست‌های تأمین مالی جمعی", "تأمین مالی جمعی", ["GET admin/applications", "GET admin/applications/:id"]),
  C("apps.review", "غربالگری و بررسی حد درخواست تأمین مالی", "تأمین مالی جمعی", ["POST admin/applications/:id/start-screening", "POST admin/applications/:id/screening", "POST admin/applications/:id/limit-check"]),
  C("apps.committee", "کمیته‌ی تأمین مالی جمعی", "تأمین مالی جمعی", ["POST admin/applications/:id/committee"]),
  C("inv.view", "دیدن درخواست‌های سرمایه‌گذاری", "تأمین مالی جمعی", ["GET admin/investment-requests", "GET admin/investment-requests/:id"]),
  C("inv.decide", "تصمیم سرمایه‌گذاری", "تأمین مالی جمعی", ["POST admin/investment-requests/:id/decision"]),
  C("crowd.enable", "بستن تأمین مالی جمعی شرکت", "تأمین مالی جمعی", ["POST admin/orgs/:id/crowdfunding"]),
  C("series.view", "دیدن فرصت‌ها و سری‌ها", "تأمین مالی جمعی", ["GET admin/series", "GET admin/series/:id"]),
  C("series.prepare", "تهیه و ارسال شرایط سری", "تأمین مالی جمعی", ["POST admin/applications/:id/series", "PATCH admin/series/:id", "POST admin/series/:id/submit"]),
  C("series.publish", "انتشار، بستن، لغو و انتشار توکن", "تأمین مالی جمعی", ["POST admin/series/:id/return", "POST admin/series/:id/publish", "POST admin/series/:id/close", "POST admin/series/:id/cancel", "POST admin/series/:id/issue", "POST admin/series/:id/default"]),
  C("payout.prepare", "آماده‌سازی پرداخت به شرکت و دارندگان", "تأمین مالی جمعی", ["POST admin/series/:id/disbursements", "POST admin/disbursements/:id/send", "POST admin/disbursements/:id/cancel", "POST admin/series/:id/payout-runs", "POST admin/payout-runs/:id/cancel"]),
  C("payout.approve", "تأیید پرداخت به شرکت و دارندگان", "تأمین مالی جمعی", ["POST admin/disbursements/:id/approve", "POST admin/payout-runs/:id/approve"]),
  // money and identity
  C("kyb.decide", "احراز هویت سازمان و حساب بانکی", "پول و هویت", ["GET admin/kyb", "GET admin/kyb/:id", "POST admin/kyb/:id/decision", "GET admin/bank-accounts/pending", "POST admin/bank-accounts/:id/review"]),
  C("money.view", "دیدن برداشت‌ها", "پول و هویت", ["GET admin/withdrawals"]),
  C("ledger.view", "دیدن تراز دفتر کل", "پول و هویت", ["GET admin/ledger/trial-balance"]),
  C("money.withdraw", "آماده‌سازی و ارسال برداشت", "پول و هویت", ["POST admin/withdrawals/:id/queue", "POST admin/withdrawals/:id/reject", "POST admin/withdrawals/:id/send", "POST admin/withdrawals/poll"]),
  C("money.withdrawApprove", "تأیید برداشت", "پول و هویت", ["POST admin/withdrawals/:id/fund-approve"]),
  C("money.deposits", "واریزهای در انتظار", "پول و هویت", ["POST admin/deposits/poll", "GET admin/deposits/lines", "POST admin/deposits/lines/:id/resolve"]),
  C("fees.view", "دیدن صورتحساب‌ها و معافیت‌ها", "پول و هویت", ["GET admin/invoices", "GET admin/invoices/:id", "GET admin/orgs/:id/fee-exemptions"]),
  C("fees.waive", "بخشودن صورتحساب", "پول و هویت", ["POST admin/invoices/:id/waive"]),
  // parameters
  C("param.view", "دیدن پارامترها", "پارامترها", ["GET admin/tariffs", "GET admin/scoring-method", "GET admin/pricing/policy", "POST admin/pricing/quote", "GET admin/checklist-templates", "GET admin/service-rules", "GET admin/service-rules/history", "GET admin/service-rates", "GET admin/holidays", "GET admin/param-changes"]),
  C("param.approve", "تأیید تغییر پارامترها (کارمند دوم)", "پارامترها", ["POST admin/param-changes/:id/decision"]),
  C("param.rules", "ویرایش قواعد خدمات", "پارامترها", ["PUT admin/service-rules"]),
  C("param.rates", "ویرایش نرخ خدمات", "پارامترها", ["PUT admin/service-rates"]),
  C("param.tariff", "ویرایش تعرفه و قالب مدارک", "پارامترها", ["PUT admin/tariffs", "POST admin/checklist-templates/:code/upload-url", "POST admin/checklist-templates/:code/complete"]),
  C("param.method", "ویرایش روش محاسبه‌ی حد و سیاست نرخ", "پارامترها", ["PUT admin/scoring-method", "PUT admin/pricing/policy"]),
  C("param.calendar", "ویرایش تقویم و تعطیلات", "پارامترها", ["PUT admin/holidays/:date", "DELETE admin/holidays/:date"]),
  // operations
  C("tickets", "تیکت‌ها", "عملیات", ["GET admin/tickets", "POST admin/tickets", "GET admin/tickets/:id", "POST admin/tickets/:id/messages", "POST admin/tickets/:id/upload-url", "POST admin/tickets/:id/upload-complete", "GET admin/tickets/:id/files/:docId", "POST admin/tickets/:id/assign", "POST admin/tickets/:id/close"]),
  C("tasks", "داشبورد کارها، یادداشت‌ها و فهرست همکاران", "عملیات", ["GET admin/tasks", "GET admin/notes", "GET admin/staff"]),
  C("chain.ops", "صف زنجیره", "عملیات", ["POST admin/chain/process", "GET admin/chain/txs", "POST admin/chain/txs/:id/retry"]),
  C("jobs.run", "اجرای کارهای زمان‌بندی‌شده", "عملیات", ["POST admin/jobs/:name/run"]),
  C("admin.users", "کاربران، نقش‌ها، مجوزها و زنجیره‌ها", "عملیات", ["GET admin/access", "POST admin/access/staff", "PUT admin/access/staff/:userId/roles", "POST admin/access/staff/:userId/suspend", "POST admin/access/staff/:userId/reactivate", "PUT admin/access/permissions", "POST admin/access/roles", "POST admin/access/substitutions/upload-url", "POST admin/access/substitutions/upload-complete", "POST admin/access/substitutions", "POST admin/access/substitutions/:id/end", "PUT admin/access/chains/:key", "PUT admin/access/sod/:key", "GET admin/access/substitutions/:id/letter"]),
];
const ROUTE_CAP = new Map(CAPABILITIES.flatMap((c) => c.routes.map((r) => [r, c.key] as const)));
/** The capability of a staff route ("METHOD path", path without the /api/v1 prefix). */
export const capabilityOf = (method: string, path: string): string | null => ROUTE_CAP.get(`${method.toUpperCase()} ${path.replace(/^\/+/, "")}`) ?? null;
/** Capabilities that can never be taken from the super admin (no lock-out). */
export const LOCKED_FOR_SUPER_ADMIN = ["admin.users"];

/** Workflow steps whose task goes to a role with a deadline; the chain screen edits the role and the hours. */
export interface WorkflowStep { key: string; chain: string; fa: string; role: string; hours: number }
const S = (key: string, chain: string, fa: string, role: string, hours: number): WorkflowStep => ({ key, chain, fa, role, hours });
export const WORKFLOW_STEPS: WorkflowStep[] = [
  S("kyb.review", "احراز هویت و حساب", "بررسی احراز هویت سازمان", "compliance_officer", 48),
  S("bank_account.review", "احراز هویت و حساب", "بررسی حساب بانکی", "compliance_officer", 48),
  S("case.review", "تعیین حد اعتباری", "بررسی مدارک پرونده", "analyst", 72),
  S("case.verify_financials", "تعیین حد اعتباری", "راستی‌آزمایی ارقام", "analyst", 72),
  S("case.rescore", "تعیین حد اعتباری", "محاسبه‌ی دوباره", "analyst", 48),
  S("case.to_ceo", "تعیین حد اعتباری", "بررسی انطباق", "compliance_officer", 48),
  S("case.ceo_decision", "تعیین حد اعتباری", "تصمیم (کمیته)", "fund_manager", 120),
  S("case.release", "تعیین حد اعتباری", "ابلاغ به شرکت", "compliance_officer", 24),
  S("service.inquiry", "بررسی غزال و باز کردن خدمات", "بررسی دستی غزال و باز کردن خدمات", "analyst", 72),
  S("worksheet.screen", "درخواست خدمت", "غربالگری کاربرگ", "analyst", 48),
  S("worksheet.committee", "درخواست خدمت", "کمیته", "fund_manager", 120),
  S("worksheet.innov", "درخواست خدمت", "تأییدیه‌ی صندوق نوآوری", "credit_manager", 240),
  S("worksheet.contract", "درخواست خدمت", "قرارداد — پیگیری حضوری", "credit_manager", 240),
  S("debt.scoring", "خرید دین", "امتیازدهی خرید دین", "analyst", 48),
  S("debt.rate", "خرید دین", "تعیین نرخ", "fund_manager", 48),
  S("debt.cheques", "خرید دین", "بررسی چک‌ها", "analyst", 48),
  S("contract.draft", "قرارداد", "تنظیم قرارداد", "analyst", 72),
  S("contract.approve", "قرارداد", "تأیید قرارداد", "credit_manager", 48),
  S("contract.slots", "قرارداد", "پیشنهاد زمان امضای حضوری", "analyst", 48),
  S("contract.in_person", "قرارداد", "امضای حضوری و دریافت وثایق", "analyst", 24),
  S("framework.activate", "قرارداد", "فعال‌سازی قرارداد دفعات", "fund_manager", 72),
  S("stage.review", "پرداخت پس از قرارداد", "بررسی مرحله‌ی بعدی پرداخت", "analyst", 72),
  S("stage.approve", "پرداخت پس از قرارداد", "تأیید مرحله‌ی پرداخت", "credit_manager", 48),
  S("payout.prepare", "پرداخت پس از قرارداد", "دستور پرداخت", "finance_officer", 48),
  S("repay.schedule", "بازپرداخت تسهیلات", "ثبت جدول بازپرداخت", "credit_manager", 72),
  S("repay.collect", "بازپرداخت تسهیلات", "وصول چک سررسیدشده", "finance_officer", 24),
  S("repay.overdue", "بازپرداخت تسهیلات", "پیگیری قسط معوق", "analyst", 72),
  S("repay.serious", "بازپرداخت تسهیلات", "تأخیر بیش از ۲ ماه یا چک برگشتی", "credit_manager", 48),
  S("ctype.approve", "انواع قرارداد", "تأیید متن و قواعد نوع قرارداد", "fund_manager", 72),
  S("ctype.fix", "انواع قرارداد", "اصلاح نوع قرارداد برگشت‌خورده", "credit_manager", 72),
  S("repay.outside", "بازپرداخت تسهیلات", "تأیید پرداخت خارج از کیف پول", "finance_manager", 24),
  S("loan.decide", "بازپرداخت تسهیلات", "تصمیم درباره‌ی حال‌کردن بدهی یا زمان‌بندی تازه", "credit_manager", 48),
  S("loan.waive", "بازپرداخت تسهیلات", "تصمیم درباره‌ی بخشش وجه التزام", "fund_manager", 72),
  S("loan.notice", "بازپرداخت تسهیلات", "ابلاغ کتبی به شرکت و ضامنین", "analyst", 24),
  S("collateral.return", "بازپرداخت تسهیلات", "بازگرداندن وثایق", "analyst", 120),
  S("sr_payout.approve", "پرداخت پس از قرارداد", "تأیید دستور پرداخت", "finance_manager", 24),
  S("sr_payout.send", "پرداخت پس از قرارداد", "ارسال دستور پرداخت", "finance_officer", 24),
  S("guarantee.fw_check", "ضمانت‌نامه", "بررسی ذیل قرارداد دفعات", "analyst", 24),
  S("guarantee.issue", "ضمانت‌نامه", "صدور ضمانت‌نامه", "analyst", 48),
  S("vp.short_review", "معرفی‌نامه‌ی معاونت", "بررسی پرونده‌ی کوتاه", "analyst", 72),
  S("vp.improver", "معرفی‌نامه‌ی معاونت", "بررسی بهبوددهنده", "analyst", 72),
  S("vp.rejection_notice", "معرفی‌نامه‌ی معاونت", "اعلام رد به معاونت", "credit_manager", 72),
  S("consultation.confirm", "مشاوره", "تأیید قرار", "analyst", 24),
  S("investment.review", "تصمیم سرمایه‌گذاری", "بررسی درخواست سرمایه‌گذاری", "tokenisation_officer", 120),
  S("application.screen", "تأمین مالی جمعی", "غربالگری درخواست", "analyst", 48),
  S("application.credit", "تأمین مالی جمعی", "بررسی حد", "analyst", 72),
  S("series.prepare", "تأمین مالی جمعی", "تهیه‌ی شرایط سری", "tokenisation_officer", 120),
  S("series.publish", "تأمین مالی جمعی", "انتشار سری", "fund_manager", 72),
  S("series.issue", "تأمین مالی جمعی", "تأیید انتشار توکن", "fund_manager", 48),
  S("series.disburse", "پرداخت و بازپرداخت", "پرداخت به شرکت", "finance_officer", 48),
  S("disbursement.approve", "پرداخت و بازپرداخت", "تأیید پرداخت به شرکت", "fund_manager", 24),
  S("disbursement.send", "پرداخت و بازپرداخت", "ارسال پرداخت", "finance_officer", 24),
  S("series.payout", "پرداخت و بازپرداخت", "پرداخت به دارندگان", "finance_officer", 48),
  S("payout.approve", "پرداخت و بازپرداخت", "تأیید پرداخت به دارندگان", "fund_manager", 24),
  S("withdrawal.finance", "برداشت از کیف پول", "آماده‌سازی", "finance_officer", 24),
  S("withdrawal.fund_approval", "برداشت از کیف پول", "تأیید", "fund_manager", 24),
  S("deposit.review", "برداشت از کیف پول", "واریز در انتظار", "compliance_officer", 24),
];

/** Separation-of-duty rules; "locked" ones are always on (CLAUDE.md, maker–checker), the others are settings. */
export interface SodRule { key: string; fa: string; default: boolean; locked?: boolean; built: boolean }
export const SOD_RULES: SodRule[] = [
  { key: "maker", fa: "آماده‌کننده‌ی هر کار نمی‌تواند همان کار را تأیید کند (کارمندان هرگز کار خود را تأیید نمی‌کنند)", default: true, locked: true, built: true },
  { key: "one_role", fa: "در یک درخواست خدمت، هر کارمند فقط در یکی از بخش‌های بررسی، کمیته یا قرارداد اقدام می‌کند", default: true, built: true },
  { key: "meeting", fa: "تصمیم حد و مصوبه‌ی کمیته فقط با ثبت تاریخ جلسه", default: true, locked: true, built: true },
  { key: "param2", fa: "تغییر قواعد و نرخ خدمات با تأیید کارمند دوم (پیشنهاد، سپس تأیید)", default: false, built: true },
  { key: "coi", fa: "کارمندی که در شرکتی سهم یا سمت دارد، پرونده‌ی آن را نمی‌بیند (اعلام تعارض منافع)", default: false, built: false },
];

/** Who may act on a service request in which part of its review (the "one_role" rule). */
export const SR_PART: Record<string, "review" | "committee" | "contract"> = {
  screening: "review", limitcheck: "review", visit: "review", predefense: "review", reject: "review", committee: "committee", innov: "contract", complete: "contract",
};

/** Parameters and the capability that owns them (the owner roles follow the matrix). */
export const PARAMETERS: { fa: string; cap: string; href: string }[] = [
  { fa: "قواعد خدمات (مرز فروش، سقف هر خدمت، استفاده از بازدید)", cap: "param.rules", href: "/service-rules" },
  { fa: "نرخ سود و کارمزد خدمات", cap: "param.rates", href: "/service-rules" },
  { fa: "تعرفه‌ی کارمزد ارزیابی و قالب مدارک", cap: "param.tariff", href: "/config" },
  { fa: "روش محاسبه‌ی حد و سیاست نرخ", cap: "param.method", href: "/config" },
  { fa: "تقویم و تعطیلات رسمی", cap: "param.calendar", href: "/consultations" },
];
