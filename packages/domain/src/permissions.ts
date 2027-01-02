/**
 * Staff administration (doc 09 S11, phase 5): capabilities and the routes each one covers, the approval chains (who
 * receives each workflow step's task and its deadline), parameters and their owners, and separation-of-duty rules.
 *
 * Every staff route keeps its built-in roles as the default (a read route: every role that may read anything in its
 * capability, so a page and its menu item agree); the permission matrix grants or revokes a capability per
 * role, which changes every route of that capability. Custom roles start from a role's capabilities.
 *
 * So a capability never mixes reading with acting, nor two actions that belong to different roles: granting it would give
 * more than its name says (doc 10 C24; a test checks it against the routes).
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
  C("cases.docs", "بررسی مدارک و برگرداندن پرونده", "پرونده‌ی اعتباری", ["POST admin/cases/:id/start-review", "POST admin/cases/:id/items/:itemId/review", "POST admin/cases/:id/sections/:section/review", "POST admin/cases/:id/requests", "POST admin/cases/:id/return", "POST admin/cases/:id/documents-complete", "POST admin/cases/:id/inquiries"]),
  C("cases.original", "ثبت دریافت اصل مدارک", "پرونده‌ی اعتباری", ["POST admin/cases/:id/items/:itemId/original-received"]),
  C("cases.fin", "راستی‌آزمایی و قفل ارقام", "پرونده‌ی اعتباری", ["PUT admin/cases/:id/financials/:year/:field", "POST admin/cases/:id/financials/lock"]),
  C("cases.visit", "پیشنهاد زمان بازدید", "پرونده‌ی اعتباری", ["POST admin/cases/:id/visit"]),
  C("cases.visitReport", "گزارش بازدید", "پرونده‌ی اعتباری", ["POST admin/cases/:id/visit/report"]),
  C("cases.score", "محاسبه‌ی حد، ارسال و دفتر مصرف حد", "پرونده‌ی اعتباری", ["POST admin/cases/:id/scoring", "POST admin/cases/:id/scoring/submit", "POST admin/orgs/:id/limit-usages"]),
  C("limit.release", "آزاد کردن مصرف حد", "پرونده‌ی اعتباری", ["POST admin/limit-usages/:id/release"]),
  C("cases.compliance", "بررسی انطباق و ابلاغ", "پرونده‌ی اعتباری", ["POST admin/cases/:id/to-ceo", "POST admin/cases/:id/send-back", "POST admin/cases/:id/release"]),
  C("cases.decide", "تصمیم حد اعتباری (کمیته)", "پرونده‌ی اعتباری", ["POST admin/cases/:id/ceo-decision"]),
  C("cases.adjust", "اصلاح حد و معافیت کارمزد", "پرونده‌ی اعتباری", ["POST admin/orgs/:id/credit-limit/adjust", "POST admin/orgs/:id/fee-exemptions", "DELETE admin/orgs/:id/fee-exemptions/:exemptionId"]),
  // services
  C("inq.view", "دیدن استعلام‌های غزال", "خدمات", ["GET admin/service-inquiries", "GET admin/service-inquiries/:id"]),
  C("inq.ghazal", "بررسی غزال و باز کردن خدمات", "خدمات", ["POST admin/service-inquiries/:id/ghazal", "POST admin/service-inquiries/:id/decision"]),
  C("sr.view", "دیدن درخواست‌های خدمات و کاربرگ", "خدمات", ["GET admin/service-requests", "GET admin/service-requests/:id", "GET admin/service-requests/:id/files/:docId/:action", "GET admin/service-requests/:id/endings"]),
  C("sr.review", "غربالگری، بررسی حد طرح و پیش‌دفاع", "خدمات", ["POST admin/service-requests/:id/screening", "POST admin/service-requests/:id/limit-check", "POST admin/service-requests/:id/predefense", "POST admin/service-requests/:id/settles"]),
  C("sr.visit", "بازدید طرح و رد درخواست در بررسی", "خدمات", ["POST admin/service-requests/:id/visit", "POST admin/service-requests/:id/reject"]),
  C("sr.committee", "مصوبه‌ی کمیته‌ی درخواست خدمت", "خدمات", ["POST admin/service-requests/:id/committee"]),
  C("sr.contract", "تأییدیه‌ی صندوق نوآوری و قرارداد", "خدمات", ["POST admin/service-requests/:id/innov", "POST admin/service-requests/:id/complete"]),
  // contracts after the committee (doc 10)
  C("contract.view", "دیدن قراردادها، دفاتر و چک‌ها", "قرارداد و پرداخت", ["GET admin/service-requests/:id/contracts", "GET admin/contracts/:id/preview", "GET admin/contracts/:id/text", "GET admin/contracts/:id/addenda", "GET admin/addenda/:id/preview", "GET admin/addenda/:id/file", "GET admin/contracts/:id/file", "GET admin/service-requests/:id/contract-options", "GET admin/applications/:id/contract", "GET admin/frameworks", "GET admin/registers", "GET admin/service-requests/:id/debt", "GET admin/service-requests/:id/payouts", "GET admin/service-requests/:id/stages", "GET admin/guarantees"]),
  C("contract.draft", "تنظیم قرارداد، زمان امضا، امضای حضوری، خرید دین و صدور ضمانت‌نامه", "قرارداد و پرداخت", ["PUT admin/contracts/:id", "POST admin/contracts/:id/versions", "POST admin/service-requests/:id/contracts/submit", "POST admin/applications/:id/contract/submit", "POST admin/applications/:id/contract/slots", "POST admin/applications/:id/contract/in-person", "POST admin/service-requests/:id/slots", "POST admin/service-requests/:id/in-person", "POST admin/service-requests/:id/debt-scoring", "POST admin/service-requests/:id/cheques/review", "POST admin/service-requests/:id/fw-check", "POST admin/service-requests/:id/guarantee/issue"]),
  C("guarantee.return", "ثبت برگشت ضمانت‌نامه و آزادسازی ودیعه", "قرارداد و پرداخت", ["POST admin/guarantees/:id/return"]),
  C("contract.text", "تغییر بندهای قرارداد یک شرکت", "قرارداد و پرداخت", ["POST admin/contracts/:id/text/edits", "POST admin/contracts/:id/text/reset"]),
  C("contract.approve", "تأیید یا برگرداندن قرارداد", "قرارداد و پرداخت", ["POST admin/service-requests/:id/contracts/decision", "POST admin/applications/:id/contract/decision"]),
  C("contract.activate", "فعال‌سازی قرارداد دفعات، نرخ خرید دین و اعداد قرارداد تأمین مالی جمعی", "قرارداد و پرداخت", ["POST admin/frameworks/:id/activate", "POST admin/applications/:id/contract", "POST admin/service-requests/:id/debt-rate"]),
  C("request.end", "پیشنهاد پایان درخواست پیش از پرداخت", "قرارداد و پرداخت", ["POST admin/service-requests/:id/endings"]),
  C("request.endApprove", "تأیید پایان درخواست پیش از پرداخت", "قرارداد و پرداخت", ["POST admin/request-endings/:id/decision"]),
  C("contract.settingsView", "دیدن مشخصات صندوق در قراردادها", "قرارداد و پرداخت", ["GET admin/contract-settings"]),
  C("contract.settings", "مشخصات صندوق و پیش‌فرض‌های قرارداد", "قرارداد و پرداخت", ["PUT admin/contract-settings"]),
  C("addendum.prepare", "تهیه‌ی الحاقیه، زمان و ثبت امضای حضوری آن", "قرارداد و پرداخت", ["POST admin/contracts/:id/addenda", "PUT admin/addenda/:id", "POST admin/addenda/:id/submit", "POST admin/addenda/:id/recall", "POST admin/addenda/:id/cancel", "POST admin/addenda/:id/slots", "POST admin/addenda/:id/in-person"]),
  C("addendum.approve", "تأیید الحاقیه", "قرارداد و پرداخت", ["POST admin/addenda/:id/decision"]),
  C("ctype.view", "دیدن انواع قرارداد", "قرارداد و پرداخت", ["GET admin/contract-types", "GET admin/contract-types/:id", "GET admin/contract-types/:id/versions/:version/text", "GET admin/contract-types/:id/versions/:version/file"]),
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
  C("srpay.prepare", "آماده‌سازی و ارسال دستور پرداخت", "قرارداد و پرداخت", ["POST admin/service-requests/:id/payouts", "POST admin/service-payouts/:id/send"]),
  C("srpay.cancel", "لغو دستور پرداخت", "قرارداد و پرداخت", ["POST admin/service-payouts/:id/cancel"]),
  C("srpay.view", "دیدن صف پرداخت‌های پس از قرارداد", "قرارداد و پرداخت", ["GET admin/service-payouts"]),
  C("srpay.approve", "تأیید دستور پرداخت (مدیر مالی)", "قرارداد و پرداخت", ["POST admin/service-payouts/:id/approve"]),
  C("vp.view", "دیدن معرفی‌نامه‌های معاونت", "خدمات", ["GET admin/vp-letters", "GET admin/vp-letters/:id", "GET admin/vp-letters/:id/files/:docId/:action"]),
  C("vp.letters", "ثبت معرفی‌نامه، پرونده‌ی کوتاه و بهبوددهنده", "خدمات", ["POST admin/vp-letters/upload-url", "POST admin/vp-letters/upload-complete", "POST admin/vp-letters", "POST admin/vp-letters/:id/short", "POST admin/vp-letters/:id/improver", "POST admin/vp-letters/:id/cancel"]),
  C("vp.notice", "اعلام رد به معاونت", "خدمات", ["POST admin/vp-letters/:id/notice"]),
  C("consult.view", "دیدن قرارهای مشاوره", "خدمات", ["GET admin/consultations"]),
  C("consult.act", "تأیید، لغو و ثبت نتیجه‌ی مشاوره", "خدمات", ["POST admin/consultations/:id/confirm", "POST admin/consultations/:id/cancel", "POST admin/consultations/:id/close"]),
  // crowdfunding
  C("apps.view", "دیدن درخواست‌های تأمین مالی جمعی", "تأمین مالی جمعی", ["GET admin/applications", "GET admin/applications/:id"]),
  C("apps.review", "غربالگری و بررسی حد درخواست تأمین مالی", "تأمین مالی جمعی", ["POST admin/applications/:id/start-screening", "POST admin/applications/:id/screening", "POST admin/applications/:id/limit-check"]),
  C("apps.committee", "کمیته‌ی تأمین مالی جمعی", "تأمین مالی جمعی", ["POST admin/applications/:id/committee", "POST admin/applications/:id/after-offering"]),
  C("inv.view", "دیدن درخواست‌های سرمایه‌گذاری", "تأمین مالی جمعی", ["GET admin/investment-requests", "GET admin/investment-requests/:id"]),
  C("inv.recommend", "پیشنهاد تأمین مالی جمعی به مدیر صندوق", "تأمین مالی جمعی", ["POST admin/investment-requests/:id/recommend"]),
  C("inv.decide", "تصمیم سرمایه‌گذاری", "تأمین مالی جمعی", ["POST admin/investment-requests/:id/decision"]),
  C("crowd.enable", "بستن تأمین مالی جمعی شرکت", "تأمین مالی جمعی", ["POST admin/orgs/:id/crowdfunding"]),
  C("series.view", "دیدن فرصت‌ها و سری‌ها", "تأمین مالی جمعی", ["GET admin/series", "GET admin/investor-debts", "GET admin/series/:id"]),
  C("series.prepare", "تهیه و ارسال شرایط سری", "تأمین مالی جمعی", ["POST admin/applications/:id/series", "PATCH admin/series/:id", "POST admin/series/:id/submit"]),
  C("series.publish", "انتشار، بستن، لغو و انتشار توکن", "تأمین مالی جمعی", ["POST admin/series/:id/return", "POST admin/series/:id/publish", "POST admin/series/:id/close", "POST admin/series/:id/cancel", "POST admin/series/:id/issue"]),
  C("payout.prepare", "آماده‌سازی پرداخت به شرکت و دارندگان", "تأمین مالی جمعی", ["POST admin/series/:id/disbursements", "POST admin/disbursements/:id/send", "POST admin/series/:id/payout-runs"]),
  C("payout.cancel", "لغو پرداخت به شرکت و دارندگان", "تأمین مالی جمعی", ["POST admin/disbursements/:id/cancel", "POST admin/payout-runs/:id/cancel"]),
  C("payout.approve", "تأیید پرداخت به شرکت و دارندگان", "تأمین مالی جمعی", ["POST admin/disbursements/:id/approve", "POST admin/payout-runs/:id/approve"]),
  // money and identity
  C("kyb.decide", "تصمیم احراز هویت سازمان و حساب بانکی", "پول و هویت", ["POST admin/kyb/:id/decision", "POST admin/bank-accounts/:id/review"]),
  C("kyb.view", "دیدن احراز هویت و حساب‌های بانکی", "پول و هویت", ["GET admin/kyb", "GET admin/kyb/:id", "GET admin/bank-accounts/pending"]),
  C("money.view", "دیدن برداشت‌ها", "پول و هویت", ["GET admin/withdrawals"]),
  C("ledger.view", "دیدن تراز دفتر کل", "پول و هویت", ["GET admin/ledger/trial-balance"]),
  C("money.withdraw", "آماده‌سازی و ارسال برداشت", "پول و هویت", ["POST admin/withdrawals/:id/queue", "POST admin/withdrawals/:id/send"]),
  C("money.poll", "به‌روزرسانی واریزها و برداشت‌ها از بانک", "پول و هویت", ["POST admin/withdrawals/poll", "POST admin/deposits/poll"]),
  C("money.withdrawReject", "رد برداشت", "پول و هویت", ["POST admin/withdrawals/:id/reject"]),
  C("money.withdrawApprove", "تأیید برداشت", "پول و هویت", ["POST admin/withdrawals/:id/fund-approve"]),
  C("money.deposits", "تعیین تکلیف واریزهای در انتظار", "پول و هویت", ["GET admin/deposits/companies", "POST admin/deposits/lines/:id/resolve"]),
  C("money.depositsView", "دیدن واریزهای در انتظار", "پول و هویت", ["GET admin/deposits/lines"]),
  // the fund's own accounts and wallet (doc 10 C32–C33)
  C("fund.view", "دیدن کیف پول و حساب‌های صندوق", "کیف پول صندوق", ["GET admin/fund-wallet", "GET admin/fund-wallet/entries", "GET admin/fund-accounts", "GET admin/fund-transfers", "GET admin/fund-transfers/:id/file", "GET admin/fund-payees"]),
  C("fund.accounts", "افزودن و تغییر حساب بانکی صندوق", "کیف پول صندوق", ["POST admin/fund-accounts", "POST admin/fund-accounts/:id/change"]),
  C("fund.accountApprove", "تأیید حساب بانکی صندوق", "کیف پول صندوق", ["POST admin/fund-accounts/:id/decision"]),
  C("fund.balance", "خواندن موجودی حساب از بانک", "کیف پول صندوق", ["POST admin/fund-accounts/:id/balance"]),
  C("fund.transfer", "ثبت و ارسال انتقال از کیف پول صندوق", "کیف پول صندوق", ["POST admin/fund-payees/check", "POST admin/fund-transfers/upload-url", "POST admin/fund-transfers/upload-complete", "POST admin/fund-transfers", "POST admin/fund-transfers/:id/send"]),
  C("fund.transferApprove", "تأیید انتقال از کیف پول صندوق", "کیف پول صندوق", ["POST admin/fund-transfers/:id/approve"]),
  C("fund.cancel", "لغو انتقال کیف پول صندوق", "کیف پول صندوق", ["POST admin/fund-transfers/:id/cancel"]),
  C("fees.view", "دیدن صورتحساب‌ها و معافیت‌ها", "پول و هویت", ["GET admin/invoices", "GET admin/invoices/:id", "GET admin/orgs/:id/fee-exemptions"]),
  C("fees.waive", "بخشودن صورتحساب", "پول و هویت", ["POST admin/invoices/:id/waive"]),
  // parameters
  C("param.view", "دیدن پارامترها", "پارامترها", ["GET admin/tariffs", "GET admin/scoring-method", "GET admin/pricing/policy", "POST admin/pricing/quote", "GET admin/checklist-templates", "GET admin/service-rules", "GET admin/service-rules/history", "GET admin/service-rates", "GET admin/holidays", "GET admin/param-changes"]),
  C("param.approve", "تأیید تغییر پارامترها (کارمند دوم)", "پارامترها", ["POST admin/param-changes/:id/decision"]),
  C("param.rules", "ویرایش قواعد خدمات", "پارامترها", ["PUT admin/service-rules"]),
  C("param.rates", "ویرایش نرخ خدمات", "پارامترها", ["PUT admin/service-rates"]),
  C("param.tariff", "ویرایش تعرفه", "پارامترها", ["PUT admin/tariffs"]),
  C("param.templates", "ویرایش قالب مدارک", "پارامترها", ["POST admin/checklist-templates/:code/upload-url", "POST admin/checklist-templates/:code/complete"]),
  C("param.method", "ویرایش روش محاسبه‌ی حد و سیاست نرخ", "پارامترها", ["PUT admin/scoring-method", "PUT admin/pricing/policy"]),
  C("param.calendar", "ویرایش تقویم و تعطیلات", "پارامترها", ["PUT admin/holidays/:date", "DELETE admin/holidays/:date"]),
  // operations
  C("tickets", "ایجاد، پاسخ و بستن تیکت‌ها", "عملیات", ["POST admin/tickets", "POST admin/tickets/:id/messages", "POST admin/tickets/:id/upload-url", "POST admin/tickets/:id/upload-complete", "POST admin/tickets/:id/assign", "POST admin/tickets/:id/close"]),
  C("tickets.view", "دیدن تیکت‌ها", "عملیات", ["GET admin/tickets", "GET admin/tickets/:id", "GET admin/tickets/:id/files/:docId"]),
  C("tasks", "داشبورد کارها، یادداشت‌ها و فهرست همکاران", "عملیات", ["GET admin/tasks", "GET admin/notes", "GET admin/staff"]),
  C("chain.ops", "پردازش صف زنجیره", "عملیات", ["POST admin/chain/process", "POST admin/chain/txs/:id/retry"]),
  C("chain.view", "دیدن صف زنجیره", "عملیات", ["GET admin/chain/txs"]),
  C("jobs.run", "اجرای کارهای زمان‌بندی‌شده", "عملیات", ["POST admin/jobs/:name/run"]),
  C("admin.users", "کاربران، نقش‌ها، مجوزها و زنجیره‌ها", "عملیات", ["GET admin/access", "GET admin/guide/progress", "POST admin/access/staff", "PUT admin/access/staff/:userId/roles", "POST admin/access/staff/:userId/suspend", "POST admin/access/staff/:userId/reactivate", "PUT admin/access/permissions", "POST admin/access/roles/:key/review", "POST admin/access/roles", "POST admin/access/substitutions/upload-url", "POST admin/access/substitutions/upload-complete", "POST admin/access/substitutions", "POST admin/access/substitutions/:id/end", "PUT admin/access/chains/:key", "PUT admin/access/sod/:key", "GET admin/access/substitutions/:id/letter"]),
];
const ROUTE_CAP = new Map(CAPABILITIES.flatMap((c) => c.routes.map((r) => [r, c.key] as const)));
/** The capability of a staff route ("METHOD path", path without the /api/v1 prefix). */
export const capabilityOf = (method: string, path: string): string | null => ROUTE_CAP.get(`${method.toUpperCase()} ${path.replace(/^\/+/, "")}`) ?? null;
/** Capabilities that can never be taken from the super admin (no lock-out). */
export const LOCKED_FOR_SUPER_ADMIN = ["admin.users"];

