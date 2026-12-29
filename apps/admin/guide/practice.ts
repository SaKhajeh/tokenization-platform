/**
 * Practice mode (doc 11). While it is on, the app's client gets every answer from here and nothing reaches the server
 * (`Api.practice`). Its state lives in this tab's session storage and ends with the tab.
 *  - "access": the real access page over sample staff; what the person does changes the sample.
 *  - "request": the real request pages over the recorded answers of one sample request (e2e/record-practice.mjs).
 */
import type { Net } from "@tp/client";
import { accessIssues, expandRoles } from "@tp/domain/permissions";

const KEY = "tp-practice", DONE = "tp-practice-done";
export interface AccessData { roles: any[]; matrix: any[]; staff: any[]; substitutions: any[]; sod: any[]; chains: any[]; parameters: any[]; issues: any[]; suggestions: any[]; custom_roles: any[] }
export type Practice =
  | { key: "practice:access"; data: AccessData; base: AccessData; did: Record<string, boolean> }
  | { key: "practice:request"; at: number; /** the sample request */ id: string };

export function practice(): Practice | null {
  if (typeof window === "undefined") return null;
  try { return JSON.parse(sessionStorage.getItem(KEY) ?? "null"); } catch { return null; }
}
export function savePractice(p: Practice | null) {
  try { p ? sessionStorage.setItem(KEY, JSON.stringify(p)) : sessionStorage.removeItem(KEY); } catch { /* storage unavailable: no practice */ }
  window.dispatchEvent(new Event(KEY));
}
export const onPractice = (fn: () => void) => { window.addEventListener(KEY, fn); return () => window.removeEventListener(KEY, fn); };
/** Leaves the practice; a finished one is reported to the server by the guide page, with the person's own session again. */
export function endPractice(finished: boolean) {
  const p = practice();
  if (finished && p) try { sessionStorage.setItem(DONE, p.key); } catch { /* ignore */ }
  savePractice(null);
  window.location.assign("/guide");
}
export const takeFinished = (): string | null => { try { const k = sessionStorage.getItem(DONE); if (k) sessionStorage.removeItem(DONE); return k; } catch { return null; } };

const json = (body: unknown, status = 200) => new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const no = (fa: string, status = 409) => json({ error: { code: "PRACTICE", message_fa: fa } }, status);
const uid = () => crypto.randomUUID();
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
const ME = { id: "00000000-0000-7000-8000-000000000001", mobile: "09120000001", full_name: "شما (تمرین)" };

// ------------------------------------------------------------------ users and access

const PEOPLE: [string, string, string[]][] = [
  [ME.full_name, ME.mobile, ["super_admin"]], ["نرگس کاظمی", "09120000002", ["fund_manager"]], ["بهرام توکلی", "09120000003", ["credit_manager"]],
  ["لیلا احمدی", "09120000004", ["analyst"]], ["امیر صادقی", "09120000005", ["analyst"]], ["مینا رستگار", "09120000006", ["compliance_officer"]],
  ["حامد نیک‌پور", "09120000007", ["finance_officer"]], ["شیرین وحیدی", "09120000008", ["finance_manager"]], ["کاوه مرادی", "09120000009", ["tokenisation_officer"]],
  ["پروانه یوسفی", "09120000010", ["technical_expert"]],
];
/** Sample staff over the platform's own roles, permissions and chains (their defaults: the fund's changes stay out). */
export function accessSample(real: AccessData): AccessData {
  const builtIn = real.roles.filter((r) => !r.custom);
  return refresh({
    ...clone(real), roles: builtIn, custom_roles: [], suggestions: [], substitutions: [], issues: [],
    matrix: real.matrix.map((c) => ({ ...c, overrides: {} })),
    staff: PEOPLE.map(([full_name, mobile, roles], i) => ({ id: i ? uid() : ME.id, full_name, mobile, roles, suspended_at: null, suspend_reason: null })),
    sod: real.sod.map((r) => ({ ...r, enabled: !!r.default || !!r.locked })),
    chains: real.chains.map((c) => ({ ...c, role: c.default_role, hours: c.default_hours })),
  });
}
/** What follows from the roles, the permissions and the chains: who may do what, and what would stop work. */
function refresh(d: AccessData): AccessData {
  for (const c of d.matrix) c.effective = d.roles.map((r) => r.key).filter((r) => c.overrides[r] === true || (c.overrides[r] !== false && c.defaults.includes(r)) || c.locked.includes(r));
  d.issues = accessIssues({ effective: Object.fromEntries(d.matrix.map((c) => [c.key, c.effective])), people: d.staff.filter((u) => !u.suspended_at).map((u) => ({ id: u.id, roles: u.roles })), steps: d.chains });
  return d;
}
const TODAY = () => new Date(Date.now() + 3.5 * 3600_000).toISOString().slice(0, 10);

