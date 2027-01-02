/**
 * Deposits when the collection account is not at Bank Parsian (no payment IDs; doc 04 §0). Needs servers started with
 * COLLECTION_DEPOSIT_MATCH=source_account, so it has its own short run after t1–t3:
 *   COLLECTION_DEPOSIT_MATCH=source_account SCRIPTS="t1 t2 t3 t25-source-deposits" ./run-all.sh
 */
import { readFileSync } from "node:fs";
import { WEB, ADMIN, DIR, browser } from "./lib.mjs";
const { M } = JSON.parse(readFileSync(`${DIR}/run.json`, "utf8")), SHOTS = process.env.SHOTS_DIR;
const b = await browser();
async function open(viewport, base, mobile) {
  const p = await (await b.newContext({ viewport, locale: "fa-IR" })).newPage();
  p.on("pageerror", (e) => { throw e; });
  const st = JSON.parse(readFileSync(`${DIR}/state-${mobile}-${base.slice(-4)}.json`, "utf8"));
  await p.goto(`${base}/login`); await p.evaluate((items) => { for (const [k, v] of items) localStorage.setItem(k, v); }, st);
  return p;
}
const snap = async (p, n) => { if (SHOTS) { await p.waitForTimeout(500); await p.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: true }); } };
const dev = (p, path, body) => p.evaluate(async ([path, body]) => (await fetch(`/api/v1${path}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${JSON.parse(localStorage.getItem("tp-admin") ?? "{}").access}` }, body: JSON.stringify(body) })).json(), [path, body]);

const w = await open({ width: 390, height: 844 }, WEB, M);
await w.goto(`${WEB}/wallet?tab=deposit`);
const tab = w.getByRole("tab", { name: "واریز" }); if (await tab.count()) await tab.first().click();
await w.getByText("واریز از حساب شرکت").waitFor();
await w.getByText("شناسه‌ی پرداخت لازم نیست").waitFor();
if (await w.getByText("حتماً وارد کنید").count()) throw new Error("the payment ID is still asked for");
await snap(w, "t25-1-company-deposit");

const c = await open({ width: 1280, height: 850 }, ADMIN, "09350000003");
await dev(c, "/dev/cobank/deposit", { pay_id: null, amount: "30000000", source_iban: "IR850170000000000000000999", source_name: "واریزکننده‌ی ناشناس" });
await dev(c, "/admin/deposits/poll", {});
await c.goto(`${ADMIN}/deposits`);
await c.getByText("شرکت نامشخص").waitFor();
await c.getByText("برای هیچ شرکتی ثبت و تأیید نشده است").waitFor();
await c.getByLabel("دلیل تصمیم").fill("نامه‌ی شرکت پیوست شد");
const credit = c.getByRole("button", { name: /واریز به حساب/ });
if (!(await credit.isDisabled())) throw new Error("credit without a company");
const pick = c.getByLabel("این پول برای کیست؟");
await pick.selectOption({ index: await pick.locator("option").count() - 1 });
await snap(c, "t25-2-unknown-deposit");
await credit.click();
await c.getByText("واریزکننده‌ی ناشناس").waitFor({ state: "detached" });
await b.close();
console.log("T25 OK: no payment ID asked; an unknown deposit given to the chosen company");
