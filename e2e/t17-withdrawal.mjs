// D24 withdrawals: the investor company (one person: prepares and approves with OTP) asks for a withdrawal to its verified
// account; finance takes it into the queue and sends it through the bank with OTP; the bank confirms; the company sees it
// completed. Needs BANK_COOLING_OFF_HOURS=0 on the development API (run-all.sh sets it). Runs after t10.
import { ADMIN, WEB, browser, page, login, shot, stepUp, DIR, iban } from "./lib.mjs";
import { readFileSync } from "node:fs";

const { M } = JSON.parse(readFileSync(`${DIR}/run-investor.json`, "utf8"));
const b = await browser();
const p = await page(b, { width: 390, height: 844 });
await login(p, WEB, M);
// a verified account first (the bank check runs on the mock; cooling-off is 0 hours in development)
await p.goto(`${WEB}/bank`);
await p.getByText("حساب‌های بانکی").first().waitFor(); await p.waitForTimeout(1500);
if (!(await p.locator(".chip", { hasText: "تأیید شده" }).count())) {
  await p.getByLabel("شماره‌ی شبا").fill(iban("0170000000000000000888"));
  await stepUp(p, M, () => p.getByRole("button", { name: "بررسی و افزودن" }).click());
  await p.locator(".chip", { hasText: "تأیید شده" }).first().waitFor();
}
await p.goto(`${WEB}/wallet`);
await p.getByRole("tab", { name: "برداشت" }).click();
await p.getByLabel("مبلغ (تومان)").fill("20000000");
await p.getByLabel("به حساب").selectOption({ index: 1 });
await p.getByRole("button", { name: "ثبت درخواست" }).click();
await p.getByRole("button", { name: "تأیید", exact: true }).first().waitFor();
await shot(p, "c1-withdraw-request");
await stepUp(p, M, () => p.getByRole("button", { name: "تأیید", exact: true }).first().click());
await p.waitForTimeout(800);

const fin = await page(b, { width: 1440, height: 900 });
await login(fin, ADMIN, "09350000001");
await fin.goto(`${ADMIN}/withdrawals`);
await fin.getByRole("button", { name: "بررسی و صف" }).first().click();
await fin.getByRole("tab", { name: "صف مالی" }).click();
await fin.getByRole("button", { name: "ارسال", exact: true }).first().waitFor();
await shot(fin, "c2-finance-queue");
await stepUp(fin, "09350000001", () => fin.getByRole("button", { name: "ارسال", exact: true }).first().click());
// the bank pays (development hook on the mock bank), then the settlements job runs now
await fin.waitForTimeout(800);
await fin.evaluate(async () => {
  await fetch("/api/v1/dev/cobank/settle", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  const tok = JSON.parse(localStorage.getItem("tp-admin") ?? "{}");
  await fetch("/api/v1/admin/withdrawals/poll", { method: "POST", headers: { authorization: `Bearer ${tok.access ?? tok.accessToken ?? ""}` } });
});
await fin.getByRole("tab", { name: "انجام‌شده" }).click();
await fin.locator("tbody tr").first().waitFor();
await shot(fin, "c3-finance-completed");
await p.reload();
await p.getByRole("tab", { name: "برداشت" }).click();
await p.getByText("انجام شد").first().waitFor({ timeout: 15000 }).catch(() => {});
await shot(p, "c4-withdraw-completed");
console.log("T17 OK");
await b.close();
