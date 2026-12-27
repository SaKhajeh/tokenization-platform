/**
 * Staff administration (doc 09 S11, phase 5): the permission matrix over every staff route, custom roles, suspension,
 * substitutes (who act with the absent person's roles on the strength of a delegation letter), approval chains (task
 * routing and deadlines) and separation-of-duty settings. The matrix is cached in memory and reloaded on every change
 * (and every 30 seconds, for other instances).
 */
import { Inject, Injectable, type OnApplicationBootstrap } from "@nestjs/common";
import { ModulesContainer } from "@nestjs/core";
// Nest's route metadata keys (@nestjs/common/constants)
const PATH_METADATA = "path", METHOD_METADATA = "method";
import { RequestMethod } from "@nestjs/common";
import {
  BASE_STAFF_ROLES, CAPABILITIES, LOCKED_FOR_SUPER_ADMIN, PARAMETERS, SOD_RULES, WORKFLOW_STEPS, accessIssues, capabilityOf, expandRoles,
} from "@tp/domain";
import { DB, type Db, type Queryable } from "../db/db.js";
import { STAFF_ROLES } from "../common/guards.js";
import { staffTask } from "../common/workflow.js";

export interface StaffRoute { method: string; path: string; roles: string[]; cap: string | null }
interface State { at: number; overrides: Map<string, Map<string, boolean>>; custom: { key: string; title: string; based_on: string | null; created_at: Date }[]; sod: Map<string, boolean>; routes: Map<string, { role: string; due_hours: number }> }

/** One shared state: the guard, the workflow helper and this service read it (one process per instance). */
let state: State | null = null;
export const invalidateAccess = () => { state = null; };
export async function loadAccess(db: Queryable): Promise<State> {
  if (state && Date.now() - state.at < 30_000) return state;
  const [p, c, s, r] = await Promise.all([
    db.query(`select role, cap, granted from role_permissions`),
    db.query(`select key, title, based_on, created_at from custom_roles order by created_at`),
    db.query(`select key, enabled from sod_settings`),
    db.query(`select key, role, due_hours from workflow_routes`),
  ]);
  const overrides = new Map<string, Map<string, boolean>>();
  for (const x of p.rows) { if (!overrides.has(x.cap)) overrides.set(x.cap, new Map()); overrides.get(x.cap)!.set(x.role, x.granted); }
  state = {
    at: Date.now(), overrides, custom: c.rows, sod: new Map(s.rows.map((x: any) => [x.key, x.enabled])),
    routes: new Map(r.rows.map((x: any) => [x.key, { role: x.role, due_hours: x.due_hours }])),
  };
  return state;
}
/** Per capability, the roles any of its read routes allows (filled when the app starts). */
const readDefaults = new Map<string, string[]>();
/** The roles a route allows: its built-in roles (for a read, those of every read in its capability), changed by the matrix. */
export function allowedRoles(st: State, method: string, path: string, defaults: string[]): Set<string> {
  const cap = capabilityOf(method, path);
  const set = new Set(method === "GET" && cap && readDefaults.has(cap) ? readDefaults.get(cap)! : defaults);
  if (!cap) return set;
  for (const [role, granted] of st.overrides.get(cap) ?? []) granted ? set.add(role) : set.delete(role);
  if (LOCKED_FOR_SUPER_ADMIN.includes(cap)) set.add("super_admin");
  return set;
}
export const sodOn = (st: State, key: string) => st.sod.get(key) ?? SOD_RULES.find((r) => r.key === key)?.default ?? false;

@Injectable()
export class AccessService implements OnApplicationBootstrap {
  private routesCache: StaffRoute[] | null = null;
  constructor(@Inject(DB) private readonly db: Db, private readonly modules: ModulesContainer) {}

  async onApplicationBootstrap() {
    readDefaults.clear();
    for (const r of this.routes()) if (r.cap && r.method === "GET") readDefaults.set(r.cap, [...new Set([...(readDefaults.get(r.cap) ?? []), ...r.roles])]);
    // capabilities this version brings: custom roles are copies, so someone must decide what they get (doc 10 C24)
    const added = (await this.db.query(`insert into capability_log (cap) select unnest($1::text[]) on conflict do nothing returning cap`, [CAPABILITIES.map((c) => c.key)])).rows.length;
    if (added && (await this.suggestions()).length && !(await this.db.query(`select 1 from tasks where workflow_key = 'access.review' and status in ('open','in_progress')`)).rows[0])
      await staffTask(this.db, { title: "مجوزهای نقش‌های سفارشی را با امکانات تازه به‌روز کنید", linkedType: "access", linkedId: "roles", role: "super_admin", key: "access.review", dueInHours: 120 });
  }

