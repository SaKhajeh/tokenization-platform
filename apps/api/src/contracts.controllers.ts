/** HTTP endpoints for contracts, signing, debt purchase, payouts and guarantees (doc 10). */
import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from "@nestjs/common";
import { z } from "zod";
import { COLLATERAL_KINDS, CONTRACT_SLOTS, OUTSIDE_WAYS, TEMPLATE_IDS, type SlotKey } from "@tp/domain";
import { OrgRoute, Req, StaffOnly } from "./common/guards.js";
import { StepUp } from "./common/stepup.js";
import { Idempotent } from "./common/idempotency.js";
import type { AppRequest } from "./common/context.js";
import { parse, zUuid } from "./common/zod.js";
import { ApiError } from "./common/errors.js";
import { ContractsService } from "./contracts/contracts.service.js";
import { DebtService } from "./contracts/debt.service.js";
import { ContractTypesService } from "./contracts/types.service.js";
import { AddendaService } from "./contracts/addenda.service.js";
import { PayoutsService } from "./contracts/payouts.service.js";
import { EndingsService } from "./contracts/endings.service.js";
import { RepaymentsService } from "./contracts/repayments.service.js";
import { StagesService } from "./contracts/stages.service.js";
import { GuaranteesService } from "./contracts/guarantees.service.js";

const zId = z.object({ id: zUuid });
const zRial = z.string().regex(/^[1-9]\d{0,17}$/, "rials, digits only");
const zDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const zText = (min: number, max: number) => z.string().trim().min(min).max(max);
const zValues = z.record(z.string().max(120), z.string().max(2000)).refine((v) => Object.keys(v).length <= 200, "too many values");
export const zCollateral = z.array(z.object({
  kind: z.enum(COLLATERAL_KINDS), amount: z.string().regex(/^\d{1,18}$/).nullish(), qty: z.string().regex(/^\d{1,6}$/).nullish(), note: z.string().trim().max(500).nullish(),
})).max(30);
const zPlan = z.array(z.object({ month: z.number().int().min(1).max(240).optional(), due: zDate.optional(), amount: zRial })).min(1).max(120);
export const zContractInput = z.object({ plan: zPlan.optional(), template: z.string().max(40).optional(), values: zValues.optional(), collateral: zCollateral.optional() });
export const zFrameworkInput = z.object({ kind: z.enum(["services", "guarantee"]), ceiling: zRial, valid_to: zDate, values: zValues.optional(), collateral: zCollateral.optional() });
const zSlot = z.object({ date: zDate, from: z.string().regex(/^\d{2}:\d{2}$/), to: z.string().regex(/^\d{2}:\d{2}$/) });
const zSlots = z.object({ slots: z.array(zSlot).min(2).max(4), place: z.string().trim().max(300).nullish() });
const slotPick = (body: unknown) => {
  const b = parse(z.object({ index: z.number().int().min(0).max(3).optional(), none: z.boolean().optional(), note: z.string().trim().max(500).nullish() }), body);
  if (b.index === undefined && !b.none) throw new ApiError(422, "SLOT_REQUIRED", "Pick a time or say none fits", "یکی از زمان‌ها را انتخاب کنید.");
  return b;
};
const zCheque = z.object({
  issuer: zText(2, 200), issuer_id: z.string().regex(/^\d{10,11}$/).nullish(), bank: zText(2, 100), sayad: z.string().regex(/^\d{16}$/), due_on: zDate, amount: zRial,
  image_ids: z.array(zUuid).min(1).max(4),
});

const CONTRACT_STAFF = ["analyst", "credit_manager", "fund_manager", "finance_officer", "finance_manager", "compliance_officer", "auditor"] as const;

const zTypeId = z.object({ id: z.string().regex(/^[0-9a-z-]{2,36}$/) });
const zRules = z.object({ instalments: z.enum(["equal", "regular", "free"]), call_after_months: z.number().int().min(0).max(12), guarantors_consented: z.boolean(), late_payment: z.enum(["debt_first", "pro_rata"]) });
const zPara = z.number().int().min(0).max(5000);
const zEdit = z.discriminatedUnion("op", [
  z.object({ op: z.literal("set"), i: zPara, text: zText(1, 8000) }), z.object({ op: z.literal("delete"), i: zPara }), z.object({ op: z.literal("add"), after: zPara, text: zText(1, 8000) }),
]);

/** The contract library (doc 10 C22): prepared by the credit manager, approved by the fund manager. */
@Controller()
export class ContractTypesController {
  constructor(private readonly svc: ContractTypesService) {}

  @Get("admin/contract-types")
  @StaffOnly("analyst", "credit_manager", "fund_manager", "compliance_officer", "auditor")
  list() { return this.svc.list(); }

  @Get("admin/contract-types/:id")
  @StaffOnly("analyst", "credit_manager", "fund_manager", "compliance_officer", "auditor")
  get(@Param() p: unknown) { return this.svc.get(parse(zTypeId, p).id); }

  @Get("admin/contract-types/:id/versions/:version/text")
  @StaffOnly("analyst", "credit_manager", "fund_manager", "compliance_officer", "auditor")
  text(@Param() p: any) { return this.svc.text(parse(zTypeId, { id: p.id }).id, parse(z.coerce.number().int().min(1).max(9999), p.version)); }