function accessNet(p: Extract<Practice, { key: "practice:access" }>, method: string, path: string, body: any): Response {
  const d = p.data, m = (re: RegExp) => path.match(re);
  const capsOf = () => { const r = expandRoles(d.staff.find((u) => u.id === ME.id)!.roles); return d.matrix.filter((c) => c.effective.some((x: string) => r.includes(x))).map((c) => c.key); };
  if (method === "GET") {
    if (path === "/me") return json({ ...ME, staff_roles: ["super_admin"], organisations: [] });
    if (path === "/me/access") return json({ roles: ["super_admin"], own_roles: ["super_admin"], acting_for: [], caps: capsOf() });
    if (path === "/admin/access") return json(d);
    if (path === "/admin/tasks" || path === "/admin/notes") return json([]);
    if (path.startsWith("/notifications")) return json({ items: [], unread: 0 });
    return no("در این تمرین فقط صفحه‌ی «کاربران، نقش‌ها و زنجیره‌ها» باز است.", 404);
  }
  const ok = (r: unknown = {}) => { refresh(d); savePractice(p); return json(r); };
  let x: RegExpMatchArray | null;
  if (path === "/admin/access/staff") {
    if (d.staff.some((u) => u.mobile === body.mobile)) return no("این شماره‌ی همراه قبلاً ثبت شده است.");
    d.staff.push({ id: uid(), ...body, suspended_at: null, suspend_reason: null }); return ok();
  }
  if ((x = m(/^\/admin\/access\/staff\/([^/]+)\/(roles|suspend|reactivate)$/))) {
    const u = d.staff.find((s) => s.id === x![1]);
    if (!u) return no("کارمند پیدا نشد.", 404);
    if (u.id === ME.id && (x[2] === "suspend" || (x[2] === "roles" && !body.roles.includes("super_admin")))) return no("نمی‌توانید خودتان را تعلیق کنید یا نقش مدیریت را از خودتان بردارید.");
    if (x[2] === "roles") u.roles = body.roles;
    else { u.suspended_at = x[2] === "suspend" ? new Date().toISOString() : null; u.suspend_reason = body.reason ?? null; if (x[2] === "suspend") p.did.suspended = true; else if (p.did.suspended) p.did.reactivated = true; }
    return ok();
  }
  if (path === "/admin/access/roles") {
    const key = `custom_${d.roles.filter((r) => r.custom).length + 1}`, from = body.based_on ? expandRoles([body.based_on]) : [];
    d.roles.push({ key, title: body.title, custom: true });
    for (const c of d.matrix) if (c.effective.some((r: string) => from.includes(r))) c.overrides[key] = true;
    return ok({ key, title: body.title });
  }
  if (path === "/admin/access/permissions") {
    const c = d.matrix.find((y) => y.key === body.cap);
    if (body.granted === null) delete c.overrides[body.role]; else c.overrides[body.role] = body.granted;
    p.did.permission = true; return ok();
  }
  if (path === "/admin/access/substitutions/upload-url") return json({ document_id: uid(), upload_url: "practice:file", headers: {} });
  if (path === "/admin/access/substitutions/upload-complete") return json({});
  if (path === "/admin/access/substitutions") {
    const who = (id: string) => { const u = d.staff.find((s) => s.id === id)!; return { id, name: u.full_name, mobile: u.mobile }; };
    if (body.to_date < body.from_date) return no("بازه‌ی جانشینی معتبر نیست.", 422);
    d.substitutions.unshift({ id: uid(), absent: who(body.absent_user_id), substitute: who(body.substitute_user_id), from_date: body.from_date, to_date: body.to_date, note: body.note, letter_name: "نمونه", ended_at: null, active: body.from_date <= TODAY() && TODAY() <= body.to_date });
    return ok();
  }
  if ((x = m(/^\/admin\/access\/substitutions\/([^/]+)\/end$/))) { const s = d.substitutions.find((y) => y.id === x![1]); if (s) { s.ended_at = new Date().toISOString(); s.active = false; } return ok(); }
  if ((x = m(/^\/admin\/access\/chains\/(.+)$/))) {
    const c = d.chains.find((y) => y.key === x![1]);
    c.role = body.role ?? c.default_role; c.hours = body.hours ?? c.default_hours;
    if (body.role || body.hours) p.did.chain = true;
    return ok();
  }
  if ((x = m(/^\/admin\/access\/sod\/(.+)$/))) { d.sod.find((y) => y.key === x![1]).enabled = body.enabled; p.did.sod = true; return ok(); }
  return no("این کار در تمرین نیست.");
}

