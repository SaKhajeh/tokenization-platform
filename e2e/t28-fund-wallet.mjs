/**
 * The fund's own accounts and wallet (doc 10 C32–C33): two accounts added and approved, the books beside the bank, a
 * payment to someone else with a document, a transfer between two accounts seen on its way and arriving, every movement
 * searched and downloaded, and the company shown the new account. Needs t1–t3.
 */
import { readFileSync } from "node:fs";
import { WEB, ADMIN, RUN_FILE, browser, page, login, stepUp, shot, iban } from "./lib.mjs";
import { api } from "./contract-steps.mjs";

const { M } = JSON.parse(readFileSync(RUN_FILE, "utf8"));
const b = await browser(), FO = "09350000007", FM = "09350000002", FMG = "09350000006", SA = "09350000003";
const open = async (m, base = ADMIN, vp) => { const p = await page(b, vp); await login(p, base, m); return p; };
const fin = await open(FO), fm = await open(FM), fmg = await open(FMG), sa = await open(SA);
const at = (p, tab) => p.goto(`${ADMIN}/fund-wallet?tab=${tab}`);
const say = (p, t) => p.getByText(t, { exact: true }).first().waitFor();
const card = (p, t) => p.locator(".card").filter({ has: p.getByText(t) }).last();
const run = () => api(sa, "POST", "/admin/jobs/fund-transfers/run", {});

// ---------------------------------------------------------------- accounts
await at(fin, "overview");
await fin.getByText("موجودی صندوق (قابل خرج)").waitFor();
await shot(fin, "280-overview");
const NEW = iban("0120000000000000002801"), OUT = iban("0190000000000000002802"), SHOP = iban("0160000000000000002803");
await at(fin, "accounts");
for (const [i, title, outside] of [[NEW, "حساب دوم، بانک ملت", false], [OUT, "حساب سرمایه‌ی صندوق", true]]) {
  await fin.getByRole("button", { name: "افزودن حساب" }).click();
  await fin.getByLabel("شماره شبا").fill(i);
  await fin.getByLabel("عنوان حساب").fill(title);
  const receive = fin.getByLabel(/^دریافت: شرکت‌ها/);
  if (outside) { await receive.uncheck(); await fin.getByText("حساب بیرون از سامانه: پولی که").waitFor(); } else await fin.getByLabel(/^پرداخت: پول از این حساب/).check();
  if (!outside) await shot(fin, "281-add-account");
  await fin.getByRole("button", { name: "فرستادن برای تأیید" }).click();
  await say(fin, "برای تأیید مدیر صندوق فرستاده شد");
}
if (await fin.getByRole("button", { name: "تأیید با رمز پیامکی" }).count()) throw new Error("the finance officer can approve an account");
await fm.goto(`${ADMIN}/`);
await fm.locator("[data-tour=tasks] a", { hasText: "تأیید حساب تازه‌ی صندوق" }).first().click();
await fm.getByRole("button", { name: "تأیید با رمز پیامکی" }).first().waitFor();
await shot(fm, "282-approve-account");
for (let k = 2; k > 0; k--) {
  await stepUp(fm, FM, () => fm.getByRole("button", { name: "تأیید با رمز پیامکی" }).first().click());
  await fm.waitForFunction((n) => [...document.querySelectorAll("button")].filter((x) => x.textContent === "تأیید با رمز پیامکی").length === n, k - 1);
}
// the books beside the bank
const first = (await api(fin, "GET", "/admin/fund-accounts"))[0];
await api(sa, "POST", "/dev/cobank/balance", { iban: first.iban, amount: (BigInt(first.books) - 2000000n).toString() });
await at(fin, "accounts");
await fin.getByRole("button", { name: "خواندن موجودی از بانک" }).first().click();
await say(fin, "موجودی بانک خوانده شد");
await fin.getByText("اختلاف با دفتر").waitFor();
await shot(fin, "283-accounts");
await at(fin, "overview");
await fin.getByText(/کمتر از دفتر است/).waitFor();

