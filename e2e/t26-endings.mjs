// doc 10 C27–C28: a request that ends before the payment — the company declines with OTP; the expert proposes the end and
// the credit manager approves it — and what the fund manager decides after a cancelled offering: a new one, then the end.
// Runs after t20, before t21 (one request per service at a time; uses the company's limit).
import { ADMIN, WEB, browser, page, login, shot, stepUp, DIR } from "./lib.mjs";
import { readFileSync } from "node:fs";
import { AN, FM, CM, api, committee, letter, review, sendWorksheet, staffPage } from "./contract-steps.mjs";

const { M } = JSON.parse(readFileSync(`${DIR}/run.json`, "utf8"));
const b = await browser();
const T = (toman) => String(toman * 10);
const p = await page(b, { width: 390, height: 844 });
await login(p, WEB, M);
const an = await staffPage(b, AN), fm = await staffPage(b, FM), cm = await staffPage(b, CM), tok = await staffPage(b, "09350000005");

// the company declines
const one = await letter(p, M, "internal", "خرید مواد اولیه", "20000000", "260-one");
await p.getByRole("button", { name: "بعدی" }).waitFor(); // the worksheet above has loaded; nothing moves any more
await p.getByRole("button", { name: /انصراف از این درخواست/ }).click();
await p.getByLabel("دلیل").fill("منابع مالی دیگری پیدا شد");
await shot(p, "260-decline");
// half under the bar at the bottom, a click could land on the bar
await p.getByRole("button", { name: "انصراف می‌دهم" }).evaluate((e) => e.scrollIntoView({ block: "center" }));
await stepUp(p, M, () => p.getByRole("button", { name: "انصراف می‌دهم" }).click());
await p.getByText("این درخواست پایان یافت: منابع مالی دیگری پیدا شد").waitFor();
await shot(p, "260-declined");

// the fund ends one whose contract is being prepared
const two = await letter(p, M, "internal", "خرید دستگاه برش", "20000000", "261-two");
if (two === one) throw new Error("the same request came back");
await sendWorksheet(p, M, two, { project: "خرید دستگاه برش", product: "دستگاه برش", site: "تهران", goal: "افزایش ظرفیت", opPlan: "خرید در ۶ ماه", costs: { P1: { total: T(25000000), own: T(5000000) } } }, "261-two");
const url = `${ADMIN}/service-requests/${two}`;
await review(an, url);
await committee(fm, url, "20000000", "261-two");
await an.goto(url);
await an.getByRole("button", { name: /پیشنهاد پایان این درخواست/ }).click();
await an.getByLabel("دلیل (شرکت می‌بیند)").fill("شرکت برای تکمیل قرارداد مراجعه نکرد");
await an.getByRole("button", { name: "ارسال برای تأیید" }).last().click();
await an.getByText("منتظر تصمیم فرد دیگری است.").waitFor();
await shot(an, "261-end-proposed");
await cm.goto(url);
await cm.getByRole("button", { name: "تأیید پایان درخواست" }).waitFor();
await shot(cm, "261-end-approve");
await cm.getByRole("button", { name: "تأیید پایان درخواست" }).click();
await cm.locator(".chip", { hasText: "لغو" }).first().waitFor();
await p.goto(`${WEB}/services/requests/${two}`);
await p.getByText("این درخواست پایان یافت: شرکت برای تکمیل قرارداد مراجعه نکرد").waitFor();
await shot(p, "261-company-sees");

// a second crowdfunding application, prepared by the API up to the terms
const first = (await api(p, "GET", "/applications"))[0];
const { initiative_id } = await api(p, "GET", `/applications/${first.id}`);
const app = await api(p, "POST", "/applications", { initiative_id, investment_type: "equipment", requested_amount: T(100000000), min_amount: null, proposed_rate: "0.24", proposed_duration_days: 365, proposed_rule: "all_or_nothing",
  use_of_funds: "خرید قالب‌های تازه برای خط دوم.", repayment_source: "فروش قراردادهای جاری.", proposed_guarantees: [], document_ids: [] });
await api(p, "POST", `/applications/${app.id}/request-approval`, {});
await p.goto(`${WEB}/applications/${app.id}`);
await stepUp(p, M, () => p.getByRole("button", { name: "تأیید و ارسال به صندوق" }).click());
await p.locator(".chip", { hasText: "ارسال شده" }).first().waitFor();
await api(an, "POST", `/admin/applications/${app.id}/start-screening`, {});
await api(an, "POST", `/admin/applications/${app.id}/screening`, { checklist: [{ item: "کامل", ok: true }], outcome: "pass" });
await api(an, "POST", `/admin/applications/${app.id}/limit-check`, { ra: 0.9, re: 0.8, reason: "ادامه‌ی همان خط تولید" });
await api(fm, "POST", `/admin/applications/${app.id}/committee`, { decision: "approved", meeting_on: new Date(Date.now() + 3.5 * 3600_000).toISOString().slice(0, 10), note: "تصویب" });
const appUrl = `${ADMIN}/applications/${app.id}`;
const cancelled = async (n) => {
  await tok.goto(appUrl);
  await tok.getByLabel("سود سالانه‌ی سرمایه‌گذار (٪)").fill("24");
  await tok.getByRole("button", { name: "ثبت پیش‌نویس شرایط" }).click();
  await tok.waitForURL(/\/series\/[0-9a-f-]{36}$/);
  await tok.getByRole("button", { name: "ارسال برای انتشار" }).click();
  await tok.locator(".chip", { hasText: "منتظر انتشار" }).first().waitFor();
  await api(fm, "POST", `/admin/series/${tok.url().split("/").pop()}/cancel`, { reason: "تغییر شرایط بازار" });
  await fm.goto(appUrl);
  await fm.getByRole("heading", { name: "فرصت لغو شد؛ تصمیم شما" }).waitFor();
  await fm.getByLabel("دلیل", { exact: true }).fill(n === 1 ? "شرایط را بازار نپذیرفت؛ با سود بیشتر دوباره عرضه شود" : "شرکت از ادامه منصرف شد");
};
await cancelled(1);
await shot(fm, "262-after-offering");
await p.goto(`${WEB}/applications/${app.id}`);
await p.getByText(/فرصت شما بدون تأمین مالی بسته شد/).waitFor();
await shot(p, "262-company-waits");
await fm.getByRole("button", { name: "فرصت تازه" }).click();
await fm.locator(".chip", { hasText: "تأیید شده" }).first().waitFor();
await cancelled(2);
await shot(fm, "263-two-offerings");
await fm.getByRole("button", { name: "پایان درخواست" }).click();
await fm.locator(".chip", { hasText: "پایان یافت" }).first().waitFor();
await p.goto(`${WEB}/applications/${app.id}`);
await p.getByText(/بدون تأمین مالی پایان یافت/).waitFor();
await shot(p, "263-company-closed");
await b.close();
console.log("T26 OK: declined by the company, ended by the fund with a second person, a cancelled offering repeated and closed");