/** Workflow steps whose task goes to a role with a deadline; the chain screen edits the role and the hours. */
export interface WorkflowStep { key: string; chain: string; fa: string; role: string; hours: number; /** what the person must be allowed to do to finish the task */ cap: string }
const S = (key: string, chain: string, fa: string, role: string, hours: number, cap: string): WorkflowStep => ({ key, chain, fa, role, hours, cap });
export const WORKFLOW_STEPS: WorkflowStep[] = [
  S("kyb.review", "احراز هویت و حساب", "بررسی احراز هویت سازمان", "compliance_officer", 48, "kyb.decide"),
  S("bank_account.review", "احراز هویت و حساب", "بررسی حساب بانکی", "compliance_officer", 48, "kyb.decide"),
  S("case.review", "تعیین حد اعتباری", "بررسی مدارک پرونده", "analyst", 72, "cases.docs"),
  S("case.verify_financials", "تعیین حد اعتباری", "راستی‌آزمایی ارقام", "analyst", 72, "cases.fin"),
  S("case.rescore", "تعیین حد اعتباری", "محاسبه‌ی دوباره", "analyst", 48, "cases.score"),
  S("case.to_ceo", "تعیین حد اعتباری", "بررسی انطباق", "compliance_officer", 48, "cases.compliance"),
  S("case.ceo_decision", "تعیین حد اعتباری", "تصمیم (کمیته)", "fund_manager", 120, "cases.decide"),
  S("case.release", "تعیین حد اعتباری", "ابلاغ به شرکت", "compliance_officer", 24, "cases.compliance"),
  S("service.inquiry", "بررسی غزال و باز کردن خدمات", "بررسی دستی غزال و باز کردن خدمات", "analyst", 72, "inq.ghazal"),
  S("request.settles", "درخواست خدمت", "آیا برای تسویه‌ی تسهیلات قبلی است؟", "analyst", 48, "sr.review"),
  S("worksheet.screen", "درخواست خدمت", "غربالگری کاربرگ", "analyst", 48, "sr.review"),
  S("worksheet.committee", "درخواست خدمت", "کمیته", "fund_manager", 120, "sr.committee"),
  S("worksheet.innov", "درخواست خدمت", "تأییدیه‌ی صندوق نوآوری", "credit_manager", 240, "sr.contract"),
  S("worksheet.contract", "درخواست خدمت", "قرارداد — پیگیری حضوری", "credit_manager", 240, "sr.contract"),
  S("debt.scoring", "خرید دین", "امتیازدهی خرید دین", "analyst", 48, "contract.draft"),
  S("debt.rate", "خرید دین", "تعیین نرخ", "fund_manager", 48, "contract.activate"),
  S("debt.cheques", "خرید دین", "بررسی چک‌ها", "analyst", 48, "contract.draft"),
  S("contract.draft", "قرارداد", "تنظیم قرارداد", "analyst", 72, "contract.draft"),
  S("contract.approve", "قرارداد", "تأیید قرارداد", "credit_manager", 48, "contract.approve"),
  S("contract.slots", "قرارداد", "پیشنهاد زمان امضای حضوری", "analyst", 48, "contract.draft"),
  S("contract.in_person", "قرارداد", "امضای حضوری و دریافت وثایق", "analyst", 24, "contract.draft"),
  S("request.end", "قرارداد", "تصمیم درباره‌ی پایان درخواست پیش از پرداخت", "credit_manager", 48, "request.endApprove"),
  S("framework.activate", "قرارداد", "فعال‌سازی قرارداد دفعات", "fund_manager", 72, "contract.activate"),
  S("stage.review", "پرداخت پس از قرارداد", "بررسی مرحله‌ی بعدی پرداخت", "analyst", 72, "stage.review"),
  S("stage.approve", "پرداخت پس از قرارداد", "تأیید مرحله‌ی پرداخت", "credit_manager", 48, "stage.approve"),
  S("payout.prepare", "پرداخت پس از قرارداد", "دستور پرداخت", "finance_officer", 48, "srpay.prepare"),
  S("repay.schedule", "بازپرداخت تسهیلات", "ثبت جدول بازپرداخت", "credit_manager", 72, "repay.schedule"),
  S("repay.collect", "بازپرداخت تسهیلات", "وصول چک سررسیدشده", "finance_officer", 24, "repay.collect"),
  S("repay.overdue", "بازپرداخت تسهیلات", "پیگیری قسط معوق", "analyst", 72, "loan.propose"),
  S("repay.serious", "بازپرداخت تسهیلات", "تأخیر بیش از ۲ ماه یا چک برگشتی", "credit_manager", 48, "loan.propose"),
  S("access.review", "عملیات", "بررسی مجوزهای نقش‌های سفارشی", "super_admin", 120, "admin.users"),
  S("addendum.approve", "الحاقیه", "تأیید الحاقیه‌ی قرارداد", "credit_manager", 48, "addendum.approve"),
  S("addendum.fix", "الحاقیه", "اصلاح الحاقیه یا پیگیری پاسخ شرکت", "analyst", 48, "addendum.prepare"),
  S("addendum.slots", "الحاقیه", "پیشنهاد زمان امضای حضوری الحاقیه", "analyst", 48, "addendum.prepare"),
  S("addendum.in_person", "الحاقیه", "ثبت امضای حضوری الحاقیه", "analyst", 24, "addendum.prepare"),
  S("ctype.approve", "انواع قرارداد", "تأیید متن و قواعد نوع قرارداد", "fund_manager", 72, "ctype.approve"),
  S("ctype.fix", "انواع قرارداد", "اصلاح نوع قرارداد برگشت‌خورده", "credit_manager", 72, "ctype.prepare"),
  S("repay.outside", "بازپرداخت تسهیلات", "تأیید پرداخت خارج از کیف پول", "finance_manager", 24, "repay.confirm"),
  S("loan.decide", "بازپرداخت تسهیلات", "تصمیم درباره‌ی حال‌کردن بدهی یا زمان‌بندی تازه", "credit_manager", 48, "loan.decide"),
  S("loan.waive", "بازپرداخت تسهیلات", "تصمیم درباره‌ی بخشش وجه التزام", "fund_manager", 72, "loan.waive"),
  S("loan.notice", "بازپرداخت تسهیلات", "ابلاغ کتبی به شرکت و ضامنین", "analyst", 24, "loan.propose"),
  S("collateral.return", "بازپرداخت تسهیلات", "بازگرداندن وثایق", "analyst", 120, "collateral.return"),
  S("sr_payout.approve", "پرداخت پس از قرارداد", "تأیید دستور پرداخت", "finance_manager", 24, "srpay.approve"),
  S("sr_payout.send", "پرداخت پس از قرارداد", "ارسال دستور پرداخت", "finance_officer", 24, "srpay.prepare"),
  S("guarantee.fw_check", "ضمانت‌نامه", "بررسی ذیل قرارداد دفعات", "analyst", 24, "contract.draft"),
  S("guarantee.issue", "ضمانت‌نامه", "صدور ضمانت‌نامه", "analyst", 48, "contract.draft"),
  S("vp.short_review", "معرفی‌نامه‌ی معاونت", "بررسی پرونده‌ی کوتاه", "analyst", 72, "vp.letters"),
  S("vp.improver", "معرفی‌نامه‌ی معاونت", "بررسی بهبوددهنده", "analyst", 72, "vp.letters"),
  S("vp.rejection_notice", "معرفی‌نامه‌ی معاونت", "اعلام رد به معاونت", "credit_manager", 72, "vp.notice"),
  S("consultation.confirm", "مشاوره", "تأیید قرار", "analyst", 24, "consult.act"),
  S("investment.review", "تصمیم سرمایه‌گذاری", "بررسی درخواست سرمایه‌گذاری", "tokenisation_officer", 120, "inv.decide"),
  S("application.screen", "تأمین مالی جمعی", "غربالگری درخواست", "analyst", 48, "apps.review"),
  S("application.credit", "تأمین مالی جمعی", "بررسی حد", "analyst", 72, "apps.review"),
  S("investment.crowdfunding", "تصمیم سرمایه‌گذاری", "باز کردن تأمین مالی جمعی به پیشنهاد کارشناس", "fund_manager", 72, "inv.decide"),
  S("application.reoffer", "تأمین مالی جمعی", "تصمیم پس از لغو فرصت", "fund_manager", 72, "apps.committee"),
  S("application.committee", "تأمین مالی جمعی", "ثبت تصمیم کمیته", "fund_manager", 120, "apps.committee"),
  S("contract.numbers", "تأمین مالی جمعی", "ثبت اعداد قرارداد شرکت", "fund_manager", 72, "contract.activate"),
  S("series.prepare", "تأمین مالی جمعی", "تهیه‌ی شرایط سری", "tokenisation_officer", 120, "series.prepare"),
  S("series.publish", "تأمین مالی جمعی", "انتشار سری", "fund_manager", 72, "series.publish"),
  S("series.issue", "تأمین مالی جمعی", "تأیید انتشار توکن", "fund_manager", 48, "series.publish"),
  S("series.disburse", "پرداخت و بازپرداخت", "پرداخت به شرکت", "finance_officer", 48, "payout.prepare"),
  S("disbursement.approve", "پرداخت و بازپرداخت", "تأیید پرداخت به شرکت", "fund_manager", 24, "payout.approve"),
  S("disbursement.send", "پرداخت و بازپرداخت", "ارسال پرداخت", "finance_officer", 24, "payout.prepare"),
  S("series.fund", "پرداخت و بازپرداخت", "تأمین موجودی برای سررسید سرمایه‌گذاران", "finance_officer", 72, "payout.prepare"),
  S("series.payout", "پرداخت و بازپرداخت", "پرداخت به دارندگان", "finance_officer", 48, "payout.prepare"),
  S("payout.approve", "پرداخت و بازپرداخت", "تأیید پرداخت به دارندگان", "fund_manager", 24, "payout.approve"),
  S("fund_account.approve", "کیف پول صندوق", "تأیید حساب بانکی صندوق", "fund_manager", 48, "fund.accountApprove"),
  S("fund_transfer.approve", "کیف پول صندوق", "تأیید انتقال", "finance_manager", 24, "fund.transferApprove"),
  S("fund_transfer.send", "کیف پول صندوق", "ارسال انتقال", "finance_officer", 24, "fund.transfer"),
  S("withdrawal.finance", "برداشت از کیف پول", "آماده‌سازی", "finance_officer", 24, "money.withdraw"),
  S("withdrawal.fund_approval", "برداشت از کیف پول", "تأیید", "fund_manager", 24, "money.withdrawApprove"),
  S("deposit.review", "برداشت از کیف پول", "واریز در انتظار", "compliance_officer", 24, "money.deposits"),
];

