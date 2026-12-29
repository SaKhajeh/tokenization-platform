/**
 * Investment requests (doc 09 D7). The company introduces a project; the fund picks one of four outcomes:
 *  - more_docs: the company adds what is asked and sends it again;
 *  - scoring: the company goes to credit scoring (the credit case opens for it);
 *  - crowdfunding: the fund opens the tokenised application (orgs.crowdfunding_enabled) — fund manager only;
 *  - rejected.
 * The investment assessment itself happens outside the system.
 */
import { Inject, Injectable } from "@nestjs/common";
import { INVESTMENT, jalaliYearOf, transition, type InvestmentDecision, type InvestmentStatus } from "@tp/domain";
import { DB, type Db, type Queryable } from "../db/db.js";
import { AuditService } from "../audit/audit.service.js";
import { ApiError } from "../common/errors.js";
import { actor, type AppRequest } from "../common/context.js";
import { uuidv7 } from "../common/ids.js";
import { closeWorkflowTasks, staffTask } from "../common/workflow.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { CasesService } from "../cases/cases.service.js";
import { tehranToday } from "../applications/applications.service.js";

const err = {
  notFound: () => new ApiError(404, "NOT_FOUND", "Not found", "یافت نشد."),
  kyb: () => new ApiError(409, "KYB_REQUIRED", "Submit the organisation's identity verification first", "ابتدا احراز هویت سازمان را ارسال کنید."),
  open: () => new ApiError(409, "INVESTMENT_OPEN", "An investment request is already open", "یک درخواست سرمایه‌گذاری باز دارید؛ ابتدا نتیجه‌ی آن را ببینید."),
  state: () => new ApiError(409, "INVALID_STATE", "Not possible in the current state", "در وضعیت فعلی درخواست ممکن نیست."),
  managerOnly: () => new ApiError(403, "FUND_MANAGER_ONLY", "Only the fund manager opens crowdfunding", "باز کردن تأمین مالی جمعی با مدیر صندوق است."),
};

export interface InvestmentInput { title: string; summary: string; stage: string; amount_rials: string }

