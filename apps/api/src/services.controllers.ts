/** HTTP endpoints for the service flow (doc 09): catalogue, Ghazal inquiry, request letters, service rules, crowdfunding switch. */
import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Query } from "@nestjs/common";
import { z } from "zod";
import { IMPROVER_KINDS, VP_DOCS, CONSULT_MODES, CONSULT_SLOTS, CONSULT_TOPICS, FACILITY_ROUTES, INVESTMENT_DECISIONS, INVESTMENT_STAGES, OFFERED_COLLATERAL, SERVICES } from "@tp/domain";
import { OrgRoute, Req, StaffOnly } from "./common/guards.js";
import { StepUp } from "./common/stepup.js";
import { Idempotent } from "./common/idempotency.js";
import type { AppRequest } from "./common/context.js";
import { parse, zUuid } from "./common/zod.js";
import { ApiError } from "./common/errors.js";
import { ServicesService } from "./services/services.service.js";
import { InvestmentsService } from "./services/investments.service.js";
import { WorksheetsService } from "./services/worksheets.service.js";
import { ConsultationsService } from "./services/consultations.service.js";
import { VpService } from "./services/vp.service.js";
import { zContractInput, zFrameworkInput } from "./contracts.controllers.js";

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
const zRules = z.object({ band1: zRial, band2: zRial, midExcluded: z.array(z.enum(FACILITY_ROUTES)), caps: z.record(z.enum(FACILITY_ROUTES), zCap), visitReuseMonths: z.number().int().min(0).max(24).optional(), note: zText(2, 500).nullable().optional() });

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
  @Idempotent()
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
  @Idempotent()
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
  @Idempotent()
  resolve(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    return this.svc.resolveShort(req, parse(zId, p).id, parse(z.object({ action: z.enum(["reduce", "add_property", "cancel"]) }), body).action);
  }

  // ---------------------------------------------------------------- fund
  @Get("admin/service-rules")
  @StaffOnly("analyst", "credit_manager", "fund_manager", "compliance_officer", "auditor")
  rules() { return this.svc.rules(); }

  @Get("admin/service-rules/history")
  @StaffOnly("analyst", "credit_manager", "fund_manager", "compliance_officer", "auditor")
  rulesHistory() { return this.svc.rulesHistory(); }

  @Get("admin/service-rates")
  @StaffOnly("analyst", "credit_manager", "fund_manager", "finance_officer", "compliance_officer", "auditor")
  rates() { return this.svc.ratesHistory(); }

  @Put("admin/service-rates")
  @StaffOnly("fund_manager")
  @StepUp()
  setRates(@Req() req: AppRequest, @Body() body: unknown) {
    const b = parse(z.object({ bps: z.record(z.string(), z.number().int()), note: zText(2, 500).nullable().optional() }), body);
    return this.svc.setRates(req, b);
  }

  @Get("admin/param-changes")
  @StaffOnly("analyst", "credit_manager", "fund_manager", "compliance_officer", "auditor")
  paramChanges() { return this.svc.paramChanges(); }

  /** The second approver of a proposed rules or rates change; the service checks they own that parameter. */
  @Post("admin/param-changes/:id/decision")
  @HttpCode(200)
  @StaffOnly("analyst", "credit_manager", "fund_manager")
  @StepUp()
  @Idempotent()
  decideParam(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    const b = parse(z.object({ approve: z.boolean(), note: z.string().trim().max(500).nullish() }), body);
    return this.svc.decideParamChange(req, parse(zId, p).id, b.approve, b.note ?? null);
  }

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
  @Idempotent()
  ghazal(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.svc.recordGhazal(req, parse(zId, p).id, parse(zGhazal, body)); }

  @Post("admin/service-inquiries/:id/decision")
  @HttpCode(200)
  @StaffOnly("analyst", "credit_manager")
  @Idempotent()
  decide(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.svc.decideInquiry(req, parse(zId, p).id, parse(zDecide, body)); }

  @Get("admin/service-requests")
  @StaffOnly("analyst", "technical_expert", "credit_manager", "fund_manager", "compliance_officer", "auditor", "finance_officer", "finance_manager")
  staffRequests() { return this.svc.staffRequests(); }

  @Post("admin/orgs/:id/crowdfunding")
  @HttpCode(200)
  @StaffOnly("fund_manager")
  @Idempotent()
  crowdfunding(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    const b = parse(z.object({ enabled: z.boolean(), note: zText(3, 1000) }), body);
    return this.svc.setCrowdfunding(req, parse(zId, p).id, b.enabled, b.note);
  }
}

