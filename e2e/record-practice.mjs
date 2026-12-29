// Doc 11: records the staff guide's practice request. One sample request goes through the real screens and the API's own
// answers are kept, step by step, so that the practice shows the real pages without touching the server. Run it again when
// a screen of the path changes:  SCRIPTS="t1 t2 t3 t4 record-practice" ./run-all.sh
import { ADMIN, WEB, browser, page, login, DIR } from "./lib.mjs";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { AN, FM, CM, FMG, FO, SA, api, approveContracts, buildContracts, committee, companySigns, letter, meetInPerson, payout, review, sendWorksheet, staffPage } from "./contract-steps.mjs";

const { M } = JSON.parse(readFileSync(`${DIR}/run.json`, "utf8"));
const T = (toman) => String(toman * 10);
const b = await browser();
const p = await page(b, { width: 390, height: 844 });
await login(p, WEB, M);
// the script's fund manager is also a technical expert and its analyst a finance officer: in the practice each sits in one chair
const ROLE = { [AN]: "analyst", [FM]: "fund_manager", [CM]: "credit_manager", [FMG]: "finance_manager", [FO]: "finance_officer" };
const states = [], seen = {};
const watch = async (mobile) => {
  const x = await staffPage(b, mobile), role = ROLE[mobile];
  seen[role] = { get: {}, busy: new Set() };
  x.on("response", (r) => {
    const u = new URL(r.url());
    if (!u.pathname.startsWith("/api/v1/")) return;
    const path = u.pathname.slice(7) + u.search, method = r.request().method();
    const skip = /^\/(auth|dev|notifications\/)/.test(path) || /\/jobs\//.test(path) || path === "/admin/deposits/poll";
    if (skip || r.status() >= 400) return;
    const job = (async () => {
      const body = await r.json().catch(() => null);
      if (method === "GET") { seen[role].get[path] = body; return; }
      states.push({ role, get: seen[role].before ?? { ...seen[role].get }, method, path, sent: r.request().postDataJSON?.() ?? null, answer: body });
    })();
    seen[role].busy.add(job); job.finally(() => seen[role].busy.delete(job));
  });
  x.on("request", (r) => { if (r.method() !== "GET" && r.url().includes("/api/v1/") && !/\/auth\//.test(r.url())) seen[role].before = { ...seen[role].get }; });
  return x;
};
const settle = async (x, role) => { await x.waitForTimeout(1200); await Promise.all([...seen[role].busy]); };
/** What this role finds when its turn comes: the dashboard, the lists, then the request. */
const look = async (x, role, url, fresh = true) => {
  if (fresh) seen[role].get = {};
  for (const u of [`${ADMIN}/`, `${ADMIN}/service-requests`, ...(["finance_manager", "finance_officer"].includes(role) ? [`${ADMIN}/payouts`] : []), url]) { await x.goto(u); await settle(x, role); }
};
const rest = async (x, role, url) => { await look(x, role, url, false); states.push({ role, get: { ...seen[role].get }, method: null }); };

const an = await watch(AN), fm = await watch(FM), cm = await watch(CM), fmg = await watch(FMG), fo = await watch(FO), sa = await staffPage(b, SA);
const id = await letter(p, M, "internal", "خرید دستگاه برش لیزری", "500000000", "300-practice");
await sendWorksheet(p, M, id, { project: "خرید دستگاه برش لیزری", product: "قطعات دقیق فلزی", site: "تهران، شهرک صنعتی شمس‌آباد", goal: "دو برابر شدن ظرفیت تولید", opPlan: "خرید و نصب در ۶ ماه", costs: { P1: { total: T(650000000), own: T(150000000) } } }, "300-practice");
const url = `${ADMIN}/service-requests/${id}`;
await look(an, "analyst", url); await review(an, url); await rest(an, "analyst", url);
await look(fm, "fund_manager", url); await committee(fm, url, "500000000", "300-practice", async (x) => {
  for (const [l, v] of [[/^مبلغ جعل/, "600000000"], [/^تعداد$/, "6"], [/^تعداد چک ضمانت [1۱]/, "1"], [/^مبلغ چک ضمانت [1۱]/, "600000000"], [/^تعداد چک ضمانت [2۲]/, "1"], [/^مبلغ چک ضمانت [2۲]/, "600000000"], [/^مبلغ سفته/, "600000000"], [/^دوره تنفس/, "3"], [/^فاصله اقساط/, "2"]]) await x.getByLabel(l).first().fill(v);
}); await rest(fm, "fund_manager", url);
await look(an, "analyst", url); await buildContracts(an, url, "300-practice"); await rest(an, "analyst", url);
await look(cm, "credit_manager", url); await approveContracts(cm, url, "300-practice"); await rest(cm, "credit_manager", url);
await companySigns(p, M, id, "300-practice");
await look(an, "analyst", url); await meetInPerson(an, p, url, id, "300-practice"); await rest(an, "analyst", url);
await look(fo, "finance_officer", url); await look(fmg, "finance_manager", url);
await payout(fo, fmg, sa, p, url, id, "300-practice"); await rest(fo, "finance_officer", url);
const { matrix } = await api(sa, "GET", "/admin/access");
await b.close();

// ---------------------------------------------------------------- the file the app replays
const NAME = { analyst: "لیلا احمدی", fund_manager: "نرگس کاظمی", credit_manager: "بهرام توکلی", finance_officer: "حامد نیک‌پور", finance_manager: "شیرین وحیدی" };
const capsOf = (role) => { const r = role === "credit_manager" ? [role, "analyst"] : [role]; return matrix.filter((c) => c.defaults.some((x) => r.includes(x))).map((c) => c.key); };
const at = (s, end) => Object.keys(s.get).find((k) => k.endsWith(end));
const clone = (x) => JSON.parse(JSON.stringify(x));
// after the finance officer's order and after the finance manager's approval each sees the result before the next one goes on
const out = [];
for (const [i, s] of states.entries()) {
  out.push(s);
  if (/\/payouts$|\/approve$/.test(s.path ?? "")) {
    const later = Object.fromEntries(Object.entries(states[i + 1].get).filter(([k]) => k.includes(id)));
    out.push({ role: s.role, method: null, get: { ...s.get, ...later, "/admin/tasks": [], "/admin/service-payouts?status=prepared": [] } });
  }
}
// the committee finds the numbers of the contract filled in; the expert finds all but the third guarantor's
const com = out.find((s) => s.path?.endsWith("/committee")), opts = at(com, "/contract-options");
com.get[opts] = clone(com.get[opts]); com.get[opts].defaults = com.sent.contract.values;
const put = out.findIndex((s) => s.method === "PUT"), k = at(out[put], "/contracts"), full = states.find((s) => s.path?.endsWith("/contracts/submit")).get[k];
for (const n of [put, put + 1]) {
  const c = clone(out[n].get[k]), first = n === put;
  c.contracts[0].fields = clone(full.contracts[0].fields).map((f) => (first && /ضامن 3|تعداد صفحات/.test(f.label) ? { ...f, value: /صفحات/.test(f.label) ? "8" : "", missing: !/صفحات/.test(f.label) } : f));
  out[n].get = { ...out[n].get, [k]: c };
}
// the text of the contract, for whoever opens it from here on
const text0 = out.find((s) => at(s, "/preview")), pk = at(text0, "/preview");
for (const s of out.slice(out.indexOf(text0))) s.get = { ...s.get, [pk]: text0.get[pk] };
const bodies = [], index = new Map();
const keep = (x) => { const t = JSON.stringify(x ?? null); if (!index.has(t)) { index.set(t, bodies.length); bodies.push(JSON.parse(t)); } return index.get(t); };
const final = out.map((s) => {
  const get = { ...s.get, "/me": { id: `00000000-0000-7000-8000-0000000000${10 + Object.keys(NAME).indexOf(s.role)}`, mobile: "09120000000", full_name: NAME[s.role], staff_roles: [s.role], organisations: [] },
    "/me/access": { roles: [s.role], own_roles: [s.role], acting_for: [], caps: capsOf(s.role) }, "/notifications?unread=true": { unread: 0, items: [] } };
  return { role: s.role, get: Object.fromEntries(Object.entries(get).map(([p, x]) => [p, keep(x)])), method: s.method ?? null, ...(s.method ? { path: s.path, answer: keep(s.answer) } : {}) };
});
const text = JSON.stringify({ on: new Date(Date.now() + 3.5 * 3600_000).toISOString().slice(0, 10), id, bodies, states: final })
  .replace(/شرکت ثبت‌شده \d+/g, "شرکت نمونه‌ی برش‌سازان").replace(/09350{6}\d/g, "09120000000").replaceAll(M, "09120000000");
const file = new URL("../apps/admin/public/practice/request.json", import.meta.url);
mkdirSync(new URL(".", file), { recursive: true });
writeFileSync(file, text);
for (const [i, s] of final.entries()) console.log(i, s.role, s.method ?? "rest", (s.path ?? "").replaceAll(id, "…"));
console.log("RECORD OK", final.length, "states,", Math.round(text.length / 1024), "KB");
