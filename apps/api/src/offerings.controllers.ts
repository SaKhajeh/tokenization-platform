/** Crowdfunding offerings and subscriptions (doc 09 S14–S16). */
import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query } from "@nestjs/common";
import { z } from "zod";
import { FUND_SERVICES, type FundService } from "@tp/domain";
import { OrgRoute, Req, StaffOnly } from "./common/guards.js";
import { StepUp } from "./common/stepup.js";
import { Idempotent } from "./common/idempotency.js";
import type { AppRequest } from "./common/context.js";
import { parse, zUuid } from "./common/zod.js";
import { OfferingsService } from "./offerings/offerings.service.js";
import { IssuanceService } from "./offerings/issuance.service.js";

const zId = z.object({ id: zUuid });
const zCode = z.object({ code: z.string().regex(/^TP\d{4}-\d{3,}$/) });
const zRial = z.string().regex(/^[1-9]\d{0,17}$/, "rials, digits only");
const zRate = z.string().regex(/^0?\.\d{1,6}$/, "annual rate as a decimal, e.g. 0.24");
const zDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const zText = (min: number, max: number) => z.string().trim().min(min).max(max);
const zUnits = z.string().regex(/^[1-9]\d{0,12}$/);
const zTerms = z.object({
  face_value_per_unit: zRial, target_amount: zRial, min_amount: zRial.nullable(), under_subscription_rule: z.enum(["all_or_nothing", "keep_raised"]),
  investor_rate: zRate, applicant_rate: zRate, duration_days: z.number().int(), subscription_open_on: zDate, subscription_close_on: zDate,
  close_on_target: z.boolean(), min_units_per_org: z.number().int(), max_units_per_org: z.number().int().nullable(),
  fund_services: z.array(z.enum(Object.keys(FUND_SERVICES) as [FundService, ...FundService[]])).max(5).refine((a) => new Set(a).size === a.length).optional(),
  repayment_order: z.literal("investors_first").optional(), // sent back as read; the server sets it
}).strict();
const zSeries = z.object({ title: zText(3, 200), summary: zText(30, 4000), terms: zTerms });

@Controller()
export class OfferingsController {
  constructor(private readonly svc: OfferingsService, private readonly iss: IssuanceService) {}

  // ---------------------------------------------------------------- company
  @Get("opportunities")
  @OrgRoute()
  list(@Req() req: AppRequest) { return this.svc.opportunities(req); }

  @Get("opportunities/:code")
  @OrgRoute()
  one(@Req() req: AppRequest, @Param() p: unknown) { return this.svc.opportunity(req, parse(zCode, p).code); }

  @Post("subscriptions/quote")
  @HttpCode(200)
  @OrgRoute()
  quote(@Req() req: AppRequest, @Body() body: unknown) {
    const b = parse(z.object({ series_code: zCode.shape.code, units: zUnits }), body);
    return this.svc.quote(req, b.series_code, BigInt(b.units));
  }

  @Post("subscriptions")
  @OrgRoute("org_admin", "preparer", "approver")
  @Idempotent()
  subscribe(@Req() req: AppRequest, @Body() body: unknown) {
    const b = parse(z.object({ series_code: zCode.shape.code, units: zUnits, terms_hash: z.string().min(10).max(100), accept_terms: z.boolean(), accept_risk: z.boolean(), accept_fund_income: z.boolean().default(false) }), body);
    return this.svc.subscribe(req, { ...b, units: BigInt(b.units) });
  }

  @Get("subscriptions")
  @OrgRoute()
  mine(@Req() req: AppRequest) { return this.svc.mySubscriptions(req); }

  @Post("subscriptions/:id/approve")
  @HttpCode(200)
  @OrgRoute("org_admin", "approver")
  @StepUp()
  @Idempotent()
  approve(@Req() req: AppRequest, @Param() p: unknown) { return this.svc.approve(req, parse(zId, p).id); }

  @Post("subscriptions/:id/cancel")
  @HttpCode(200)
  @OrgRoute("org_admin", "approver")
  @Idempotent()
  cancel(@Req() req: AppRequest, @Param() p: unknown) { return this.svc.cancelSubscription(req, parse(zId, p).id); }

  // ---------------------------------------------------------------- fund
  @Get("admin/series")
  @StaffOnly("tokenisation_officer", "fund_manager", "compliance_officer", "finance_officer", "auditor")
  staffList(@Query() qs: unknown) { return this.svc.staffList(parse(z.object({ status: z.string().max(40).optional() }), qs).status); }

  @Get("admin/series/:id")
  @StaffOnly("tokenisation_officer", "fund_manager", "compliance_officer", "finance_officer", "auditor")
  async staffOne(@Param() p: unknown) {
    const id = parse(zId, p).id;
    return { ...(await this.svc.staffGet(id)), issuance: await this.iss.staffDetail(id) };
  }