// ---------------------------------------------------------------- a payment to someone else
await at(fin, "transfers");
await fin.getByRole("button", { name: "انتقال یا ثبت تازه" }).click();
await fin.getByLabel("به کجا؟").selectOption("other");
await fin.getByLabel("شبای گیرنده").fill(SHOP);
await fin.getByRole("button", { name: "پرسیدن نام از بانک" }).click();
await fin.getByText(/^به نام/).waitFor();
await fin.getByLabel("مبلغ (تومان)").fill("25000000");
await fin.getByLabel("بابت").fill("خرید تجهیزات اداری، فاکتور ۱۲");
const send = fin.getByRole("button", { name: "فرستادن برای تأیید" });
if (!(await send.isDisabled())) throw new Error("a payment to someone else without a document");
await fin.locator("main input[type=file]").setInputFiles({ name: "faktor.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 test") });
await fin.getByText("faktor.pdf").waitFor();
await shot(fin, "284-pay-form");
await send.click();
await say(fin, "برای تأیید مدیر مالی فرستاده شد");
await at(fmg, "transfers");
await fmg.getByRole("button", { name: "تأیید با رمز پیامکی" }).waitFor();
await shot(fmg, "285-pay-approve");
await stepUp(fmg, FMG, () => fmg.getByRole("button", { name: "تأیید با رمز پیامکی" }).click());
await say(fmg, "آماده‌ی ارسال");
await at(fin, "transfers");
await stepUp(fin, FO, () => fin.getByRole("button", { name: "ارسال به بانک" }).click());
await say(fin, "در راه بانک");
await api(sa, "POST", "/dev/cobank/settle", {}); await run();
await fin.reload();
await fin.getByRole("tab", { name: "پایان‌یافته" }).click();
await say(fin, "انجام شد");
await shot(fin, "286-pay-done");

// ---------------------------------------------------------------- between two accounts
await fin.getByRole("button", { name: "انتقال یا ثبت تازه" }).click();
await fin.getByLabel("چه کاری؟").selectOption("internal");
await fin.getByLabel("از حساب").selectOption(first.id);
await fin.getByLabel("به حساب").selectOption({ index: 1 });
await fin.getByLabel("مبلغ (تومان)").fill("100000000");
await fin.getByLabel("دلیل").fill("تقسیم موجودی بین دو بانک");
await fin.getByRole("button", { name: "فرستادن برای تأیید" }).click();
await say(fin, "برای تأیید مدیر مالی فرستاده شد");
await fmg.reload();
await stepUp(fmg, FMG, () => fmg.getByRole("button", { name: "تأیید با رمز پیامکی" }).click());
await say(fmg, "آماده‌ی ارسال");
await at(fin, "transfers");
await stepUp(fin, FO, () => fin.getByRole("button", { name: "ارسال به بانک" }).click());
await say(fin, "در راه بانک");
await api(sa, "POST", "/dev/cobank/settle", {}); await run();
await at(fin, "transfers");
await fin.getByRole("tab", { name: "پایان‌یافته" }).click();
await say(fin, "هنوز به حساب مقصد نرسیده");
await shot(fin, "287-internal-on-the-way");
await api(sa, "POST", "/dev/cobank/deposit", { amount: "1000000000", source_iban: first.iban, account_iban: NEW });
await api(fin, "POST", "/admin/deposits/poll", {});
await fin.reload();
await fin.getByRole("tab", { name: "پایان‌یافته" }).click();
await say(fin, "انجام شد");
if (await fin.getByText("هنوز به حساب مقصد نرسیده").count()) throw new Error("the transfer did not arrive");

// ---------------------------------------------------------------- every movement
await at(fmg, "entries");
await fmg.getByLabel("جست‌وجو").fill("تجهیزات اداری");
await fmg.getByText("۱ ثبت", { exact: true }).waitFor();
await shot(fmg, "288-entries");
const [file] = await Promise.all([fmg.waitForEvent("download"), fmg.getByRole("button", { name: /دریافت فایل اکسل/ }).click()]);
const csv = readFileSync(await file.path(), "utf8");
if (!csv.includes("25000000") || !csv.includes("تجهیزات اداری")) throw new Error("the downloaded file lacks the payment");
await fmg.getByLabel("جست‌وجو").fill("");
await fmg.getByLabel("گردش کجا؟").selectOption({ label: "حساب بانکی: حساب دوم، بانک ملت" });
await fmg.locator("td", { hasText: "رسیدن از حساب دیگر صندوق" }).first().waitFor();

// ---------------------------------------------------------------- the company sees the new account
const w = await open(M, WEB, { width: 390, height: 844 });
await w.goto(`${WEB}/wallet?tab=deposit`);
await w.getByText("حساب‌های دیگر صندوق").click();
await w.getByText(NEW).waitFor();
if (await w.getByText(OUT).count()) throw new Error("the company sees the account outside the platform");
await shot(w, "289-company-deposit");
await b.close();
console.log("T28 OK: two accounts, a payment with a document, a transfer between accounts, every movement in a file");
