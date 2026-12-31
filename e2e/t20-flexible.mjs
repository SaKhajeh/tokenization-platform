// doc 10 C18–C20: the committee's own instalments (profit first, principal at the end), an instalment paid by bank
// transfer that finance ticks and the finance manager confirms, and a new facility whose payout settles the old debt.
// Runs after t18 and t19 (the company has an active multiple-use contract, so the later facilities are drawn from it).
import { ADMIN, WEB, browser, page, login, shot, stepUp, DIR } from "./lib.mjs";
import { readFileSync } from "node:fs";
import { AN, FM, SA, CM, FMG, FO, api, approveContracts, buildContracts, committee, companySigns, letter, meetInPerson, payout, pdf, review, sendWorksheet, staffPage } from "./contract-steps.mjs";

const { M } = JSON.parse(readFileSync(`${DIR}/run.json`, "utf8"));
const b = await browser();
const T = (toman) => String(toman * 10);
const p = await page(b, { width: 390, height: 844 });
await login(p, WEB, M);
const an = await staffPage(b, AN), fm = await staffPage(b, FM), cm = await staffPage(b, CM), fmg = await staffPage(b, FMG), sa = await staffPage(b, SA), fin = await staffPage(b, FO);

const facility = async (name, subject, extra, before = async () => {}) => {
  const id = await letter(p, M, "internal", subject, "60000000", name);
  await sendWorksheet(p, M, id, { project: subject, product: "دستگاه بسته‌بندی", site: "تهران، شهرک صنعتی", goal: "سرمایه در گردش", opPlan: "خرید در ۶ ماه", costs: { P1: { total: T(80000000), own: T(20000000) } } }, name);
  const url = `${ADMIN}/service-requests/${id}`;
  await review(an, url);
  await before(url);
  await committee(fm, url, "60000000", name, extra);
  await buildContracts(an, url, name);
  await approveContracts(cm, url, name);
  await companySigns(p, M, id, name);
  await meetInPerson(an, p, url, id, name);
  return { id, url };
};

// profit of 6 million every 3 months, four times; the principal with the last one
const one = await facility("210-plan", "خرید مواد اولیه", async (x) => {
  await x.getByLabel("مبلغ پرداخت مرحله اول (تومان)").fill("60000000");
  await x.getByLabel("مبلغ جعل (تومان)").fill("66000000");
  await x.getByLabel("شیوه‌ی بازپرداخت").selectOption("profit");
  const rows = x.locator(".slot-row").getByLabel("مبلغ (تومان)");
  await rows.nth(3).waitFor();
  await rows.first().fill("1000000"); // any row may be changed, but the rows must add up
  await x.getByText(/کم است/).first().waitFor();
  await rows.first().fill("1500000");
  await x.getByText(/کم است/).first().waitFor({ state: "detached" });
  await shot(x, "210-plan-0-table");
});
await payout(fin, fmg, sa, p, one.url, one.id, "210-plan");
const loan = () => api(p, "GET", `/service-requests/${one.id}/repayments`);
const amounts = (await loan()).rows.map((r) => r.amount).join();
if (amounts !== [1500000, 1500000, 1500000, 61500000].map(T).join()) throw new Error(`the instalments are not the plan's: ${amounts}`);

// the first instalment was paid straight to the fund's bank account
await fin.goto(one.url);
await fin.getByRole("button", { name: "ثبت پرداخت به روش دیگر" }).click();
await fin.locator(".check", { hasText: "قسط ۱" }).locator("input").check();
await fin.getByLabel("روش پرداخت").selectOption("transfer");
await fin.getByLabel(/شماره‌ی پیگیری/).fill("140510071234");
await fin.getByLabel(/^توضیح/).fill("شرکت مبلغ را مستقیم به حساب بانکی صندوق واریز کرده است");
await fin.getByLabel("پرداخت خارج از کیف پول").locator("input[type=file]").setInputFiles(pdf("resid.pdf"));
await fin.getByText("resid.pdf").waitFor();
await shot(fin, "211-outside-1-record");
await fin.getByRole("button", { name: "ارسال برای تأیید پرداخت" }).click();
await fin.locator(".chip", { hasText: "منتظر تأیید" }).waitFor();
if ((await loan()).repaid !== "0") throw new Error("counted before it was confirmed");
await fmg.goto(one.url);
const ok = fmg.getByRole("button", { name: "تأیید پرداخت با رمز یکبارمصرف" });
await ok.waitFor();
await shot(fmg, "211-outside-2-confirm");
await stepUp(fmg, FMG, () => ok.click());
await fmg.locator(".chip", { hasText: "تأیید شد" }).first().waitFor();
await p.goto(`${WEB}/services/requests/${one.id}`);
await p.getByText("پرداخت‌ها (۱)").click();
await p.getByText(/واریز بانکی/).waitFor();
await shot(p, "211-outside-3-company");

