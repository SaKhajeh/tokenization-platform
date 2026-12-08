// doc 09 S28: the analyst registers a Vice Presidency letter for the investor company (specified collateral, an
// improver required); the company sends the short case with OTP; the analyst approves it; the company names the improver;
// the analyst accepts; the company starts the request, which opens at the worksheet. Runs after RUN=investor t1 and t2.
import { ADMIN, WEB, browser, page, login, shot, stepUp, legalId, DIR } from "./lib.mjs";
import { readFileSync } from "node:fs";

const { M, R } = JSON.parse(readFileSync(`${DIR}/run-investor.json`, "utf8"));
const NID = legalId(`103${R}678`.slice(0, 10));
const pdf = (name) => ({ name, mimeType: "application/pdf", buffer: Buffer.from(`%PDF-1.4 ${name}`) });
const b = await browser();

const an = await page(b, { width: 1440, height: 900 });
await login(an, ADMIN, "09350000001");
await an.goto(`${ADMIN}/vp-letters`);
await an.getByRole("tab", { name: "ثبت نامه‌ی تازه" }).click();
await an.getByLabel("شناسه‌ی ملی شرکت").fill(NID);
await an.getByLabel("شماره‌ی نامه").fill("1234/ص/1405");
await an.getByLabel("تاریخ نامه").fill("1405/09/02");
await an.getByLabel("خدمت").selectOption("growth");
await an.getByLabel("مبلغ (تومان)").fill("15000000000");
await an.getByLabel("نوع تأمین طبق نامه").selectOption("specified");
await an.getByText("بهبوددهنده‌ی اعتباری لازم است (مهلت یک ماه)").click();
await an.getByLabel("شرط بهبوددهنده طبق نامه").fill("ضمانت بانکی معادل ۳۰٪ مبلغ");
await an.locator("input[type=file]").setInputFiles(pdf("vp-letter.pdf"));
await an.getByText("vp-letter.pdf").waitFor();
await shot(an, "140-staff-vp-register");
await an.getByRole("button", { name: "ثبت و اطلاع به شرکت" }).click();
await an.waitForURL(/\/vp-letters\/[0-9a-f-]{36}$/);
const letterUrl = an.url();

// the company: the short case, sent with OTP
const p = await page(b, { width: 390, height: 844 });
await login(p, WEB, M);
await p.goto(`${WEB}/services/vp`);
await p.getByText("نامه‌ی 1234/ص/1405").waitFor();
const inputs = p.locator("ul.list input[type=file]");
const n = await inputs.count();
for (let i = 0; i < n; i++) {
  await p.locator("ul.list input[type=file]").nth(i).setInputFiles(pdf(`short-${i}.pdf`));
  await p.locator(".chip", { hasText: "بارگذاری شد" }).nth(i).waitFor();
}
await shot(p, "141-company-vp-short");
await stepUp(p, M, () => p.getByRole("button", { name: "ارسال پرونده‌ی کوتاه" }).click());
await p.getByText("پرونده‌ی کوتاه ارسال شده و در دست بررسی است.").waitFor();

// the analyst approves the short case
await an.goto(letterUrl);
await an.getByRole("button", { name: "تأیید پرونده‌ی کوتاه" }).click();
await an.getByText(/تأیید .*۱۴۰۵/).first().waitFor();

// the company names the improver; the analyst accepts it
await p.reload();
await p.getByLabel("نام بهبوددهنده").fill("بانک نمونه");
await p.getByLabel("شناسه یا کد ملی بهبوددهنده").fill("10100000001");
await p.getByLabel("نوع بهبوددهنده").selectOption("bank");
await p.locator("input[type=file]").first().setInputFiles(pdf("improver.pdf"));
await p.locator(".chip", { hasText: "بارگذاری شد" }).first().waitFor();
await p.getByRole("button", { name: "ثبت بهبوددهنده" }).click();
await p.getByText("در بررسی صندوق").waitFor();
await an.reload();
await an.getByRole("button", { name: "پذیرش بهبوددهنده" }).click();
await an.getByText("پذیرفته شد").first().waitFor();
await shot(an, "142-staff-vp-letter");

// the company starts the request: straight to the worksheet
await p.goto(`${WEB}/`);
await p.getByText("درخواست معرفی‌شده را آغاز کنید").waitFor();
await p.goto(`${WEB}/services/vp`);
await p.getByRole("button", { name: "شروع درخواست معرفی‌شده" }).click();
await p.waitForURL(/\/services\/requests\/[0-9a-f-]{36}$/);
await p.getByRole("button", { name: "بعدی" }).first().waitFor();
await shot(p, "143-company-vp-worksheet");
console.log("T14 OK");
await b.close();
