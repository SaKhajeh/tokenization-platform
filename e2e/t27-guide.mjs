// doc 11: the guide. Every role's tour runs step by step and must point at something real on the page (desktop, and on a
// phone for the company app); then a lesson with its questions, and both practices from start to end. Runs after t2.
import { ADMIN, WEB, browser, page, login, nationalCode, shot, stepUp, DIR } from "./lib.mjs";
import { readFileSync } from "node:fs";
import { AN, FM, CM, FMG, FO, SA, api, jtext, workingDays } from "./contract-steps.mjs";

const { M } = JSON.parse(readFileSync(`${DIR}/run.json`, "utf8"));
const b = await browser();
const desk = { width: 1440, height: 900 }, phone = { width: 390, height: 844 };
const fail = (m) => { throw new Error(m); };

/** Goes through an open tour; every step with a target must have found it, and its card must be on the screen. */
async function walk(p, name, keep = []) {
  for (let i = 0; ; i++) {
    const t = p.locator(".tour");
    await p.locator(`.tour[data-step="${i}"]:not([data-ready="wait"])`).waitFor({ timeout: 15000 }).catch(async (e) => { await shot(p, "zz-fail"); throw new Error(`${name}: step ${i} never opened: ${e.message}`); });
    const state = await t.getAttribute("data-ready"), title = await p.locator("#tour-title").innerText();
    await p.waitForTimeout(350);
    if (state === "missing") { await shot(p, "zz-fail"); fail(`${name}: step ${i + 1} «${title}» points at nothing`); }
    const c = await p.locator(".tour-card").boundingBox(), v = p.viewportSize();
    if (c.x < 0 || c.y < 0 || c.x + c.width > v.width + 1 || c.y + c.height > v.height + 1) { await shot(p, "zz-fail"); fail(`${name}: step ${i + 1} «${title}»: the card leaves the screen ${JSON.stringify(c)}`); }
    if (keep.includes(i)) await p.screenshot({ path: `${DIR}/shots/270-${name}-${i + 1}.png` });
    const last = (await p.locator(".tour-card .btn-primary").innerText()).trim() === "پایان";
    await p.locator(".tour-card .btn-primary").click();
    if (last) { await t.waitFor({ state: "detached" }); return i + 1; }
  }
}
const start = async (p) => { await p.locator(".guide-offer").waitFor(); await p.locator(".guide-offer .btn-primary").click(); };

// ---------------------------------------------------------------- the company app: four roles, on a phone
const own = await page(b, phone, { guide: true });
await login(own, WEB, M);
await own.goto(`${WEB}/`);
await own.locator(".guide-offer").waitFor();
await shot(own, "270-company-offer");
await own.locator(".guide-offer .btn-outline").click(); // later: no second offer, and the account page still has it
await own.reload(); await own.locator(".v2-hero").waitFor(); await own.waitForTimeout(800);
if (await own.locator(".guide-offer").count()) fail("the tour is offered again after «بعداً»");
await own.goto(`${WEB}/more`);
await own.getByRole("button", { name: "راهنما: تور نقش شما" }).click();
console.log("company org_admin", await walk(own, "company-org_admin", [0, 1, 3, 7]));
for (const [i, role] of ["preparer", "approver", "viewer"].entries()) {
  const mobile = `0913${String(Date.now()).slice(-6)}${i}`;
  await own.goto(`${WEB}/more`);
  await own.getByLabel("شماره‌ی همراه یا ایمیل").fill(mobile);
  await own.getByLabel("نقش", { exact: true }).last().selectOption(role);
  await stepUp(own, M, () => own.getByRole("button", { name: "ارسال دعوت" }).click());
  const token = (await own.locator(".chip", { hasText: "دعوت ارسال شد" }).innerText()).split(":").pop().trim();
  if (i < 2) await own.waitForTimeout(500);
  const p = await page(b, i === 1 ? { width: 1280, height: 900 } : phone, { guide: true });
  await login(p, WEB, mobile);
  await p.waitForURL("**/onboarding");
  await p.getByLabel("کد ملی").fill(nationalCode(`0${String(Date.now()).slice(-7)}${i}`));
  await p.getByRole("button", { name: "تطبیق کد ملی" }).click();
  await p.getByLabel("کد دعوت").fill(token);
  if (i === 0) await shot(p, "270-join");
  await p.getByRole("button", { name: "پیوستن به شرکت" }).click();
  await p.waitForURL(`${WEB}/`);
  await p.goto(`${WEB}/`);
  await start(p);
  console.log("company", role, await walk(p, `company-${role}`, [1]));
}

