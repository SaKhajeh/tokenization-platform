// doc 09, company side: the v2 home, the facilities hub, a guarantee letter signed with OTP (no Ghazal inquiry),
// the Ghazal inquiry for facilities, and an investment request. Runs after t1 and t2 (an approved company).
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

// the guarantee: no inquiry; the letter is signed with OTP and waits for the credit limit
await p.goto(`${WEB}/services/guarantee`);
await p.getByRole("button", { name: "شروع نامه‌ی درخواست" }).click();
await p.waitForURL(/\/services\/requests\/[0-9a-f-]{36}$/);
await p.getByLabel("موضوع طرح یا درخواست").fill("ضمانت‌نامه‌ی حسن انجام تعهدات قرارداد پالایشگاه");
await p.getByLabel("مبلغ درخواستی (تومان)").fill("1000000000");
await p.locator(".check", { hasText: "چک" }).first().locator("input").check();
await p.locator(".letter-preview").waitFor();
await shot(p, "93-letter");
await stepUp(p, M, () => p.getByRole("button", { name: "امضا و ارسال" }).click());
await p.getByText("در انتظار حد اعتباری").first().waitFor();
await shot(p, "94-letter-signed");

// the signed letter opened the credit case; home now points there
await p.goto(`${WEB}/`);
await p.getByText("پرونده‌ی اعتباری را تکمیل و ارسال کنید").waitFor();
await shot(p, "95-home-next-step");

// investment request
await p.goto(`${WEB}/services/invest`);
await p.getByLabel("نام طرح").fill("حسگر رطوبت خاک");
await p.getByLabel("شرح طرح").fill("توسعه‌ی تولید حسگر رطوبت خاک برای کشاورزی دقیق؛ نمونه آماده و فروش آزمایشی انجام شده است.");
await p.getByLabel("مرحله‌ی طرح").selectOption("pilot");
await p.getByLabel("سرمایه‌ی مورد نیاز (تومان)").fill("30000000000");
await p.getByRole("button", { name: "ارسال" }).click();
await p.getByText("در دست بررسی").first().waitFor();
await shot(p, "96-invest-sent");

// the tokenised wizard waits for the fund (crowdfunding)
await p.goto(`${WEB}/applications/new`);
await p.getByText("پس از انتخاب طرح شما توسط صندوق باز می‌شود").waitFor();
await p.goto(`${WEB}/wallet`);
await p.getByRole("tab", { name: "سرمایه‌گذاری‌ها" }).click().catch(() => p.getByText("سرمایه‌گذاری‌ها").click());
await p.getByText("هنوز در طرحی سرمایه‌گذاری نکرده‌اید").waitFor();
await shot(p, "97-assets");
console.log("T9 OK");
await b.close();
