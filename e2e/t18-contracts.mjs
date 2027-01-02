// doc 10: a facility from the fund's own resources with a multiple-use services contract — letter, worksheet, review,
// committee, two contracts, approval, signature, slots, in person, activation, payout; then a guarantee with its own
// multiple-use contract and a second guarantee under it; the registers and the contract settings. Runs after t12.
import { ADMIN, WEB, browser, page, login, shot, stepUp, DIR } from "./lib.mjs";
import { readFileSync } from "node:fs";
import { AN, FM, SA, CM, FMG, FO, activate, api, approveContracts, buildContracts, committee, companySigns, fundWallet, jtext, letter, meetInPerson, payout, pdf, review, sendWorksheet, staffPage } from "./contract-steps.mjs";

const { M } = JSON.parse(readFileSync(`${DIR}/run.json`, "utf8"));
const b = await browser();
const T = (toman) => String(toman * 10);
const p = await page(b, { width: 390, height: 844 });
await login(p, WEB, M);
const an = await staffPage(b, AN), fm = await staffPage(b, FM), cm = await staffPage(b, CM), fmg = await staffPage(b, FMG), sa = await staffPage(b, SA), fin = await staffPage(b, FO);

// the fund's identity in every contract, once, with OTP
await sa.goto(`${ADMIN}/contract-settings`);
await sa.locator(".fieldset-grid input").first().waitFor();
await sa.waitForTimeout(600);
const boxes = sa.locator(".fieldset-grid .field");
for (let i = 0; i < await boxes.count(); i++) {
  const inp = boxes.nth(i).locator("input");
  if ((await inp.count()) && !(await inp.inputValue())) await inp.fill(/نرخ|درصد/.test(await boxes.nth(i).innerText()) ? "0.1" : "نمونه");
}
await shot(sa, "180-contract-settings");
await stepUp(sa, SA, () => sa.getByRole("button", { name: "ثبت با رمز یکبارمصرف" }).click());
await sa.getByText(/نسخه‌ی/).first().waitFor();

// the internal facility
await p.goto(`${WEB}/services`);
await p.getByText("از منابع صندوق").waitFor();
await shot(p, "181-services-families");
const id = await letter(p, M, "internal", "خط بسته‌بندی هوشمند", "300000000", "182-internal");
await sendWorksheet(p, M, id, {
  project: "خط بسته‌بندی هوشمند", product: "دستگاه بسته‌بندی", site: "تهران، شهرک صنعتی", goal: "افزایش ظرفیت خط", opPlan: "خرید و نصب در ۶ ماه",
  costs: { P1: { total: T(400000000), own: T(100000000) } },
}, "182-internal");
const url = `${ADMIN}/service-requests/${id}`;
await review(an, url);
await committee(fm, url, "300000000", "182-internal", async (x) => {
  await x.locator(".check", { hasText: "شرکت مورد اعتماد است" }).locator("input").check();
  await x.getByLabel("مبلغ پرداخت مرحله اول (تومان)").fill("100000000");
  await x.getByLabel("سقف قرارداد دفعات (تومان)").fill("600000000");
  await x.getByLabel("اعتبار تا").fill(jtext(360));
});
await buildContracts(an, url, "182-internal");
await approveContracts(cm, url, "182-internal");
await companySigns(p, M, id, "182-internal");
await meetInPerson(an, p, url, id, "182-internal");
await activate(fm, url, "182-internal");
await payout(fin, fmg, sa, p, url, id, "182-internal");

