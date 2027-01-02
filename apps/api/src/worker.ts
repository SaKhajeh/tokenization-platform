/**
 * Background worker: same codebase as the API, different entrypoint (plan/03 §6).
 *   chain.outbox            every 10 s  — send queued on-chain actions, track confirmations
 *   cobank.deposits.poll    every 120 s — Jibit "waiting for verify" deposits → accept / hold / refund
 *   cobank.settlements.poll every 120 s — track sent withdrawals at Jibit → completed / failed / reverted
 *   notifications.sms       every 30 s  — deliver queued SMS
 *   invitations.deliver     every 30 s  — invitation codes the request could not send (outbox, encrypted until sent)
 *   tickets.escalate        every 600 s — overdue tickets (waiting for the fund) → fund manager
 *   visits.remind           every 3600 s — SMS the day before a confirmed site visit
 *   cases.housekeeping      every 3600 s — expire credit limits; close cases idle for 90 days
 *   series.close            every 600 s  — close offerings whose subscription window ended (doc 09 S16)
 *   disbursements.poll      every 120 s  — track disbursements to project companies at Jibit (doc 09 S18)
 *   repayments.daily        every hour   — instalment reminders and overdue notices, staff tasks, cheques that fell due (doc 10 C15)
 *   service_payouts.poll    every 120 s  — track payouts after contracts (debt price, a facility's first stage) at Jibit (doc 10 C10)
 *   fund_transfers.poll     every 120 s  — track the fund's own transfers at Jibit (doc 10 C33)
 *   fund.balances           every hour   — the balance of each of the fund's accounts at the bank, about once a day (doc 10 C32)
 *   series.maturity         every 3600 s — repayment notices T-30/T-7/T-1; active → matured (doc 09 S19)
 *   consultations.remind    every 3600 s — the day before a confirmed consultation (doc 09 S27)
 *   tasks.escalate          every 3600 s — staff tasks past their chain deadline → the fund manager's list (doc 09 S29)
 *   vp.deadlines            every 3600 s — the improver clock of VP letters; reject after the deadline (doc 09 S28)
 *   kyb.expiry              hourly      — reminders 30/7 days ahead, expiry + on-chain revoke
 *   applications.expiry     hourly      — drafts/returned applications inactive for 60 days
 * Each job holds a DB lease, so running two workers is safe (the second one skips).
 *
 *   npm run worker -w @tp/api
 */
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { Logger } from "@nestjs/common";
import { loadConfig } from "./config.js";
import { AppModule, buildDeps } from "./app.module.js";
import { ChainService } from "./chain/chain.service.js";
import { DepositsService } from "./deposits/deposits.service.js";
import { DB, type Db } from "./db/db.js";
import { withLease } from "./common/lease.js";
import { NotificationsService } from "./notifications/notifications.service.js";
import { KybService } from "./kyb/kyb.service.js";
import { ApplicationsService } from "./applications/applications.service.js";
import { WithdrawalsService } from "./withdrawals/withdrawals.service.js";
import { TicketsService } from "./tickets/tickets.service.js";
import { LimitsService } from "./cases/limits.service.js";
import { OfferingsService } from "./offerings/offerings.service.js";
import { IssuanceService } from "./offerings/issuance.service.js";
import { ConsultationsService } from "./services/consultations.service.js";
import { VpService } from "./services/vp.service.js";
import { RepaymentsService } from "./contracts/repayments.service.js";
import { PayoutsService } from "./contracts/payouts.service.js";
import { AccessService } from "./access/access.service.js";
import { FundAccountsService } from "./fund/accounts.service.js";
import { FundWalletService } from "./fund/wallet.service.js";
import { OrgsService } from "./orgs/orgs.service.js";

const log = new Logger("worker");

async function main() {
  const config = loadConfig();
  const deps = buildDeps(config);
  const ctx = await NestFactory.createApplicationContext(AppModule.register(deps), { logger: ["error", "warn", "log"] });
  const chain = ctx.get(ChainService);
  const deposits = ctx.get(DepositsService);
  const db = ctx.get<Db>(DB);
  const notifications = ctx.get(NotificationsService);
  const kyb = ctx.get(KybService);
  const apps = ctx.get(ApplicationsService);
  const withdrawals = ctx.get(WithdrawalsService);
  const tickets = ctx.get(TicketsService);
  const limits = ctx.get(LimitsService);
  const offerings = ctx.get(OfferingsService);
  const issuance = ctx.get(IssuanceService);
  const consultations = ctx.get(ConsultationsService);
  const vp = ctx.get(VpService);
  const access = ctx.get(AccessService);
  const payouts = ctx.get(PayoutsService);
  const repayments = ctx.get(RepaymentsService);
  const orgs = ctx.get(OrgsService);
  const fundAccounts = ctx.get(FundAccountsService);
  const fundWallet = ctx.get(FundWalletService);

  let stopping = false;
  const every = (name: string, ms: number, fn: () => Promise<unknown>) => {
    const run = async () => {
      if (stopping) return;
      try {
        const r = await fn();
        if (r && JSON.stringify(r) !== "{}") log.log(`${name}: ${JSON.stringify(r)}`);
      } catch (e: any) {
        log.error(`${name} failed: ${e?.message ?? e}`);
      } finally {
        if (!stopping) setTimeout(run, ms);
      }
    };
    void run();
  };

  every("chain.outbox", 10_000, () => withLease(db, "chain.outbox", 120, () => chain.processOutbox()));
  every("cobank.deposits.poll", 120_000, () => deposits.poll());
  every("cobank.settlements.poll", 120_000, () => withdrawals.poll());
  every("notifications.sms", 30_000, () => withLease(db, "notifications.sms", 120, () => notifications.sendQueuedSms()));
  every("invitations.deliver", 30_000, () => orgs.deliverQueuedInvitations());
  every("kyb.expiry", 3_600_000, () => kyb.runExpiry());
  every("applications.expiry", 3_600_000, () => withLease(db, "applications.expiry", 600, () => apps.expireInactive()));
  every("tickets.escalate", 600_000, () => tickets.escalateOverdue());
  every("visits.remind", 3_600_000, () => limits.remindVisits());
  every("cases.housekeeping", 3_600_000, () => limits.housekeeping());
  every("series.close", 600_000, () => offerings.closeDue());
  every("disbursements.poll", 120_000, () => issuance.pollDisbursements());
  every("service_payouts.poll", 120_000, () => payouts.poll());
  every("fund_transfers.poll", 120_000, () => fundWallet.poll());
  every("fund.balances", 3_600_000, () => fundAccounts.refreshAll());
  every("repayments.daily", 3_600_000, () => repayments.daily());
  every("series.maturity", 3_600_000, () => issuance.maturityJob());
  every("consultations.remind", 3_600_000, () => consultations.remind());
  every("vp.deadlines", 3_600_000, () => vp.deadlines());
  every("tasks.escalate", 3_600_000, () => access.escalateTasks());

  const stop = async () => {
    stopping = true;
    log.log("stopping…");
    await ctx.close();
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  log.log(`worker started (chain=${config.providers.chain}, cobank=${config.providers.cobank})`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
