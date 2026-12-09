// doc 09, company side: the v2 home, the facilities hub, a guarantee letter signed with OTP (no Ghazal inquiry),
// the Ghazal inquiry for facilities, and an investment request (t5 already had one selected for crowdfunding). Runs after t1 and t2 (an approved company).
import { WEB, browser, page, login, shot, stepUp, DIR } from "./lib.mjs";
import { readFileSync } from "node:fs";
const { M } = JSON.parse(readFileSync(`${DIR}/run.json`, "utf8"));
const b = await browser();
const p = await page(b, { width: 390, height: 844 });
await login(p, WEB, M);
await p.goto(`${WEB}/`);
await p.getByText("چه نیازی دارید؟").waitFor();
await shot(p, "90-home-v2");

// facilities: the journey starts with the Ghazal inquiry
await p.locator(".v2-tile", { hasText: "تسهیلات" }).click();
await p.getByText("مسیر تسهیلات").waitFor();
await shot(p, "91-services-hub");
await p.getByRole("link", { name: "درخواست بررسی غزال" }).click();
await p.getByLabel("چه می‌خواهید انجام دهید و چه منابعی لازم دارید؟").fill("برای اجرای قرارداد جاری با پالایشگاه و افزایش تولید حسگر به سرمایه در گردش نیاز داریم.");
await p.locator(".check", { hasText: "سرمایه در گردش — تأمین مالی قرارداد" }).locator("input").check();
await p.locator(".check", { hasText: "پروفایل شرکت در سامانه‌ی غزال" }).locator("input").check();
await p.locator(".check", { hasText: "اجازه می‌دهم صندوق" }).locator("input").check();
await p.getByRole("button", { name: "ارسال" }).click();
await p.getByText("در دست بررسی").first().waitFor();
await shot(p, "92-inquiry-sent");

// the guarantee letter t3 signed (no inquiry) waited for the limit and continued to the worksheet when t4 issued it:
// the fund's guarantee form, a document, sent with OTP (doc 09 S21)
await p.goto(`${WEB}/requests`);
await p.locator(".v2-item", { hasText: "ضمانت‌نامه" }).first().click();
await p.waitForURL(/\/services\/requests\/[0-9a-f-]{36}$/);
await p.getByText("نامه‌ی درخواست:").first().waitFor();
await p.getByLabel("نام رابط شرکت").fill("مریم رابط");
await p.getByLabel("شماره‌ی همراه رابط").fill("09121112233");
await p.getByLabel("شماره‌ی تلفن شرکت").fill("02188776655");
await p.getByLabel("نام و نام خانوادگی").fill("علی نماینده");
await p.getByLabel("کد ملی").fill("0012345678");
await shot(p, "93b-worksheet-company");
await p.getByRole("button", { name: "بعدی" }).click();
await p.getByLabel("نوع ضمانت‌نامه").selectOption("performance");
await p.getByLabel("مبلغ ضمانت‌نامه (تومان)").fill("500000000");
await p.getByLabel("مدت ضمانت‌نامه (ماه)").fill("12");
await p.getByLabel("موضوع قرارداد").fill("حسن انجام تعهدات قرارداد فولاد");
await p.getByLabel("شماره‌ی قرارداد").fill("ST-1405-12");
await p.getByLabel("مبلغ قرارداد (تومان)").fill("5000000000");
await p.getByLabel("درصد مجاز تغییرات مبلغ قرارداد").fill("25");
await p.getByLabel("نام ذی‌نفع").fill("شرکت فولاد");
await p.getByLabel("شناسه‌ی ملی کارفرما").fill("10101234567");
await p.getByLabel("نوع شخصیت حقوقی کارفرما").selectOption("private");
await p.getByLabel("شماره‌ی تماس رابط کارفرما").fill("03133334444");
await p.getByLabel("نحوه‌ی پرداخت").selectOption("fee");
await p.getByRole("button", { name: "بعدی" }).click();
await p.locator("input[type=file]").first().setInputFiles({ name: "contract.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 contract") });
await p.locator(".chip", { hasText: "بارگذاری شد" }).first().waitFor();
await p.getByRole("button", { name: "بعدی" }).click();
await p.getByText("کاربرگ کامل است.").waitFor();
await shot(p, "94-worksheet-review");
await stepUp(p, M, () => p.getByRole("button", { name: "ارسال کاربرگ" }).click());
await p.getByText("بررسی صندوق").waitFor();
await shot(p, "94b-worksheet-sent");
await p.goto(`${WEB}/`);
await p.getByText("چه نیازی دارید؟").waitFor();
await shot(p, "95-home-later");

// investment request
await p.goto(`${WEB}/services/invest`);
await p.getByLabel("نام طرح").fill("حسگر رطوبت خاک");
await p.getByLabel("شرح طرح").fill("توسعه‌ی تولید حسگر رطوبت خاک برای کشاورزی دقیق؛ نمونه آماده و فروش آزمایشی انجام شده است.");
await p.getByLabel("مرحله‌ی طرح").selectOption("pilot");
await p.getByLabel("سرمایه‌ی مورد نیاز (تومان)").fill("30000000000");
await p.getByRole("button", { name: "ارسال" }).click();
await p.getByText("در دست بررسی").first().waitFor();
await shot(p, "96-invest-sent");

await p.goto(`${WEB}/wallet`);
await p.getByRole("tab", { name: "سرمایه‌گذاری‌ها" }).click().catch(() => p.getByText("سرمایه‌گذاری‌ها").click());
await p.getByText("هنوز در طرحی سرمایه‌گذاری نکرده‌اید").waitFor();
await shot(p, "97-assets");
await p.goto(`${WEB}/notifications`);
await p.waitForTimeout(1200);
await shot(p, "98-notifications");
console.log("T9 OK");
await b.close();