  @Get("admin/contract-types/:id/versions/:version/file")
  @StaffOnly("analyst", "credit_manager", "fund_manager", "compliance_officer", "auditor")
  file(@Req() req: AppRequest, @Param() p: any) { return this.svc.download(req, parse(zTypeId, { id: p.id }).id, parse(z.coerce.number().int().min(1).max(9999), p.version)); }

  @Post("admin/contract-types")
  @StaffOnly("credit_manager")
  @Idempotent()
  create(@Req() req: AppRequest, @Body() body: unknown) { return this.svc.create(req, parse(z.object({ copy_of: zTypeId.shape.id, base: z.enum(TEMPLATE_IDS), title: zText(3, 120) }), body)); }

  @Post("admin/contract-types/:id/versions")
  @StaffOnly("credit_manager")
  @Idempotent()
  start(@Req() req: AppRequest, @Param() p: unknown) { return this.svc.startVersion(req, parse(zTypeId, p).id); }

  @Put("admin/contract-types/:id/draft")
  @StaffOnly("credit_manager")
  update(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    return this.svc.update(req, parse(zTypeId, p).id, parse(z.object({ revision: z.number().int(), title: zText(3, 120), rules: zRules, note: z.string().trim().max(1000).nullish() }), body));
  }

  @Post("admin/contract-types/:id/draft/edits")
  @HttpCode(200)
  @StaffOnly("credit_manager")
  @Idempotent()
  edit(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.svc.edit(req, parse(zTypeId, p).id, parse(z.object({ revision: z.number().int(), edit: zEdit }), body)); }

  @Post("admin/contract-types/:id/draft/upload-url")
  @HttpCode(200)
  @StaffOnly("credit_manager")
  uploadUrl(@Param() p: unknown, @Body() body: unknown) { return this.svc.uploadUrl(parse(zTypeId, p).id, parse(z.object({ size: z.number().int().positive().max(5 * 1024 * 1024) }), body).size); }

  @Post("admin/contract-types/:id/draft/upload-complete")
  @HttpCode(200)
  @StaffOnly("credit_manager")
  uploaded(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.svc.uploaded(req, parse(zTypeId, p).id, parse(z.object({ document_id: z.string().regex(/^upload-[0-9a-f-]{36}$/) }), body).document_id); }

  @Post("admin/contract-types/:id/draft/submit")
  @HttpCode(200)
  @StaffOnly("credit_manager")
  @Idempotent()
  submit(@Req() req: AppRequest, @Param() p: unknown) { return this.svc.submit(req, parse(zTypeId, p).id); }

  @Post("admin/contract-types/:id/draft/discard")
  @HttpCode(200)
  @StaffOnly("credit_manager")
  @Idempotent()
  discard(@Req() req: AppRequest, @Param() p: unknown) { return this.svc.discard(req, parse(zTypeId, p).id); }

  @Post("admin/contract-types/:id/decision")
  @HttpCode(200)
  @StaffOnly("fund_manager")
  @StepUp()
  @Idempotent()
  decide(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    return this.svc.decide(req, parse(zTypeId, p).id, parse(z.object({ revision: z.number().int(), decision: z.enum(["approve", "return"]), note: z.string().trim().max(1000).nullish() }), body));
  }

  @Post("admin/contract-types/:id/default")
  @HttpCode(200)
  @StaffOnly("fund_manager")
  @StepUp()
  @Idempotent()
  setDefault(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    return this.svc.setDefault(req, parse(z.object({ slot: z.enum(CONTRACT_SLOTS.map((s) => s.key) as [SlotKey, ...SlotKey[]]) }), body).slot, parse(zTypeId, p).id);
  }

  @Post("admin/contract-types/:id/retire")
  @HttpCode(200)
  @StaffOnly("fund_manager")
  @Idempotent()
  retire(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.svc.retire(req, parse(zTypeId, p).id, parse(z.object({ retired: z.boolean() }), body).retired); }
}

@Controller()
export class ContractsController {
  constructor(private readonly svc: ContractsService) {}

  // ---------------------------------------------------------------- the fund
  @Get("admin/contract-settings")
  @StaffOnly(...CONTRACT_STAFF, "super_admin") // who may also change them
  settings() { return this.svc.settings(); }

  @Put("admin/contract-settings")
  @StaffOnly("fund_manager", "super_admin")
  @StepUp()
  @Idempotent()
  setSettings(@Req() req: AppRequest, @Body() body: unknown) {
    const b = parse(z.object({ fund: zValues, defaults: zValues.optional(), deposit_pct: z.number().int().min(0).max(100), alt_deposit_pct: z.number().int().min(0).max(100), note: z.string().trim().max(500).nullish() }), body);
    return this.svc.setSettings(req, { ...b, defaults: b.defaults ?? {} });
  }

  @Get("admin/service-requests/:id/contracts")
  @StaffOnly(...CONTRACT_STAFF)
  list(@Param() p: unknown) { return this.svc.staffList(parse(zId, p).id); }