  /** Every staff route with its built-in roles (read from the controllers' decorators). */
  routes(): StaffRoute[] {
    if (this.routesCache) return this.routesCache;
    const out: StaffRoute[] = [];
    for (const m of this.modules.values()) {
      for (const w of m.controllers.values()) {
        const ctrl = w.metatype as any;
        if (!ctrl?.prototype) continue;
        const base = (Reflect.getMetadata(PATH_METADATA, ctrl) as string | undefined) ?? "";
        for (const name of Object.getOwnPropertyNames(ctrl.prototype)) {
          const h = ctrl.prototype[name];
          if (typeof h !== "function" || name === "constructor") continue;
          const roles = Reflect.getMetadata(STAFF_ROLES, h) as string[] | undefined;
          const path = Reflect.getMetadata(PATH_METADATA, h) as string | undefined;
          if (!roles || path === undefined) continue;
          const method = RequestMethod[Reflect.getMetadata(METHOD_METADATA, h) as number];
          const full = [base, path].filter(Boolean).join("/").replace(/^\/+/, "");
          out.push({ method, path: full, roles, cap: capabilityOf(method, full) });
        }
      }
    }
    return (this.routesCache = out);
  }

  roleKeys(st: { custom: { key: string }[] }) { return [...BASE_STAFF_ROLES, ...st.custom.map((c) => c.key)]; }

  /** Per capability: the built-in roles (any route of it) and the matrix's overrides. */
  async matrix() {
    const st = await loadAccess(this.db);
    const byCap = new Map<string, Set<string>>();
    for (const r of this.routes()) if (r.cap) { if (!byCap.has(r.cap)) byCap.set(r.cap, new Set()); r.roles.forEach((x) => byCap.get(r.cap!)!.add(x)); }
    return CAPABILITIES.map((c) => {
      const defaults = [...(byCap.get(c.key) ?? [])];
      const ov = Object.fromEntries(st.overrides.get(c.key) ?? []);
      const effective = this.roleKeys(st).filter((r) => ov[r] === true || (ov[r] !== false && defaults.includes(r)) || (r === "super_admin" && LOCKED_FOR_SUPER_ADMIN.includes(c.key)));
      return { key: c.key, fa: c.fa, group: c.group, defaults, overrides: ov, effective, locked: LOCKED_FOR_SUPER_ADMIN.includes(c.key) ? ["super_admin"] : [] };
    });
  }

  /** The capabilities a set of roles holds (for the staff app's menu and buttons). */
  async capsOf(roles: string[]) {
    const m = await this.matrix();
    return m.filter((c) => c.effective.some((r) => roles.includes(r))).map((c) => c.key);
  }

  /** Custom roles that were made before a capability appeared: what the role they came from holds and they were never asked about. */
  async suggestions() {
    const st = await loadAccess(this.db), m = await this.matrix();
    const at = new Map((await this.db.query(`select cap, added_at from capability_log`)).rows.map((r: any) => [r.cap as string, +new Date(r.added_at)]));
    return st.custom.flatMap((r) => {
      if (!r.based_on) return [];
      const from = expandRoles([r.based_on]);
      const caps = m.filter((c) => !(r.key in c.overrides) && c.effective.some((x) => from.includes(x))
        // a copy of the credit manager also missed what comes to that role through the analysts
        && ((at.get(c.key) ?? 0) > +new Date(r.created_at) || !c.effective.includes(r.based_on!))).map((c) => c.key);
      return caps.length ? [{ role: r.key, title: r.title, based_on: r.based_on, caps }] : [];
    });
  }
  /** What in the roles, permissions and task routing would stop work. */
  async issues() {
    const people = (await this.db.query(`select r.user_id as id, array_agg(r.role) as roles from staff_roles r where r.revoked_at is null and not exists (select 1 from staff_profiles p where p.user_id = r.user_id and p.suspended_at is not null) group by r.user_id`)).rows as { id: string; roles: string[] }[];
    const chains = (await this.summary()).chains;
    return accessIssues({ effective: Object.fromEntries((await this.matrix()).map((c) => [c.key, c.effective])), people, steps: chains });
  }

  async state() { return loadAccess(this.db); }

  /** Overdue workflow tasks go to the fund manager's list as well (the chain's deadline passed). */
  async escalateTasks() {
    const r = await this.db.query(
      `update tasks set escalated_at = now(), updated_at = now()
        where org_id is null and status in ('open','in_progress') and escalated_at is null
          and due_date < (now() at time zone 'Asia/Tehran')::date returning id`);
    return { escalated: r.rows.length };
  }
  async sod(key: string) { return sodOn(await loadAccess(this.db), key); }

  async summary() {
    const st = await loadAccess(this.db);
    return {
      sod: SOD_RULES.map((r) => ({ ...r, enabled: r.locked ? true : sodOn(st, r.key) })),
      chains: WORKFLOW_STEPS.map((s) => ({ ...s, role: st.routes.get(s.key)?.role ?? s.role, hours: st.routes.get(s.key)?.due_hours ?? s.hours, default_role: s.role, default_hours: s.hours })),
      parameters: PARAMETERS,
      custom_roles: st.custom,
    };
  }
}