/** Separation-of-duty rules; "locked" ones are always on (CLAUDE.md, maker–checker), the others are settings. */
export interface SodRule { key: string; fa: string; default: boolean; locked?: boolean; built: boolean }
export const SOD_RULES: SodRule[] = [
  { key: "maker", fa: "آماده‌کننده‌ی هر کار نمی‌تواند همان کار را تأیید کند (کارمندان هرگز کار خود را تأیید نمی‌کنند)", default: true, locked: true, built: true },
  { key: "one_role", fa: "در یک درخواست خدمت، کسی که آن را بررسی کرده مصوبه‌ی کمیته را ثبت نمی‌کند و برعکس؛ همان کارشناس می‌تواند قرارداد را تهیه کند و فرد دیگری آن را تأیید می‌کند", default: true, built: true },
  { key: "meeting", fa: "تصمیم حد و مصوبه‌ی کمیته فقط با ثبت تاریخ جلسه", default: true, locked: true, built: true },
  { key: "param2", fa: "تغییر قواعد و نرخ خدمات با تأیید کارمند دوم (پیشنهاد، سپس تأیید)", default: false, built: true },
  { key: "coi", fa: "کارمندی که در شرکتی سهم یا سمت دارد، پرونده‌ی آن را نمی‌بیند (اعلام تعارض منافع)", default: false, built: false },
];