const zInvestment = z.object({ title: zText(3, 200), summary: zText(30, 4000), stage: z.enum(INVESTMENT_STAGES), amount_rials: zRial });

/** Investment requests (doc 09 D7): the company introduces a project; the fund decides one of four outcomes. */
@Controller()
export class InvestmentsController {
  constructor(private readonly svc: InvestmentsService) {}

  @Get("investment-requests")
  @OrgRoute()
  mine(@Req() req: AppRequest) { return this.svc.mine(req); }

  @Post("investment-requests")
  @OrgRoute("org_admin", "preparer", "approver")
  @Idempotent()
  create(@Req() req: AppRequest, @Body() body: unknown) { return this.svc.create(req, parse(zInvestment, body)); }

  @Post("investment-requests/:id/resubmit")
  @HttpCode(200)
  @OrgRoute("org_admin", "preparer", "approver")
  @Idempotent()
  resubmit(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.svc.resubmit(req, parse(zId, p).id, parse(z.object({ note: zText(5, 2000) }), body).note); }

  @Post("investment-requests/:id/withdraw")
  @HttpCode(200)
  @OrgRoute("org_admin", "approver")
  @Idempotent()
  withdraw(@Req() req: AppRequest, @Param() p: unknown) { return this.svc.withdraw(req, parse(zId, p).id); }

  @Get("admin/investment-requests")
  @StaffOnly("tokenisation_officer", "fund_manager", "credit_manager", "auditor")
  list(@Query() qs: unknown) { return this.svc.staffList(parse(z.object({ status: z.string().max(20).optional() }), qs).status); }

  @Get("admin/investment-requests/:id")
  @StaffOnly("tokenisation_officer", "fund_manager", "credit_manager", "auditor")
  one(@Param() p: unknown) { return this.svc.staffOne(parse(zId, p).id); }

  @Post("admin/investment-requests/:id/recommend")
  @HttpCode(200)
  @StaffOnly("tokenisation_officer")
  @Idempotent()
  recommend(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.svc.recommend(req, parse(zId, p).id, parse(z.object({ note: zText(5, 2000) }), body).note); }

  /** more_docs / scoring / rejected: the tokenisation officer or the fund manager; crowdfunding: the fund manager only. */
  @Post("admin/investment-requests/:id/decision")
  @HttpCode(200)
  @StaffOnly("tokenisation_officer", "fund_manager")
  @Idempotent()
  decide(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    const b = parse(z.object({ decision: z.enum(INVESTMENT_DECISIONS), note: zText(5, 2000) }), body);
    return this.svc.decide(req, parse(zId, p).id, b.decision, b.note);
  }
}

const zIssues = z.array(z.object({ key: z.string().max(60).nullish(), msg: zText(3, 500) })).max(30);
const zDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const zCoef = z.number().gt(0).lte(1);

/** Worksheets and their review (doc 09 S21–S24). */
@Controller()
export class WorksheetsController {
  constructor(private readonly svc: WorksheetsService) {}

  @Get("service-requests/:id/worksheet")
  @OrgRoute()
  get(@Req() req: AppRequest, @Param() p: unknown) { return this.svc.get(req, parse(zId, p).id); }

