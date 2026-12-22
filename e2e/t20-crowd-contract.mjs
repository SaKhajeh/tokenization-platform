// doc 10 C1: the contract of a crowdfunding application (the fund's internal jo'ale for now) — the fund manager's
// numbers, the expert's draft, the credit manager's approval, the company's OTP signature and signing in person.
// Runs after t5b (an application the committee approved).
import { WEB, browser, page, login, shot, stepUp, DIR } from "./lib.mjs";
import { readFileSync } from "node:fs";
import { AN, FM, CM, staffPage } from "./contract-steps.mjs";

const { M } = JSON.parse(readFileSync(`${DIR}/run.json`, "utf8"));
const { appUrl } = JSON.parse(readFileSync(`${DIR}/application.json`, "utf8"));
const id = appUrl.split("/").pop();
const b = await browser();
const fm = await staffPage(b, FM), an = await staffPage(b, AN), cm = await staffPage(b, CM);
await fm.goto(appUrl);
await fm.getByRole("button", { name: "ثبت اعداد و شروع قرارداد" }).waitFor();
const card = fm.locator(".card").filter({ has: fm.getByRole("button", { name: "ثبت اعداد و شروع قرارداد" }) });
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
  await e.fill("نمونه");
}
await save.click();
await an.getByText(/فایل Word \(نسخه/).waitFor({ timeout: 20000 });
await shot(an, "200-crowd-2-draft");
await an.getByRole("button", { name: "ارسال قرارداد برای تأیید" }).click();
await an.locator(".chip", { hasText: "در انتظار تأیید" }).first().waitFor();
await cm.goto(appUrl);
await cm.getByRole("button", { name: "تأیید و ارسال برای امضا" }).click();
await cm.getByText("قرارداد منتظر امضای دیجیتال شرکت است.").waitFor();

const p = await page(b, { width: 390, height: 844 });
await login(p, WEB, M);
await p.goto(`${WEB}/applications/${id}`);
await p.getByRole("button", { name: "خواندم؛ امضا" }).waitFor();
await shot(p, "200-crowd-3-company");
await stepUp(p, M, () => p.getByRole("button", { name: "خواندم؛ امضا" }).click());
await p.locator(".chip", { hasText: "امضای دیجیتال شد" }).waitFor();
await an.goto(appUrl);
await an.getByRole("button", { name: "قرارداد امضا و وثایق تحویل شد" }).click();
await an.locator(".chip", { hasText: "نهایی" }).first().waitFor();
await shot(an, "200-crowd-4-final");
await p.goto(`${WEB}/wallet`);
await p.getByText("ودیعه‌ی ضمانت‌نامه‌ها").waitFor();
await shot(p, "201-wallet-deposit");
console.log("T20 OK");
await b.close();