  /** Doc 10 C23: the text of one company's contract, before it is sent for approval. */
  @Get("admin/contracts/:id/text")
  @StaffOnly(...CONTRACT_STAFF)
  text(@Param() p: unknown) { return this.svc.text(parse(zId, p).id); }

  @Post("admin/contracts/:id/text/edits")
  @HttpCode(200)
  @StaffOnly("analyst")
  @Idempotent()
  editText(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.svc.editText(req, parse(zId, p).id, parse(z.object({ revision: z.number().int().min(0), edit: zEdit }), body)); }

  @Post("admin/contracts/:id/text/reset")
  @HttpCode(200)
  @StaffOnly("analyst")
  @Idempotent()
  resetText(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.svc.resetText(req, parse(zId, p).id, parse(z.object({ revision: z.number().int().min(0) }), body).revision); }

  @Put("admin/contracts/:id")
  @StaffOnly("analyst")
  update(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    return this.svc.update(req, parse(zId, p).id, parse(z.object({ values: zValues.optional(), collateral: zCollateral.optional() }), body));
  }

  @Post("admin/contracts/:id/versions")
  @StaffOnly("analyst")
  @Idempotent()
  version(@Req() req: AppRequest, @Param() p: unknown) { return this.svc.saveVersion(req, parse(zId, p).id); }

  @Get("admin/contracts/:id/preview")
  @StaffOnly(...CONTRACT_STAFF)
  preview(@Param() p: unknown) { return this.svc.staffPreview(parse(zId, p).id); }

  /** The Word file of a saved version (the latest by default). */
  @Get("admin/contracts/:id/file")
  @StaffOnly(...CONTRACT_STAFF)
  file(@Req() req: AppRequest, @Param() p: unknown, @Query() qs: unknown) {
    return this.svc.staffFile(req, parse(zId, p).id, parse(z.object({ version: z.coerce.number().int().positive().optional() }), qs).version);
  }

  /** What the committee's form needs for a request: templates and their numbers, defaults, the active multiple-use contract. */
  @Get("admin/service-requests/:id/contract-options")
  @StaffOnly(...CONTRACT_STAFF)
  options(@Param() p: unknown) { return this.svc.options(parse(zId, p).id); }

  // a crowdfunding application's contract (C1)
  @Get("admin/applications/:id/contract")
  @StaffOnly(...CONTRACT_STAFF)
  appGet(@Param() p: unknown) { return this.svc.appGet(parse(zId, p).id); }

  @Post("admin/applications/:id/contract")
  @StaffOnly("fund_manager")
  @Idempotent()
  appCreate(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    return this.svc.appCreate(req, parse(zId, p).id, parse(zContractInput, body) as any);
  }

  @Post("admin/applications/:id/contract/submit")
  @HttpCode(200)
  @StaffOnly("analyst")
  @Idempotent()
  appSubmit(@Req() req: AppRequest, @Param() p: unknown) { return this.svc.appSubmit(req, parse(zId, p).id); }

  @Post("admin/applications/:id/contract/decision")
  @HttpCode(200)
  @StaffOnly("credit_manager")
  @Idempotent()
  appDecide(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    return this.svc.appDecide(req, parse(zId, p).id, parse(z.object({ decision: z.enum(["approve", "return"]), note: z.string().trim().max(2000).nullish() }), body));
  }