  /** The whole worksheet (a JSON document checked by @tp/domain/worksheets); saved as a draft. */
  @Put("service-requests/:id/worksheet")
  @OrgRoute("org_admin", "preparer", "approver")
  save(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    const b = parse(z.object({ worksheet: z.record(z.string(), z.unknown()) }), body);
    if (JSON.stringify(b.worksheet).length > 200_000) throw new ApiError(413, "TOO_LARGE", "The worksheet is too large", "حجم کاربرگ بیش از حد مجاز است.");
    return this.svc.save(req, parse(zId, p).id, b.worksheet as any);
  }

  @Post("service-requests/:id/buyer-invite")
  @HttpCode(200)
  @OrgRoute("org_admin", "preparer", "approver")
  @Idempotent()
  invite(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.svc.inviteBuyer(req, parse(zId, p).id, parse(z.object({ mobile: z.string().regex(/^09\d{9}$/) }), body).mobile); }

  @Post("service-requests/:id/submit")
  @HttpCode(200)
  @OrgRoute("org_admin", "approver")
  @StepUp()
  @Idempotent()
  submit(@Req() req: AppRequest, @Param() p: unknown) { return this.svc.submit(req, parse(zId, p).id); }

  @Post("service-requests/:id/commitments/sign")
  @HttpCode(200)
  @OrgRoute("org_admin", "approver")
  @StepUp()
  @Idempotent()
  sign(@Req() req: AppRequest, @Param() p: unknown) { return this.svc.signCommitments(req, parse(zId, p).id); }

  @Get("admin/service-requests/:id")
  @StaffOnly("analyst", "technical_expert", "credit_manager", "fund_manager", "compliance_officer", "auditor", "finance_officer", "finance_manager")
  staffGet(@Param() p: unknown) { return this.svc.staffGet(parse(zId, p).id); }

  @Get("admin/service-requests/:id/files/:docId/:action")
  @StaffOnly("analyst", "technical_expert", "credit_manager", "fund_manager", "compliance_officer", "auditor")
  openFile(@Req() req: AppRequest, @Param() p: unknown) {
    const { id, docId, action } = parse(z.object({ id: zUuid, docId: zUuid, action: z.enum(["view", "download"]) }), p);
    return this.svc.openFile(req, id, docId, action);
  }

  @Post("admin/service-requests/:id/screening")
  @HttpCode(200)
  @StaffOnly("analyst")
  @Idempotent()
  screening(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    return this.svc.screening(req, parse(zId, p).id, parse(z.object({ outcome: z.enum(["pass", "return", "reject"]), note: z.string().trim().max(2000).nullish(), issues: zIssues.optional() }), body));
  }

  @Post("admin/service-requests/:id/limit-check")
  @HttpCode(200)
  @StaffOnly("analyst")
  @Idempotent()
  limitCheck(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    return this.svc.limitCheck(req, parse(zId, p).id, parse(z.object({ ra: zCoef, re: zCoef, reason: zText(5, 2000) }), body));
  }

  /** Marks the request as settling an older facility, or clears the mark (doc 10 C31). */
  @Post("admin/service-requests/:id/settles")
  @HttpCode(200)
  @StaffOnly("analyst")
  @Idempotent()
  settles(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    return this.svc.setSettles(req, parse(zId, p).id, parse(z.object({ request_id: z.string().uuid().nullable(), amount: z.string().regex(/^[1-9]\d{0,17}$/).nullish() }).refine((x) => !x.request_id || !!x.amount, "amount is required"), body));
  }

  @Post("admin/service-requests/:id/reject")
  @HttpCode(200)
  @StaffOnly("analyst", "technical_expert", "credit_manager")
  @Idempotent()
  rejectAt(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.svc.rejectAt(req, parse(zId, p).id, parse(z.object({ reason: zText(5, 2000) }), body).reason); }

  @Post("admin/service-requests/:id/visit")
  @HttpCode(200)
  @StaffOnly("analyst", "technical_expert")
  @Idempotent()
  visit(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    return this.svc.visit(req, parse(zId, p).id, parse(z.object({ reuse: z.boolean().optional(), visit_date: zDate.optional(), findings: z.string().trim().max(4000).optional() }), body));
  }