// doc 10 C14: 100 of 300 million is paid; the next stage is asked with a report, returned, corrected, confirmed and paid
const ask = p.getByRole("button", { name: "امضا و ارسال درخواست" });
await ask.waitFor();
await p.getByLabel("مبلغ این مرحله (تومان)").fill("120000000");
await p.getByLabel(/هزینه‌کرد تا امروز/).fill("95000000");
await p.getByLabel("پیشرفت طرح (٪)").fill("40");
await p.getByLabel("گزارش پیشرفت").fill("تجهیزات خریداری شد و نصب خط آغاز شده است.");
await p.locator("main input[type=file]").first().setInputFiles(pdf("invoice-1.pdf"));
await p.locator("main .chip", { hasText: "invoice-1.pdf" }).waitFor();
await shot(p, "182-stage-1-company");
await stepUp(p, M, () => ask.click());
await p.getByText("در بررسی صندوق").waitFor();
await an.goto(url);
await an.getByRole("heading", { name: "بررسی مرحله‌ی ۲ پرداخت" }).waitFor();
await an.getByLabel(/برای برگشت/).fill("فاکتور نصب را هم پیوست کنید");
await an.getByRole("button", { name: "برگشت به شرکت" }).click();
await an.getByText("منتظر درخواست شرکت برای مرحله‌ی بعد").waitFor();
await p.goto(`${WEB}/notifications`);
await p.getByRole("tab", { name: /نیاز به اقدام/ }).click();
await p.getByText("فاکتور نصب را هم پیوست کنید").first().waitFor();
await p.goto(`${WEB}/services/requests/${id}`);
await p.getByText("فاکتور نصب را هم پیوست کنید").waitFor();
await p.locator("main input[type=file]").first().setInputFiles(pdf("invoice-2.pdf"));
await p.locator("main .chip", { hasText: "invoice-2.pdf" }).waitFor();
await shot(p, "182-stage-2-fix");
await p.waitForTimeout(61_000); // the same action asks for a new code only after the resend wait
await stepUp(p, M, () => ask.click());
await p.getByText("در بررسی صندوق").waitFor();
await an.goto(url);
await an.getByRole("heading", { name: "بررسی مرحله‌ی ۲ پرداخت" }).waitFor();
await an.waitForTimeout(500);
await shot(an, "182-stage-3-review");
const confirm = an.getByRole("button", { name: "تأیید و ارسال به مدیر اعتبارات" });
await confirm.click();
await an.getByText("تأیید با مدیر اعتبارات یا مدیر صندوق است.").waitFor();
// the credit manager sends it back to the expert once, then approves
await cm.goto(url);
await cm.getByLabel(/برای برگشت به کارشناس/).fill("هزینه‌ی نصب را هم بسنجید");
await shot(cm, "182-stage-3b-approval");
await cm.getByRole("button", { name: "برگشت به کارشناس" }).click();
await cm.locator(".chip", { hasText: "بررسی مرحله‌ی پرداخت" }).first().waitFor();
await an.goto(url);
await an.getByText("هزینه‌ی نصب را هم بسنجید").waitFor();
await an.waitForTimeout(500);
await confirm.click();
await an.getByText("تأیید با مدیر اعتبارات یا مدیر صندوق است.").waitFor();
await cm.goto(url);
await cm.getByRole("button", { name: "تأیید و ارسال به واحد مالی" }).click();
await cm.locator(".chip", { hasText: "در دست پرداخت" }).waitFor();
await payout(fin, fmg, sa, p, url, id, "182-stage-4");
await p.getByRole("heading", { name: "درخواست مرحله‌ی ۳ پرداخت" }).waitFor();
await shot(p, "182-stage-5-company-next");
// the credit manager ends the rest: 80 million leaves the limit and the multiple-use contract
await cm.goto(url);
await cm.getByRole("button", { name: "مرحله‌های باقی‌مانده پرداخت نمی‌شود…" }).click();
await cm.getByLabel(/دلیل پایان پرداخت‌ها/).fill("طرح با همین مبلغ به نتیجه رسید");
await shot(cm, "182-stage-6-end");
await cm.getByRole("button", { name: "پایان دادن به پرداخت‌ها" }).click();
await cm.locator(".chip", { hasText: "انجام شد" }).first().waitFor();
if ((await api(p, "GET", "/frameworks")).find((x) => x.kind === "services").used !== T(220000000)) throw new Error("the ceiling was not given back");

// doc 10 C15: 220 of 300 million was paid, so the debt is in proportion; the first instalment is made ten days late
await api(p, "POST", "/dev/cobank/shift-due", { request_id: id, days: 10 });
await api(sa, "POST", "/admin/jobs/repayments/run", {});
await p.goto(`${WEB}/`);
await p.getByText(/قسط معوق/).first().waitFor();
await shot(p, "195-repay-1-home");
await an.goto(url);
await an.getByRole("button", { name: "ثبت چک‌های اقساط" }).click();
await an.getByLabel("بانک چک‌ها").fill("بانک ملت");
await an.getByRole("button", { name: "حذف", exact: true }).first().click(); // the overdue one is paid from the wallet
await an.getByLabel("شناسه‌ی صیادی").first().fill("7777000011112222");
await shot(an, "195-repay-2-cheques");
await an.getByRole("button", { name: "ثبت چک‌ها", exact: true }).click();
await an.locator(".chip", { hasText: "نزد صندوق" }).first().waitFor();
await p.goto(`${WEB}/services/requests/${id}`);
await p.getByRole("button", { name: "همه‌ی معوق" }).waitFor();
await shot(p, "195-repay-4-company-late");
await fmg.goto(`${ADMIN}/repayments`);
await fmg.locator("tbody tr", { hasText: "روز تأخیر" }).first().waitFor();
await shot(fmg, "195-repay-3-list");

