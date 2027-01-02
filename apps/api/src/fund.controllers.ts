/** The fund's bank accounts and wallet (doc 10 C32–C33). */
import { Body, Controller, Get, HttpCode, Param, Post, Query } from "@nestjs/common";
import { FUND_POCKETS } from "@tp/domain";
import { z } from "zod";
import { Req, StaffOnly } from "./common/guards.js";
import { StepUp } from "./common/stepup.js";
import { Idempotent } from "./common/idempotency.js";
import type { AppRequest, StaffRole } from "./common/context.js";
import { parse, zIsoDate, zUuid } from "./common/zod.js";
import { FundAccountsService } from "./fund/accounts.service.js";
import { FundWalletService, type PrepareInput } from "./fund/wallet.service.js";

const VIEW: StaffRole[] = ["finance_officer", "finance_manager", "fund_manager", "auditor", "super_admin"];
const zId = z.object({ id: zUuid });
const zRial = z.string().regex(/^[1-9]\d{0,17}$/, "rials, digits only");
const zText = (min: number, max: number) => z.string().trim().min(min).max(max);
const zUses = { receives: z.boolean(), pays: z.boolean(), main_in: z.boolean(), main_out: z.boolean() };

@Controller()
export class FundController {
  constructor(private readonly wallet: FundWalletService, private readonly accounts: FundAccountsService) {}

  @Get("admin/fund-wallet")
  @StaffOnly(...VIEW)
  overview() { return this.wallet.overview(); }

  /** `of`: wallet | held | income | vat | platform | transit | the id of a bank account. */
  @Get("admin/fund-wallet/entries")
  @StaffOnly(...VIEW)
  entries(@Query() query: unknown) {
    return this.wallet.entries(parse(z.object({
      of: z.union([z.enum(["wallet", "held", "income", "vat", "platform", "transit"]), zUuid]), from: zIsoDate.optional(), to: zIsoDate.optional(), type: z.string().regex(/^[a-z_]+$/).max(60).optional(), q: z.string().max(100).optional(),
      before: z.string().regex(/^\d{1,18}$/).optional(), limit: z.coerce.number().int().min(1).max(5000).default(50),
    }), query));
  }

  @Get("admin/fund-accounts")
  @StaffOnly(...VIEW)
  list() { return this.accounts.list(); }

  @Post("admin/fund-accounts")
  @HttpCode(201)
  @StaffOnly("finance_officer")
  @Idempotent()
  propose(@Req() req: AppRequest, @Body() body: unknown) {
    return this.accounts.propose(req, parse(z.object({ iban: z.string().min(24).max(40), title: zText(2, 100), ...zUses }), body));
  }

  @Post("admin/fund-accounts/:id/change")
  @HttpCode(200)
  @StaffOnly("finance_officer")
  @Idempotent()
  change(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    return this.accounts.change(req, parse(zId, p).id, parse(z.union([z.object({ disable: z.literal(true) }).strict(), z.object({ title: zText(2, 100), ...zUses }).strict()]), body));
  }

  @Post("admin/fund-accounts/:id/decision")
  @HttpCode(200)
  @StaffOnly("fund_manager")
  @StepUp()
  @Idempotent()
  decide(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) {
    return this.accounts.decide(req, parse(zId, p).id, parse(z.object({ decision: z.enum(["approve", "reject"]), note: z.string().trim().max(1000).nullish() }), body));
  }

  @Post("admin/fund-accounts/:id/balance")
  @HttpCode(200)
  @StaffOnly("finance_officer", "finance_manager", "fund_manager")
  balance(@Param() p: unknown) { return this.accounts.refresh(parse(zId, p).id); }

  @Get("admin/fund-transfers")
  @StaffOnly(...VIEW)
  transfers(@Query() query: unknown) { return this.wallet.transfers(parse(z.object({ open: z.enum(["1", "0"]).default("1") }), query).open === "1"); }

  @Get("admin/fund-transfers/:id/file")
  @StaffOnly(...VIEW)
  file(@Req() req: AppRequest, @Param() p: unknown) { return this.wallet.file(req, parse(zId, p).id); }

  @Get("admin/fund-payees")
  @StaffOnly(...VIEW)
  payees() { return this.wallet.payees(); }

  /** Asks the bank who owns an account (billed), so it is the preparer's action, not a page's reading. */
  @Post("admin/fund-payees/check")
  @HttpCode(200)
  @StaffOnly("finance_officer")
  payee(@Body() body: unknown) { return this.wallet.payee(parse(z.object({ iban: z.string().min(24).max(40) }), body).iban); }

  @Post("admin/fund-transfers/upload-url")
  @HttpCode(200)
  @StaffOnly("finance_officer")
  upload(@Req() req: AppRequest, @Body() body: unknown) {
    return this.wallet.uploadUrl(req, parse(z.object({ filename: z.string().min(1).max(200), mime: z.string().max(120), size: z.number().int().positive().max(20 * 1024 * 1024) }), body));
  }

  @Post("admin/fund-transfers/upload-complete")
  @HttpCode(200)
  @StaffOnly("finance_officer")
  uploaded(@Body() body: unknown) {
    const b = parse(z.object({ document_id: zUuid, sha256: z.string().regex(/^[0-9a-f]{64}$/) }), body);
    return this.wallet.uploadComplete(b.document_id, b.sha256);
  }

  @Post("admin/fund-transfers")
  @HttpCode(201)
  @StaffOnly("finance_officer")
  @Idempotent()
  prepare(@Req() req: AppRequest, @Body() body: unknown) {
    const reason = zText(5, 500), reference = z.string().trim().max(100).nullish(), record = { account_id: zUuid, amount: zRial, happened_on: zIsoDate, reason, reference, document_id: zUuid };
    return this.wallet.prepare(req, parse(z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("out"), pocket: z.enum(FUND_POCKETS), amount: zRial, payee_iban: z.string().min(24).max(40).optional(), to_account_id: zUuid.optional(), payee_name: z.string().trim().max(200).optional(), reason, reference, document_id: zUuid.nullish() }),
      z.object({ kind: z.literal("internal"), from_account_id: zUuid, to_account_id: zUuid, amount: zRial, reason }),
      z.object({ kind: z.literal("to_wallet"), amount: zRial, reason }),
      z.object({ kind: z.literal("record_in"), ...record }),
      z.object({ kind: z.literal("record_out"), ...record, pocket: z.enum(FUND_POCKETS).optional() }),
    ]), body) as PrepareInput);
  }

  @Post("admin/fund-transfers/:id/approve")
  @HttpCode(200)
  @StaffOnly("finance_manager", "fund_manager")
  @StepUp()
  @Idempotent()
  approve(@Req() req: AppRequest, @Param() p: unknown) { return this.wallet.approve(req, parse(zId, p).id); }

  @Post("admin/fund-transfers/:id/send")
  @HttpCode(200)
  @StaffOnly("finance_officer")
  @StepUp()
  send(@Req() req: AppRequest, @Param() p: unknown) { return this.wallet.send(req, parse(zId, p).id); }

  @Post("admin/fund-transfers/:id/cancel")
  @HttpCode(200)
  @StaffOnly("finance_officer", "finance_manager", "fund_manager")
  @Idempotent()
  cancel(@Req() req: AppRequest, @Param() p: unknown, @Body() body: unknown) { return this.wallet.cancel(req, parse(zId, p).id, parse(z.object({ reason: zText(3, 1000) }), body).reason); }
}
