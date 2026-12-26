// doc 10 C9: debt purchase — letter, scoring, committee, monthly rate, two cheques with their images, one returned for a
// fix, the contract with its cheques, signature, in person, and the payout of the price. Runs after t18.
import { ADMIN, WEB, browser, page, login, shot, stepUp, DIR } from "./lib.mjs";
import { readFileSync } from "node:fs";
import { AN, FM, SA, CM, FMG, FO, approveContracts, buildContracts, committee, companySigns, jtext, letter, meetInPerson, payout, pdf, staffPage } from "./contract-steps.mjs";

const { M } = JSON.parse(readFileSync(`${DIR}/run.json`, "utf8"));
const b = await browser();
const p = await page(b, { width: 390, height: 844 });
await login(p, WEB, M);
const an = await staffPage(b, AN), fm = await staffPage(b, FM), cm = await staffPage(b, CM), fmg = await staffPage(b, FMG), sa = await staffPage(b, SA), fin = await staffPage(b, FO);
const id = await letter(p, M, "debt", "فروش چک‌های مشتریان", "200000000", "191-debt");
const url = `${ADMIN}/service-requests/${id}`;
await an.goto(url);
await an.getByLabel("سقف پیشنهادی (تومان)").fill("200000000");
await an.getByLabel("اعتبار شرایط تا").fill(jtext(60));
await shot(an, "191-debt-1-scoring");
await an.getByRole("button", { name: "ارسال به کمیته" }).click();
await an.getByLabel("سقف پیشنهادی (تومان)").waitFor({ state: "detached" });
await committee(fm, url, "200000000", "191-debt");
await fm.getByLabel("نرخ تنزیل ماهانه (٪)").fill("3");
await shot(fm, "191-debt-2-rate");
await fm.getByRole("button", { name: "ثبت نرخ و درخواست چک‌ها" }).click();
await fm.locator(".chip", { hasText: "چک‌ها در دست شرکت" }).first().waitFor();

const cheque = async (issuer, sayad, days, n) => {
  await p.getByRole("button", { name: "افزودن چک" }).click();
  await p.getByLabel("صادرکننده‌ی چک").fill(issuer);
  await p.getByLabel("بانک", { exact: true }).fill("بانک ملت");
  await p.getByLabel("شناسه‌ی صیادی (۱۶ رقم)").fill(sayad);
  await p.getByLabel("سررسید").fill(jtext(days));
  await p.getByLabel("مبلغ (تومان)").fill("100000000");
  await p.locator(".repeat-row input[type=file]").setInputFiles(pdf(`cheque-${n}.pdf`));
  await p.locator(".repeat-row .chip", { hasText: "تصویر" }).waitFor();
  if (n === 1) await shot(p, "191-debt-3-cheque-form");
  await p.getByRole("button", { name: "ذخیره‌ی چک" }).click();
  await p.getByText(issuer).first().waitFor();
};
await p.goto(`${WEB}/services/requests/${id}`);
await cheque("شرکت خریدار الف", "1234567890123456", 45, 1);
await cheque("شرکت خریدار ب", "6543210987654321", 75, 2);
await shot(p, "191-debt-4-cheques");
const send = () => stepUp(p, M, () => p.getByRole("button", { name: "ارسال چک‌ها برای بررسی" }).click());
await send();
await p.locator(".chip", { hasText: "بررسی چک‌ها" }).first().waitFor();

// one returned with a reason, fixed by the company, sent again
await an.goto(url);
await an.locator("tbody select").first().waitFor();
await an.locator("tbody tr", { hasText: "شرکت خریدار الف" }).locator("select").selectOption("ok");
await an.locator("tbody tr", { hasText: "شرکت خریدار ب" }).locator("select").selectOption("fix");
await an.getByLabel("دلیل (برای شرکت)").fill("تصویر پشت چک خوانا نیست");
await shot(an, "191-debt-5-review");
await an.getByRole("button", { name: "ثبت بررسی چک‌ها" }).click();
await an.locator(".chip", { hasText: "چک‌ها در دست شرکت" }).first().waitFor();
await p.goto(`${WEB}/services/requests/${id}`);
await p.getByText("تصویر پشت چک خوانا نیست").waitFor();
await shot(p, "191-debt-6-fix");
await p.getByRole("button", { name: "ویرایش" }).first().click();
await p.locator(".repeat-row input[type=file]").setInputFiles(pdf("cheque-2-back.pdf"));
await p.locator(".repeat-row .chip", { hasText: "۲ تصویر" }).waitFor();
await p.getByRole("button", { name: "ذخیره‌ی چک" }).click();
await p.getByText("تصویر پشت چک خوانا نیست").waitFor({ state: "detached" });
await p.waitForTimeout(61_000); // the same action asks for a new code only after the resend wait
await send();
await an.goto(url);
await an.locator("tbody select").first().selectOption("ok");
await an.getByRole("button", { name: "ثبت بررسی چک‌ها" }).click();
await an.locator(".chip", { hasText: "تنظیم قرارداد" }).first().waitFor();

await buildContracts(an, url, "192-debt");
await approveContracts(cm, url, "192-debt");
await companySigns(p, M, id, "192-debt");
await meetInPerson(an, p, url, id, "192-debt");
await payout(fin, fmg, sa, p, url, id, "192-debt");
// the cheques fall due: one is collected, the other bounces and is collected later
await fetch("http://localhost:3000/api/v1/dev/cobank/shift-due", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ request_id: id, days: 0 }) });
await fin.goto(url);
const line = (issuer) => fin.locator("tbody tr", { hasText: issuer });
await line("شرکت خریدار الف").locator("select").selectOption("collected");
await line("شرکت خریدار الف").getByRole("button", { name: "ثبت", exact: true }).click();
await line("شرکت خریدار الف").locator(".chip", { hasText: "وصول شد" }).waitFor();
await line("شرکت خریدار ب").locator("select").selectOption("bounced");
await line("شرکت خریدار ب").getByLabel("دلیل (برای شرکت)").fill("کسری موجودی");
await shot(fin, "193-debt-cheque-outcome");
await line("شرکت خریدار ب").getByRole("button", { name: "ثبت", exact: true }).click();
await line("شرکت خریدار ب").locator(".chip", { hasText: "برگشت خورد" }).waitFor();
await p.goto(`${WEB}/services/requests/${id}`);
await p.getByText("کسری موجودی").waitFor();
await line("شرکت خریدار ب").locator("select").selectOption("collected");
await line("شرکت خریدار ب").getByRole("button", { name: "ثبت", exact: true }).click();
await line("شرکت خریدار ب").locator(".chip", { hasText: "وصول شد" }).waitFor();
await an.goto(`${ADMIN}/contracts`);
await an.getByRole("tab", { name: "چک‌های خریداری‌شده" }).click();
await an.locator("tbody tr").nth(1).waitFor();
await shot(an, "193-cheque-register");
console.log("T19 OK");
await b.close();