  @Post("admin/applications/:id/contract/slots")
  @HttpCode(200)
  @StaffOnly("analyst")
  @Idempotent()
  appSlots(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { const b = parse(zSlots, body); return this.svc.appSlots(req, parse(zId, p).id, b.slots, b.place ?? null); }

  @Post("applications/:id/contract/slot")
  @HttpCode(200)
  @OrgRoute("org_admin", "approver", "preparer")
  @Idempotent()
  appPick(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.svc.appPick(req, parse(zId, p).id, slotPick(body)); }

  @Post("admin/applications/:id/contract/in-person")
  @HttpCode(200)
  @StaffOnly("analyst")
  @Idempotent()
  appInPerson(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    return this.svc.appInPerson(req, parse(zId, p).id, parse(z.object({ received: zCollateral }), body).received as any);
  }

  @Post("applications/:id/contract/sign")
  @HttpCode(200)
  @OrgRoute("org_admin", "approver")
  @StepUp()
  @Idempotent()
  appSign(@Req() req: AppRequest, @Param() p: unknown) { return this.svc.appSign(req, parse(zId, p).id); }

  @Post("admin/service-requests/:id/contracts/submit")
  @HttpCode(200)
  @StaffOnly("analyst")
  @Idempotent()
  submit(@Req() req: AppRequest, @Param() p: unknown) { return this.svc.submit(req, parse(zId, p).id); }

  @Post("admin/service-requests/:id/contracts/decision")
  @HttpCode(200)
  @StaffOnly("credit_manager")
  @Idempotent()
  decide(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    return this.svc.decide(req, parse(zId, p).id, parse(z.object({ decision: z.enum(["approve", "return"]), note: z.string().trim().max(2000).nullish() }), body));
  }

  @Post("admin/service-requests/:id/slots")
  @HttpCode(200)
  @StaffOnly("analyst")
  @Idempotent()
  slots(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    const b = parse(zSlots, body);
    return this.svc.proposeSlots(req, parse(zId, p).id, b.slots, b.place ?? null);
  }

  @Post("admin/service-requests/:id/in-person")
  @HttpCode(200)
  @StaffOnly("analyst")
  @Idempotent()
  inPerson(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    const b = parse(z.object({ received: zCollateral, note: z.string().trim().max(2000).nullish() }), body);
    return this.svc.recordInPerson(req, parse(zId, p).id, { received: b.received as any, note: b.note ?? null });
  }

  @Post("admin/frameworks/:id/activate")
  @HttpCode(200)
  @StaffOnly("fund_manager")
  @StepUp()
  @Idempotent()
  activate(@Req() req: AppRequest, @Param() p: unknown) { return this.svc.activate(req, parse(zId, p).id); }

  @Get("admin/frameworks")
  @StaffOnly(...CONTRACT_STAFF)
  async frameworks(@Query() qs: unknown) {
    const { org_id } = parse(z.object({ org_id: zUuid.optional() }), qs);
    return this.svc.frameworks(org_id);
  }

  @Get("admin/registers")
  @StaffOnly(...CONTRACT_STAFF)
  registers(@Query() qs: unknown) {
    const { kind } = parse(z.object({ kind: z.enum(["contracts", "collateral", "cheques"]) }), qs);
    return this.svc.registers(kind);
  }

  // ---------------------------------------------------------------- the company
  @Get("contracts")
  @OrgRoute()
  mine(@Req() req: AppRequest, @Query() qs: unknown) { return this.svc.companyList(req, parse(z.object({ request_id: zUuid.optional() }), qs).request_id); }

  @Get("contracts/:id/preview")
  @OrgRoute()
  myPreview(@Req() req: AppRequest, @Param() p: unknown) { return this.svc.companyPreview(req, parse(zId, p).id); }

  @Post("service-requests/:id/contracts/sign")
  @HttpCode(200)
  @OrgRoute("org_admin", "approver")
  @StepUp()
  @Idempotent()
  sign(@Req() req: AppRequest, @Param() p: unknown) { return this.svc.sign(req, parse(zId, p).id); }

  @Post("service-requests/:id/slot")
  @HttpCode(200)
  @OrgRoute("org_admin", "approver", "preparer")
  @Idempotent()
  pick(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    return this.svc.pickSlot(req, parse(zId, p).id, slotPick(body));
  }
}

@Controller()
export class DebtController {
  constructor(private readonly svc: DebtService) {}

  @Get("admin/service-requests/:id/debt")
  @StaffOnly(...CONTRACT_STAFF)
  staffGet(@Param() p: unknown) { return this.svc.staffGet(parse(zId, p).id); }

  @Post("admin/service-requests/:id/debt-scoring")
  @HttpCode(200)
  @StaffOnly("analyst")
  @Idempotent()
  scoring(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    return this.svc.scoring(req, parse(zId, p).id, parse(z.object({ ceiling: zRial, max_months: z.number().int().min(1).max(6), valid_to: zDate, note: z.string().trim().max(2000).nullish() }), body));
  }

  @Post("admin/service-requests/:id/debt-rate")
  @HttpCode(200)
  @StaffOnly("fund_manager")
  @Idempotent()
  rate(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    return this.svc.setRate(req, parse(zId, p).id, parse(z.object({ monthly_bps: z.number().int().min(1).max(2000) }), body).monthly_bps);
  }

  @Post("admin/service-requests/:id/cheques/review")
  @HttpCode(200)
  @StaffOnly("analyst")
  @Idempotent()
  review(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    const b = parse(z.object({ items: z.array(z.object({ id: zUuid, decision: z.enum(["ok", "fix", "out"]), reason: z.string().trim().max(500).nullish() })).min(1).max(100) }), body);
    return this.svc.review(req, parse(zId, p).id, b.items);
  }

  @Get("service-requests/:id/debt")
  @OrgRoute()
  get(@Req() req: AppRequest, @Param() p: unknown) { return this.svc.companyGet(req, parse(zId, p).id); }

  @Post("service-requests/:id/cheques")
  @OrgRoute("org_admin", "preparer", "approver")
  @Idempotent()
  add(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.svc.saveCheque(req, parse(zId, p).id, null, parse(zCheque, body)); }

  @Put("service-requests/:id/cheques/:chequeId")
  @OrgRoute("org_admin", "preparer", "approver")
  edit(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    const { id, chequeId } = parse(z.object({ id: zUuid, chequeId: zUuid }), p);
    return this.svc.saveCheque(req, id, chequeId, parse(zCheque, body));
  }

  @Delete("service-requests/:id/cheques/:chequeId")
  @OrgRoute("org_admin", "preparer", "approver")
  remove(@Req() req: AppRequest, @Param() p: unknown) {
    const { id, chequeId } = parse(z.object({ id: zUuid, chequeId: zUuid }), p);
    return this.svc.deleteCheque(req, id, chequeId);
  }