// ---------------------------------------------------------------- the staff app: every role
const sa = await page(b, desk); await login(sa, ADMIN, SA);
const extra = { auditor: "09350000008", analyst: "09350000009", technical_expert: "09350000010", super_admin: "09350000011", tokenisation_officer: "09350000012" };
for (const [role, mobile] of Object.entries(extra)) await api(sa, "POST", "/admin/access/staff", { full_name: `نمونه ${role}`, mobile, roles: [role] });
await api(sa, "POST", "/admin/access/roles", { title: "کارشناس بازدید", based_on: "auditor" });
const custom = (await api(sa, "GET", "/admin/access")).roles.filter((r) => r.custom).pop().key;
await api(sa, "POST", "/admin/access/staff", { full_name: "نمونه‌ی نقش سفارشی", mobile: "09350000013", roles: [custom] });
for (const [name, mobile] of [...Object.entries(extra), ["custom", "09350000013"], ["analyst-finance", AN], ["fund-technical", FM], ["compliance-super", SA], ["credit_manager", CM], ["finance_manager", FMG], ["finance_officer", FO]]) {
  const small = name === "technical_expert", p = await page(b, small ? phone : desk, { guide: true });
  await login(p, ADMIN, mobile);
  await p.goto(`${ADMIN}/`);
  if (name === "super_admin") { await p.locator(".guide-offer").waitFor(); await shot(p, "271-staff-offer"); }
  await start(p);
  console.log("staff", name, await walk(p, `staff-${name}`, name === "super_admin" ? [1, 5, 11] : [2]));
  await p.reload(); await p.locator("[data-tour=tasks]").waitFor(); await p.waitForTimeout(600);
  if (await p.locator(".guide-offer").count()) fail(`${name}: the tour is offered again after it was finished`);
  await p.context().close();
}

// ---------------------------------------------------------------- lessons
const p = await page(b, desk, { guide: true });
await login(p, ADMIN, extra.super_admin);
await p.goto(`${ADMIN}/guide`);
await p.getByRole("heading", { name: "درس‌ها" }).waitFor();
await shot(p, "272-guide");
const links = await p.locator(".guide-lesson").evaluateAll((x) => x.map((e) => e.getAttribute("href")));
for (const [n, href] of links.entries()) {
  await p.goto(`${ADMIN}${href}`);
  const show = p.locator(".guide-read .btn-secondary");
  await p.locator(".guide-q").first().waitFor();
  for (let i = 0; i < await show.count(); i++) { await show.nth(i).click(); await walk(p, `show-${n}`, []); await p.goto(`${ADMIN}${href}`); await p.locator(".guide-q").first().waitFor(); }
  const qs = p.locator(".guide-q");
  for (let q = 0; q < await qs.count(); q++) for (let o = 0; o < 4; o++) { await qs.nth(q).locator("input").nth(o).check(); if (await qs.nth(q).locator(".guide-good").count()) break; }
  await p.getByText("این درس را یاد گرفته‌اید.").waitFor();
  if (n === 0) await shot(p, "272-lesson");
}
await p.goto(`${ADMIN}/guide`);
await p.locator(".guide-lesson .chip-success").nth(links.length - 1).waitFor();

// ---------------------------------------------------------------- practice: users and access
const before = JSON.stringify((await api(p, "GET", "/admin/access")).staff);
const practice = (name) => p.locator(".card", { hasText: name }).getByRole("button", { name: "شروع تمرین" });
await practice("مدیریت کاربران و دسترسی‌ها").click();
await p.getByText("حالت تمرین").waitFor();
const ok = (n) => p.locator(".coach li.ok").nth(n - 1).waitFor();
await p.getByRole("button", { name: "کجاست؟ نشانم بده" }).click();
await p.locator(".coach-ring").waitFor();
await p.screenshot({ path: `${DIR}/shots/273-practice-access.png` });
await p.getByLabel("نام کارمند تازه").fill("سارا رضایی");
await p.getByLabel("همراه کارمند تازه").fill("09121111111");
await p.getByRole("button", { name: "افزودن کارمند" }).click(); await ok(1);
const rowOf = (n) => p.locator("main .table tbody tr", { hasText: n });
await rowOf("لیلا احمدی").getByText("کارشناس فنی").click(); await ok(2);
await rowOf("شیرین وحیدی").getByPlaceholder("دلیل تعلیق").fill("نمونه‌ی تمرین");
await rowOf("شیرین وحیدی").getByRole("button", { name: "تعلیق" }).click();
await p.locator('[data-tab="check"]').click();
await p.getByText("تأیید دستور پرداخت", { exact: false }).first().waitFor();
await p.screenshot({ path: `${DIR}/shots/273-practice-check.png` });
await p.locator('[data-tab="users"]').click();
await rowOf("شیرین وحیدی").getByRole("button", { name: "فعال‌سازی" }).click(); await ok(3);
await p.locator('[data-tab="perm"]').click();
await p.getByLabel("نام نقش تازه").fill("کارشناس بازرسی");
await p.getByLabel("مجوزها از").selectOption("auditor");
await p.getByRole("button", { name: "ساخت نقش" }).click(); await ok(4);
await p.locator("table.perm tbody tr:nth-child(2) td:last-child input").click(); await ok(5);
await p.locator('[data-tab="subs"]').click();
await p.getByLabel("فرد غایب").selectOption({ label: "شیرین وحیدی" });
await p.getByLabel("جانشین", { exact: true }).selectOption({ label: "نرگس کاظمی" });
await p.locator('input[type=file]').setInputFiles({ name: "hokm.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4") });
await p.getByRole("button", { name: "ثبت جانشینی" }).click(); await ok(6);
await p.locator('[data-tab="chains"]').click();
await p.getByLabel("مهلت (ساعت) — تأیید قرارداد").fill("24");
await p.locator("main").getByRole("button", { name: "ثبت", exact: true }).click(); await ok(7);
await p.locator('[data-tab="sod"]').click();
await p.locator("main .check", { hasText: "تغییر قواعد و نرخ خدمات با تأیید کارمند دوم" }).click(); await ok(8);
await p.getByRole("button", { name: "پایان تمرین" }).click();
await p.getByText("را تمام کردید. آفرین!").waitFor();
if (JSON.stringify((await api(p, "GET", "/admin/access")).staff) !== before) fail("the practice changed the real staff");