  @Post("admin/service-requests/:id/predefense")
  @HttpCode(200)
  @StaffOnly("analyst", "credit_manager")
  @Idempotent()
  predefense(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    return this.svc.predefense(req, parse(zId, p).id, parse(z.object({ outcome: z.enum(["pass", "return", "reject"]), meeting_on: zDate, note: z.string().trim().max(2000).nullish(), issues: zIssues.optional() }), body));
  }

  @Post("admin/service-requests/:id/committee")
  @HttpCode(200)
  @StaffOnly("fund_manager")
  @Idempotent()
  committee(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    return this.svc.committee(req, parse(zId, p).id, parse(z.object({
      decision: z.enum(["approve", "reject"]), meeting_on: zDate, approved_amount: zRial.optional(), collateral: z.array(zText(2, 200)).max(10).optional(),
      commitments: z.array(zText(3, 500)).max(20).optional(), conditions: z.string().trim().max(2000).nullish(), note: z.string().trim().max(2000).nullish(),
      contract: zContractInput.optional(), framework: zFrameworkInput.optional(), use_framework: z.boolean().optional(),
    }), body) as any);
  }

  @Post("admin/service-requests/:id/innov")
  @HttpCode(200)
  @StaffOnly("credit_manager", "fund_manager")
  @Idempotent()
  innov(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    return this.svc.innov(req, parse(zId, p).id, parse(z.object({ approved: z.boolean(), letter_no: zText(1, 100), note: z.string().trim().max(2000).nullish() }), body));
  }

  @Post("admin/service-requests/:id/complete")
  @HttpCode(200)
  @StaffOnly("credit_manager", "fund_manager")
  @Idempotent()
  complete(@Req() req: AppRequest, @Param() p: unknown) { return this.svc.complete(req, parse(zId, p).id); }
}


const CONSULT_STAFF = ["analyst", "technical_expert", "credit_manager", "fund_manager", "tokenisation_officer", "auditor"] as const;
const HOLIDAY_ADMIN = ["super_admin", "fund_manager", "credit_manager"] as const;
const zDay = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) });
const one = <T extends readonly (readonly [string, string])[]>(x: T) => x.map((p) => p[0]) as unknown as [T[number][0], ...T[number][0][]];

/** Consultation on the fund's calendar and the official holidays (doc 09 S27). */
@Controller()
export class ConsultationsController {
  constructor(private readonly svc: ConsultationsService) {}

  @Get("consultations/availability")
  @OrgRoute()
  availability() { return this.svc.availability(); }

  @Get("consultations")
  @OrgRoute()
  mine(@Req() req: AppRequest) { return this.svc.mine(req); }

  @Post("consultations")
  @OrgRoute()
  @Idempotent()
  book(@Req() req: AppRequest, @Body() body: unknown) {
    const b = parse(z.object({
      date: zDay.shape.date, slot: z.enum(one(CONSULT_SLOTS)), mode: z.enum(one(CONSULT_MODES)), topic: z.enum(one(CONSULT_TOPICS)),
      note: z.string().trim().max(500).nullish(),
    }), body);
    return this.svc.book(req, b as any);
  }

  @Post("consultations/:id/cancel")
  @HttpCode(200)
  @OrgRoute()
  @Idempotent()
  cancelMine(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    return this.svc.cancelMine(req, parse(zId, p).id, parse(z.object({ reason: z.string().trim().max(500).nullish() }), body ?? {}).reason ?? null);
  }

  @Get("admin/consultations")
  @StaffOnly(...CONSULT_STAFF)
  staffList(@Query() qs: unknown) { return this.svc.staffList(parse(z.object({ status: z.enum(["requested", "confirmed", "done", "no_show", "cancelled"]).optional() }), qs).status); }

