/** HTTP endpoints for the service flow (doc 09): catalogue, Ghazal inquiry, request letters, service rules, crowdfunding switch. */
import { Body, Controller, Get, HttpCode, Param, Patch, Post, Put, Query } from "@nestjs/common";
import { z } from "zod";
import { FACILITY_ROUTES, OFFERED_COLLATERAL, SERVICES } from "@tp/domain";
import { OrgRoute, Req, StaffOnly } from "./common/guards.js";
import { StepUp } from "./common/stepup.js";
import { Idempotent } from "./common/idempotency.js";
import type { AppRequest } from "./common/context.js";
import { parse, zUuid } from "./common/zod.js";
import { ServicesService } from "./services/services.service.js";

const zId = z.object({ id: zUuid });
const zRial = z.string().regex(/^[1-9]\d{0,17}$/, "rials, digits only");
const zText = (min: number, max: number) => z.string().trim().min(min).max(max);
const zService = z.enum(SERVICES);

const zInquiry = z.object({ request_text: zText(20, 3000), interests: z.array(z.enum(FACILITY_ROUTES)).max(7), ghazal_up_to_date: z.literal(true), consent: z.literal(true), change_note: zText(5, 1000).nullable().optional() });
const zLetter = z.object({ subject: zText(3, 300).optional(), amount_rials: zRial.nullable().optional(), collateral_offered: z.array(z.enum(OFFERED_COLLATERAL)).max(5).optional() });
const zProfile = z.object({
  kb_status: z.enum(["yes", "no", "in_progress"]).optional(), activity_field: zText(2, 200).optional(), province: zText(2, 40).optional(),
  sales_last_year: z.string().regex(/^\d{1,18}$/).nullable().optional(), contact_email: z.string().email().max(200).nullable().optional(), heard_from: zText(2, 200).nullable().optional(),
});
const zGhazal = z.object({ kb: zText(2, 100), kb_valid_to: zText(4, 20).optional(), products: zText(2, 1000), stage: zText(2, 100), sales: zText(1, 200).optional(), remarks: zText(1, 2000).optional() });
const zOpened = z.object({ on: z.boolean(), max_rials: zRial.nullable().optional(), note: zText(1, 500).nullable().optional() });
const zDecide = z.object({ decision: z.enum(["open", "decline"]), opened: z.record(z.enum(FACILITY_ROUTES), zOpened).optional(), message: zText(5, 2000) });
const zCap = z.object({ free: zRial, max: zRial });
const zRules = z.object({ band1: zRial, band2: zRial, midExcluded: z.array(z.enum(FACILITY_ROUTES)), caps: z.record(z.enum(FACILITY_ROUTES), zCap), note: zText(2, 500).nullable().optional() });

@Controller()
export class ServicesController {
  constructor(private readonly svc: ServicesService) {}

  // ---------------------------------------------------------------- company
  @Get("services")
  @OrgRoute()
  catalog(@Req() req: AppRequest) { return this.svc.catalog(req); }

  @Get("org/profile")
  @OrgRoute()
  profile(@Req() req: AppRequest) { return this.svc.profile(req); }

  @Put("org/profile")
  @OrgRoute("org_admin")
  setProfile(@Req() req: AppRequest, @Body() body: unknown) { return this.svc.setProfile(req, parse(zProfile, body)); }

  @Get("service-inquiry")
  @OrgRoute()
  myInquiry(@Req() req: AppRequest) { return this.svc.myInquiry(req); }

  @Post("service-inquiry")
  @OrgRoute("org_admin", "preparer", "approver")
  submitInquiry(@Req() req: AppRequest, @Body() body: unknown) {
    const b = parse(zInquiry, body);
    return this.svc.submitInquiry(req, { request_text: b.request_text, interests: b.interests, change_note: b.change_note ?? null });
  }

  @Get("service-requests")
  @OrgRoute()
  requests(@Req() req: AppRequest) { return this.svc.myRequests(req); }

  @Get("service-requests/:id")
  @OrgRoute()
  request(@Req() req: AppRequest, @Param() p: unknown) { return this.svc.myRequest(req, parse(zId, p).id); }

  @Post("service-requests")
  @OrgRoute("org_admin", "preparer", "approver")
  createLetter(@Req() req: AppRequest, @Body() body: unknown) { return this.svc.createLetter(req, parse(z.object({ service: zService }), body).service); }

  @Patch("service-requests/:id")
  @OrgRoute("org_admin", "preparer", "approver")
  updateLetter(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.svc.updateLetter(req, parse(zId, p).id, parse(zLetter, body)); }

  /** The signatory signs the letter (OTP step-up for now; doc 09 D5: Jibit signature once its API is confirmed). */
  @Post("service-requests/:id/sign")
  @HttpCode(200)
  @OrgRoute("org_admin", "approver")
  @StepUp()
  @Idempotent()
  sign(@Req() req: AppRequest, @Param() p: unknown) { return this.svc.signLetter(req, parse(zId, p).id); }

  @Post("service-requests/:id/resolve")
  @HttpCode(200)
  @OrgRoute("org_admin", "approver")
  resolve(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    return this.svc.resolveShort(req, parse(zId, p).id, parse(z.object({ action: z.enum(["reduce", "add_property", "cancel"]) }), body).action);
  }

  // ---------------------------------------------------------------- fund
  @Get("admin/service-rules")
  @StaffOnly("analyst", "credit_manager", "fund_manager", "compliance_officer", "auditor")
  rules() { return this.svc.rules(); }

  @Put("admin/service-rules")
  @StaffOnly("credit_manager", "analyst")
  setRules(@Req() req: AppRequest, @Body() body: unknown) { return this.svc.setRules(req, parse(zRules, body)); }

  @Get("admin/service-inquiries")
  @StaffOnly("analyst", "credit_manager", "fund_manager", "auditor")
  inquiries(@Query() qs: unknown) { return this.svc.staffInquiries(parse(z.object({ status: z.enum(["submitted", "done", "declined"]).optional() }), qs).status); }

  @Get("admin/service-inquiries/:id")
  @StaffOnly("analyst", "credit_manager", "fund_manager", "auditor")
  inquiry(@Param() p: unknown) { return this.svc.staffInquiry(parse(zId, p).id); }

  @Post("admin/service-inquiries/:id/ghazal")
  @HttpCode(200)
  @StaffOnly("analyst", "credit_manager")
  ghazal(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.svc.recordGhazal(req, parse(zId, p).id, parse(zGhazal, body)); }

  @Post("admin/service-inquiries/:id/decision")
  @HttpCode(200)
  @StaffOnly("analyst", "credit_manager")
  decide(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.svc.decideInquiry(req, parse(zId, p).id, parse(zDecide, body)); }

  @Get("admin/service-requests")
  @StaffOnly("analyst", "credit_manager", "fund_manager", "compliance_officer", "auditor")
  staffRequests() { return this.svc.staffRequests(); }

  @Post("admin/orgs/:id/crowdfunding")
  @HttpCode(200)
  @StaffOnly("fund_manager")
  crowdfunding(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    const b = parse(z.object({ enabled: z.boolean(), note: zText(3, 1000) }), body);
    return this.svc.setCrowdfunding(req, parse(zId, p).id, b.enabled, b.note);
  }
}
