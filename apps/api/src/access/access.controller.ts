/** Staff administration (doc 09 S11): the super admin and the fund manager by default; the matrix may change that. */
import { Body, Controller, Get, HttpCode, Param, Post, Put } from "@nestjs/common";
import { z } from "zod";
import { Req, StaffOnly } from "../common/guards.js";
import type { AppRequest } from "../common/context.js";
import { parse, zUuid } from "../common/zod.js";
import { AccessService } from "./access.service.js";
import { AccessAdminService } from "./access-admin.service.js";

const ADMIN = ["super_admin", "fund_manager"] as const;
const zDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const zRole = z.string().regex(/^[a-z_0-9]{2,60}$/);
const zUser = z.object({ userId: zUuid });

@Controller()
export class AccessController {
  constructor(private readonly access: AccessService, private readonly admin: AccessAdminService) {}

  /** What the signed-in person may do in the staff app: capabilities, and whom they substitute for today. */
  @Get("me/access")
  async me(@Req() req: AppRequest) {
    const roles = req.user!.staffRoles;
    return { roles, own_roles: req.user!.ownStaffRoles ?? roles, acting_for: req.user!.actingFor ?? [], caps: roles.length ? await this.access.capsOf(roles) : [] };
  }

  @Get("admin/access")
  @StaffOnly(...ADMIN)
  overview() { return this.admin.overview(); }

  @Post("admin/access/staff")
  @StaffOnly(...ADMIN)
  addStaff(@Req() req: AppRequest, @Body() body: unknown) {
    return this.admin.addStaff(req, parse(z.object({ mobile: z.string().regex(/^09\d{9}$/), full_name: z.string().trim().min(2).max(100), roles: z.array(zRole).min(1).max(12) }), body));
  }

  @Put("admin/access/staff/:userId/roles")
  @StaffOnly(...ADMIN)
  setRoles(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.admin.setRoles(req, parse(zUser, p).userId, parse(z.object({ roles: z.array(zRole).max(12) }), body).roles); }

  @Post("admin/access/staff/:userId/suspend")
  @HttpCode(200)
  @StaffOnly(...ADMIN)
  suspend(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.admin.suspend(req, parse(zUser, p).userId, parse(z.object({ reason: z.string().trim().min(3).max(500) }), body).reason, true); }

  @Post("admin/access/staff/:userId/reactivate")
  @HttpCode(200)
  @StaffOnly(...ADMIN)
  reactivate(@Req() req: AppRequest, @Param() p: unknown) { return this.admin.suspend(req, parse(zUser, p).userId, null, false); }

  @Put("admin/access/permissions")
  @StaffOnly(...ADMIN)
  permission(@Req() req: AppRequest, @Body() body: unknown) {
    const b = parse(z.object({ role: zRole, cap: z.string().max(60), granted: z.boolean().nullable() }), body);
    return this.admin.setPermission(req, b.role, b.cap, b.granted);
  }

  @Post("admin/access/roles")
  @StaffOnly(...ADMIN)
  addRole(@Req() req: AppRequest, @Body() body: unknown) {
    const b = parse(z.object({ title: z.string().trim().min(2).max(100), based_on: zRole.nullable() }), body);
    return this.admin.addRole(req, b.title, b.based_on);
  }

  @Post("admin/access/roles/:key/review")
  @HttpCode(200)
  @StaffOnly(...ADMIN)
  reviewRole(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    return this.admin.reviewRole(req, parse(z.object({ key: zRole }), p).key, parse(z.object({ grant: z.array(z.string().max(60)).max(200) }), body).grant);
  }

  @Post("admin/access/substitutions/upload-url")
  @HttpCode(200)
  @StaffOnly(...ADMIN)
  letterUrl(@Req() req: AppRequest, @Body() body: unknown) {
    return this.admin.letterUploadUrl(req, parse(z.object({ filename: z.string().min(1).max(200), mime: z.string().max(120), size: z.number().int().positive().max(20 * 1024 * 1024) }), body));
  }

  @Post("admin/access/substitutions/upload-complete")
  @HttpCode(200)
  @StaffOnly(...ADMIN)
  letterDone(@Body() body: unknown) { const b = parse(z.object({ document_id: zUuid, sha256: z.string().regex(/^[0-9a-f]{64}$/) }), body); return this.admin.letterUploadComplete(b.document_id, b.sha256); }

  @Get("admin/access/substitutions/:id/letter")
  @StaffOnly(...ADMIN)
  letter(@Param() p: unknown) { return this.admin.letterLink(parse(z.object({ id: zUuid }), p).id); }

  @Post("admin/access/substitutions")
  @StaffOnly(...ADMIN)
  addSub(@Req() req: AppRequest, @Body() body: unknown) {
    return this.admin.addSubstitution(req, parse(z.object({ absent_user_id: zUuid, substitute_user_id: zUuid, from_date: zDate, to_date: zDate, letter_document_id: zUuid, note: z.string().trim().max(500).nullish() }), body));
  }

  @Post("admin/access/substitutions/:id/end")
  @HttpCode(200)
  @StaffOnly(...ADMIN)
  endSub(@Req() req: AppRequest, @Param() p: unknown) { return this.admin.endSubstitution(req, parse(z.object({ id: zUuid }), p).id); }

  @Put("admin/access/chains/:key")
  @StaffOnly(...ADMIN)
  chain(@Req() req: AppRequest, @Param("key") key: string, @Body() body: unknown) {
    const b = parse(z.object({ role: zRole.nullable(), hours: z.number().int().min(1).max(2000).nullable() }), body);
    return this.admin.setChain(req, key, b.role, b.hours);
  }

  @Put("admin/access/sod/:key")
  @StaffOnly(...ADMIN)
  sod(@Req() req: AppRequest, @Param("key") key: string, @Body() body: unknown) { return this.admin.setSod(req, key, parse(z.object({ enabled: z.boolean() }), body).enabled); }
}