  @Post("admin/consultations/:id/confirm")
  @HttpCode(200)
  @StaffOnly("analyst", "technical_expert", "credit_manager", "fund_manager", "tokenisation_officer")
  @Idempotent()
  confirm(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.svc.confirm(req, parse(zId, p).id, parse(z.object({ note: z.string().trim().max(500).nullish() }), body ?? {}).note ?? null); }

  @Post("admin/consultations/:id/cancel")
  @HttpCode(200)
  @StaffOnly("analyst", "technical_expert", "credit_manager", "fund_manager", "tokenisation_officer")
  @Idempotent()
  cancel(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.svc.cancel(req, parse(zId, p).id, parse(z.object({ reason: zText(5, 500) }), body).reason); }

  @Post("admin/consultations/:id/close")
  @HttpCode(200)
  @StaffOnly("analyst", "technical_expert", "credit_manager", "fund_manager", "tokenisation_officer")
  @Idempotent()
  close(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    const b = parse(z.object({ outcome: z.enum(["done", "no_show"]), note: z.string().trim().max(2000).nullish() }), body);
    return this.svc.close(req, parse(zId, p).id, b.outcome, b.note ?? null);
  }

  @Get("admin/holidays")
  @StaffOnly(...CONSULT_STAFF, "super_admin", "compliance_officer")
  holidays() { return this.svc.holidays(); }

  @Put("admin/holidays/:date")
  @StaffOnly(...HOLIDAY_ADMIN)
  setHoliday(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.svc.setHoliday(req, parse(zDay, p).date, parse(z.object({ title: zText(2, 200) }), body).title); }

  @Delete("admin/holidays/:date")
  @StaffOnly(...HOLIDAY_ADMIN)
  deleteHoliday(@Req() req: AppRequest, @Param() p: unknown) { return this.svc.deleteHoliday(req, parse(zDay, p).date); }
}

const VP_STAFF = ["analyst", "credit_manager"] as const;
const VP_READ = ["analyst", "credit_manager", "fund_manager", "compliance_officer", "auditor"] as const;
const zNid = z.string().regex(/^\d{11}$/);

/** Letters of the Vice Presidency for Science and Technology (doc 09 S28). */
@Controller()
export class VpController {
  constructor(private readonly svc: VpService) {}

  // ---------------------------------------------------------------- fund
  @Post("admin/vp-letters/upload-url")
  @HttpCode(200)
  @StaffOnly(...VP_STAFF)
  uploadUrl(@Req() req: AppRequest, @Body() body: unknown) {
    return this.svc.uploadUrl(req, parse(z.object({ filename: z.string().min(1).max(200), mime: z.string().max(120), size: z.number().int().positive().max(20 * 1024 * 1024) }), body));
  }

  @Post("admin/vp-letters/upload-complete")
  @HttpCode(200)
  @StaffOnly(...VP_STAFF)
  uploadComplete(@Body() body: unknown) {
    const b = parse(z.object({ document_id: zUuid, sha256: z.string().regex(/^[0-9a-f]{64}$/) }), body);
    return this.svc.uploadComplete(b.document_id, b.sha256);
  }