  @Post("service-requests/:id/cheques/send")
  @HttpCode(200)
  @OrgRoute("org_admin", "approver")
  @StepUp()
  @Idempotent()
  send(@Req() req: AppRequest, @Param() p: unknown) { return this.svc.sendCheques(req, parse(zId, p).id); }
}

@Controller()
export class PayoutsController {
  constructor(private readonly svc: PayoutsService) {}

  @Get("admin/service-payouts")
  @StaffOnly("finance_officer", "finance_manager", "fund_manager", "auditor")
  queue(@Query() qs: unknown) { return this.svc.queue(parse(z.object({ status: z.enum(["prepared", "approved", "sent", "completed", "failed", "cancelled"]).optional() }), qs).status); }

  @Get("admin/service-requests/:id/payouts")
  @StaffOnly(...CONTRACT_STAFF)
  list(@Param() p: unknown) { return this.svc.listForRequest(parse(zId, p).id); }

  @Post("admin/service-requests/:id/payouts")
  @StaffOnly("finance_officer")
  @Idempotent()
  prepare(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    return this.svc.prepare(req, parse(zId, p).id, parse(z.object({ bank_account_id: zUuid.nullish(), amount: zRial.nullish(), settle: z.object({ request_id: zUuid, amount: zRial }).nullish() }), body));
  }

  @Post("admin/service-payouts/:id/approve")
  @HttpCode(200)
  @StaffOnly("finance_manager", "fund_manager")
  @StepUp()
  @Idempotent()
  approve(@Req() req: AppRequest, @Param() p: unknown) { return this.svc.approve(req, parse(zId, p).id); }

  @Post("admin/service-payouts/:id/send")
  @HttpCode(200)
  @StaffOnly("finance_officer")
  @StepUp()
  @Idempotent()
  send(@Req() req: AppRequest, @Param() p: unknown) { return this.svc.send(req, parse(zId, p).id); }

  @Post("admin/service-payouts/:id/cancel")
  @HttpCode(200)
  @StaffOnly("finance_officer", "finance_manager", "fund_manager")
  @Idempotent()
  cancel(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.svc.cancel(req, parse(zId, p).id, parse(z.object({ reason: zText(5, 500) }), body).reason); }

  @Get("service-requests/:id/payouts")
  @OrgRoute()
  mine(@Req() req: AppRequest, @Param() p: unknown) { return this.svc.companyList(req, parse(zId, p).id); }
}

const zStage = z.object({ amount: zRial, spent: z.string().regex(/^\d{1,18}$/), progress_pct: z.number().int().min(0).max(100), report: zText(10, 5000), document_ids: z.array(zUuid).min(1).max(20) });
const zStageReview = z.discriminatedUnion("decision", [
  z.object({ decision: z.literal("approve"), amount: zRial, confirmed_pct: z.number().int().min(0).max(100), note: z.string().trim().max(2000).nullish(), received: zCollateral.optional() }),
  z.object({ decision: z.literal("return"), reason: z.string().trim().max(1000).nullish() }),
]);

/** A facility's payments after the first (doc 10 C14). */
@Controller()
export class StagesController {
  constructor(private readonly svc: StagesService) {}

  @Get("service-requests/:id/stages")
  @OrgRoute()
  mine(@Req() req: AppRequest, @Param() p: unknown) { return this.svc.forCompany(req, parse(zId, p).id); }

  @Post("service-requests/:id/stages")
  @HttpCode(200)
  @OrgRoute("org_admin", "approver")
  @StepUp()
  @Idempotent()
  request(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.svc.request(req, parse(zId, p).id, parse(zStage, body)); }

  @Get("admin/service-requests/:id/stages")
  @StaffOnly(...CONTRACT_STAFF)
  list(@Param() p: unknown) { return this.svc.forStaff(parse(zId, p).id); }

  @Post("admin/service-requests/:id/stages/review")
  @HttpCode(200)
  @StaffOnly("analyst", "technical_expert")
  @Idempotent()
  review(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.svc.review(req, parse(zId, p).id, parse(zStageReview, body) as any); }

  @Post("admin/service-requests/:id/stages/decision")
  @HttpCode(200)
  @StaffOnly("credit_manager", "fund_manager")
  @Idempotent()
  decide(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.svc.decide(req, parse(zId, p).id, parse(z.object({ decision: z.enum(["approve", "return"]), note: z.string().trim().max(1000).nullish() }), body)); }

  @Post("admin/service-requests/:id/stages/close")
  @HttpCode(200)
  @StaffOnly("credit_manager", "fund_manager")
  @Idempotent()
  close(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.svc.close(req, parse(zId, p).id, parse(z.object({ reason: zText(5, 500) }), body).reason); }
}

const zLoanDecision = z.object({ decision: z.enum(["approve", "reject"]), note: z.string().trim().max(1000).nullish() });

/** Ending a request between the committee and the first payment (doc 10 C27). */
@Controller()
export class EndingsController {
  constructor(private readonly svc: EndingsService) {}

  @Post("service-requests/:id/decline")
  @HttpCode(200)
  @OrgRoute("org_admin", "approver")
  @StepUp()
  @Idempotent()
  decline(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.svc.decline(req, parse(zId, p).id, parse(z.object({ reason: zText(5, 1000) }), body).reason); }

