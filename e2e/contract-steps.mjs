// Steps after the committee, shared by t12, t18 and t19 (doc 10 C7–C10): every one through the screens.
import { ADMIN, WEB, login, page, shot, stepUp } from "./lib.mjs";

export const AN = "09350000001", FM = "09350000002", SA = "09350000003", CM = "09350000004", FMG = "09350000006", FO = "09350000007";
export const jalali = (d) => new Intl.DateTimeFormat("en-US-u-ca-persian", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "UTC" }).formatToParts(d)
  .reduce((o, x) => ({ ...o, [x.type]: x.value }), {});
export const jtext = (days) => { const x = jalali(new Date(Date.now() + 3.5 * 3600_000 + days * 86400_000)); return `${x.year}/${x.month}/${x.day}`; };
export const pdf = (name) => ({ name, mimeType: "application/pdf", buffer: Buffer.from(`%PDF-1.4 ${name}`) });

/** A call to the API as the person logged in on the page; for preparation only, never for the step under test. */
export async function api(p, method, path, body, idem = true) {
  const r = await p.evaluate(async ([method, path, body, idem]) => {
    const app = localStorage.getItem("tp-web") ? "tp-web" : "tp-admin";
    const tok = JSON.parse(localStorage.getItem(app) ?? "{}"), org = localStorage.getItem("tp-web:org");
    const res = await fetch(`/api/v1${path}`, { method, headers: { "content-type": "application/json", authorization: `Bearer ${tok.access ?? tok.accessToken ?? ""}`, ...(org ? { "x-org-id": org } : {}), ...(idem ? { "idempotency-key": crypto.randomUUID() } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const t = await res.text(); return { status: res.status, body: t ? JSON.parse(t) : null };
  }, [method, path, body, idem]);
  if (r.status >= 400) throw new Error(`${method} ${path}: ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
}
/** Money into the company's wallet from its verified account, picked up by the deposit poll. */
export async function fundWallet(p, an, rials) {
  const acct = (await api(p, "GET", "/bank-accounts")).find((a) => a.status === "verified");
  if (!acct) throw new Error("the company has no verified account");
  const ins = await api(p, "GET", "/deposit-instructions");
  await api(p, "POST", "/dev/cobank/deposit", { pay_id: ins.payment_id, amount: rials, source_iban: acct.iban });
  await api(an, "POST", "/admin/deposits/poll");
}
export const staffPage = async (b, mobile) => { const p = await page(b, { width: 1440, height: 900 }); await login(p, ADMIN, mobile); return p; };

/** The expert fills the blanks, saves a Word version of every contract, checks the print view and sends for approval. */
export async function buildContracts(an, url, name) {
  await an.goto(url);
  await an.getByRole("heading", { name: "تنظیم قرارداد" }).waitFor();
  await an.waitForTimeout(800);
  await shot(an, `${name}-1-builder`);
  const cards = an.locator("section.card, .card").filter({ has: an.getByRole("button", { name: /ذخیره و ساخت نسخه/ }) });
  const n = await cards.count();
  for (let i = 0; i < n; i++) {
    const card = cards.nth(i);
    const copy = card.getByRole("button", { name: /فیلد مشترک از قرارداد دیگر/ });
    if (i > 0 && (await copy.count())) await copy.click();
    for (let guard = 0; guard < 200; guard++) {
      const empty = card.locator('input[aria-invalid="true"]').first();
      if (!(await empty.count())) break;
      const label = await empty.evaluate((e) => e.labels?.[0]?.textContent ?? "");
      await empty.fill(/^تاریخ|ضامن [3۳]/.test(label) ? "—" : /نام پدر/.test(label) ? "رضا" : /شناسنامه|روزنامه/.test(label) ? "۱۲۳۴" : /نام ضامن [2۲]/.test(label) ? "مریم نمونه" : /نام/.test(label) ? "علی نمونه" : /کد ملی|شناسه/.test(label) ? "0012345679" : /تعداد صفحات/.test(label) ? "۸" : /نشانی/.test(label) ? "تهران، خیابان نمونه، پلاک ۲" : "—");
    }
    await card.getByRole("button", { name: /ذخیره و ساخت نسخه/ }).click();
    await card.getByText(/فایل Word \(نسخه/).waitFor({ timeout: 20000 });
  }
  await shot(an, `${name}-2-filled`);
  const href = await an.getByRole("link", { name: "متن و چاپ" }).first().getAttribute("href");
  await an.goto(`${ADMIN}${href}`);
  await an.locator(".contract-text p").first().waitFor();
  if (await an.locator(".cf-missing").count()) console.log("NOTE: blanks in the draft:", (await an.locator(".cf-missing").allInnerTexts()).join(" | "));
  await shot(an, `${name}-3-print`);
  await an.goto(url);
  const send = an.getByRole("button", { name: "ارسال برای تأیید" });
  await send.waitFor();
  await an.waitForTimeout(500);
  await send.click();
  await an.locator(".chip", { hasText: "تأیید قرارداد" }).first().waitFor();
}
export async function approveContracts(cm, url, name) {
  await cm.goto(url);
  await cm.getByRole("heading", { name: "تأیید قرارداد" }).waitFor();
  await shot(cm, `${name}-4-approval`);
  await cm.getByRole("button", { name: "تأیید و ارسال به شرکت" }).click();
  await cm.getByText("منتظر تأیید شرکت با رمز پیامکی").waitFor();
}
export async function companySigns(p, mobile, id, name) {
  await p.goto(`${WEB}/services/requests/${id}`);
  await p.getByRole("button", { name: /خواندم؛ تأیید با رمز پیامکی/ }).waitFor();
  await shot(p, `${name}-5-company-sign`);
  await stepUp(p, mobile, () => p.getByRole("button", { name: /خواندم؛ تأیید با رمز پیامکی/ }).click());
  await p.locator(".chip", { hasText: "تعیین زمان امضای حضوری" }).first().waitFor();
}
/** The fund's next `n` working days, as days from today. */
export async function workingDays(an, n) {
  const iso = (d) => new Date(Date.now() + 3.5 * 3600_000 + d * 86400_000);
  const list = await api(an, "GET", `/admin/holidays?from=${iso(0).toISOString().slice(0, 10)}&to=${iso(60).toISOString().slice(0, 10)}`);
  const off = new Set((Array.isArray(list) ? list : list.items ?? []).map((h) => String(h.date).slice(0, 10)));
  const days = [];
  for (let d = 1; days.length < n; d++) if (![4, 5].includes(iso(d).getUTCDay()) && !off.has(iso(d).toISOString().slice(0, 10))) days.push(d);
  return days;
}
/** Two times on the fund's next working days; the company picks the first. */
export async function meetInPerson(an, p, url, id, name) {
  await an.goto(url);
  await an.getByRole("heading", { name: "پیشنهاد زمان امضای حضوری" }).waitFor();
  const days = await workingDays(an, 2);
  await an.getByLabel("تاریخ ۱").fill(jtext(days[0]));
  await an.getByLabel("تاریخ ۲").fill(jtext(days[1]));
  await shot(an, `${name}-6-slots`);
  await an.getByRole("button", { name: "ارسال زمان‌ها به شرکت" }).click();
  await an.getByText(/منتظر انتخاب زمان/).waitFor();
  await p.goto(`${WEB}/services/requests/${id}`);
  await p.locator(".slot-opt").first().click();
  await shot(p, `${name}-7-company-slot`);
  await p.getByRole("button", { name: "ثبت این زمان" }).click();
  await p.getByText("قرار امضای حضوری").waitFor();
  await an.goto(url);
  await an.getByRole("heading", { name: "امضای حضوری و تحویل وثایق" }).waitFor();
  await shot(an, `${name}-8-in-person`);
  await an.getByRole("button", { name: "قرارداد امضا و وثایق تحویل شد" }).click();
  await an.getByRole("heading", { name: "امضای حضوری و تحویل وثایق" }).waitFor({ state: "detached" });
}
export async function activate(fm, url, name) {
  await fm.goto(url);
  await fm.getByRole("heading", { name: "فعال‌سازی قرارداد دفعات" }).waitFor();
  await shot(fm, `${name}-9-activation`);
  await stepUp(fm, FM, () => fm.getByRole("button", { name: "فعال‌سازی با رمز یکبارمصرف" }).click());
  await fm.getByRole("button", { name: "فعال‌سازی با رمز یکبارمصرف" }).waitFor({ state: "detached" });
}
/** Finance officer prepares, finance manager approves in the queue, the officer sends, the bank pays, the job confirms. */
export async function payout(fin, fmg, sa, p, url, id, name) {
  await fin.goto(url);
  await fin.getByRole("button", { name: "ثبت دستور پرداخت" }).waitFor();
  await fin.waitForTimeout(500);
  await shot(fin, `${name}-10-payout`);
  await fin.getByRole("button", { name: "ثبت دستور پرداخت" }).click();
  await fin.locator(".chip", { hasText: "در انتظار تأیید مالی" }).first().waitFor();
  await fmg.goto(`${ADMIN}/payouts`);
  await fmg.getByRole("button", { name: "تأیید", exact: true }).first().waitFor();
  await shot(fmg, `${name}-11-payout-queue`);
  await stepUp(fmg, FMG, () => fmg.getByRole("button", { name: "تأیید", exact: true }).first().click());
  await fin.goto(url);
  await fin.getByRole("button", { name: "ارسال به بانک" }).waitFor();
  await stepUp(fin, FO, () => fin.getByRole("button", { name: "ارسال به بانک" }).click());
  await fin.locator(".chip", { hasText: "در راه بانک" }).first().waitFor();
  await api(fin, "POST", "/dev/cobank/settle", {});
  await api(sa, "POST", "/admin/jobs/service-payouts/run", {});
  await p.goto(`${WEB}/services/requests/${id}`);
  await p.locator(".chip", { hasText: "واریز شد" }).first().waitFor();
  await shot(p, `${name}-12-company-paid`);
}
/** The company's letter for a service, signed with OTP; returns the request's id. */
export async function letter(p, mobile, service, subject, amount, name) {
  await p.goto(`${WEB}/services/${service}`);
  await p.getByRole("button", { name: "شروع نامه‌ی درخواست" }).waitFor();
  await shot(p, `${name}-0a-service`);
  await p.getByRole("button", { name: "شروع نامه‌ی درخواست" }).click();
  await p.waitForURL(/\/services\/requests\/[0-9a-f-]{36}$/);
  await p.getByLabel("موضوع طرح یا درخواست").fill(subject);
  await p.getByLabel("مبلغ درخواستی (تومان)").fill(amount);
  await p.locator(".check", { hasText: "چک" }).first().locator("input").check();
  await shot(p, `${name}-0b-letter`);
  await stepUp(p, mobile, () => p.getByRole("button", { name: "امضا و ارسال" }).click());
  await p.getByRole("button", { name: "امضا و ارسال" }).waitFor({ state: "detached" });
  return p.url().split("/").pop();
}
/** Values by the API, the documents and the submission through the screens. */
export async function sendWorksheet(p, mobile, id, worksheet, name) {
  await api(p, "PUT", `/service-requests/${id}/worksheet`, { worksheet }, false);
  await p.goto(`${WEB}/services/requests/${id}`);
  const next = p.getByRole("button", { name: "بعدی" });
  await next.waitFor();
  for (let i = 0; i < 12; i++) {
    await p.waitForTimeout(400);
    const n = await p.locator("main input[type=file]").count();
    for (let k = 0; k < n; k++) {
      const before = await p.locator("main .chip", { hasText: "بارگذاری شد" }).count();
      await p.locator("main input[type=file]").nth(k).setInputFiles(pdf(`doc-${k}.pdf`));
      await p.waitForFunction((b) => [...document.querySelectorAll("main .chip")].filter((x) => x.textContent.includes("بارگذاری شد")).length > b, before, { timeout: 15000 });
    }
    if (i === 1) await shot(p, `${name}-0c-worksheet`);
    if (!(await next.count()) || !(await next.isEnabled())) break;
    await next.click();
  }
  await p.getByText("کاربرگ کامل است.").waitFor();
  await stepUp(p, mobile, () => p.getByRole("button", { name: "ارسال کاربرگ" }).click());
  await p.getByRole("button", { name: "ارسال کاربرگ" }).waitFor({ state: "detached" });
}
/** Screening, limit check, visit (and pre-defense when it applies), up to the committee. */
export async function review(an, url) {
  await an.goto(url);
  await an.getByRole("heading", { name: "غربالگری" }).waitFor();
  await an.getByRole("button", { name: "ثبت نتیجه" }).click();
  await an.getByLabel("Ra طرح").fill("0.8");
  await an.getByLabel("Re طرح").fill("0.8");
  await an.getByLabel("دلیل ضریب‌ها").fill("طرح با فعالیت جاری شرکت سازگار است");
  await an.getByRole("button", { name: "سنجش با حد" }).click();
  await an.getByRole("heading", { name: "بازدید طرح" }).waitFor();
  const f = an.getByLabel("نتیجه‌ی بازدید");
  if (await f.count()) await f.fill("محل طرح بازدید شد و مطابق اظهارات بود.");
  await an.getByRole("button", { name: /ثبت بازدید/ }).click();
  await an.locator(".chip", { hasText: /کمیته|پیش‌دفاع/ }).first().waitFor();
  const pre = an.getByRole("button", { name: /پیش‌دفاع/ });
  if (await an.locator(".chip", { hasText: "پیش‌دفاع" }).count() && await pre.count()) await pre.first().click();
  await an.locator(".chip", { hasText: "کمیته" }).first().waitFor();
}
/** The committee: the approved amount, whatever number is still empty, one collateral, then `extra` (a multiple-use contract). */
export async function committee(fm, url, amount, name, extra) {
  await fm.goto(url);
  await fm.getByRole("heading", { name: "مصوبه‌ی کمیته" }).waitFor();
  await fm.waitForTimeout(800);
  await fm.getByLabel("مبلغ مصوب (تومان)").fill(amount);
  if (extra) await extra(fm);
  const rows = fm.locator(".fieldset-grid .field");
  for (let i = 0; i < await rows.count(); i++) {
    const inp = rows.nth(i).locator("input");
    if (await inp.count() !== 1 || (await inp.inputValue()) || !(await inp.isEnabled())) continue;
    const l = await rows.nth(i).innerText();
    await inp.fill(/تومان/.test(l) ? amount : /نرخ|درصد/.test(l) ? "0.1" : "2");
  }
  const chq = fm.locator(".coll-row", { hasText: "چک" }).first();
  if (await chq.count()) { await chq.locator("input[type=checkbox]").check(); await chq.getByLabel("مبلغ (تومان)").fill(amount); }
  await shot(fm, `${name}-0d-committee`);
  await fm.getByRole("button", { name: "ثبت مصوبه" }).click();
  await fm.getByRole("heading", { name: "مصوبه‌ی کمیته" }).waitFor({ state: "detached" });
}
