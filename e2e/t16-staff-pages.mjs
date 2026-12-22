/**
 * Staff pages: every page in each staff member's menu — and the first item of each list — opens without an API error
 * (an error banner carries a tracking code), without a script error, and within the desktop width. The menu itself
 * comes from the permission matrix (doc 09 S29), so each role sees its own set. Run after the others.
 */
import { ADMIN, browser, page, login } from "./lib.mjs";

const STAFF = ["09350000001", "09350000002", "09350000003", "09350000004", "09350000005", "09350000006", "09350000007"];
const b = await browser();
const bad = [];
let pages = 0;
for (const mobile of STAFF) {
  const p = await page(b, { width: 1280, height: 900 });
  const errs = [];
  p.on("pageerror", (e) => errs.push(e.message));
  await login(p, ADMIN, mobile);
  await p.goto(`${ADMIN}/`);
  await p.locator("aside.side").waitFor();
  const hrefs = [...new Set(await p.locator("aside.side a").evaluateAll((as) => as.map((a) => a.getAttribute("href")).filter(Boolean)))];
  const check = async (label) => {
    await p.waitForTimeout(1200);
    pages++;
    const apiErr = await p.locator(".banner-danger .banner-code").allInnerTexts();
    const w = await p.evaluate(() => document.documentElement.scrollWidth);
    if (apiErr.length) bad.push(`${mobile} ${label}: API error (${apiErr[0]})`);
    if (errs.length) bad.push(`${mobile} ${label}: script error ${errs.splice(0).join(" | ").slice(0, 200)}`);
    if (w > 1280) bad.push(`${mobile} ${label}: too wide (${w}px)`);
  };
  for (const h of hrefs) {
    await p.goto(`${ADMIN}${h}`);
    await check(h);
    // the first item of a list, when there is one
    const first = p.locator("main tbody tr a, main ul.list a").first();
    if (h !== "/" && (await first.count())) {
      const to = await first.getAttribute("href");
      if (to && to.startsWith("/") && to !== h) { await p.goto(`${ADMIN}${to}`); await check(to); }
    }
  }
  await p.close();
}
console.log(bad.length ? `STAFF PAGES FAILED:\n${bad.join("\n")}` : `STAFF PAGES OK (${pages} pages, ${STAFF.length} people)`);
await b.close();
process.exit(bad.length ? 1 : 0);
