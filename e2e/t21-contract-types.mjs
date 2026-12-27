// doc 10 C22: the contract library — a type copied from another for the credit line, its text changed on the page and in a
// Word file, its rules, returned once, approved with OTP by the fund manager, made the default, and offered to the committee;
// then a new version of the internal jo'ale used by a new request. Runs after t20 (uses the company's limit).
import { ADMIN, WEB, browser, page, login, shot, stepUp, DIR } from "./lib.mjs";
import { readFileSync } from "node:fs";
import { AN, FM, CM, api, letter, review, sendWorksheet, staffPage } from "./contract-steps.mjs";

const { M } = JSON.parse(readFileSync(`${DIR}/run.json`, "utf8"));
const b = await browser();
const T = (toman) => String(toman * 10);
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const word = (id) => ({ name: `${id}.docx`, mimeType: DOCX, buffer: readFileSync(new URL(`../apps/api/assets/contracts/${id}.docx`, import.meta.url)) });
const an = await staffPage(b, AN), fm = await staffPage(b, FM), cm = await staffPage(b, CM);

await cm.goto(`${ADMIN}/contract-types`);
await cm.getByRole("button", { name: "نوع تازه" }).click();
await cm.getByLabel("رونوشت از").selectOption({ label: "جعاله‌ی داخلی" });
await cm.getByLabel("برای کدام خدمت؟").selectOption("cj");
await cm.getByLabel("عنوان نوع تازه").fill("خط اعتباری با قسط نامساوی");
await shot(cm, "220-library-1-new");
await cm.getByRole("button", { name: "ساخت پیش‌نویس" }).click();
await cm.waitForURL(/\/contract-types\/[0-9a-f-]{36}$/);
const url = cm.url();
const text = "تبصره: بازپرداخت این تسهیلات طبق «شماره دستورالعمل» صندوق نوآوری و شکوفایی انجام می‌شود.";

// the text on the page
await cm.getByRole("button", { name: "ویرایش متن در همین صفحه" }).click();
await cm.getByLabel("جست‌وجو در متن").fill("تأخیر در اجرای برنامه عملیاتی");
await cm.getByRole("button", { name: "افزودن بند پس از این" }).first().click();
await cm.getByLabel("بند تازه").fill(text);
await shot(cm, "220-library-2-edit");
await cm.getByRole("button", { name: "ذخیره‌ی بند" }).click();
await cm.locator(".changes .now", { hasText: "شماره دستورالعمل" }).waitFor();
await cm.getByText(/سامانه این جاهای خالی را نمی‌شناسد/).waitFor();
// the rules
await cm.getByLabel("حال‌کردن کل بدهی پس از چند ماه تأخیر").fill("2");
await cm.getByLabel("چرا تغییر می‌کند؟").fill("تغییر قاعده‌ی صندوق نوآوری و شکوفایی");
await cm.getByRole("button", { name: "ذخیره‌ی عنوان و قواعد" }).click();
await cm.getByText(/بیش از ۲ ماه تأخیر/).waitFor();
// a Word file without a table of instalments cannot carry uneven ones; the right one is taken
const file = cm.locator('input[type=file][accept=".docx"]');
await file.setInputFiles(word("cj"));
await cm.getByText(/متن باید جدول اقساط داشته باشد/).waitFor();
await shot(cm, "220-library-3-problem");
if (await cm.getByRole("button", { name: "ارسال برای تأیید مدیر صندوق" }).isEnabled()) throw new Error("an unusable type can be sent");
await file.setInputFiles(word("ij"));
await cm.getByText(/متن باید جدول اقساط داشته باشد/).waitFor({ state: "detached" });
await cm.getByLabel("جست‌وجو در متن").fill("تأخیر در اجرای برنامه عملیاتی");
await cm.getByRole("button", { name: "افزودن بند پس از این" }).first().click();
await cm.getByLabel("بند تازه").fill(text);
await cm.getByRole("button", { name: "ذخیره‌ی بند" }).click();
await cm.locator(".changes .now", { hasText: "شماره دستورالعمل" }).waitFor();
await cm.getByRole("button", { name: "ارسال برای تأیید مدیر صندوق" }).click();
await cm.locator(".chip", { hasText: "منتظر تأیید" }).first().waitFor();