  @Get("admin/service-requests/:id/endings")
  @StaffOnly("analyst", "credit_manager", "fund_manager")
  list(@Param() p: unknown) { return this.svc.list(parse(zId, p).id); }

  @Post("admin/service-requests/:id/endings")
  @StaffOnly("analyst", "credit_manager")
  @Idempotent()
  propose(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.svc.propose(req, parse(zId, p).id, parse(z.object({ reason: zText(5, 1000) }), body).reason); }

  @Post("admin/request-endings/:id/decision")
  @HttpCode(200)
  @StaffOnly("credit_manager", "fund_manager")
  @Idempotent()
  decide(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.svc.decide(req, parse(zId, p).id, parse(zLoanDecision, body)); }
}

/** Repayment of facilities, instalment cheques, purchased cheques' outcome and the return of collateral (doc 10 C15). */
@Controller()
export class RepaymentsController {
  constructor(private readonly svc: RepaymentsService) {}

  @Get("repayments")
  @OrgRoute()
  mineAll(@Req() req: AppRequest) { return this.svc.companyList(req); }

  @Get("service-requests/:id/repayments")
  @OrgRoute()
  mine(@Req() req: AppRequest, @Param() p: unknown) { return this.svc.forCompany(req, parse(zId, p).id); }

  @Post("service-requests/:id/repayments")
  @HttpCode(200)
  @OrgRoute("org_admin", "approver")
  @StepUp()
  @Idempotent()
  pay(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.svc.pay(req, parse(zId, p).id, BigInt(parse(z.object({ amount: zRial }), body).amount)); }

  @Get("admin/repayments")
  @StaffOnly(...CONTRACT_STAFF)
  all(@Query() qs: unknown) { return this.svc.staffList(parse(z.object({ status: z.enum(["active", "settled"]).default("active") }), qs).status ?? "active"); }

  @Get("admin/service-requests/:id/repayments")
  @StaffOnly(...CONTRACT_STAFF)
  one(@Param() p: unknown) { return this.svc.forStaff(parse(zId, p).id); }

  @Put("admin/service-requests/:id/repayments/schedule")
  @StaffOnly("credit_manager", "fund_manager")
  schedule(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    return this.svc.setSchedule(req, parse(zId, p).id, parse(z.object({ items: z.array(z.object({ due: zDate, amount: zRial })).min(1).max(120) }), body).items);
  }

  @Post("admin/service-requests/:id/repayments/cheques")
  @HttpCode(200)
  @StaffOnly("analyst", "finance_officer")
  @Idempotent()
  cheques(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    const item = z.object({ bank: zText(2, 100), sayad: z.string().regex(/^\d{16}$/), due_on: zDate, amount: zRial });
    return this.svc.addCheques(req, parse(zId, p).id, parse(z.object({ items: z.array(item).min(1).max(60) }), body).items);
  }

  @Post("admin/instalment-cheques/:id/outcome")
  @HttpCode(200)
  @StaffOnly("finance_officer")
  @Idempotent()
  outcome(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    return this.svc.chequeOutcome(req, parse(zId, p).id, parse(z.object({ outcome: z.enum(["collected", "bounced", "returned"]), on: zDate.nullish(), reason: z.string().trim().max(500).nullish() }), body));
  }

  @Post("admin/debt-cheques/:id/outcome")
  @HttpCode(200)
  @StaffOnly("finance_officer")
  @Idempotent()
  debt(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    return this.svc.debtOutcome(req, parse(zId, p).id, parse(z.object({ outcome: z.enum(["collected", "bounced"]), on: zDate.nullish(), reason: z.string().trim().max(500).nullish() }), body));
  }

  /** Doc 10 C19: paid outside the wallet — recorded with a document, confirmed by another person. */
  @Post("admin/service-requests/:id/outside-payments/upload-url")
  @HttpCode(200)
  @StaffOnly("finance_officer", "finance_manager")
  outsideUpload(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    return this.svc.uploadUrl(req, parse(zId, p).id, parse(z.object({ filename: z.string().min(1).max(200), mime: z.string().max(120), size: z.number().int().positive().max(20 * 1024 * 1024) }), body));
  }

  @Post("admin/service-requests/:id/outside-payments/upload-complete")
  @HttpCode(200)
  @StaffOnly("finance_officer", "finance_manager")
  outsideUploaded(@Param() p: unknown, @Body() body: unknown) {
    const b = parse(z.object({ document_id: zUuid, sha256: z.string().regex(/^[0-9a-f]{64}$/) }), body);
    return this.svc.uploadComplete(parse(zId, p).id, b.document_id, b.sha256);
  }

  @Post("admin/service-requests/:id/outside-payments")
  @HttpCode(201)
  @StaffOnly("finance_officer", "finance_manager")
  @Idempotent()
  outside(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    return this.svc.recordOutside(req, parse(zId, p).id, parse(z.object({ amount: zRial, paid_on: zDate, way: z.enum(OUTSIDE_WAYS), reference: z.string().trim().max(100).nullish(), reason: zText(5, 1000), document_id: zUuid }), body));
  }

