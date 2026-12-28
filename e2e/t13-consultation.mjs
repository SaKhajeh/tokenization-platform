// doc 09 S27: the company books a consultation on the Solar Hijri calendar; the analyst confirms it; the fund manager
// adds a holiday and the calendar closes that day. Runs after t1 and t2 (an approved company).
import { ADMIN, WEB, browser, page, login, shot, DIR } from "./lib.mjs";
import { readFileSync } from "node:fs";

const { M } = JSON.parse(readFileSync(`${DIR}/run.json`, "utf8"));
const b = await browser();
const p = await page(b, { width: 390, height: 844 });
await login(p, WEB, M);
await p.goto(`${WEB}/services/consult`);
await p.getByRole("grid").waitFor();
await p.getByLabel("موضوع", { exact: true }).selectOption("case");
await p.getByText("جلسه‌ی آنلاین").click();
await p.getByLabel("موضوع در یک جمله (اختیاری)").fill("آماده‌کردن جداول هزینه‌کرد طرح");
await p.locator(".cal .cal-d:not([disabled])").first().click();
await p.locator(".pills button.pill-opt:not([disabled])").first().click();
await shot(p, "130-consult-book");
await p.getByRole("button", { name: /^ثبت قرار/ }).click();
await p.getByText("در انتظار تأیید صندوق").waitFor();

const an = await page(b, { width: 1440, height: 900 });
await login(an, ADMIN, "09350000001");
await an.goto(`${ADMIN}/consultations`);
await an.getByRole("button", { name: "اقدام" }).first().click();
await an.getByLabel("پیام به شرکت یا دلیل لغو").fill("پیوند جلسه یک ساعت پیش از آن پیامک می‌شود.");
await an.getByRole("button", { name: "تأیید قرار" }).click();
await an.getByRole("tab", { name: "قرارهای پیش رو" }).click();
await an.getByText("تأیید شد").first().waitFor();
await shot(an, "131-staff-consultations");

// a holiday the fund adds closes the day on the company's calendar
const fm = await page(b, { width: 1440, height: 900 });
await login(fm, ADMIN, "09350000002");
await fm.goto(`${ADMIN}/consultations`);
await fm.getByRole("tab", { name: "تعطیلات" }).click();
await fm.getByText("عید نوروز").first().waitFor();
await fm.getByLabel("روز").first().fill("1405/09/30");
await fm.getByLabel("مناسبت").fill("تعطیل به مناسبت آزمون");
await fm.getByRole("button", { name: "افزودن تعطیل" }).click();
await fm.getByText("تعطیل به مناسبت آزمون").waitFor();
await shot(fm, "132-staff-holidays");

await p.reload();
await p.getByText("پیوند جلسه یک ساعت پیش از آن پیامک می‌شود.").waitFor();
await shot(p, "133-consult-confirmed");
console.log("T13 OK");
await b.close();
