/** The guide's progress (doc 11): each person's own, and for the administrators who has finished which lesson. */
import { Body, Controller, Get, Inject, Param, Put } from "@nestjs/common";
import { z } from "zod";
import { GUIDE_KEYS, expandRoles, lessonsFor, practicesFor, tourKey } from "@tp/domain";
import { AccessService } from "../access/access.service.js";
import type { AppRequest } from "../common/context.js";
import { Req, StaffOnly } from "../common/guards.js";
import { parse } from "../common/zod.js";
import { DB, type Db } from "../db/db.js";

const zKey = z.object({ key: z.string().max(60).refine((k) => GUIDE_KEYS.has(k), "unknown guide item") });

@Controller()
export class GuideController {
  constructor(@Inject(DB) private readonly db: Db, private readonly access: AccessService) {}

  @Get("me/guide")
  async mine(@Req() req: AppRequest) {
    return { items: (await this.db.query(`select item as key, state, updated_at from guide_progress where user_id = $1 order by item`, [req.user!.id])).rows };
  }

  /** Repeating is harmless; something finished never goes back to «skipped». */
  @Put("me/guide/:key")
  async mark(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    const { key } = parse(zKey, p), { state } = parse(z.object({ state: z.enum(["done", "skipped"]) }), body);
    const r = await this.db.query(
      `insert into guide_progress (user_id, item, state) values ($1,$2,$3)
       on conflict (user_id, item) do update set updated_at = case when guide_progress.state = 'done' then guide_progress.updated_at else now() end,
         state = case when guide_progress.state = 'done' then 'done' else excluded.state end
       returning item as key, state, updated_at`, [req.user!.id, key, state]);
    return r.rows[0];
  }

  /** Each active staff member with what the guide has for them and what they finished. */
  @Get("admin/guide/progress")
  @StaffOnly("super_admin", "fund_manager")
  async staff() {
    const people = (await this.db.query(
      `select u.id, u.full_name, u.mobile, array_agg(distinct r.role) as roles,
              coalesce((select array_agg(g.item) from guide_progress g where g.user_id = u.id and g.state = 'done'), '{}') as done
         from users u join staff_roles r on r.user_id = u.id and r.revoked_at is null
        where not exists (select 1 from staff_profiles p where p.user_id = u.id and p.suspended_at is not null)
        group by u.id order by u.full_name nulls last, u.mobile`)).rows;
    const matrix = await this.access.matrix();
    return people.map((u: any) => {
      const held = expandRoles(u.roles), caps = matrix.filter((c) => c.effective.some((r) => held.includes(r))).map((c) => c.key);
      const items = [...new Set<string>(u.roles.map(tourKey)), ...lessonsFor(caps).map((l) => l.key), ...practicesFor(caps).map((x) => x.key)];
      return { id: u.id, full_name: u.full_name, mobile: u.mobile, roles: u.roles, items: items.map((key) => ({ key, done: u.done.includes(key) })) };
    });
  }
}
