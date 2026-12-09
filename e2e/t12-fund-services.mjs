// doc 09 phase 4, fund side: the Ghazal inquiry (record what Ghazal shows, open routes with a ceiling), the guarantee
// worksheet t9 sent through screening, limit check, visit, committee, the company's commitments and the contract, and
// the rates the fund manager sets with OTP (the company sees them). Runs after t9.
import { ADMIN, WEB, browser, page, login, shot, stepUp, DIR } from "./lib.mjs";
import { readFileSync } from "node:fs";

const { M } = JSON.parse(readFileSync(`${DIR}/run.json`, "utf8"));
const AN = "09350000001", FM = "09350000002", CM = "09350000004";
const b = await browser();
const an = await page(b, { width: 1440, height: 900 });
await login(an, ADMIN, AN);

// the inquiry: Ghazal by hand, then the routes
await an.goto(`${ADMIN}/inquiries`);
await an.locator("tbody tr a").first().waitFor();
await shot(an, "119-staff-inquiries");
await an.locator("tbody tr a").first().click();
await an.getByLabel("محصولات ثبت‌شده").fill("حسگر دمای صنعتی");
await an.getByLabel("فروش ثبت‌شده در غزال").fill("۱۴۰۴: ۵ میلیارد تومان");
await an.getByRole("button", { name: "ثبت نتیجه‌ی بررسی غزال" }).click();
await an.getByText("تعیین خدمات قابل دریافت").waitFor();
const growth = an.getByLabel("باز شود — سرمایه در گردش — رشد تولید");
if (!(await growth.isChecked())) await growth.check();
await shot(an, "120-staff-inquiry");
await an.getByRole("button", { name: "ثبت و اطلاع به شرکت" }).click();
await an.getByText("نتیجه‌ی اعلام‌شده").waitFor();

// the guarantee request: screening, limit check, visit
await an.goto(`${ADMIN}/service-requests`);
await an.locator("tbody tr a").first().waitFor();
await shot(an, "119b-staff-requests");
await an.locator("tbody tr a").first().click();
await an.getByRole("heading", { name: "غربالگری" }).waitFor();
await shot(an, "121-staff-screening");
await an.getByRole("button", { name: "ثبت نتیجه" }).click();
await an.getByLabel("Ra طرح").fill("0.8");
await an.getByLabel("Re طرح").fill("0.8");
await an.getByLabel("دلیل ضریب‌ها").fill("قرارداد با کارفرمای معتبر و سابقه‌ی اجرای مشابه");
await an.getByRole("button", { name: "سنجش با حد" }).click();
await an.getByRole("heading", { name: "بازدید طرح" }).waitFor();
const findings = an.getByLabel("نتیجه‌ی بازدید");
if (await findings.count()) await findings.fill("کارگاه فعال است و قرارداد در حال اجراست.");
await shot(an, "122-staff-visit");
await an.getByRole("button", { name: /ثبت بازدید/ }).click();
await an.getByText("کمیته", { exact: true }).first().waitFor();
const url = an.url();

// the committee (fund manager)
const fm = await page(b, { width: 1440, height: 900 });
await login(fm, ADMIN, FM);
await fm.goto(url);
await fm.getByRole("heading", { name: "مصوبه‌ی کمیته" }).waitFor();
await fm.getByLabel("مبلغ مصوب (تومان)").fill("500000000");
await fm.getByLabel("چک", { exact: true }).check();
await fm.getByLabel("تعهدات و مدارک قرارداد (هر مورد در یک سطر)").fill("اصل قرارداد با کارفرما\nچک به مبلغ ۱۲۰٪ ضمانت‌نامه");
await shot(fm, "123-staff-committee");
await fm.getByRole("button", { name: "ثبت مصوبه" }).click();
await fm.getByText("امضای تعهدات (شرکت)").first().waitFor();

// the company signs the commitments with OTP
const p = await page(b, { width: 390, height: 844 });
await login(p, WEB, M);
await p.goto(`${WEB}/services/inquiry`);
await p.getByText("سرمایه در گردش — رشد تولید").first().waitFor();
await shot(p, "129-company-inquiry-result");
await p.goto(`${WEB}/services`);
await p.waitForTimeout(1200);
await shot(p, "129b-company-services-open");
await p.goto(`${WEB}/requests`);
await p.locator(".v2-item", { hasText: "ضمانت‌نامه" }).first().click();
await p.getByText("مصوبه‌ی کمیته").waitFor();
await shot(p, "124-company-commitments");
await stepUp(p, M, () => p.getByRole("button", { name: "امضای تعهدات" }).click());
await p.getByText(/تعهدات در .* امضا شد/).waitFor();

// the contract, followed in person (credit manager)
const cm = await page(b, { width: 1440, height: 900 });
await login(cm, ADMIN, CM);
await cm.goto(url);
await cm.getByRole("button", { name: "قرارداد انجام شد" }).click();
await cm.getByText("انجام شد", { exact: true }).first().waitFor();
await shot(cm, "125-staff-completed");

// rates: the fund manager sets the guarantee fee with OTP; the company sees it
await fm.goto(`${ADMIN}/service-rules`);
await fm.getByText("قواعد خدمات", { exact: true }).first().waitFor();
await shot(fm, "126-staff-rules");
await fm.getByRole("tab", { name: "نرخ‌ها و کارمزدها" }).click();
await fm.getByLabel("کارمزد سالانه — ضمانت‌نامه").fill("2.5");
await stepUp(fm, FM, () => fm.getByRole("button", { name: "ثبت با رمز یکبارمصرف" }).click());
await fm.getByText("نسخه‌ی ۲").first().waitFor();
await shot(fm, "127-staff-rates");
await p.goto(`${WEB}/services/guarantee`);
await p.getByText("کارمزد ۲٫۵٪ سالانه").first().waitFor();
await shot(p, "128-company-rate");
console.log("T12 OK");
await b.close();