/** Who may act on a service request in which part of its review (the "one_role" rule). */
export const SR_PART: Record<string, "review" | "committee"> = {
  screening: "review", limitcheck: "review", visit: "review", predefense: "review", reject: "review", committee: "committee",
};

/** Parameters and the capability that owns them (the owner roles follow the matrix). */
export const PARAMETERS: { fa: string; cap: string; href: string }[] = [
  { fa: "قواعد خدمات (مرز فروش، سقف هر خدمت، استفاده از بازدید)", cap: "param.rules", href: "/service-rules" },
  { fa: "نرخ سود و کارمزد خدمات", cap: "param.rates", href: "/service-rules" },
  { fa: "تعرفه‌ی کارمزد ارزیابی", cap: "param.tariff", href: "/config" },
  { fa: "قالب مدارک", cap: "param.templates", href: "/config" },
  { fa: "روش محاسبه‌ی حد و سیاست نرخ", cap: "param.method", href: "/config" },
  { fa: "تقویم و تعطیلات رسمی", cap: "param.calendar", href: "/consultations" },
];

/** مدیر اعتبارات leads the analysts: every analyst permission comes with the role (the guard and the checks below agree). */
export const expandRoles = (roles: readonly string[]): string[] => (roles.includes("credit_manager") && !roles.includes("analyst") ? [...roles, "analyst"] : [...roles]);

