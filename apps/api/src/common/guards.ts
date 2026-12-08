import { CanActivate, ExecutionContext, Inject, Injectable, SetMetadata, createParamDecorator } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { jwtVerify } from "jose";
import { DB, type Db } from "../db/db.js";
import { CONFIG } from "./tokens.js";
import type { AppConfig } from "../config.js";
import { ApiError, Errors } from "./errors.js";
import { UUID_RE } from "./ids.js";
// Nest's route metadata keys (@nestjs/common/constants)
const PATH_METADATA = "path", METHOD_METADATA = "method";
import { RequestMethod } from "@nestjs/common";
import { allowedRoles, loadAccess } from "../access/access.service.js";
import type { AppRequest, OrgRole, StaffRole } from "./context.js";

export const PUBLIC = "tp:public";
export const ORG_ROLES = "tp:orgRoles";
export const STAFF_ROLES = "tp:staffRoles";
export const NEEDS_ORG = "tp:needsOrg";

/** Route needs no login. */
export const Public = () => SetMetadata(PUBLIC, true);
/** Route runs in the active org (X-Org-Id) and requires one of these member roles (empty = any active member). */
export const OrgRoute = (...roles: OrgRole[]) => SetMetadata(ORG_ROLES, roles);
/** Route requires one of these staff roles. */
export const StaffOnly = (...roles: StaffRole[]) => SetMetadata(STAFF_ROLES, roles);

export const Req = createParamDecorator((_: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest<AppRequest>());

/**
 * One global guard, in order: authentication → staff roles → org membership/roles.
 * Org scoping lives here so no controller can forget it.
 */
@Injectable()
export class AccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly cfg: AppConfig,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC, targets)) return true;
    const req = ctx.switchToHttp().getRequest<AppRequest>();

    // ---- authentication: bearer JWT + live session + active user + device not revoked
    const auth = req.headers.authorization;
    if (!auth?.startsWith("Bearer ")) throw Errors.unauthenticated();
    let claims: { sub?: string; sid?: string; did?: string };
    try {
      claims = (await jwtVerify(auth.slice(7), this.cfg.jwtSecret, { algorithms: ["HS256"], issuer: "tp-api" })).payload as any;
    } catch {
      throw Errors.unauthenticated();
    }
    const { rows } = await this.db.query(
      `select u.id, u.mobile, u.email, u.shahkar_status, u.status, s.revoked_at, s.expires_at, d.revoked_at as device_revoked_at,
              coalesce((select array_agg(role) from staff_roles r where r.user_id = u.id and r.revoked_at is null), '{}') as staff_roles,
              exists (select 1 from staff_profiles p where p.user_id = u.id and p.suspended_at is not null) as suspended,
              coalesce((select json_agg(json_build_object('user_id', x.absent_user_id,
                  'roles', coalesce((select array_agg(role) from staff_roles r2 where r2.user_id = x.absent_user_id and r2.revoked_at is null), '{}')))
                from substitutions x
                where x.substitute_user_id = u.id and x.ended_at is null
                  and (now() at time zone 'Asia/Tehran')::date between x.from_date and x.to_date
                  and not exists (select 1 from staff_profiles p2 where p2.user_id = x.absent_user_id and p2.suspended_at is not null)), '[]') as acting_for
       from sessions s join users u on u.id = s.user_id join user_devices d on d.id = s.device_id
       where s.id = $1 and u.id = $2`,
      [claims.sid, claims.sub],
    );
    const r = rows[0];
    if (!r || r.revoked_at || r.device_revoked_at || new Date(r.expires_at) < new Date() || r.status !== "active") throw Errors.unauthenticated();
    req.user = {
      id: r.id,
      sessionId: claims.sid!,
      deviceId: claims.did!,
      mobile: r.mobile,
      email: r.email,
      shahkarStatus: r.shahkar_status,
      staffRoles: [],
    };
    // مدیر اعتبارات leads the analysts: every analyst permission comes with the role. A suspended person has no staff roles.
    const expand = (x: string[]) => (x.includes("credit_manager") && !x.includes("analyst") ? [...x, "analyst"] : x) as StaffRole[];
    const own = r.suspended ? [] : expand(r.staff_roles ?? []);
    const acting = (r.suspended ? [] : (r.acting_for ?? [])).map((a: any) => ({ user_id: a.user_id, roles: expand(a.roles ?? []) }));
    req.user.ownStaffRoles = own;
    req.user.actingFor = acting;
    req.user.staffRoles = [...new Set([...own, ...acting.flatMap((a: any) => a.roles)])] as StaffRole[];

    // ---- staff routes
    const staff = this.reflector.getAllAndOverride<StaffRole[] | undefined>(STAFF_ROLES, targets);
    if (staff) {
      // the permission matrix (doc 09 S11) changes the route's built-in roles for its capability
      const h = ctx.getHandler(), c = ctx.getClass();
      const path = [Reflect.getMetadata(PATH_METADATA, c) ?? "", Reflect.getMetadata(PATH_METADATA, h) ?? ""].filter(Boolean).join("/").replace(/^\/+/, "");
      const method = RequestMethod[Reflect.getMetadata(METHOD_METADATA, h) as number];
      const allowed = allowedRoles(await loadAccess(this.db), method, path, staff);
      if (own.some((x) => allowed.has(x))) req.user.onBehalfOf = null;
      else {
        const via = acting.find((a: any) => a.roles.some((x: string) => allowed.has(x)));
        if (!via) throw Errors.forbidden("Staff role required");
        req.user.onBehalfOf = via.user_id; // a substitute acting for the absent person
      }
    }

    // ---- org routes
    const orgRoles = this.reflector.getAllAndOverride<OrgRole[] | undefined>(ORG_ROLES, targets);
    if (orgRoles) {
      const orgId = req.headers["x-org-id"];
      if (typeof orgId !== "string" || !UUID_RE.test(orgId))
        throw new ApiError(400, "ORG_HEADER_REQUIRED", "X-Org-Id header required", "سازمان فعال مشخص نشده است.");
      const m = await this.db.query(
        `select m.id as member_id, m.role, o.status, o.single_user_mode
         from org_members m join orgs o on o.id = m.org_id
         where m.org_id = $1 and m.user_id = $2 and m.status = 'active'`,
        [orgId, req.user.id],
      );
      const row = m.rows[0];
      // Not a member → 404, so org IDs cannot be probed.
      if (!row || row.status === "closed") throw Errors.notFound("Organisation");
      req.org = { id: orgId, status: row.status, singleUserMode: row.single_user_mode, memberId: row.member_id, role: row.role };
      if (orgRoles.length && !orgRoles.includes(row.role))
        throw new ApiError(403, "ORG_ROLE_REQUIRED", `Requires role: ${orgRoles.join(" | ")}`, "نقش شما در سازمان اجازه این کار را نمی‌دهد.");
    }
    return true;
  }
}