// ------------------------------------------------------------------ one request, recorded

export interface Recorded { on: string; id: string; bodies: any[]; states: { role: string; get: Record<string, number>; method: string | null; path?: string; answer?: number }[] }
let recording: Promise<Recorded> | null = null;
/** The recording with its dates moved to today. */
export function loadRecording(): Promise<Recorded> {
  return (recording ??= fetch("/practice/request.json").then(async (r) => {
    if (!r.ok) throw new Error("recording");
    const text = await r.text(), on = JSON.parse(text).on as string;
    const days = Math.round((Date.parse(TODAY()) - Date.parse(on)) / 86400_000);
    return JSON.parse(text.replace(/\b20\d\d-\d\d-\d\d\b/g, (d) => new Date(Date.parse(d) + days * 86400_000).toISOString().slice(0, 10)));
  }).catch((e) => { recording = null; throw e; }));
}
async function requestNet(p: Extract<Practice, { key: "practice:request" }>, method: string, path: string): Promise<Response> {
  const r = await loadRecording(), s = r.states[p.at];
  if (method === "GET") {
    if (path in s.get) return json(r.bodies[s.get[path]]);
    return no("این بخش در تمرین باز نیست. با کارت تمرین به قدم خود برگردید.", 404);
  }
  if (s.method === method && s.path === path) { const a = json(r.bodies[s.answer!]); savePractice({ ...p, at: p.at + 1 }); return a; }
  return no(s.method ? "این کار در قدم فعلی تمرین نیست. کارت تمرین می‌گوید الان چه کنید." : "این قدم تمام شده است. در کارت تمرین «ادامه» را بزنید.");
}

/** The client's network while a practice is on; null = the real one. */
export function practiceNet(): Net | null {
  if (!practice()) return null;
  return async (url, init) => {
    const method = init?.method ?? "GET", p = practice();
    if (!p) return no("تمرین پایان یافته است.");
    if (url.startsWith("practice:")) return json({});
    const path = url.replace(/^\/api\/v1/, "");
    if (path === "/me/guide") return json({ items: [] });
    if (path === "/auth/step-up") return json({ challenge_id: "practice", expires_in: 120 });
    if (path === "/auth/step-up/verify") return json({ step_up_token: "practice" });
    if (/^\/notifications\/[^/]+\/read$/.test(path)) return json({});
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : {};
    return p.key === "practice:access" ? accessNet(p, method, path, body) : requestNet(p, method, path);
  };
}