// the fund manager reads what changed, returns it once, then approves
await fm.goto(`${ADMIN}/`);
await fm.getByText("تأیید نوع قرارداد: خط اعتباری با قسط نامساوی").first().waitFor();
await fm.goto(url);
await fm.locator(".changes .now").first().waitFor();
await shot(fm, "220-library-4-approve");
await fm.getByLabel(/برای برگشت/).fill("شماره‌ی دستورالعمل را در متن توضیح دهید");
await stepUp(fm, FM, () => fm.getByRole("button", { name: "برگشت برای اصلاح" }).click());
await fm.locator(".chip", { hasText: "در دست تهیه" }).first().waitFor();
await cm.goto(url);
await cm.getByText("شماره‌ی دستورالعمل را در متن توضیح دهید").waitFor();
await cm.getByRole("button", { name: "ارسال برای تأیید مدیر صندوق" }).click();
await cm.locator(".chip", { hasText: "منتظر تأیید" }).first().waitFor();
await fm.goto(url);
await stepUp(fm, FM, () => fm.getByRole("button", { name: "تأیید با رمز یکبارمصرف" }).click());
await fm.locator(".chip", { hasText: "در حال استفاده" }).waitFor();
await fm.goto(`${ADMIN}/contract-types`);
const slot = fm.getByLabel("خط اعتباری صندوق نوآوری", { exact: true });
await slot.waitFor();
await stepUp(fm, FM, () => slot.selectOption({ label: "خط اعتباری با قسط نامساوی" }));
await fm.getByText(/پیش‌فرض: خط اعتباری صندوق نوآوری/).waitFor();
await shot(fm, "220-library-5-list");

// another internal type: the committee sees it beside the default
await cm.goto(`${ADMIN}/contract-types`);
await cm.getByRole("button", { name: "نوع تازه" }).click();
await cm.getByLabel("رونوشت از").selectOption({ label: "جعاله‌ی داخلی" });
await cm.getByLabel("عنوان نوع تازه").fill("جعاله‌ی فصلی");
await cm.getByRole("button", { name: "ساخت پیش‌نویس" }).click();
await cm.waitForURL(/\/contract-types\/[0-9a-f-]{36}$/);
await cm.getByRole("button", { name: "ارسال برای تأیید مدیر صندوق" }).click();
await cm.locator(".chip", { hasText: "منتظر تأیید" }).first().waitFor();
await fm.goto(cm.url());
await stepUp(fm, FM, () => fm.getByRole("button", { name: "تأیید با رمز یکبارمصرف" }).click());
await fm.locator(".chip", { hasText: "در حال استفاده" }).waitFor();
const p = await page(b, { width: 390, height: 844 });
await login(p, WEB, M);
const id = await letter(p, M, "internal", "نوسازی خط تولید", "40000000", "221-use");
await sendWorksheet(p, M, id, { project: "نوسازی خط تولید", product: "دستگاه بسته‌بندی", site: "تهران، شهرک صنعتی", goal: "نوسازی", opPlan: "خرید در ۶ ماه", costs: { P1: { total: T(50000000), own: T(10000000) } } }, "221-use");
const rq = `${ADMIN}/service-requests/${id}`;
await review(an, rq);
await fm.goto(rq);
await fm.getByLabel("نوع قرارداد").selectOption({ label: "جعاله‌ی فصلی" });
await fm.getByLabel("شیوه‌ی بازپرداخت").waitFor(); // its rules came with it
await shot(fm, "221-committee-choice");
const opt = await api(fm, "GET", `/admin/service-requests/${id}/contract-options`);
if (opt.default_template !== "ij" || !opt.templates.some((t) => t.title === "جعاله‌ی فصلی")) throw new Error("the committee was not offered the type");
await b.close();
console.log("T21 OK: a contract type copied, edited here and in Word, returned, approved, made the default and offered to the committee");
