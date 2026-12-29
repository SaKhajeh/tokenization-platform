// doc 09 S16: a second verified company (RUN=investor, from t1 + t2) funds its wallet and subscribes to the offering
// t5 published; the approval is its own (single-user company) with OTP; the money is reserved; the fund manager sees
// the subscription; the project company sees only the amount raised.
import { ADMIN, WEB, browser, page, login, shot, stepUp, DIR } from "./lib.mjs";
import { readFileSync } from "node:fs";
const { M } = JSON.parse(readFileSync(`${DIR}/run.json`, "utf8"));
const { M: I } = JSON.parse(readFileSync(`${DIR}/run-investor.json`, "utf8"));
const { seriesUrl } = JSON.parse(readFileSync(`${DIR}/series.json`, "utf8"));
const b = await browser();

// money in: a transfer that the compliance officer credits (the company has no verified account yet)
const ip = await page(b, { width: 390, height: 844 });
await login(ip, WEB, I);
const ins = await ip.evaluate(async () => {
  const tok = JSON.parse(localStorage.getItem("tp-web") ?? "{}");
  const org = localStorage.getItem("tp-web:org");
  const r = await fetch("/api/v1/deposit-instructions", { headers: { authorization: `Bearer ${tok.access ?? tok.accessToken ?? ""}`, "x-org-id": org ?? "" } });
  return r.json();
});
if (!ins.payment_id) throw new Error("no deposit instructions: " + JSON.stringify(ins));
await ip.evaluate(async (body) => (await fetch("/api/v1/dev/cobank/deposit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json(),
  { pay_id: ins.payment_id, amount: "2000000000", source_iban: "IR850170000000000000000888", source_name: "شرکت سرمایه‌گذار" });
const an = await page(b, { width: 1440, height: 900 });
await login(an, ADMIN, "09350000001");
await an.evaluate(async () => {
  const tok = JSON.parse(localStorage.getItem("tp-admin") ?? "{}");
  await fetch("/api/v1/admin/deposits/poll", { method: "POST", headers: { authorization: `Bearer ${tok.access ?? tok.accessToken ?? ""}` } });
});
const co = await page(b, { width: 1440, height: 900 });
await login(co, ADMIN, "09350000003");
await co.goto(`${ADMIN}/deposits`);
await co.getByText("شرکت سرمایه‌گذار").waitFor();
await co.getByLabel("دلیل تصمیم").fill("واریز از حساب دیگر شرکت؛ با تأیید شرکت به حساب آن منظور شد.");
await co.getByRole("button", { name: /واریز به حساب/ }).click();
await co.getByText("شرکت سرمایه‌گذار").waitFor({ state: "detached" });

// the investor: opportunities → subscribe → approve with OTP
await ip.goto(`${WEB}/opportunities`);
await ip.locator(".opp-card").first().waitFor();
await shot(ip, "a1-opportunities");
await ip.locator(".opp-card").first().click();
await ip.getByLabel("تعداد واحد").fill("150");
await ip.getByText("سود تا سررسید").waitFor();
await ip.getByText("بازپرداخت با صندوق است").waitFor();
if (/شیوه‌ی بازپرداخت|نرخ شرکت/.test(await ip.locator("body").innerText())) throw new Error("the company's contract shows to an investor");
await ip.getByText("متن کامل شرایط پذیره‌نویسی", { exact: true }).click();
await ip.locator(".contract-text", { hasText: "این تعهد بر عهده‌ی خود صندوق است" }).waitFor();
await shot(ip, "a1-fund-owes");
await ip.locator(".check", { hasText: "شرایط این فرصت" }).locator("input").check();
await ip.locator(".check", { hasText: "ریسک دارد" }).locator("input").check();
await shot(ip, "a2-subscribe");
await ip.getByRole("button", { name: "ثبت پذیره‌نویسی" }).click();
await ip.locator(".chip", { hasText: "منتظر تأیید" }).first().waitFor();
await stepUp(ip, I, () => ip.getByRole("button", { name: "تأیید و رزرو مبلغ" }).click());
await ip.locator(".chip", { hasText: "مبلغ رزرو شد" }).first().waitFor();
await shot(ip, "a3-reserved");
await ip.goto(`${WEB}/wallet`);
await ip.getByRole("tab", { name: "سرمایه‌گذاری‌ها" }).click();
await ip.getByText("جمع مبلغ رزروشده").waitFor();
await shot(ip, "a4-assets");

// the project company sees the amount raised, not who
const ap = await page(b, { width: 390, height: 844 });
await login(ap, WEB, M);
await ap.goto(`${WEB}/opportunities`);
await ap.getByText("طرح شرکت شما").waitFor();
await ap.getByText("۱۵۰ میلیون").first().waitFor();
await shot(ap, "a5-own-opportunity");

// the fund manager sees the subscription
const fm = await page(b, { width: 1440, height: 900 });
await login(fm, ADMIN, "09350000002");
await fm.goto(seriesUrl);
await fm.locator("tbody tr", { hasText: "رزرو شد" }).waitFor();
await shot(fm, "a6-admin-subscriptions");
console.log("T10 OK");
await b.close();
