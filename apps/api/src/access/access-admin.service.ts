/**
 * Writes for staff administration (doc 09 S11): staff and their roles, suspension, custom roles, the matrix, substitutes,
 * chains and separation-of-duty settings. Every change is audited and reloads the shared state.
 */
import { Inject, Injectable } from "@nestjs/common";
import { BASE_STAFF_ROLES, CAPABILITIES, LOCKED_FOR_SUPER_ADMIN, SOD_RULES, WORKFLOW_STEPS, expandRoles, pageOf } from "@tp/domain";
import { DB, type Db, type Queryable } from "../db/db.js";
import { AuditService } from "../audit/audit.service.js";
import { ApiError, Errors } from "../common/errors.js";
import { actor, type AppRequest } from "../common/context.js";
import { uuidv7 } from "../common/ids.js";
import { CONFIG } from "../common/tokens.js";
import type { AppConfig } from "../config.js";
import { type ObjectStorage, STORAGE } from "../integrations/providers.js";
import { ALLOWED_MIME } from "../documents/documents.service.js";
import { AccessService, invalidateAccess, loadAccess } from "./access.service.js";

const err = {
  role: (r: string) => new ApiError(422, "UNKNOWN_ROLE", `Unknown role ${r}`, "نقش ناشناخته است."),
  cap: () => new ApiError(422, "UNKNOWN_CAPABILITY", "Unknown capability", "مجوز ناشناخته است."),
  locked: () => new ApiError(409, "LOCKED", "This cannot be changed", "این مورد قابل تغییر نیست (برای جلوگیری از قفل‌شدن سامانه)."),
  self: () => new ApiError(409, "SELF_CHANGE", "You cannot suspend yourself or remove your own administration role", "نمی‌توانید خودتان را تعلیق کنید یا نقش مدیریت را از خودتان بگیرید."),
  letter: () => new ApiError(422, "LETTER_REQUIRED", "Upload the delegation letter first", "حکم جانشینی را بارگذاری کنید."),
  dates: () => new ApiError(422, "DATES_INVALID", "The period is not valid", "بازه‌ی جانشینی معتبر نیست."),
  notStaff: () => new ApiError(422, "NOT_STAFF", "Both people must be active staff", "جانشین و فرد غایب باید کارمند فعال صندوق باشند."),
};
const iso = (d: any) => (typeof d === "string" ? d.slice(0, 10) : d?.toISOString?.().slice(0, 10) ?? null);