// a company with a debt asks for a new facility; its payout settles the old one and the rest goes to the bank
const two = await facility("212-new", "تمدید سرمایه در گردش", async (x) => { await x.getByLabel("مبلغ پرداخت مرحله اول (تومان)").fill("60000000"); await x.getByLabel("مبلغ جعل (تومان)").fill("66000000"); }, async (url) => {
  await an.goto(url);
  await an.getByRole("button", { name: "برای تسویه‌ی تسهیلات قبلی است" }).click();
  await an.getByLabel("کدام تسهیلات؟").selectOption(one.id);
  await an.getByLabel("مبلغ تسویه (تومان)").fill("50000000");
  await an.getByRole("button", { name: "ثبت", exact: true }).click();
  await an.getByText("آنچه از حد آزاد می‌شود").waitFor();
  await shot(an, "212-new-marked");
});
await fin.goto(two.url);
// the payout starts from what the expert marked, and cannot leave it out
await fin.getByText(/برای تسویه‌ی .* تصویب شده است/).waitFor();
if ((await fin.getByLabel("تسویه‌ی بدهی قبلی شرکت از این پرداخت").inputValue()) !== one.id) throw new Error("the older facility is not chosen");
await fin.getByLabel("مبلغ تسویه (تومان)").fill("40000000");
await fin.getByText(/^دست‌کم .* طبق مصوبه$/).waitFor();
await fin.getByLabel("مبلغ تسویه (تومان)").fill("50000000");
await fin.getByText("واریز به حساب شرکت").waitFor();
await shot(fin, "212-settle-1-prepare");
await fin.getByRole("button", { name: "ثبت دستور پرداخت" }).click();
await fin.locator(".chip", { hasText: "در انتظار تأیید مالی" }).first().waitFor();
await fmg.goto(`${ADMIN}/payouts`);
const yes = fmg.getByRole("button", { name: "تأیید", exact: true }).first();
await yes.waitFor();
await shot(fmg, "212-settle-2-approve");
await stepUp(fmg, FMG, () => yes.click());
await fin.goto(two.url);
await fin.getByRole("button", { name: "ارسال به بانک" }).waitFor();
await stepUp(fin, FO, () => fin.getByRole("button", { name: "ارسال به بانک" }).click());
await fin.locator(".chip", { hasText: "در راه بانک" }).first().waitFor();
await p.goto(`${WEB}/services/requests/${one.id}`);
await p.getByText(/با پرداخت تسهیلات تازه‌ی شما تسویه می‌شود/).waitFor();
await api(fin, "POST", "/dev/cobank/settle", {});
await api(sa, "POST", "/admin/jobs/service-payouts/run", {});
await p.goto(`${WEB}/services/requests/${two.id}`);
await p.locator(".chip", { hasText: "واریز شد" }).first().waitFor();
await p.getByText(/بابت بدهی/).first().waitFor();
await shot(p, "212-settle-3-company-new");
await p.goto(`${WEB}/services/requests/${one.id}`);
await p.getByText("پرداخت‌ها (۲)").click();
await p.getByText(/از محل تسهیلات تازه/).first().waitFor();
await shot(p, "212-settle-4-company-old");
const s = await loan();
if (s.repaid !== T(51500000) || s.remaining !== T(14500000)) throw new Error(`repaid ${s.repaid}, remaining ${s.remaining}`);
await fin.goto(one.url);
await fin.getByText(/از محل تسهیلات تازه/).first().waitFor();
await shot(fin, "212-settle-5-fund-old");
await p.goto(`${WEB}/notifications`);
await p.getByText("بدهی از محل تسهیلات تازه پرداخت شد").first().waitFor();

// doc 10 C31: no room beside the running facility; the expert marks the new one as settling it and it goes on
const lim = (await api(p, "GET", "/case/limit")).limit, room = (BigInt(lim.ceilings.facility.cheque) - BigInt(lim.facility_used)) / 10n;
const three = await letter(p, M, "internal", "تسویه و ادامه‌ی سرمایه در گردش", String(room + 20000000n), "213-short");
await p.getByText("برای تسویه‌ی تسهیلات قبلی است؟").waitFor();
await shot(p, "213-short-company");
await an.goto(`${ADMIN}/`);
await an.locator("[data-tour=tasks] a", { hasText: "آیا برای تسویه‌ی تسهیلات قبلی است؟" }).first().click();
await an.getByRole("button", { name: "برای تسویه‌ی تسهیلات قبلی است" }).click();
await an.getByLabel("کدام تسهیلات؟").selectOption(two.id);
await an.getByLabel("مبلغ تسویه (تومان)").fill("30000000");
await shot(an, "213-short-expert");
await an.getByRole("button", { name: "ثبت", exact: true }).click();
await an.getByText("آنچه از حد آزاد می‌شود").waitFor();
await shot(an, "213-short-marked");
await p.goto(`${WEB}/services/requests/${three}`);
await p.getByText(/این تسهیلات برای تسویه‌ی/).waitFor();
await shot(p, "213-short-goes-on");
await p.goto(`${WEB}/limit`);
await p.getByText(/کم‌کم آزاد می‌شود/).waitFor();
await shot(p, "213-limit-page");
await p.goto(`${WEB}/services/requests/${three}`); // the scripts after this one ask for the same service
await p.getByRole("button", { name: /انصراف از این درخواست/ }).click();
await p.getByLabel("دلیل").fill("نمونه‌ی آزمایشی");
await p.getByRole("button", { name: "انصراف می‌دهم" }).evaluate((e) => e.scrollIntoView({ block: "center" }));
await stepUp(p, M, () => p.getByRole("button", { name: "انصراف می‌دهم" }).click());
await p.getByText("این درخواست پایان یافت").waitFor();
await b.close();
console.log("T20 OK: own instalments, a payment outside the wallet, a new facility settling the old debt");