  @Post("admin/outside-payments/:id/decision")
  @HttpCode(200)
  @StaffOnly("finance_manager", "fund_manager")
  @StepUp()
  @Idempotent()
  outsideDecide(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.svc.decideOutside(req, parse(zId, p).id, parse(zLoanDecision, body)); }

  @Post("admin/outside-payments/:id/cancel")
  @HttpCode(200)
  @StaffOnly("finance_officer", "finance_manager")
  @Idempotent()
  outsideCancel(@Req() req: AppRequest, @Param() p: unknown) { return this.svc.cancelOutside(req, parse(zId, p).id); }

  @Get("admin/outside-payments/:id/file")
  @StaffOnly(...CONTRACT_STAFF)
  outsideFile(@Req() req: AppRequest, @Param() p: unknown) { return this.svc.outsideFile(req, parse(zId, p).id); }

  /** Doc 10 C17: calling the debt, new dates, forgiving the penalty — proposed here, decided by another person. */
  @Post("admin/service-requests/:id/loan-actions")
  @HttpCode(201)
  @StaffOnly("analyst", "credit_manager")
  @Idempotent()
  propose(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    const reason = zText(5, 1000);
    return this.svc.propose(req, parse(zId, p).id, parse(z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("call"), reason, ground: z.enum(["late", "breach"]), pay_by: zDate }),
      z.object({ kind: z.literal("reschedule"), reason, items: z.array(z.object({ due: zDate, amount: zRial })).min(1).max(120), guarantor_consent: z.boolean().optional() }),
      z.object({ kind: z.literal("waive"), reason, amount: zRial }),
    ]), body) as any);
  }

  @Post("admin/loan-actions/:id/decision")
  @HttpCode(200)
  @StaffOnly("credit_manager", "fund_manager")
  @StepUp()
  @Idempotent()
  decide(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.svc.decide(req, parse(zId, p).id, ["call", "reschedule"], parse(zLoanDecision, body)); }

  @Post("admin/loan-actions/:id/waiver-decision")
  @HttpCode(200)
  @StaffOnly("fund_manager")
  @StepUp()
  @Idempotent()
  waiver(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.svc.decide(req, parse(zId, p).id, ["waive"], parse(zLoanDecision, body)); }

  @Post("admin/loan-actions/:id/cancel")
  @HttpCode(200)
  @StaffOnly("analyst", "credit_manager")
  @Idempotent()
  cancelAction(@Req() req: AppRequest, @Param() p: unknown) { return this.svc.cancelAction(req, parse(zId, p).id); }

  @Post("admin/loan-actions/:id/notice")
  @HttpCode(200)
  @StaffOnly("analyst", "credit_manager")
  @Idempotent()
  notice(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.svc.notice(req, parse(zId, p).id, parse(z.object({ on: zDate }), body).on); }

  @Post("service-requests/:id/loan-actions/:actionId/answer")
  @HttpCode(200)
  @OrgRoute("org_admin", "approver")
  @StepUp()
  @Idempotent()
  answer(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    const x = parse(z.object({ id: zUuid, actionId: zUuid }), p);
    return this.svc.answer(req, x.id, x.actionId, parse(z.object({ accept: z.boolean() }), body).accept);
  }

  @Post("admin/collateral/:id/return")
  @HttpCode(200)
  @StaffOnly("analyst", "credit_manager")
  @Idempotent()
  collateral(@Req() req: AppRequest, @Param() p: unknown) { return this.svc.returnCollateral(req, parse(zId, p).id); }
}

@Controller()
export class GuaranteesController {
  constructor(private readonly svc: GuaranteesService) {}

  @Get("admin/guarantees")
  @StaffOnly(...CONTRACT_STAFF)
  list(@Query() qs: unknown) { return this.svc.staffList(parse(z.object({ org_id: zUuid.optional() }), qs).org_id); }

  @Post("admin/service-requests/:id/guarantee/issue")
  @HttpCode(200)
  @StaffOnly("analyst", "credit_manager")
  @Idempotent()
  issue(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.svc.issue(req, parse(zId, p).id, parse(z.object({ guarantee_no: zText(2, 60) }), body).guarantee_no); }

  @Post("admin/guarantees/:id/return")
  @HttpCode(200)
  @StaffOnly("analyst", "credit_manager", "finance_officer")
  @Idempotent()
  returned(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.svc.returned(req, parse(zId, p).id, parse(z.object({ note: z.string().trim().max(500).nullish() }), body).note ?? null); }

  @Post("admin/service-requests/:id/fw-check")
  @HttpCode(200)
  @StaffOnly("analyst")
  @Idempotent()
  fwCheck(@Req() req: AppRequest, @Param() p: unknown) { return this.svc.fwCheck(req, parse(zId, p).id); }

  @Get("service-requests/:id/guarantee")
  @OrgRoute()
  mine(@Req() req: AppRequest, @Param() p: unknown) { return this.svc.companyGet(req, parse(zId, p).id); }

