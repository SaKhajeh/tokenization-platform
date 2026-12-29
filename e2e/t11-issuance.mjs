// doc 09 S17–S19, after t10: the fund manager closes the window early (keep_raised → issue), confirms issuance; the
// chain queue deploys the token and mints; finance prepares the disbursement, the fund manager approves, finance sends;
// the company's own instalments start and it pays part from its wallet to the fund; the investor sees its units.
import { ADMIN, WEB, browser, page, login, shot, stepUp, DIR } from "./lib.mjs";
import { readFileSync } from "node:fs";
const { M } = JSON.parse(readFileSync(`${DIR}/run.json`, "utf8"));
const { M: I } = JSON.parse(readFileSync(`${DIR}/run-investor.json`, "utf8"));
const { seriesUrl } = JSON.parse(readFileSync(`${DIR}/series.json`, "utf8"));
const b = await browser();
const post = (p, path) => p.evaluate(async (path) => {
  const tok = JSON.parse(localStorage.getItem("tp-admin") ?? "{}").access;
  const r = await fetch(`/api/v1${path}`, { method: "POST", headers: { authorization: `Bearer ${tok}` } });
  return r.json();
}, path);

// the chain queue first: the investors' digital IDs must be on-chain before units are minted to them
// (the worker does this every 10 s; here the super admin runs it)
const sa = await page(b, { width: 1440, height: 900 });
await login(sa, ADMIN, "09350000003");
const chain = async () => { for (let i = 0; i < 4; i++) await post(sa, "/admin/chain/process"); };
await chain();

const fm = await page(b, { width: 1440, height: 900 });
await login(fm, ADMIN, "09350000002");
await fm.goto(seriesUrl);
await fm.getByText("پذیره‌نویسی‌ها").first().waitFor();
if (await fm.getByRole("button", { name: "بستن پذیره‌نویسی" }).count()) await fm.getByRole("button", { name: "بستن پذیره‌نویسی" }).click();
await fm.getByRole("button", { name: "تأیید انتشار و صدور واحدها" }).click();
await fm.getByText("اوراق منتشرشده").waitFor();
await chain();
await fm.reload();
await fm.locator(".chip", { hasText: "فعال" }).first().waitFor();
await shot(fm, "b1-admin-issued");

// disbursement: finance prepares, the fund manager approves, finance sends
const fin = await page(b, { width: 1440, height: 900 });
await login(fin, ADMIN, "09350000001");
await fin.goto(seriesUrl);
await fin.getByRole("button", { name: /تهیه‌ی پرداخت/ }).click();
await fin.getByText("منتظر تأیید مدیر صندوق").waitFor();
await fm.reload();
await fm.getByRole("button", { name: "تأیید", exact: true }).click();
await fm.getByText("آماده‌ی ارسال").waitFor();
await fin.reload();
await fin.getByRole("button", { name: "ارسال به بانک" }).click();
await fin.locator(".chip", { hasText: "ارسال به بانک" }).first().waitFor();
await shot(fin, "b2-admin-disbursement-sent");

// the bank confirms: the company's debt to the fund starts, with its own instalments
const appId = JSON.parse(readFileSync(`${DIR}/application.json`, "utf8")).appUrl.split("/").pop();
const ap = await page(b, { width: 390, height: 844 });
await login(ap, WEB, M);
await ap.evaluate(() => fetch("/api/v1/dev/cobank/settle", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }));
await post(sa, "/admin/jobs/disbursements/run");
await ap.goto(`${WEB}/applications/${appId}`);
await ap.getByLabel("مبلغ پرداخت از کیف پول (تومان)").waitFor();
// money for an instalment: a transfer from the company's verified account, picked up by the deposit poll
await ap.evaluate(async () => {
  const tok = JSON.parse(localStorage.getItem("tp-web") ?? "{}").access, org = localStorage.getItem("tp-web:org") ?? "";
  const h = { authorization: `Bearer ${tok}`, "x-org-id": org };
  const accts = await (await fetch("/api/v1/bank-accounts", { headers: h })).json();
  const ins = await (await fetch("/api/v1/deposit-instructions", { headers: h })).json();
  const iban = accts.find((a) => a.status === "verified").iban;
  await fetch("/api/v1/dev/cobank/deposit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pay_id: ins.payment_id, amount: "50000000", source_iban: iban }) });
});
await post(fin, "/admin/deposits/poll");
await ap.reload();
await ap.getByLabel("مبلغ پرداخت از کیف پول (تومان)").fill("1000000");
await stepUp(ap, M, () => ap.getByRole("button", { name: "پرداخت", exact: true }).click());
await ap.getByText("پرداخت‌ها (۱)").waitFor();
await shot(ap, "b3-company-instalments");
// the fund: the company's instalments, and how much of its wallet must stay for the investors
await fm.goto(`${ADMIN}/applications/${appId}`);
await fm.getByRole("heading", { name: "بازپرداخت", exact: true }).waitFor();
await shot(fm, "b3-admin-instalments");
await fm.goto(seriesUrl);
await fm.getByText("باید در کیف پول بماند").waitFor();
await shot(fm, "b3-admin-cash");
await fm.goto(`${ADMIN}/repayments`);
await fm.getByText("تأمین مالی جمعی").last().waitFor();
await fm.goto(`${ADMIN}/series`);
await fm.getByRole("tab", { name: "جاری و پایان‌یافته" }).click();
await fm.getByText("اقساط مانده‌ی شرکت تا آن روز").waitFor();
await shot(fm, "b3-admin-owed-list");

// the investor: its units on-chain
const ip = await page(b, { width: 390, height: 844 });
await login(ip, WEB, I);
await ip.goto(`${WEB}/wallet`);
await ip.getByRole("tab", { name: "سرمایه‌گذاری‌ها" }).click();
await ip.getByText("واحدهای شما").waitFor();
await shot(ip, "b4-holdings");
console.log("T11 OK");
await b.close();