/** The page an action is done on: granting the action brings its reading with it. */
const PAGE: [RegExp, string][] = [
  [/^kyb\./, "kyb.view"], [/^srpay\./, "srpay.view"], [/^fund\./, "fund.view"], [/^money\.deposits$/, "money.depositsView"], [/^money\.withdraw/, "money.view"], [/^tickets$/, "tickets.view"], [/^chain\.ops$/, "chain.view"], [/^ctype\./, "ctype.view"],
  [/^request\./, "sr.view"], [/^(contract|addendum|stage|guarantee|collateral)\./, "contract.view"], [/^(repay|loan)\./, "repay.view"], [/^sr\./, "sr.view"], [/^cases\./, "cases.view"], [/^apps\./, "apps.view"], [/^(series|payout)\./, "series.view"], [/^vp\./, "vp.view"], [/^inv\./, "inv.view"], [/^inq\./, "inq.view"], [/^consult\./, "consult.view"], [/^param\./, "param.view"], [/^fees\./, "fees.view"],
];
export const pageOf = (cap: string): string | null => { const v = PAGE.find(([re]) => re.test(cap))?.[1] ?? null; return v === cap ? null : v; };

/** Work that one person prepares and another approves: two different active people are needed (maker–checker). */
export const MAKER_CHECKER: [string, string][] = [
  ["contract.draft", "contract.approve"], ["contract.text", "contract.approve"], ["request.end", "request.endApprove"], ["ctype.prepare", "ctype.approve"], ["addendum.prepare", "addendum.approve"], ["stage.review", "stage.approve"], ["srpay.prepare", "srpay.approve"],
  ["repay.outside", "repay.confirm"], ["fund.accounts", "fund.accountApprove"], ["fund.transfer", "fund.transferApprove"], ["loan.propose", "loan.decide"], ["loan.propose", "loan.waive"], ["payout.prepare", "payout.approve"], ["series.prepare", "series.publish"],
];
export type AccessIssue =
  | { kind: "nobody"; cap: string }                              // no active person holds it
  | { kind: "pair"; maker: string; checker: string }             // only one and the same person could do both
  | { kind: "step"; step: string; role: string; cap: string }    // the task goes to a role that may not do it
  | { kind: "empty"; step: string; role: string };               // the task goes to a role no active person has
