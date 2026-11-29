/**
 * Part 8: the admin and operations screens — members and devices, held deposits (a simulated bank transfer through the
 * development-only route), rate policy and scoring method editors, and the operations page. Run after parts 1–7.
 * With SHOTS_DIR set, it also saves phone and desktop screenshots of the screens from parts 7 and 8.
 */
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import { WEB, ADMIN, DIR, otp, otpCount } from "./lib.mjs";
const { M } = JSON.parse(readFileSync(`${DIR}/run.json`, "utf8"));
const SHOTS = process.env.SHOTS_DIR;
const b = await chromium.launch();
const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: "fa-IR" };
const desk = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1.5, locale: "fa-IR" };
const snap = async (p, n, full = false) => { if (!SHOTS) return; await p.waitForTimeout(700); await p.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: full }); };
async function open(ctx, base, mobile) {
  const p = await (await b.newContext(ctx)).newPage();
  p.on("pageerror", (e) => { throw e; });
  const st = JSON.parse(readFileSync(`${DIR}/state-${mobile}-${base.slice(-4)}.json`, "utf8"));
  await p.goto(`${base}/login`); await p.evaluate((items) => { for (const [k, v] of items) localStorage.setItem(k, v); }, st);
  return p;
}
const call = (p, key, method, path, body) => p.evaluate(async ([key, method, path, body]) => {
  const tok = JSON.parse(localStorage.getItem(key)).access; const org = localStorage.getItem(`${key}:org`);
  const r = await fetch(`/api/v1${path}`, { method, headers: { "content-type": "application/json", authorization: `Bearer ${tok}`, ...(org ? { "x-org-id": org } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return r.json();
}, [key, method, path, body]);
async function stepUp(p, mobile, click) {
  const n = otpCount(mobile); await click();
  await p.locator(".sheet .otp input").first().waitFor({ timeout: 10000 });
  await p.locator(".sheet .otp input").first().fill(await otp(mobile, n));
  await p.locator(".sheet").waitFor({ state: "detached", timeout: 15000 });
}

// ---------------- company (phone): tickets, the fund's message on a document, members and devices
const ap = await open(phone, WEB, M);
await ap.goto(`${WEB}/tickets`); await ap.locator("ul.list a").first().waitFor(); await snap(ap, "p1-tickets");
await ap.locator("ul.list a").first().click(); await ap.getByText("در مرحله‌ی بررسی دقیق است").waitFor(); await snap(ap, "p2-ticket-thread");
await ap.goto(`${WEB}/case/documents`); await ap.getByText("لطفاً در تمدید حد").scrollIntoViewIfNeeded(); await ap.evaluate(() => window.scrollBy(0, -260)); await snap(ap, "p3-document-message");
await ap.goto(`${WEB}/more`); await ap.getByText("دستگاه‌های وارد شده").scrollIntoViewIfNeeded(); await ap.evaluate(() => window.scrollBy(0, -80)); await snap(ap, "p4-members-devices");

// held deposit: a transfer from an account that is not the company's verified one
const ins = await call(ap, "tp-web", "GET", "/deposit-instructions");
await ap.evaluate(async (body) => (await fetch("/api/v1/dev/cobank/deposit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json(),
  { pay_id: ins.payment_id, amount: "50000000", source_iban: "IR850170000000000000000999", source_name: "علی رضایی" });

// ---------------- staff (desktop)
const an = await open(desk, ADMIN, "09350000001");   // analyst + finance
await call(an, "tp-admin", "POST", "/admin/deposits/poll");
await an.goto(`${ADMIN}/tickets`); await an.getByRole("tab", { name: "در انتظار شرکت" }).click(); await an.locator("tbody tr").first().waitFor(); await snap(an, "d1-ticket-queue");
await an.locator("tbody tr a").first().click(); await an.getByText("مشخصات").waitFor(); await snap(an, "d2-ticket-thread");
await an.goto(`${ADMIN}/cases`); await an.getByRole("tab", { name: /پایان‌یافته/ }).click(); await an.locator("tbody tr a").first().click();
const caseUrl = an.url();
await an.getByRole("tab", { name: "مدارک" }).click(); await an.locator(".review .item").first().click(); await an.getByText("گفتگو درباره‌ی این مدرک").waitFor(); await snap(an, "d3-document-conversation");
await an.getByRole("tab", { name: "استعلام‌ها" }).click(); await an.locator("tbody tr").first().waitFor(); await snap(an, "d4-inquiries");
await an.getByRole("tab", { name: "خلاصه" }).click(); await an.getByText("تعهدات موجود شرکت نزد صندوق").scrollIntoViewIfNeeded(); await an.evaluate(() => window.scrollBy(0, -60)); await snap(an, "d5-existing-guarantees");
await an.goto(`${ADMIN}/ops`); await an.getByText("دفتر کل تراز است").waitFor(); await snap(an, "d9-ops-trial-balance");

const co = await open(desk, ADMIN, "09350000003");   // compliance + super admin
await co.goto(`${ADMIN}/deposits`); await co.getByText("علی رضایی").waitFor(); await snap(co, "d6-held-deposits");
await co.getByLabel("دلیل تصمیم").fill("واریز از حساب شخصی مدیرعامل؛ با تأیید شرکت به حساب شرکت منظور شد.");
await co.getByRole("button", { name: /واریز به حساب/ }).click(); await co.getByText("علی رضایی").waitFor({ state: "detached" });
await co.goto(`${ADMIN}/ops`); await co.getByRole("tab", { name: "سابقه‌ی ممیزی" }).click(); await co.getByRole("button", { name: "بررسی سلامت زنجیره" }).click();
await co.getByText("سالم است").waitFor(); await snap(co, "d10-ops-audit");
await co.getByRole("tab", { name: "تراکنش‌های زنجیره" }).click(); await co.locator("tbody tr").first().waitFor(); await snap(co, "d11-ops-chain");
await co.getByRole("tab", { name: "کارهای زمان‌بندی‌شده" }).click(); await co.getByRole("button", { name: "اجرا" }).first().click(); await co.locator(".ltr", { hasText: "sent" }).first().waitFor();

const fm = await open(desk, ADMIN, "09350000002");   // fund manager
await fm.goto(`${ADMIN}/config`); await fm.getByRole("tab", { name: "سیاست نرخ" }).click();
await fm.getByLabel(/نرخ متقاضی/).fill("5.6"); await fm.getByLabel(/نرخ سرمایه‌گذار/).fill("4");
await fm.getByText("فاصله‌ی نرخ (درآمد صندوق)").waitFor(); await snap(fm, "d7-rate-policy");
await stepUp(fm, "09350000002", () => fm.getByRole("button", { name: "ثبت با رمز یکبارمصرف" }).click());
await fm.getByText("نرخ متقاضی").first().waitFor();
await fm.getByRole("tab", { name: "روش محاسبه‌ی حد" }).click(); await fm.getByText("ویرایش روش محاسبه").first().waitFor(); await snap(fm, "d8-scoring-method", true);
await fm.getByLabel("دلیل تغییر (برای سابقه)").fill("آزمون انتشار نسخه‌ی جدید بدون تغییر عددی");
await stepUp(fm, "09350000002", () => fm.getByRole("button", { name: /انتشار نسخه‌ی/ }).click());
await fm.getByText(/روش محاسبه — نسخه‌ی ۳/).waitFor({ timeout: 10000 });
console.log("T8 OK");
await b.close();