// ---------------------------------------------------------------- practice: one request from review to payment
const days = await workingDays(p, 2);
const calls = []; // nothing but the recording itself may be asked for
await practice("یک درخواست کامل").click();
await p.getByText("حالت تمرین").waitFor();
p.on("request", (r) => { if (r.url().includes("/api/")) calls.push(r.url()); });
const coach = p.locator(".coach");
const enter = async (n) => {
  await coach.getByText(`${n} از ۸`).waitFor();
  await p.locator("[data-tour=tasks] tbody a").first().click();
  await p.locator(".coach-ring").waitFor();
};
const next = async () => { await coach.getByRole("button", { name: /^ادامه به جای/ }).click(); };
await p.screenshot({ path: `${DIR}/shots/274-practice-1.png` });
await enter("۱");
await p.getByRole("button", { name: "ثبت نتیجه" }).click();
await p.getByLabel("Ra طرح").fill("0.8"); await p.getByLabel("Re طرح").fill("0.8"); await p.getByLabel("دلیل ضریب‌ها").fill("فعالیت جاری شرکت");
await p.getByRole("button", { name: "سنجش با حد" }).click();
await p.getByRole("button", { name: /ثبت بازدید/ }).click(); await next();
await enter("۲");
// the coach on a phone
await p.setViewportSize(phone); await p.waitForTimeout(900); await p.screenshot({ path: `${DIR}/shots/274-practice-phone.png` });
await coach.getByRole("button", { name: "کوچک کن" }).click(); await p.waitForTimeout(300); await p.screenshot({ path: `${DIR}/shots/274-practice-phone-small.png` });
await coach.getByRole("button", { name: "نمایش کارت تمرین" }).click(); await p.setViewportSize(desk);
await p.getByLabel("مبلغ مصوب (تومان)").fill("500000000");
const chq = p.locator(".coll-row", { hasText: "چک" }).first();
await chq.locator("input[type=checkbox]").check(); await chq.getByLabel("مبلغ (تومان)").fill("600000000");
await p.screenshot({ path: `${DIR}/shots/274-practice-2.png` });
await p.getByRole("button", { name: "ثبت مصوبه" }).click(); await next();
await enter("۳");
await p.screenshot({ path: `${DIR}/shots/274-practice-3.png` });
await p.getByRole("button", { name: /خالی‌های این بخش/ }).first().click();
await p.getByRole("button", { name: /ذخیره و ساخت نسخه/ }).click();
await coach.getByText(/نسخه‌ی Word ساخته شد/).waitFor();
await p.getByRole("link", { name: "متن و چاپ" }).first().click();
await p.locator(".contract-text p").first().waitFor();
await p.goBack();
await p.getByRole("button", { name: "ارسال برای تأیید" }).click(); await next();
await enter("۴");
await p.getByRole("button", { name: "تأیید و ارسال برای امضا" }).click(); await next();
await enter("۵");
await p.getByLabel("تاریخ ۱").fill(jtext(days[0])); await p.getByLabel("تاریخ ۲").fill(jtext(days[1]));
await p.getByRole("button", { name: "ارسال زمان‌ها به شرکت" }).click();
await p.getByRole("button", { name: "قرارداد امضا و وثایق تحویل شد" }).click(); await next();
await enter("۶");
await p.getByRole("button", { name: "ثبت دستور پرداخت" }).click(); await next();
await coach.getByText("۷ از ۸").waitFor();
await coach.getByRole("button", { name: "باز کردن درخواست" }).click();
await p.getByRole("button", { name: "تأیید", exact: true }).first().click();
await p.locator(".sheet .otp input").first().fill("123456"); await next();
await enter("۸");
await p.getByRole("button", { name: "ارسال به بانک" }).click();
await p.locator(".sheet .otp input").first().fill("123456");
await coach.getByText(/شش نقش/).waitFor();
await shot(p, "274-practice-end");
if (calls.length) fail(`the practice asked the server: ${calls[0]}`);
await coach.getByRole("button", { name: "پایان تمرین" }).click();
await p.getByText("را تمام کردید. آفرین!").waitFor();
await p.getByRole("heading", { name: "پیشرفت همکاران" }).waitFor();
await shot(p, "275-guide-done");
await b.close();
console.log("T27 OK: every role's tour points at real places, all lessons answered, both practices finished without touching the server");
