import { ADMIN, WEB, browser, page, login, shot, DIR } from "./lib.mjs";
import { readFileSync } from "node:fs";
const { M } = JSON.parse(readFileSync(`${DIR}/run.json`, "utf8"));
const b = await browser();

// company opens a ticket
const ap = await page(b, { width: 390, height: 844 });
await login(ap, WEB, M);
await ap.goto(`${WEB}/tickets`);
await ap.getByRole("button", { name: "تیکت جدید" }).click();
await ap.getByLabel("عنوان").fill("زمان اعلام نتیجه‌ی درخواست");
await ap.getByLabel("پیام").fill("درخواست ما چه زمانی به مرحله‌ی بعد می‌رود؟");
await ap.getByRole("button", { name: "ارسال", exact: true }).click();
await ap.locator("ul.list a").first().waitFor();

// analyst answers it from the queue
const an = await page(b, { width: 1440, height: 900 });
await login(an, ADMIN, "09350000001");
await an.goto(`${ADMIN}/tickets`);
await an.getByRole("link", { name: "زمان اعلام نتیجه‌ی درخواست" }).click();
await an.getByLabel("پاسخ").fill("درخواست شما در مرحله‌ی بررسی دقیق است؛ نتیجه پیامک می‌شود.");
await an.getByRole("button", { name: "ارسال پاسخ" }).click();
await an.locator(".chip", { hasText: "در انتظار شما" }).or(an.locator(".chip", { hasText: "در انتظار شرکت" })).first().waitFor().catch(() => {});
await shot(an, "70-staff-ticket");

// the company sees the answer
await ap.reload(); await ap.locator("ul.list a").first().click();
await ap.getByText("در مرحله‌ی بررسی دقیق است").waitFor();
await shot(ap, "71-company-ticket");

// analyst: a message to the company and an internal note on a document; an inquiry; an existing guarantee
await an.goto(`${ADMIN}/cases`); await an.getByRole("tab", { name: /پایان‌یافته/ }).click(); await an.locator("tbody tr a").first().click();
await an.getByRole("tab", { name: "مدارک" }).click(); await an.locator(".review .item").first().click();
await an.getByLabel("پیام به شرکت").fill("لطفاً در تمدید حد، نسخه‌ی جدید این فرم را بارگذاری کنید.");
await an.getByRole("button", { name: "ثبت", exact: true }).click();
await an.waitForFunction(() => !document.querySelector('textarea[aria-label="پیام به شرکت"]')?.value);
await an.getByText("لطفاً در تمدید حد").first().waitFor();
await an.getByRole("button", { name: "یادداشت داخلی" }).click();
await an.getByText("مدیر صندوق", { exact: true }).last().click();
await an.getByLabel("یادداشت داخلی").fill("امضای این فرم با نمونه‌ی امضای بانک تطبیق داده شد.");
await an.getByRole("button", { name: "ثبت", exact: true }).click();
await an.waitForFunction(() => !document.querySelector('textarea[aria-label="یادداشت داخلی"]')?.value);
await an.getByText("امضای این فرم با نمونه").first().waitFor();
await shot(an, "72-staff-comments");
await an.getByRole("tab", { name: "استعلام‌ها" }).click();
await an.getByRole("button", { name: "ثبت استعلام" }).first().click();
await an.getByLabel("مرجع استعلام").fill("اعتبارسنجی ایران");
await an.getByLabel("تاریخ استعلام").fill("1405/09/01");
await an.getByRole("button", { name: "ثبت", exact: true }).click();
await an.locator(".chip", { hasText: "مثبت" }).first().waitFor();
await shot(an, "73-staff-inquiries");
await an.getByRole("tab", { name: "خلاصه" }).click();
await an.getByLabel("شرح").fill("ضمانت‌نامه‌ی حسن انجام کار ۱۴۰۴");
await an.getByLabel("مبلغ (تومان)").fill("100000000");
await an.getByRole("button", { name: "ثبت تعهد" }).click();
await an.locator(".chip", { hasText: "فعال" }).first().waitFor();
await an.getByLabel("دلیل آزادسازی").first().fill("ضمانت‌نامه ابطال شد");
await an.getByRole("button", { name: "آزادسازی" }).first().click();
await an.locator(".chip", { hasText: "آزاد شده" }).first().waitFor();
await shot(an, "74-staff-usages");

// the company sees the fund's message (not the internal note) next to the document
await ap.goto(`${WEB}/case/documents`);
await ap.getByText("لطفاً در تمدید حد").first().waitFor();
const leaked = await ap.getByText("امضای این فرم با نمونه").count();
if (leaked) throw new Error("internal note visible to the company");
// held deposits page renders for compliance
const co = await page(b, { width: 1440, height: 900 });
await login(co, ADMIN, "09350000003");
await co.goto(`${ADMIN}/deposits`); await co.getByRole("tab", { name: "در انتظار بررسی" }).waitFor();
console.log("T7 OK");
await b.close();