@Injectable()
export class InvestmentsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly cases: CasesService,
  ) {}

  private view(r: any, staff = false) {
    return {
      id: r.id, request_no: r.request_no, title: r.title, summary: r.summary, stage: r.stage, amount_rials: String(r.amount_rials), status: r.status,
      company_note: r.company_note, decision_note: r.decision_note, decided_at: r.decided_at, created_at: r.created_at, updated_at: r.updated_at,
      ...(staff ? { org_id: r.org_id, legal_name: r.legal_name, decided_by: r.decided_by, created_by: r.created_by, recommend_note: r.recommend_note, recommended_by: r.recommended_by, recommended_at: r.recommended_at } : {}),
    };
  }

  private async move(q: Queryable, r: any, to: InvestmentStatus, actorId: string, note: string | null) {
    transition("investment_request", INVESTMENT, r.status as InvestmentStatus, to);
    await q.query(`insert into investment_request_events (id, request_id, from_status, to_status, note, actor_id) values ($1,$2,$3,$4,$5,$6)`, [uuidv7(), r.id, r.status, to, note, actorId]);
    r.status = to;
  }

  async create(req: AppRequest, input: InvestmentInput) {
    const orgId = req.org!.id;
    return this.db.tx(async (q) => {
      const org = (await q.query(`select * from orgs where id = $1 for update`, [orgId])).rows[0];
      if (org.kyb_status === "not_started") throw err.kyb();
      if ((await q.query(`select 1 from investment_requests where org_id = $1 and status in ('submitted','more_docs','scoring')`, [orgId])).rows[0]) throw err.open();
      const id = uuidv7();
      const n = Number((await q.query(`select nextval('investment_request_no_seq') as n`)).rows[0].n);
      const no = `IN-${jalaliYearOf(tehranToday())}-${String(n).padStart(5, "0")}`;
      await q.query(
        `insert into investment_requests (id, org_id, request_no, title, summary, stage, amount_rials, created_by) values ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [id, orgId, no, input.title, input.summary, input.stage, input.amount_rials, req.user!.id],
      );
      await q.query(`insert into investment_request_events (id, request_id, from_status, to_status, actor_id) values ($1,$2,null,'submitted',$3)`, [uuidv7(), id, req.user!.id]);
      await staffTask(q, { title: `بررسی درخواست سرمایه‌گذاری — ${org.legal_name}`, linkedType: "investment_request", linkedId: id, role: "tokenisation_officer", key: "investment.review", dueInHours: 120 });
      await this.audit.append(q, { ...actor(req), orgId, action: "investment_request.created", entityType: "investment_request", entityId: id, after: { request_no: no, amount_rials: input.amount_rials } });
      return this.view((await q.query(`select * from investment_requests where id = $1`, [id])).rows[0]);
    });
  }

  private async lock(q: Queryable, id: string, orgId: string | null) {
    const r = (await q.query(`select * from investment_requests where id = $1 ${orgId ? "and org_id = $2" : ""} for update`, orgId ? [id, orgId] : [id])).rows[0];
    if (!r) throw err.notFound();
    return r;
  }

  /** After «more documents»: the company answers and sends it back. */
  async resubmit(req: AppRequest, id: string, note: string) {
    return this.db.tx(async (q) => {
      const r = await this.lock(q, id, req.org!.id);
      if (r.status !== "more_docs") throw err.state();
      await this.move(q, r, "submitted", req.user!.id, note);
      await q.query(`update investment_requests set status = 'submitted', company_note = $2, recommend_note = null, recommended_by = null, recommended_at = null, updated_at = now() where id = $1`, [id, note]);
      await staffTask(q, { title: `پاسخ شرکت به درخواست مدارک — ${r.request_no}`, linkedType: "investment_request", linkedId: id, role: "tokenisation_officer", key: "investment.review", dueInHours: 72 });
      await this.audit.append(q, { ...actor(req), orgId: r.org_id, action: "investment_request.resubmitted", entityType: "investment_request", entityId: id });
      return this.view((await q.query(`select * from investment_requests where id = $1`, [id])).rows[0]);
    });
  }

  async withdraw(req: AppRequest, id: string) {
    return this.db.tx(async (q) => {
      const r = await this.lock(q, id, req.org!.id);
      await this.move(q, r, "withdrawn", req.user!.id, null);
      await q.query(`update investment_requests set status = 'withdrawn', updated_at = now() where id = $1`, [id]);
      await closeWorkflowTasks(q, "investment_request", id, req.user!.id);
      await this.audit.append(q, { ...actor(req), orgId: r.org_id, action: "investment_request.withdrawn", entityType: "investment_request", entityId: id });
      return this.view((await q.query(`select * from investment_requests where id = $1`, [id])).rows[0]);
    });
  }

  async mine(req: AppRequest) {
    return (await this.db.query(`select * from investment_requests where org_id = $1 order by created_at desc`, [req.org!.id])).rows.map((r: any) => this.view(r));
  }

  async staffList(status?: string) {
    return (await this.db.query(
      `select i.*, o.legal_name from investment_requests i join orgs o on o.id = i.org_id where ($1::text is null or i.status = $1) order by i.created_at desc limit 500`,
      [status ?? null],
    )).rows.map((r: any) => this.view(r, true));
  }

  async staffOne(id: string) {
    const r = (await this.db.query(`select i.*, o.legal_name from investment_requests i join orgs o on o.id = i.org_id where i.id = $1`, [id])).rows[0];
    if (!r) throw err.notFound();
    const events = (await this.db.query(`select from_status, to_status, note, actor_id, at from investment_request_events where request_id = $1 order by at`, [id])).rows;
    return { ...this.view(r, true), events };
  }

  /** The tokenisation officer finds the project fit for crowdfunding; the fund manager decides. */
  async recommend(req: AppRequest, id: string, note: string) {
    return this.db.tx(async (q) => {
      const r = await this.lock(q, id, null);
      if (!["submitted", "scoring"].includes(r.status) || r.recommended_at) throw err.state();
      await q.query(`update investment_requests set recommend_note = $2, recommended_by = $3, recommended_at = now(), updated_at = now() where id = $1`, [id, note, req.user!.id]);
      await closeWorkflowTasks(q, "investment_request", id, req.user!.id);
      await staffTask(q, { title: `پیشنهاد تأمین مالی جمعی — ${r.request_no}`, description: note, linkedType: "investment_request", linkedId: id, role: "fund_manager", key: "investment.crowdfunding", dueInHours: 72 });
      await this.audit.append(q, { ...actor(req), orgId: r.org_id, action: "investment_request.recommended", entityType: "investment_request", entityId: id, after: { note } });
      return this.view((await q.query(`select * from investment_requests where id = $1`, [id])).rows[0], true);
    });
  }

  async decide(req: AppRequest, id: string, decision: InvestmentDecision, note: string) {
    if (decision === "crowdfunding" && !req.user!.staffRoles.includes("fund_manager")) throw err.managerOnly();
    return this.db.tx(async (q) => {
      const r = await this.lock(q, id, null);
      await this.move(q, r, decision, req.user!.id, note);
      await q.query(`update investment_requests set status = $2, decision_note = $3, decided_by = $4, decided_at = now(), updated_at = now() where id = $1`, [id, decision, note, req.user!.id]);
      if (decision === "crowdfunding") {
        await q.query(`update orgs set crowdfunding_enabled = true, crowdfunding_enabled_by = $2, updated_at = now() where id = $1`, [r.org_id, req.user!.id]);
      }
      if (decision === "scoring" || decision === "crowdfunding") {
        // credit scoring needs the credit case; the tokenised application uses the limit too
        await q.query(`update orgs set wants_financing = true, updated_at = now() where id = $1`, [r.org_id]);
        await this.cases.openIfEligible(q, r.org_id, req.user!.id);
      }
      await closeWorkflowTasks(q, "investment_request", id, req.user!.id);
      await this.notifications.notify(q, { to: { orgId: r.org_id }, event: `investment.${decision}` as const, params: { no: r.request_no, note } });
      await this.audit.append(q, { ...actor(req), orgId: r.org_id, action: `investment_request.${decision}`, entityType: "investment_request", entityId: id, after: { note } });
      return this.view((await q.query(`select * from investment_requests where id = $1`, [id])).rows[0]);
    });
  }
}
