// doc 10 C1: the contract of a crowdfunding application (the fund's internal jo'ale for now) — the fund manager's
// numbers, the expert's draft, the credit manager's approval, the company's OTP signature and signing in person.
// t5b runs it between the committee and publishing.
import { WEB, browser, page, login, shot, stepUp, DIR } from "./lib.mjs";
import { readFileSync } from "node:fs";
import { AN, FM, CM, jtext, staffPage, workingDays } from "./contract-steps.mjs";

const { M } = JSON.parse(readFileSync(`${DIR}/run.json`, "utf8"));
const { appUrl } = JSON.parse(readFileSync(`${DIR}/application.json`, "utf8"));
const id = appUrl.split("/").pop();
const b = await browser();
const fm = await staffPage(b, FM), an = await staffPage(b, AN), cm = await staffPage(b, CM);
await fm.goto(appUrl);
await fm.getByRole("button", { name: "ثبت اعداد و شروع قرارداد" }).waitFor();
const card = fm.locator(".card").filter({ has: fm.getByRole("button", { name: "ثبت اعداد و شروع قرارداد" }) });
// the manager's own numbers: 1.7 times the principal, the profit every three months and the principal at the end
const principal = BigInt((await card.getByLabel(/^مبلغ تأمین هزینه‌ها/).inputValue()).replace(/[۰-۹]/g, (d) => "۰۱۲۳۴۵۶۷۸۹".indexOf(d)).replace(/\D/g, ""));
await card.getByLabel(/^مبلغ جعل/).fill(((principal * 17n) / 10n).toString());
await card.getByLabel("شیوه‌ی بازپرداخت").selectOption("profit");
await card.getByLabel("قسط ۴ — ماه").waitFor();
const f = card.locator(".fieldset-grid .field");
for (let i = 0; i < await f.count(); i++) {
  const inp = f.nth(i).locator("input");
  if (await inp.inputValue()) continue;
  const l = await f.nth(i).innerText();
  await inp.fill(/تومان/.test(l) ? "1000000000" : /نرخ|درصد/.test(l) ? "0.1" : "3");
}
await card.locator(".coll-row", { hasText: "سفته" }).locator("input[type=checkbox]").check();
await card.locator(".coll-row", { hasText: "سفته" }).getByLabel("مبلغ (تومان)").fill("1000000000");
await shot(fm, "200-crowd-1-numbers");
await card.getByRole("button", { name: "ثبت اعداد و شروع قرارداد" }).click();
await fm.getByRole("button", { name: "ثبت اعداد و شروع قرارداد" }).waitFor({ state: "detached" });

await an.goto(appUrl);
const save = an.getByRole("button", { name: /ذخیره و ساخت نسخه/ });
await save.waitFor();
for (let n = 0; n < 200; n++) {
  const e = an.locator('input[aria-invalid="true"]').first();
  if (!(await e.count())) break;
  await e.fill((await e.evaluate((x) => !!x.closest(".date-in"))) ? "—" : "نمونه"); // a date takes a date or a dash
}
await save.click();
await an.getByText(/فایل Word \(نسخه/).waitFor({ timeout: 20000 });
await shot(an, "200-crowd-2-draft");
await an.getByRole("button", { name: "ارسال قرارداد برای تأیید" }).click();
await an.locator(".chip", { hasText: "در انتظار تأیید" }).first().waitFor();
await cm.goto(appUrl);
await cm.getByRole("button", { name: "تأیید و ارسال به شرکت" }).click();
await cm.getByText("قرارداد منتظر تأیید شرکت با رمز پیامکی است.").waitFor();

const p = await page(b, { width: 390, height: 844 });
await login(p, WEB, M);
await p.goto(`${WEB}/applications/${id}`);
await p.getByRole("button", { name: "خواندم؛ تأیید با رمز پیامکی" }).waitFor();
await shot(p, "200-crowd-3-company");
await stepUp(p, M, () => p.getByRole("button", { name: "خواندم؛ تأیید با رمز پیامکی" }).click());
await p.locator(".chip", { hasText: "با رمز پیامکی تأیید شد" }).waitFor();
await an.goto(appUrl);
await an.getByRole("heading", { name: "پیشنهاد زمان امضای حضوری" }).waitFor();
const days = await workingDays(an, 2);
await an.getByLabel("تاریخ ۱").fill(jtext(days[0]));
await an.getByLabel("تاریخ ۲").fill(jtext(days[1]));
await an.getByRole("button", { name: "ارسال زمان‌ها به شرکت" }).click();
await an.getByText(/منتظر انتخاب زمان/).waitFor();
await p.goto(`${WEB}/applications/${id}`);
await p.locator(".slot-opt").first().click();
await shot(p, "200-crowd-3-slot");
await p.getByRole("button", { name: "ثبت این زمان" }).click();
await p.getByText("قرار امضای حضوری").waitFor();
await shot(p, "200-crowd-3-meeting");
await an.goto(appUrl);
await an.getByRole("heading", { name: "امضای حضوری و تحویل وثایق" }).waitFor();
await shot(an, "200-crowd-3-staff");
await an.getByRole("button", { name: "قرارداد امضا و وثایق تحویل شد" }).click();
await an.locator(".chip", { hasText: "نهایی" }).first().waitFor();
await shot(an, "200-crowd-4-final");
console.log("contract OK");
await b.close();