/** What in the roles and permissions would stop work (doc 10 C24). `effective`: the roles that hold each capability. */
export function accessIssues(x: { effective: Record<string, string[]>; people: { id: string; roles: string[] }[]; steps: { key: string; role: string; cap: string }[] }): AccessIssue[] {
  const people = x.people.map((p) => ({ id: p.id, roles: expandRoles(p.roles) }));
  const who = (cap: string) => people.filter((p) => p.roles.some((r) => (x.effective[cap] ?? []).includes(r))).map((p) => p.id);
  const out: AccessIssue[] = [];
  const none = Object.keys(x.effective).filter((c) => !who(c).length);
  out.push(...none.map((cap) => ({ kind: "nobody" as const, cap })));
  for (const [maker, checker] of MAKER_CHECKER) {
    const a = who(maker), b = who(checker);
    if (a.length && b.length && !a.some((p) => b.some((q) => q !== p))) out.push({ kind: "pair", maker, checker });
  }
  for (const s of x.steps) {
    if (!expandRoles([s.role]).some((r) => (x.effective[s.cap] ?? []).includes(r))) out.push({ kind: "step", step: s.key, role: s.role, cap: s.cap });
    else if (!none.includes(s.cap) && !people.some((p) => p.roles.includes(s.role))) out.push({ kind: "empty", step: s.key, role: s.role });
  }
  return out;
}
