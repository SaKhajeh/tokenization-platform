// doc 09 S14–S15, after t5: the fund manager records the committee's approval (the limit is checked again and the
// amount deducted), the tokenisation officer prepares the offering terms and sends them, the fund manager publishes.
import { ADMIN, browser, page, login, shot, DIR } from "./lib.mjs";
import { readFileSync, writeFileSync } from "node:fs";
const { appUrl } = JSON.parse(readFileSync(`${DIR}/application.json`, "utf8"));
const b = await browser();

// doc 09 S14–S15: committee (fund manager) → terms (tokenisation officer) → publish (fund manager)
const fm = await page(b, { width: 1440, height: 900 });
await login(fm, ADMIN, "09350000002");
await fm.goto(appUrl);
await fm.getByRole("heading", { name: "تصمیم کمیته" }).waitFor();
await fm.getByLabel("خلاصه‌ی مصوبه").fill("طرح با مبلغ درخواستی برای تأمین مالی جمعی تصویب شد.");
await fm.getByRole("button", { name: "ثبت تصمیم کمیته" }).click();
await fm.getByRole("heading", { name: "تصمیم کمیته" }).waitFor({ state: "detached" });
await fm.locator(".chip", { hasText: "تأیید شده" }).first().waitFor();
const tok = await page(b, { width: 1440, height: 900 });
await login(tok, ADMIN, "09350000005"); // tokenisation officer
await tok.goto(appUrl);
await tok.getByText("تهیه‌ی شرایط انتشار").waitFor();
await tok.getByLabel("سود سالانه‌ی سرمایه‌گذار (٪)").fill("24");
await tok.getByLabel("نرخ سالانه‌ی شرکت (٪)").fill("27");
await tok.getByLabel("حداکثر خرید هر شرکت (واحد، اختیاری)").fill("1000");
await tok.getByLabel("اگر هدف کامل نشود").selectOption("keep_raised"); // t11 closes it early and issues what was raised
for (const s of ["ارزیابی اعتباری شرکت", "برگزاری پذیره‌نویسی", "دریافت، نگهداری"]) await tok.locator(".check", { hasText: s }).locator("input").check();
await tok.getByText(/درآمد صندوق با جمع‌شدن کل هدف/).waitFor();
await shot(tok, "44-admin-terms");
await tok.getByRole("button", { name: "ثبت پیش‌نویس شرایط" }).click();
await tok.waitForURL(/\/series\/[0-9a-f-]{36}$/);
const seriesUrl = tok.url();
await tok.getByRole("button", { name: "ارسال برای انتشار" }).click();
await tok.locator(".chip", { hasText: "منتظر انتشار" }).first().waitFor();
// publishing waits for the company's contract, signed in person
await fm.goto(seriesUrl);
await fm.getByRole("button", { name: "انتشار برای پذیره‌نویسی" }).click();
await fm.getByText(/پیش از انتشار، قرارداد شرکت/).first().waitFor();
await import("./crowd-contract.mjs");
await fm.goto(seriesUrl);
await fm.getByRole("button", { name: "انتشار برای پذیره‌نویسی" }).click();
await fm.locator(".chip", { hasText: "پذیره‌نویسی باز" }).first().waitFor();
await shot(fm, "45-admin-published");
writeFileSync(`${DIR}/series.json`, JSON.stringify({ seriesUrl }));
console.log("T5B OK");
await b.close();