  @Post("service-requests/:id/guarantee/pay")
  @HttpCode(200)
  @OrgRoute("org_admin", "approver")
  @StepUp()
  @Idempotent()
  pay(@Req() req: AppRequest, @Param() p: unknown) { return this.svc.pay(req, parse(zId, p).id); }

  @Get("frameworks")
  @OrgRoute()
  frameworks(@Req() req: AppRequest) { return this.svc.frameworksOf(req); }

  @Post("frameworks/:id/guarantees")
  @OrgRoute("org_admin", "approver")
  @StepUp()
  @Idempotent()
  under(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    const b = parse(z.object({ worksheet: z.record(z.string(), z.unknown()) }), body);
    return this.svc.requestUnder(req, parse(zId, p).id, b.worksheet as any);
  }
}

const zAddendum = z.object({
  title: zText(3, 200), reason: zText(5, 1000), in_person: z.boolean(), guarantors_ok: z.boolean(), valid_to: zDate.nullish(),
  clauses: z.array(z.discriminatedUnion("op", [
    z.object({ op: z.literal("add"), text: zText(3, 8000) }), z.object({ op: z.literal("replace"), i: zPara, text: zText(3, 8000) }), z.object({ op: z.literal("remove"), i: zPara }),
  ])).max(50),
  items: z.array(z.object({ due: zDate, amount: zRial })).min(1).max(120).nullish(),
});

/** «الحاقیه» (doc 10 C25): changing a signed contract. */
@Controller()
export class AddendaController {
  constructor(private readonly svc: AddendaService) {}

  @Get("admin/contracts/:id/addenda")
  @StaffOnly(...CONTRACT_STAFF)
  list(@Param() p: unknown) { return this.svc.list(parse(zId, p).id); }

  @Post("admin/contracts/:id/addenda")
  @StaffOnly("analyst")
  @Idempotent()
  create(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.svc.create(req, parse(zId, p).id, parse(zAddendum, body)); }

  @Put("admin/addenda/:id")
  @StaffOnly("analyst")
  update(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.svc.update(req, parse(zId, p).id, parse(zAddendum.extend({ revision: z.number().int() }), body)); }

  @Get("admin/addenda/:id/preview")
  @StaffOnly(...CONTRACT_STAFF)
  preview(@Param() p: unknown) { return this.svc.staffPreview(parse(zId, p).id); }

  @Get("admin/addenda/:id/file")
  @StaffOnly(...CONTRACT_STAFF)
  file(@Req() req: AppRequest, @Param() p: unknown) { return this.svc.staffFile(req, parse(zId, p).id); }

  @Post("admin/addenda/:id/submit")
  @HttpCode(200)
  @StaffOnly("analyst")
  @Idempotent()
  submit(@Req() req: AppRequest, @Param() p: unknown) { return this.svc.submit(req, parse(zId, p).id); }

  @Post("admin/addenda/:id/decision")
  @HttpCode(200)
  @StaffOnly("credit_manager", "fund_manager")
  @StepUp()
  @Idempotent()
  decide(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    return this.svc.decide(req, parse(zId, p).id, parse(z.object({ revision: z.number().int(), decision: z.enum(["approve", "return"]), note: z.string().trim().max(1000).nullish() }), body));
  }

  @Post("admin/addenda/:id/recall")
  @HttpCode(200)
  @StaffOnly("analyst")
  @Idempotent()
  recall(@Req() req: AppRequest, @Param() p: unknown) { return this.svc.recall(req, parse(zId, p).id); }

  @Post("admin/addenda/:id/cancel")
  @HttpCode(200)
  @StaffOnly("analyst")
  @Idempotent()
  cancel(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.svc.cancel(req, parse(zId, p).id, parse(z.object({ note: zText(3, 1000) }), body).note); }

  @Post("admin/addenda/:id/slots")
  @HttpCode(200)
  @StaffOnly("analyst")
  @Idempotent()
  slots(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { const b = parse(zSlots, body); return this.svc.proposeSlots(req, parse(zId, p).id, b.slots, b.place ?? null); }

  @Post("admin/addenda/:id/in-person")
  @HttpCode(200)
  @StaffOnly("analyst")
  @Idempotent()
  inPerson(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.svc.inPerson(req, parse(zId, p).id, parse(z.object({ on: zDate }), body).on); }

  @Get("contracts/:id/addenda")
  @OrgRoute()
  mine(@Req() req: AppRequest, @Param() p: unknown) { return this.svc.companyList(req, parse(zId, p).id); }

  @Get("addenda/:id/preview")
  @OrgRoute()
  myPreview(@Req() req: AppRequest, @Param() p: unknown) { return this.svc.companyPreview(req, parse(zId, p).id); }

  @Post("addenda/:id/slot")
  @HttpCode(200)
  @OrgRoute("org_admin", "approver", "preparer")
  @Idempotent()
  pick(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.svc.pickSlot(req, parse(zId, p).id, slotPick(body)); }

  @Post("addenda/:id/answer")
  @HttpCode(200)
  @OrgRoute("org_admin", "approver")
  @StepUp()
  @Idempotent()
  answer(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.svc.answer(req, parse(zId, p).id, parse(z.object({ accept: z.boolean(), note: z.string().trim().max(1000).nullish() }), body)); }
}