@Injectable()
export class AccessAdminService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
    private readonly access: AccessService,
    @Inject(STORAGE) private readonly storage: ObjectStorage,
    @Inject(CONFIG) private readonly cfg: AppConfig,
  ) {}

  private async roleKeys(q: Queryable) { return this.access.roleKeys(await loadAccess(q)); }
  private async checkRoles(q: Queryable, roles: string[]) { const keys = await this.roleKeys(q); for (const r of roles) if (!keys.includes(r)) throw err.role(r); }
  private done<T>(x: T) { invalidateAccess(); return x; }

  /** Everything the administration screen shows. */
  async overview() {
    const st = await loadAccess(this.db);
    const staff = (await this.db.query(
      `select u.id, u.full_name, u.mobile, array_agg(r.role order by r.role) filter (where r.revoked_at is null) as roles, p.suspended_at, p.suspend_reason
         from users u join staff_roles r on r.user_id = u.id left join staff_profiles p on p.user_id = u.id
        group by u.id, p.suspended_at, p.suspend_reason
       having count(*) filter (where r.revoked_at is null) > 0 or p.suspended_at is not null
        order by u.full_name nulls last, u.mobile`)).rows;
    const subs = (await this.db.query(
      `select s.*, a.full_name as absent_name, a.mobile as absent_mobile, b.full_name as substitute_name, b.mobile as substitute_mobile, d.filename as letter_name
         from substitutions s join users a on a.id = s.absent_user_id join users b on b.id = s.substitute_user_id left join documents d on d.id = s.letter_document_id
        order by s.created_at desc limit 100`)).rows;
    const today = (await this.db.query(`select (now() at time zone 'Asia/Tehran')::date::text as d`)).rows[0].d;
    return {
      roles: this.access.roleKeys(st).map((k) => ({ key: k, title: st.custom.find((c) => c.key === k)?.title ?? null, custom: !BASE_STAFF_ROLES.includes(k as any) })),
      matrix: await this.access.matrix(),
      staff: staff.map((u: any) => ({ id: u.id, full_name: u.full_name, mobile: u.mobile, roles: u.roles ?? [], suspended_at: u.suspended_at, suspend_reason: u.suspend_reason })),
      substitutions: subs.map((s: any) => ({
        id: s.id, absent: { id: s.absent_user_id, name: s.absent_name, mobile: s.absent_mobile }, substitute: { id: s.substitute_user_id, name: s.substitute_name, mobile: s.substitute_mobile },
        from_date: iso(s.from_date), to_date: iso(s.to_date), note: s.note, letter_name: s.letter_name, ended_at: s.ended_at,
        active: !s.ended_at && iso(s.from_date) <= today && today <= iso(s.to_date),
      })),
      issues: await this.access.issues(), suggestions: await this.access.suggestions(),
      ...(await this.access.summary()),
    };
  }

  async addStaff(req: AppRequest, input: { mobile: string; full_name: string; roles: string[] }) {
    return this.db.tx(async (q) => {
      await this.checkRoles(q, input.roles);
      let u = (await q.query(`select id, full_name from users where mobile = $1`, [input.mobile])).rows[0];
      if (!u) u = (await q.query(`insert into users (id, mobile, full_name) values ($1,$2,$3) returning id, full_name`, [uuidv7(), input.mobile, input.full_name])).rows[0];
      else if (!u.full_name) await q.query(`update users set full_name = $2 where id = $1`, [u.id, input.full_name]);
      for (const r of input.roles) await q.query(`insert into staff_roles (user_id, role, granted_by) values ($1,$2,$3) on conflict (user_id, role) do update set revoked_at = null, granted_by = excluded.granted_by, granted_at = now()`, [u.id, r, req.user!.id]);
      await this.audit.append(q, { ...actor(req), action: "staff.added", entityType: "user", entityId: u.id, after: { mobile: input.mobile, roles: input.roles } });
      return this.done({ id: u.id });
    });
  }

  async setRoles(req: AppRequest, userId: string, roles: string[]) {
    return this.db.tx(async (q) => {
      await this.checkRoles(q, roles);
      const cur = (await q.query(`select role from staff_roles where user_id = $1 and revoked_at is null`, [userId])).rows.map((r: any) => r.role as string);
      if (!cur.length && !(await q.query(`select 1 from users where id = $1`, [userId])).rows[0]) throw Errors.notFound("User");
      if (userId === req.user!.id && cur.some((r) => ["super_admin", "fund_manager"].includes(r)) && !roles.some((r) => ["super_admin", "fund_manager"].includes(r))) throw err.self();
      for (const r of cur.filter((x) => !roles.includes(x))) await q.query(`update staff_roles set revoked_at = now() where user_id = $1 and role = $2`, [userId, r]);
      for (const r of roles.filter((x) => !cur.includes(x))) await q.query(`insert into staff_roles (user_id, role, granted_by) values ($1,$2,$3) on conflict (user_id, role) do update set revoked_at = null, granted_by = excluded.granted_by, granted_at = now()`, [userId, r, req.user!.id]);
      await this.audit.append(q, { ...actor(req), action: "staff.roles_changed", entityType: "user", entityId: userId, before: { roles: cur }, after: { roles } });
      return this.done({ id: userId, roles });
    });
  }

  async suspend(req: AppRequest, userId: string, reason: string | null, on: boolean) {
    if (userId === req.user!.id) throw err.self();
    return this.db.tx(async (q) => {
      if (!(await q.query(`select 1 from users where id = $1`, [userId])).rows[0]) throw Errors.notFound("User");
      await q.query(`insert into staff_profiles (user_id, suspended_at, suspended_by, suspend_reason) values ($1, $2, $3, $4)
                     on conflict (user_id) do update set suspended_at = excluded.suspended_at, suspended_by = excluded.suspended_by, suspend_reason = excluded.suspend_reason`,
        [userId, on ? new Date() : null, on ? req.user!.id : null, on ? reason : null]);
      await this.audit.append(q, { ...actor(req), action: on ? "staff.suspended" : "staff.reactivated", entityType: "user", entityId: userId, after: { reason } });
      return this.done({ id: userId, suspended: on });
    });
  }

  /** A new role starting from another role's capabilities. */
  async addRole(req: AppRequest, title: string, basedOn: string | null) {
    return this.db.tx(async (q) => {
      if (basedOn) await this.checkRoles(q, [basedOn]);
      const n = Number((await q.query(`select count(*)::int as n from custom_roles`)).rows[0].n) + 1;
      const key = `custom_${n}`;
      await q.query(`insert into custom_roles (key, title, based_on, created_by) values ($1,$2,$3,$4)`, [key, title.trim(), basedOn, req.user!.id]);
      if (basedOn) {
        const m = await this.access.matrix(), from = expandRoles([basedOn]); // the credit manager also has the analysts' permissions
        for (const c of m.filter((c) => c.effective.some((x) => from.includes(x)))) await q.query(`insert into role_permissions (role, cap, granted, updated_by) values ($1,$2,true,$3)`, [key, c.key, req.user!.id]);
      }
      await this.audit.append(q, { ...actor(req), action: "role.created", entityType: "role", entityId: key, after: { title, based_on: basedOn } });
      return this.done({ key, title });
    });
  }

  /** granted: true / false, or null to go back to the routes' built-in roles. */
  async setPermission(req: AppRequest, role: string, cap: string, granted: boolean | null) {
    if (!CAPABILITIES.some((c) => c.key === cap)) throw err.cap();
    if (role === "super_admin" && LOCKED_FOR_SUPER_ADMIN.includes(cap)) throw err.locked();
    // a custom role has no built-in permissions: taking one away is a decision to keep, not a return to a default
    if (granted === null && !BASE_STAFF_ROLES.includes(role as any)) granted = false;
    return this.db.tx(async (q) => {
      await this.checkRoles(q, [role]);
      const before = (await q.query(`select granted from role_permissions where role = $1 and cap = $2`, [role, cap])).rows[0]?.granted ?? null;
      if (granted === null) await q.query(`delete from role_permissions where role = $1 and cap = $2`, [role, cap]);
      else await q.query(`insert into role_permissions (role, cap, granted, updated_by) values ($1,$2,$3,$4) on conflict (role, cap) do update set granted = excluded.granted, updated_by = excluded.updated_by, updated_at = now()`, [role, cap, granted, req.user!.id]);
      const page = granted ? pageOf(cap) : null; // an action without its page could not be used
      if (page && !(await this.access.matrix()).find((c) => c.key === page)?.effective.includes(role)) await q.query(`insert into role_permissions (role, cap, granted, updated_by) values ($1,$2,true,$3) on conflict (role, cap) do update set granted = true, updated_by = excluded.updated_by, updated_at = now()`, [role, page, req.user!.id]);
      await this.audit.append(q, { ...actor(req), action: "permission.changed", entityType: "role", entityId: role, before: { cap, granted: before }, after: { cap, granted } });
      return this.done({ role, cap, granted });
    });
  }

  /** The decision on what a custom role was never asked about: `grant` it, and keep the rest away (doc 10 C24). */
  async reviewRole(req: AppRequest, role: string, grant: string[]) {
    const s = (await this.access.suggestions()).find((x) => x.role === role);
    if (!s) throw Errors.notFound("Role review");
    if (grant.some((c) => !s.caps.includes(c))) throw err.cap();
    await this.db.tx(async (q) => {
      for (const cap of s.caps) await q.query(`insert into role_permissions (role, cap, granted, updated_by) values ($1,$2,$3,$4) on conflict (role, cap) do nothing`, [role, cap, grant.includes(cap), req.user!.id]);
      await this.audit.append(q, { ...actor(req), action: "role.reviewed", entityType: "role", entityId: role, after: { granted: grant, kept_away: s.caps.filter((c) => !grant.includes(c)) } });
    });
    invalidateAccess();
    if (!(await this.access.suggestions()).length) await this.db.query(`update tasks set status = 'done', completed_by = $1, completed_at = now(), updated_at = now() where workflow_key = 'access.review' and status in ('open','in_progress')`, [req.user!.id]);
    return { role, granted: grant };
  }

  async letterUploadUrl(req: AppRequest, input: { filename: string; mime: string; size: number }) {
    if (!(ALLOWED_MIME as readonly string[]).includes(input.mime)) throw new ApiError(422, "MIME_NOT_ALLOWED", "File type not allowed", "این نوع فایل پذیرفته نمی‌شود.");
    const id = uuidv7(), key = `platform/delegations/${id}`;
    await this.db.query(`insert into documents (id, owner_type, owner_id, org_id, category, access_level, filename, mime, size_bytes, storage_key, uploaded_by)
                         values ($1,'platform',$2,null,'delegation_letter','internal',$3,$4,$5,$6,$2)`, [id, req.user!.id, input.filename, input.mime, input.size, key]);
    return { document_id: id, upload_url: await this.storage.presignPut(key, input.mime, input.size, this.cfg.documentUrlTtlSec), method: "PUT", headers: { "content-type": input.mime } };
  }

  async letterUploadComplete(documentId: string, sha256: string) {
    const d = (await this.db.query(`select * from documents where id = $1 and category = 'delegation_letter'`, [documentId])).rows[0];
    if (!d) throw Errors.notFound("Document");
    const head = await this.storage.head(d.storage_key);
    if (!head || head.size !== Number(d.size_bytes)) throw new ApiError(422, "UPLOAD_INCOMPLETE", "The file was not uploaded completely", "فایل کامل بارگذاری نشد.");
    await this.db.query(`update documents set status = 'uploaded', sha256 = $2, uploaded_at = now() where id = $1`, [documentId, sha256]);
    return { document_id: documentId, filename: d.filename };
  }

  async letterLink(id: string) {
    const d = (await this.db.query(`select d.storage_key, d.filename, d.mime from substitutions s join documents d on d.id = s.letter_document_id where s.id = $1`, [id])).rows[0];
    if (!d) throw Errors.notFound("Substitution");
    return { url: await this.storage.presignGet(d.storage_key, d.filename, this.cfg.documentUrlTtlSec, { disposition: "inline", mime: d.mime }) };
  }

  /** The substitute acts with the absent person's roles for the period; each action records whom it was for. */
  async addSubstitution(req: AppRequest, input: { absent_user_id: string; substitute_user_id: string; from_date: string; to_date: string; letter_document_id: string; note?: string | null }) {
    if (input.absent_user_id === input.substitute_user_id || input.from_date > input.to_date) throw err.dates();
    return this.db.tx(async (q) => {
      const ok = (await q.query(`select 1 from documents where id = $1 and category = 'delegation_letter' and status = 'uploaded'`, [input.letter_document_id])).rows[0];
      if (!ok) throw err.letter();
      const staffN = (await q.query(`select count(distinct r.user_id)::int as n from staff_roles r where r.user_id = any($1::uuid[]) and r.revoked_at is null
                                      and not exists (select 1 from staff_profiles p where p.user_id = r.user_id and p.suspended_at is not null)`, [[input.absent_user_id, input.substitute_user_id]])).rows[0].n;
      if (staffN !== 2) throw err.notStaff();
      const id = uuidv7();
      await q.query(`insert into substitutions (id, absent_user_id, substitute_user_id, from_date, to_date, letter_document_id, note, created_by) values ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [id, input.absent_user_id, input.substitute_user_id, input.from_date, input.to_date, input.letter_document_id, input.note ?? null, req.user!.id]);
      await this.audit.append(q, { ...actor(req), action: "substitution.created", entityType: "substitution", entityId: id, after: input });
      return this.done({ id });
    });
  }

  async endSubstitution(req: AppRequest, id: string) {
    return this.db.tx(async (q) => {
      const r = await q.query(`update substitutions set ended_at = now(), ended_by = $2 where id = $1 and ended_at is null returning id`, [id, req.user!.id]);
      if (!r.rows[0]) throw Errors.notFound("Substitution");
      await this.audit.append(q, { ...actor(req), action: "substitution.ended", entityType: "substitution", entityId: id });
      return this.done({ id, ended: true });
    });
  }

  async setChain(req: AppRequest, key: string, role: string | null, hours: number | null) {
    const step = WORKFLOW_STEPS.find((s) => s.key === key);
    if (!step) throw Errors.notFound("Workflow step");
    return this.db.tx(async (q) => {
      if (role) await this.checkRoles(q, [role]);
      if (!role || !hours) await q.query(`delete from workflow_routes where key = $1`, [key]);
      else await q.query(`insert into workflow_routes (key, role, due_hours, updated_by) values ($1,$2,$3,$4) on conflict (key) do update set role = excluded.role, due_hours = excluded.due_hours, updated_by = excluded.updated_by, updated_at = now()`, [key, role, hours, req.user!.id]);
      await this.audit.append(q, { ...actor(req), action: "chain.changed", entityType: "workflow_step", entityId: key, after: { role, hours } });
      return this.done({ key, role: role ?? step.role, hours: hours ?? step.hours });
    });
  }

  async setSod(req: AppRequest, key: string, enabled: boolean) {
    const rule = SOD_RULES.find((r) => r.key === key);
    if (!rule) throw Errors.notFound("Rule");
    if (rule.locked || !rule.built) throw err.locked();
    return this.db.tx(async (q) => {
      await q.query(`insert into sod_settings (key, enabled, updated_by) values ($1,$2,$3) on conflict (key) do update set enabled = excluded.enabled, updated_by = excluded.updated_by, updated_at = now()`, [key, enabled, req.user!.id]);
      await this.audit.append(q, { ...actor(req), action: "sod.changed", entityType: "sod_rule", entityId: key, after: { enabled } });
      return this.done({ key, enabled });
    });
  }
}