  @Post("admin/vp-letters")
  @StaffOnly(...VP_STAFF)
  @Idempotent()
  register(@Req() req: AppRequest, @Body() body: unknown) {
    return this.svc.register(req, parse(z.object({
      national_id: zNid, letter_no: zText(1, 60), letter_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), service: zService, amount_rials: zRial,
      mode: z.enum(["limit", "specified"]), improver_required: z.boolean(), improver_note: z.string().trim().max(500).nullish(), letter_document_id: zUuid,
      contract_type: z.enum(["jo'ale", "qard"]).optional(), with_guarantor: z.boolean().optional(),
    }), body));
  }

  @Get("admin/vp-letters")
  @StaffOnly(...VP_READ)
  list() { return this.svc.list(); }

  @Get("admin/vp-letters/:id")
  @StaffOnly(...VP_READ)
  get(@Param() p: unknown) { return this.svc.get(parse(zId, p).id); }

  @Post("admin/vp-letters/:id/short")
  @HttpCode(200)
  @StaffOnly(...VP_STAFF)
  @Idempotent()
  short(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    const b = parse(z.object({ decision: z.enum(["approve", "return"]), note: z.string().trim().max(2000).nullish() }), body);
    return this.svc.shortDecision(req, parse(zId, p).id, b.decision, b.note ?? null);
  }

  @Post("admin/vp-letters/:id/improver")
  @HttpCode(200)
  @StaffOnly(...VP_STAFF)
  @Idempotent()
  improver(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    const b = parse(z.object({ decision: z.enum(["accept", "return"]), note: z.string().trim().max(2000).nullish() }), body);
    return this.svc.improverDecision(req, parse(zId, p).id, b.decision, b.note ?? null);
  }

  @Post("admin/vp-letters/:id/cancel")
  @HttpCode(200)
  @StaffOnly(...VP_STAFF)
  @Idempotent()
  cancel(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.svc.cancel(req, parse(zId, p).id, parse(z.object({ reason: zText(5, 1000) }), body).reason); }

  @Post("admin/vp-letters/:id/notice")
  @HttpCode(200)
  @StaffOnly("analyst", "credit_manager", "fund_manager")
  @Idempotent()
  notice(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    const b = parse(z.object({ signed: z.boolean(), sent: z.boolean(), ref: z.string().trim().max(100).nullish() }), body);
    return this.svc.notice(req, parse(zId, p).id, { signed: b.signed, sent: b.sent, ref: b.ref ?? null });
  }

  @Get("admin/vp-letters/:id/files/:docId/:action")
  @StaffOnly(...VP_READ)
  staffFile(@Req() req: AppRequest, @Param() p: unknown) {
    const { id, docId, action } = parse(z.object({ id: zUuid, docId: zUuid, action: z.enum(["view", "download"]) }), p);
    return this.svc.openFile(req, id, docId, action);
  }

  // ---------------------------------------------------------------- company
  @Get("vp-letters")
  @OrgRoute()
  mine(@Req() req: AppRequest) { return this.svc.mine(req); }

  @Get("vp-letters/:id/letter/:action")
  @OrgRoute()
  letter(@Req() req: AppRequest, @Param() p: unknown) {
    const { id, action } = parse(z.object({ id: zUuid, action: z.enum(["view", "download"]) }), p);
    return this.svc.letterFor(req, id, action);
  }

  @Put("vp-letters/:id/short")
  @OrgRoute("org_admin", "preparer", "approver")
  saveShort(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    const keys = VP_DOCS.map((d) => d[0]) as [string, ...string[]];
    return this.svc.saveShort(req, parse(zId, p).id, parse(z.object({ docs: z.record(z.enum(keys), zUuid) }), body).docs);
  }

  @Post("vp-letters/:id/short/submit")
  @HttpCode(200)
  @OrgRoute("org_admin", "approver")
  @StepUp()
  @Idempotent()
  submitShort(@Req() req: AppRequest, @Param() p: unknown) { return this.svc.submitShort(req, parse(zId, p).id); }

  @Post("vp-letters/:id/improver")
  @HttpCode(200)
  @OrgRoute("org_admin", "preparer", "approver")
  @Idempotent()
  submitImprover(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    const kinds = IMPROVER_KINDS.map((k) => k[0]) as [string, ...string[]];
    return this.svc.submitImprover(req, parse(zId, p).id, parse(z.object({ name: zText(2, 200), nid: z.string().regex(/^\d{10,11}$/), kind: z.enum(kinds), document_id: zUuid }), body));
  }

  @Post("vp-letters/:id/start")
  @HttpCode(200)
  @OrgRoute("org_admin", "preparer", "approver")
  @Idempotent()
  start(@Req() req: AppRequest, @Param() p: unknown) { return this.svc.start(req, parse(zId, p).id); }
}