  @Post("admin/applications/:id/series")
  @StaffOnly("tokenisation_officer")
  @Idempotent()
  create(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.svc.create(req, parse(zId, p).id, parse(zSeries, body)); }

  @Patch("admin/series/:id")
  @StaffOnly("tokenisation_officer")
  update(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.svc.update(req, parse(zId, p).id, parse(zSeries, body)); }

  @Post("admin/series/:id/submit")
  @HttpCode(200)
  @StaffOnly("tokenisation_officer")
  @Idempotent()
  submit(@Req() req: AppRequest, @Param() p: unknown) { return this.svc.submit(req, parse(zId, p).id); }

  @Post("admin/series/:id/return")
  @HttpCode(200)
  @StaffOnly("fund_manager")
  @Idempotent()
  ret(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.svc.returnToOfficer(req, parse(zId, p).id, parse(z.object({ note: zText(5, 2000) }), body).note); }

  @Post("admin/series/:id/publish")
  @HttpCode(200)
  @StaffOnly("fund_manager")
  @Idempotent()
  publish(@Req() req: AppRequest, @Param() p: unknown) { return this.svc.publish(req, parse(zId, p).id); }

  @Post("admin/series/:id/close")
  @HttpCode(200)
  @StaffOnly("fund_manager")
  @Idempotent()
  close(@Req() req: AppRequest, @Param() p: unknown) { return this.svc.close(req, parse(zId, p).id); }

  @Post("admin/series/:id/cancel")
  @HttpCode(200)
  @StaffOnly("fund_manager")
  @Idempotent()
  cancelSeries(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.svc.cancel(req, parse(zId, p).id, parse(z.object({ reason: zText(5, 2000) }), body).reason); }

  // ---------------------------------------------------------------- issuance, disbursement, repayment, payouts (S17–S20)
  @Post("admin/series/:id/issue")
  @HttpCode(200)
  @StaffOnly("fund_manager")
  @Idempotent()
  issue(@Req() req: AppRequest, @Param() p: unknown) { return this.iss.issue(req, parse(zId, p).id); }

  @Post("admin/series/:id/disbursements")
  @StaffOnly("finance_officer")
  @Idempotent()
  prepareDisb(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.iss.prepareDisbursement(req, parse(zId, p).id, parse(z.object({ bank_account_id: zUuid }), body).bank_account_id); }

  @Post("admin/disbursements/:id/approve")
  @HttpCode(200)
  @StaffOnly("fund_manager")
  @Idempotent()
  approveDisb(@Req() req: AppRequest, @Param() p: unknown) { return this.iss.approveDisbursement(req, parse(zId, p).id); }

  @Post("admin/disbursements/:id/send")
  @HttpCode(200)
  @StaffOnly("finance_officer")
  @Idempotent()
  sendDisb(@Req() req: AppRequest, @Param() p: unknown) { return this.iss.sendDisbursement(req, parse(zId, p).id); }

  @Post("admin/disbursements/:id/cancel")
  @HttpCode(200)
  @StaffOnly("finance_officer", "fund_manager")
  @Idempotent()
  cancelDisb(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.iss.cancelDisbursement(req, parse(zId, p).id, parse(z.object({ reason: zText(5, 1000) }), body).reason); }

  @Post("admin/series/:id/payout-runs")
  @StaffOnly("finance_officer")
  @Idempotent()
  preparePayout(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.iss.preparePayout(req, parse(zId, p).id, parse(z.object({ final: z.boolean().optional() }), body ?? {}).final ?? false); }

  @Post("admin/payout-runs/:id/approve")
  @HttpCode(200)
  @StaffOnly("fund_manager")
  @Idempotent()
  approvePayout(@Req() req: AppRequest, @Param() p: unknown) { return this.iss.approvePayout(req, parse(zId, p).id); }

  @Post("admin/payout-runs/:id/cancel")
  @HttpCode(200)
  @StaffOnly("finance_officer", "fund_manager")
  @Idempotent()
  cancelPayout(@Req() req: AppRequest, @Param() p: unknown) { return this.iss.cancelPayout(req, parse(zId, p).id); }

  @Post("admin/series/:id/default")
  @HttpCode(200)
  @StaffOnly("fund_manager")
  @Idempotent()
  declareDefault(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.iss.declareDefault(req, parse(zId, p).id, parse(z.object({ reason: zText(5, 2000) }), body).reason); }

  @Get("obligations")
  @OrgRoute()
  obligations(@Req() req: AppRequest) { return this.iss.obligations(req); }

  @Post("obligations/:code/repay")
  @HttpCode(200)
  @OrgRoute("org_admin", "approver")
  @StepUp()
  @Idempotent()
  repay(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.iss.repay(req, parse(zCode, p).code, BigInt(parse(z.object({ amount: zRial }), body).amount)); }

  @Get("portfolio")
  @OrgRoute()
  portfolio(@Req() req: AppRequest) { return this.iss.portfolio(req); }
}