// doc 10 C17: 40 days late — the whole debt is called, then new dates are agreed, and the penalty is forgiven
await api(p, "POST", "/dev/cobank/shift-due", { request_id: id, days: 40 });
const decide = async (who, phone, name) => {
  await who.goto(url);
  await who.getByRole("button", { name: "تأیید با رمز یکبارمصرف" }).waitFor();
  await shot(who, name);
  await stepUp(who, phone, () => who.getByRole("button", { name: "تأیید با رمز یکبارمصرف" }).click());
  await who.getByRole("button", { name: "تأیید با رمز یکبارمصرف" }).waitFor({ state: "detached" });
};
await an.goto(url);
await an.getByRole("button", { name: "حال‌کردن کل بدهی" }).click();
await an.getByLabel("مهلت پرداخت کل بدهی").fill(jtext(7));
await an.getByLabel(/^دلیل \(شرکت می‌بیند/).fill("قسط اول بیش از یک ماه پرداخت نشده است");
await shot(an, "196-problem-1-call");
await an.getByRole("button", { name: "ارسال برای تأیید" }).click();
await an.locator(".chip", { hasText: "منتظر تأیید" }).waitFor();
await decide(cm, CM, "196-problem-2-approve");
await p.goto(`${WEB}/`);
await p.getByText("کل بدهی حال شده است").waitFor();
await shot(p, "196-problem-3-company-home");
await an.goto(url);
await an.getByLabel("تاریخ ابلاغ کتبی").fill(jtext(0));
await an.getByRole("button", { name: "ثبت ابلاغ" }).click();
await an.getByLabel("تاریخ ابلاغ کتبی").waitFor({ state: "detached" });
await an.getByRole("button", { name: "زمان‌بندی تازه‌ی اقساط" }).click();
await an.getByLabel("سررسید تازه‌ی ۱").fill(jtext(30));
const amounts = an.locator(".slot-row").getByLabel("مبلغ (تومان)");
await amounts.first().fill("120000000");
await an.getByRole("button", { name: "افزودن قسط" }).click();
await an.getByLabel("سررسید تازه‌ی ۲").fill(jtext(60));
await an.getByText("برابر مانده‌ی بدهی").waitFor();
await an.getByLabel(/^دلیل \(شرکت می‌بیند/).fill("توافق در جلسه با مدیرعامل");
await shot(an, "196-problem-4-reschedule");
await an.getByRole("button", { name: "ارسال برای تأیید" }).click();
await an.locator(".chip", { hasText: "منتظر تأیید" }).waitFor();
await decide(fm, FM, "196-problem-5-approve");
await p.goto(`${WEB}/services/requests/${id}`);
await p.getByRole("button", { name: "می‌پذیرم؛ تأیید با رمز پیامکی" }).waitFor();
await shot(p, "196-problem-6-offer");
await stepUp(p, M, () => p.getByRole("button", { name: "می‌پذیرم؛ تأیید با رمز پیامکی" }).click());
await p.getByRole("button", { name: "می‌پذیرم؛ تأیید با رمز پیامکی" }).waitFor({ state: "detached" });
await an.goto(url);
await an.getByRole("button", { name: "بخشش وجه التزام" }).click();
await an.getByLabel(/^دلیل \(شرکت نمی‌بیند/).fill("تأخیر به دلیل سیل در کارگاه");
await an.getByRole("button", { name: "ارسال برای تأیید" }).click();
await an.getByText("تصمیم با مدیر صندوق است.").waitFor();
await fm.waitForTimeout(1000);
await decide(fm, FM, "196-problem-7-waive");
await shot(fm, "196-problem-8-after");
await p.goto(`${WEB}/services/requests/${id}`);
await p.getByText(/از وجه التزام تأخیر بخشیده شد/).waitFor();
await shot(p, "196-problem-9-company");

await fundWallet(p, fin, "2600000000");
await p.goto(`${WEB}/services/requests/${id}`);
await p.getByRole("button", { name: "قسط بعدی" }).click();
await p.waitForTimeout(500);
await shot(p, "195-repay-4-company-pay");
await stepUp(p, M, () => p.getByRole("button", { name: "پرداخت", exact: true }).click());
await p.getByText("قسط بعدی").first().waitFor();
await p.getByRole("button", { name: "کل مانده" }).click();
await p.waitForTimeout(500);
await stepUp(p, M, () => p.getByRole("button", { name: "پرداخت", exact: true }).click());
await p.locator(".chip", { hasText: "تسویه شد" }).first().waitFor();
await shot(p, "195-repay-5-settled");
// the unused cheque goes back; the collateral stays while the multiple-use contract is active
await fin.goto(url);
await fin.locator("select").last().selectOption("returned");
await fin.getByRole("button", { name: "ثبت", exact: true }).click();
await fin.locator(".chip", { hasText: "عودت شد" }).waitFor();
await an.goto(`${ADMIN}/contracts`);
await an.getByRole("tab", { name: "دفتر تضامین" }).click();
await an.locator("tbody tr").first().waitFor();
const kept = an.locator("tbody tr", { hasText: "نزد صندوق" }).filter({ hasText: (await api(p, "GET", `/service-requests/${id}`)).request_no }).first();
await kept.getByRole("button", { name: "بازگرداندن" }).click();
await an.getByRole("button", { name: "تحویل شرکت شد" }).click();
await an.getByText(/پشتوانه‌ی «قرارداد دفعات» فعال/).waitFor(); // it also secures the multiple-use contract
await shot(an, "195-repay-6-collateral");
await p.goto(`${WEB}/contracts`);
await p.getByText(/مانده:/).first().waitFor();
await shot(p, "183-company-contracts");
await p.locator("ul.list a").first().click();
await p.locator(".contract-text p").first().waitFor();
await shot(p, "184-company-contract-text");
if ((await p.locator(".contract-text").innerText()).includes("«")) console.log("check: guillemets left in the text are part of the template");
await p.pdf({ path: `${DIR}/shots/184-contract.pdf`, format: "A4" });

// a guarantee under its own multiple-use contract
const G = {
  contactName: "مریم رابط", contactMobile: "09121112233", companyPhone: "02188776655", repName: "علی نماینده", repNc: "0012345678",
  gType: "performance", gAmount: T(100000000), gMonths: "12", project: "حسن انجام تعهدات قرارداد پالایشگاه", contractNo: "PR-1405-77", contractAmount: T(1000000000), changePct: "25",
  beneficiary: "شرکت پالایش نفت", benNid: "10101234567", benKind: "gov", benPhone: "02166554433", feeMode: "fee",
};
const g1 = await letter(p, M, "guarantee", "ضمانت‌نامه‌ی پالایشگاه", "100000000", "185-gm");
await sendWorksheet(p, M, g1, G, "185-gm");
const gurl = `${ADMIN}/service-requests/${g1}`;
await review(an, gurl);
await committee(fm, gurl, "100000000", "185-gm", async (x) => {
  await x.getByLabel("قرارداد ضمانت‌نامه").selectOption("gm");
  await x.getByLabel("سقف قرارداد دفعات (تومان)").fill("300000000");
  await x.getByLabel("اعتبار تا").fill(jtext(360));
});
await buildContracts(an, gurl, "185-gm");
await approveContracts(cm, gurl, "185-gm");
await companySigns(p, M, g1, "185-gm");
await meetInPerson(an, p, gurl, g1, "185-gm");
await activate(fm, gurl, "185-gm");
await fundWallet(p, an, "3000000000");
const payAndIssue = async (rid, no) => {
  await p.goto(`${WEB}/services/requests/${rid}`);
  await p.getByRole("button", { name: "پرداخت از کیف پول" }).waitFor();
  await p.waitForTimeout(800);
  await stepUp(p, M, () => p.getByRole("button", { name: "پرداخت از کیف پول" }).click());
  await p.locator(".chip", { hasText: "صدور ضمانت‌نامه" }).first().waitFor();
  await an.goto(`${ADMIN}/service-requests/${rid}`);
  await an.getByLabel("شماره‌ی ضمانت‌نامه").fill(no);
  await an.getByRole("button", { name: "ثبت صدور" }).click();
  await an.locator(".chip", { hasText: "انجام شد" }).first().waitFor();
};
await payAndIssue(g1, "G-1405-0101");

// the second one: only its form, the ceiling check, the deposit and the issue
await p.goto(`${WEB}/contracts`);
await p.getByRole("link", { name: "درخواست ضمانت‌نامه از این سقف" }).click();
await p.getByLabel("نام رابط شرکت").waitFor();
for (const [l, v] of [["نام رابط شرکت", "مریم رابط"], ["شماره‌ی همراه رابط", "09121112233"], ["شماره‌ی تلفن شرکت", "02188776655"], ["نام و نام خانوادگی", "علی نماینده"], ["کد ملی", "0012345678"],
  ["مبلغ ضمانت‌نامه (تومان)", "100000000"], ["مدت ضمانت‌نامه (ماه)", "12"], ["موضوع قرارداد", "ساخت پست برق"], ["شماره‌ی قرارداد", "EL-1405-3"], ["مبلغ قرارداد (تومان)", "900000000"], ["درصد مجاز تغییرات مبلغ قرارداد", "25"],
  ["نام ذی‌نفع", "شرکت برق منطقه‌ای"], ["شناسه‌ی ملی کارفرما", "10101234567"], ["شماره‌ی تماس رابط کارفرما", "02166554433"]]) await p.getByLabel(l).fill(v);
await p.getByLabel("نوع ضمانت‌نامه").selectOption("performance");
await p.getByLabel("نوع شخصیت حقوقی کارفرما").selectOption("gov");
await p.getByLabel("نحوه‌ی پرداخت").selectOption("fee");
await p.locator("main input[type=file]").first().setInputFiles(pdf("contract2.pdf"));
await p.locator("main .chip", { hasText: "بارگذاری شد" }).first().waitFor();
await shot(p, "186-guarantee-under");
await stepUp(p, M, () => p.getByRole("button", { name: "ارسال درخواست" }).click());
await p.waitForURL(/\/services\/requests\/[0-9a-f-]{36}$/);
const g2 = p.url().split("/").pop();
await an.goto(`${ADMIN}/service-requests/${g2}`);
await an.getByRole("button", { name: "سنجش و تأیید" }).waitFor();
await shot(an, "187-fw-check");
await an.getByRole("button", { name: "سنجش و تأیید" }).click();
await an.getByText("منتظر پرداخت ودیعه و کارمزد توسط شرکت").waitFor();
await payAndIssue(g2, "G-1405-0102");

await p.goto(`${WEB}/wallet`);
await p.getByText("ودیعه‌ی ضمانت‌نامه‌ها").waitFor();
await shot(p, "201-wallet-deposit");

// the registers; the first guarantee comes back and its deposit is released
await an.goto(`${ADMIN}/contracts`);
for (const [t, n] of [["قراردادها", 1], ["قراردادهای دفعات", 2], ["دفتر تضامین", 3], ["ضمانت‌نامه‌ها", 4]]) {
  await an.getByRole("tab", { name: t, exact: true }).click();
  await an.locator("tbody tr").first().waitFor();
  await an.waitForTimeout(400);
  await shot(an, `188-registers-${n}`);
}
const held = (await api(p, "GET", "/balances")).available;
const row = an.locator("tbody tr", { hasText: "G-1405-0101" });
await row.getByRole("button", { name: /آزادسازی ودیعه/ }).click();
await row.getByRole("button", { name: "آزاد شود" }).click();
await row.locator(".chip", { hasText: "برگشت شد" }).waitFor();
if (BigInt((await api(p, "GET", "/balances")).available) <= BigInt(held)) throw new Error("the deposit was not released");

// a ticket with a file from each side
await p.goto(`${WEB}/tickets`);
await p.getByRole("button", { name: "تیکت جدید" }).click();
await p.locator("main input[type=file]").first().waitFor({ state: "attached" });
await p.getByLabel("عنوان").fill("پرسش درباره‌ی قرارداد");
await p.locator("main textarea").first().fill("نمونه‌ی متن را پیوست کردم؛ لطفاً بررسی کنید.");
await p.locator("main input[type=file]").first().setInputFiles(pdf("question.pdf"));
await p.locator(".chip", { hasText: "question.pdf" }).waitFor();
await shot(p, "189-ticket-new");
await p.getByRole("button", { name: "ارسال", exact: true }).click();
await p.waitForTimeout(1500);
const tk = (await api(p, "GET", "/tickets"));
const tid = (Array.isArray(tk) ? tk : tk.items)[0].id;
await an.goto(`${ADMIN}/tickets/${tid}`);
await an.getByText("question.pdf").waitFor();
await an.locator("main textarea").first().fill("بررسی شد؛ نسخه‌ی اصلاح‌شده پیوست است.");
await an.locator("main input[type=file]").first().setInputFiles(pdf("answer.pdf"));
await an.locator(".chip", { hasText: "answer.pdf" }).waitFor();
await shot(an, "189-ticket-staff");
await an.getByRole("button", { name: "ارسال پاسخ" }).click();
await an.locator(".msg", { hasText: "answer.pdf" }).waitFor();
await p.goto(`${WEB}/tickets/${tid}`);
await p.getByText("answer.pdf").waitFor();
await p.goto(`${WEB}/notifications`);
await p.getByRole("tab", { name: "پیام‌ها" }).click();
await p.locator("ul.list li").first().waitFor();
await shot(p, "190-notifications-messages");
console.log("T18 OK");
await b.close();
