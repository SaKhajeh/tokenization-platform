/**
 * Worksheets and the review after them (doc 09 S21–S24, phase 3). See @tp/domain/worksheets.
 *
 *   worksheet  the company fills the fund's form (preparer saves; an approver sends it with OTP)
 *   submitted → screening (analyst: pass / return with items / reject)
 *   limitcheck  the project's Ra × Re against the company's limit — for leasing and istisna the buyer's, who receives
 *              the facility; the seller's ceiling is shown to the reviewer (doc 09 S23)
 *   visit      a new visit, or the company's case visit if it is recent enough (D2)
 *   predefense the one-page summary meeting (routes that have one)
 *   committee  the fund manager records the approved amount, the collateral the committee decided and the commitments;
 *              the amount is deducted from the limit; above the route's free cap the Innovation Fund must approve (innov)
 *   commitments the company signs the commitments (OTP now; the Jibit signature later, D5)
 *   contract   followed in person by the fund's staff (D4) → completed
 *
 * The company never sees the reviewers' coefficients (D3): the company view carries only the outcome of each stage.
 */
import { Inject, Injectable } from "@nestjs/common";
import {
  SR_PART, BUYER_FA, DEFAULT_SERVICE_RULES, PREDEFENSE, SERVICE_REQUEST, TWO_PARTY, capCheck, isoFromUtcDate, toRials, transition, worksheetAmount, worksheetDocIds, worksheetMissing,
  type BuyerState, type FacilityRoute, type ServiceKind, type ServiceRequestStatus, type ServiceRules, type Worksheet, facilityLeft, maySettle,
} from "@tp/domain";
import { DB, type Db, type Queryable } from "../db/db.js";
import { AuditService } from "../audit/audit.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { LimitsService } from "../cases/limits.service.js";
import { ApiError, Errors } from "../common/errors.js";
import { actor, type AppRequest } from "../common/context.js";
import { uuidv7 } from "../common/ids.js";
import { closeWorkflowTasks, staffTask } from "../common/workflow.js";
import { tehranToday } from "../applications/applications.service.js";
import { CONFIG } from "../common/tokens.js";
import { loadAccess, sodOn } from "../access/access.service.js";
import type { AppConfig } from "../config.js";
import { type ObjectStorage, STORAGE } from "../integrations/providers.js";
import { capacityOf, reopenShortLetter } from "./letters.js";
import { RepaymentsService } from "../contracts/repayments.service.js";
import { ContractsService, type ContractInput, type FrameworkInput } from "../contracts/contracts.service.js";

const err = {
  state: (what: string, s: string) => new ApiError(409, "WRONG_STATE", `${what} is not possible in state ${s}`, "این کار در وضعیت فعلی درخواست ممکن نیست.", { state: s }),
  docs: () => new ApiError(422, "DOCUMENT_INVALID", "Documents must be this company's uploaded documents", "مدارک باید از مدارک بارگذاری‌شده‌ی همین شرکت باشند."),
  missing: (m: { key: string; fa: string }[]) => new ApiError(422, "WORKSHEET_INCOMPLETE", `${m.length} item(s) missing`, `${m.length} مورد ناقص است: ${m.slice(0, 5).map((x) => x.fa).join("، ")}${m.length > 5 ? "…" : ""}`, { missing: m }),
  overLetter: (letter: bigint) => new ApiError(422, "AMOUNT_ABOVE_LETTER", "The worksheet amount is above the signed letter", "مبلغ کاربرگ از مبلغ نامه‌ی درخواست بیشتر است.", { letter: letter.toString() }),
  noLongerFits: (left: string) => new ApiError(409, "LIMIT_NO_LONGER_FITS", "The amount no longer fits the company's credit limit", "این مبلغ دیگر در حد اعتباری شرکت جا نمی‌شود؛ پس از بررسی حد، درخواست دیگری تصویب شده یا حد تغییر کرده است. مبلغ مصوب را کمتر کنید یا حد را بازبینی کنید.", { project_ceiling: left }),
  overCap: (max: string) => new ApiError(422, "AMOUNT_ABOVE_CAP", "Above the route's cap", "مبلغ از سقف این خدمت بیشتر است.", { max }),
  noLimit: () => new ApiError(409, "CREDIT_LIMIT_REQUIRED", "A valid credit limit is needed to send it", "ارسال پس از صدور یا تمدید حد اعتباری ممکن است."),
  buyer: (s: BuyerState) => new ApiError(409, "BUYER_LIMIT_REQUIRED", "The buyer needs a valid credit limit", `حد اعتباری خریدار هنوز معتبر نیست (${BUYER_FA[s][0]}).`, { buyer_state: s }),
  unchanged: () => new ApiError(409, "NOT_CHANGED", "Nothing changed since it was returned", "پس از برگشت، هنوز تغییری نداده‌اید."),
  visit: (months: number) => new ApiError(409, "NO_RECENT_VISIT", "No case visit within the reuse period", `بازدید پرونده‌ی شرکت در ${months} ماه اخیر انجام نشده است؛ بازدید تازه ثبت کنید.`),
  approved: () => new ApiError(422, "APPROVED_ABOVE_REQUEST", "The approved amount cannot exceed the request", "مبلغ مصوب نمی‌تواند از مبلغ درخواست بیشتر باشد."),
  issues: () => new ApiError(422, "ISSUES_REQUIRED", "List what the company must fix", "موارد رفع نقص را مشخص کنید."),
};

const big = (x: unknown) => BigInt(String(x ?? "0"));

@Injectable()
export class WorksheetsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly limits: LimitsService,
    @Inject(STORAGE) private readonly storage: ObjectStorage,
    @Inject(CONFIG) private readonly cfg: AppConfig,
    private readonly contracts: ContractsService,
    private readonly repayments: RepaymentsService,
  ) {}

  // ------------------------------------------------------------------ helpers
  /** A request a VP letter introduced (doc 09 S28): its letter number and mode; "specified" skips the limit. */
  private async vp(q: Queryable, r: any): Promise<{ letter_no: string; mode: "limit" | "specified" } | null> {
    if (!r.vp_letter_id) return null;
    return (await q.query(`select letter_no, mode from vp_letters where id = $1`, [r.vp_letter_id])).rows[0] ?? null;
  }

  private async move(q: Queryable, r: any, to: ServiceRequestStatus, actorId: string | null) {
    transition("service_request", SERVICE_REQUEST, r.status as ServiceRequestStatus, to);
    await q.query(`update service_requests set status = $2, updated_at = now() where id = $1`, [r.id, to]);
    await q.query(`insert into service_request_events (id, request_id, from_status, to_status, actor_id) values ($1,$2,$3,$4,$5)`, [uuidv7(), r.id, r.status, to, actorId]);
    r.status = to;
  }
  private async lock(q: Queryable, id: string, orgId?: string) {
    const r = (await q.query(`select * from service_requests where id = $1 ${orgId ? "and org_id = $2" : ""} for update`, orgId ? [id, orgId] : [id])).rows[0];
    if (!r) throw Errors.notFound("Service request");
    return r;
  }
  private async rules(q: Queryable): Promise<ServiceRules> {
    const r = (await q.query(`select version, rules from service_rules order by version desc limit 1`)).rows[0];
    return r ? { version: r.version, ...r.rules } : DEFAULT_SERVICE_RULES;
  }
  private async record(q: Queryable, r: any, stage: string, data: Record<string, unknown>) {
    // separation of duties (doc 09 S11, "one_role"): one person acts in only one part of a request's review
    if (data.by && sodOn(await loadAccess(q), "one_role")) {
      const part = SR_PART[stage === "limitcheck" && data.outcome === "reject" ? "reject" : stage];
      const other = Object.entries(r.review ?? {}).find(([k, v]: [string, any]) => v?.by === data.by && SR_PART[k] && SR_PART[k] !== part);
      if (part && other) throw new ApiError(409, "SOD_ONE_ROLE", "You already acted in another part of this request's review", "شما در بخش دیگری از بررسی همین درخواست اقدام کرده‌اید؛ طبق قواعد تفکیک وظایف، این مرحله با همکار دیگری است.");
    }
    await q.query(`update service_requests set review = review || jsonb_build_object($2::text, $3::jsonb), updated_at = now() where id = $1`, [r.id, stage, JSON.stringify({ ...data, at: new Date().toISOString() })]);
  }

  /** The buyer of a two-party request: who they are in the system and whether their limit is valid. */
  async buyerState(q: Queryable, r: any): Promise<{ state: BuyerState; org_id: string | null; name: string | null; facility_ceiling: string | null; facility_left?: string }> {
    const w: Worksheet = r.worksheet ?? {};
    const id = String(w.buyerId ?? "").replace(/\D/g, "");
    if (!id) return { state: "not_registered", org_id: null, name: null, facility_ceiling: null };
    const org = (await q.query(`select id, legal_name from orgs where national_id = $1`, [id])).rows[0];
    if (!org) return { state: r.buyer_invited_at ? "invited" : "not_registered", org_id: null, name: null, facility_ceiling: null };
    const lim = await this.limits.limitStatus(q, org.id, false);
    if (lim) {
      const cls = (r.collateral_offered ?? []).includes("property") ? "mortgage_1" : "cheque";
      return { state: "valid", org_id: org.id, name: org.legal_name, facility_ceiling: String(lim.ceilings?.facility?.[cls] ?? "0"), facility_left: facilityLeft(lim, cls).toString() };
    }
    const c = (await q.query(`select state from cases where org_id = $1 order by created_at desc limit 1`, [org.id])).rows[0];
    return { state: c && !["closed", "expired", "declined"].includes(c.state) ? "review" : "no_case", org_id: org.id, name: org.legal_name, facility_ceiling: null };
  }

  /** Company-safe view of the worksheet and its review (no coefficients, D3). */
  private async companyView(q: Queryable, r: any) {
    const service = r.service as ServiceKind;
    const w: Worksheet = r.worksheet ?? {};
    const rules = await this.rules(q);
    const cap = service === "guarantee" ? null : rules.caps[service as FacilityRoute] ?? null;
    const lim = await this.limits.limitStatus(q, r.org_id, false);
    const rv = r.review ?? {};
    return {
      id: r.id, request_no: r.request_no, service, status: r.status, worksheet: w, amount: worksheetAmount(service, w).toString(), letter_amount: r.amount_rials === null ? null : String(r.amount_rials),
      missing: worksheetMissing(service, w), cap, limit: lim ? { valid_to: lim.valid_to, ceilings: lim.ceilings, available: lim.available, facility_used: lim.facility_used } : null,
      buyer: TWO_PARTY.includes(service as FacilityRoute) ? await this.buyerState(q, r) : null,
      issues: r.issues ?? [], submitted_at: r.submitted_at, returned_at: r.returned_at, vp: await this.vp(q, r), settles: await this.settlesView(q, r, false),
      outcome: {
        visit: rv.visit ? { date: rv.visit.date ?? null, reused: !!rv.visit.reused } : null,
        predefense: rv.predefense ? { meeting_on: rv.predefense.meeting_on, outcome: rv.predefense.outcome } : null,
        committee: rv.committee ? { decision: rv.committee.decision, approved_amount: rv.committee.approved_amount ?? null, collateral: rv.committee.collateral ?? [], commitments: rv.committee.commitments ?? [], conditions: rv.committee.conditions ?? null, meeting_on: rv.committee.meeting_on } : null,
        innov: rv.innov ? { approved: rv.innov.approved, letter_no: rv.innov.letter_no } : null,
        commitments_signed_at: r.commitments_signed_at,
      },
    };
  }

  // ------------------------------------------------------------------ company
  async get(req: AppRequest, id: string) {
    const r = (await this.db.query(`select * from service_requests where id = $1 and org_id = $2`, [id, req.org!.id])).rows[0];
    if (!r) throw Errors.notFound("Service request");
    return this.companyView(this.db, r);
  }

  async save(req: AppRequest, id: string, w: Worksheet) {
    return this.db.tx(async (q) => {
      const r = await this.lock(q, id, req.org!.id);
      if (r.status !== "worksheet" && r.status !== "returned") throw err.state("Editing the worksheet", r.status);
      const ids = worksheetDocIds(w);
      if (ids.length) {
        const ok = (await q.query(`select id from documents where id = any($1::uuid[]) and org_id = $2 and status = 'uploaded'`, [ids, req.org!.id])).rows.length;
        if (ok !== ids.length) throw err.docs();
      }
      const amount = worksheetAmount(r.service, w);
      await q.query(`update service_requests set worksheet = $2, worksheet_amount = $3, updated_at = now() where id = $1`, [id, JSON.stringify(w), amount.toString()]);
      r.worksheet = w;
      return this.companyView(q, { ...r, worksheet: w });
    });
  }

  /** Invites a buyer who has no account: an SMS with how to register (doc 09 S23). */
  async inviteBuyer(req: AppRequest, id: string, mobile: string) {
    return this.db.tx(async (q) => {
      const r = await this.lock(q, id, req.org!.id);
      if (!TWO_PARTY.includes(r.service)) throw err.state("Inviting a buyer", r.service);
      const b = await this.buyerState(q, r);
      if (b.state !== "not_registered" && b.state !== "invited") throw err.state("Inviting a buyer", b.state);
      const org = (await q.query(`select legal_name from orgs where id = $1`, [r.org_id])).rows[0];
      await q.query(`insert into sms_outbox (id, notification_id, to_mobile, template, text) values ($1, null, $2, 'buyer.invite', $3)`, [
        uuidv7(), mobile, `صندوق پژوهش و فناوری: ${org.legal_name} برای فروش محصول به شما درخواست تأمین مالی داده است. برای دریافت تسهیلات، در سامانه‌ی صندوق ثبت‌نام و پرونده‌ی اعتباری تشکیل دهید.`,
      ]);
      await q.query(`update service_requests set buyer_invited_at = now() where id = $1`, [id]);
      await this.audit.append(q, { ...actor(req), orgId: r.org_id, action: "service_request.buyer_invited", entityType: "service_request", entityId: id });
      return this.companyView(q, { ...r, buyer_invited_at: new Date() });
    });
  }

  /** An approver sends the worksheet with OTP; everything must be complete and fit the letter, the cap and the limit. */
  async submit(req: AppRequest, id: string) {
    const orgId = req.org!.id;
    return this.db.tx(async (q) => {
      const r = await this.lock(q, id, orgId);
      if (r.status !== "worksheet" && r.status !== "returned") throw err.state("Sending", r.status);
      const service = r.service as ServiceKind, w: Worksheet = r.worksheet ?? {};
      const missing = worksheetMissing(service, w);
      if (missing.length) throw err.missing(missing);
      const amount = worksheetAmount(service, w);
      if (r.amount_rials !== null && amount > big(r.amount_rials)) throw err.overLetter(big(r.amount_rials));
      const rules = await this.rules(q);
      const vp = await this.vp(q, r);
      // a VP letter sets the service and the amount; the guideline caps do not apply (the fund is the agent)
      if (service !== "guarantee" && !vp) {
        const c = rules.caps[service as FacilityRoute];
        if (c && capCheck(service as FacilityRoute, amount, rules) === "over") throw err.overCap(c.max);
      }
      if (vp?.mode !== "specified" && !(await this.limits.activeLimit(q, orgId))) throw err.noLimit();
      let buyerOrg: string | null = null;
      if (TWO_PARTY.includes(service as FacilityRoute)) {
        const b = await this.buyerState(q, r);
        if (b.state !== "valid") throw err.buyer(b.state);
        buyerOrg = b.org_id;
      }
      if (r.status === "returned" && r.returned_at && new Date(r.updated_at) <= new Date(r.returned_at)) throw err.unchanged();
      if (r.status === "returned") {
        await q.query(`update service_requests set issues = (select coalesce(jsonb_agg(i || '{"done":true}'::jsonb), '[]'::jsonb) from jsonb_array_elements(issues) i) where id = $1`, [id]);
      }
      await this.move(q, r, "submitted", req.user!.id);
      await q.query(`update service_requests set submitted_by = $2, submitted_at = now(), worksheet_amount = $3, buyer_org_id = $4 where id = $1`, [id, req.user!.id, amount.toString(), buyerOrg]);
      await staffTask(q, { title: `بررسی کاربرگ ${r.request_no ?? ""}`.trim(), linkedType: "service_request", linkedId: id, role: "analyst", key: "worksheet.screen", dueInHours: 48 });
      await this.audit.append(q, { ...actor(req), orgId, action: "service_request.submitted", entityType: "service_request", entityId: id, after: { amount: amount.toString() } });
      return this.companyView(q, r);
    });
  }

  /** After the committee: the company signs the commitments (OTP now, the Jibit signature later — D5). */
  async signCommitments(req: AppRequest, id: string) {
    return this.db.tx(async (q) => {
      const r = await this.lock(q, id, req.org!.id);
      if (r.status !== "commitments") throw err.state("Signing the commitments", r.status);
      await q.query(`update service_requests set commitments_signed_by = $2, commitments_signed_at = now() where id = $1`, [id, req.user!.id]);
      await this.move(q, r, "contract", req.user!.id);
      await staffTask(q, { title: `پیگیری حضوری قرارداد ${r.request_no ?? ""}`.trim(), linkedType: "service_request", linkedId: id, role: "credit_manager", key: "worksheet.contract", dueInHours: 120 });
      await this.audit.append(q, { ...actor(req), orgId: r.org_id, action: "service_request.commitments_signed", entityType: "service_request", entityId: id });
      return this.companyView(q, { ...r, commitments_signed_at: new Date() });
    });
  }

  // ------------------------------------------------------------------ fund
  async staffGet(id: string) {
    const q = this.db;
    const r = (await q.query(`select r.*, o.legal_name, o.national_id from service_requests r join orgs o on o.id = r.org_id where r.id = $1`, [id])).rows[0];
    if (!r) throw Errors.notFound("Service request");
    const rules = await this.rules(q);
    const visit = await this.lastCaseVisit(q, r.org_id);
    const lim = await this.limits.limitStatus(q, r.org_id, true);
    const events = (await q.query(`select from_status, to_status, actor_id, at from service_request_events where request_id = $1 order by at`, [id])).rows;
    return {
      ...(await this.companyView(q, r)), legal_name: r.legal_name, national_id: r.national_id, review: r.review, approved_amount: r.approved_amount === null ? null : String(r.approved_amount),
      collateral_offered: r.collateral_offered, subject: r.subject, limit_staff: lim, last_case_visit: visit, visit_reuse_months: rules.visitReuseMonths ?? 6,
      settles: await this.settlesView(q, r, true),
      seller_facility_ceiling: lim ? String(lim.ceilings?.facility?.cheque ?? "0") : null, events, files: await this.docNames(q, r.worksheet ?? {}),
    };
  }

  /** A worksheet document in the reviewer's viewer, or downloaded — only documents the worksheet refers to; logged. */
  async openFile(req: AppRequest, id: string, docId: string, action: "view" | "download") {
    const r = (await this.db.query(`select worksheet from service_requests where id = $1`, [id])).rows[0];
    // cheque images and the documents of a payment stage belong to the request too
    const cheque = !!(await this.db.query(`select 1 from debt_cheques where request_id = $1 and $2 = any(image_ids) union all select 1 from payment_stages where request_id = $1 and $2 = any(document_ids)`, [id, docId])).rows[0];
    if (!r || (!cheque && !worksheetDocIds(r.worksheet ?? {}).includes(docId))) throw Errors.notFound("File");
    const d = (await this.db.query(`select storage_key, filename, mime, status from documents where id = $1`, [docId])).rows[0];
    if (!d || d.status !== "uploaded") throw Errors.notFound("File");
    await this.db.query(`insert into document_access_log (id, document_id, user_id, org_id, action, ip) values ($1,$2,$3,null,$4,$5)`, [uuidv7(), docId, req.user!.id, action, req.ip ?? null]);
    const ttl = this.cfg.documentUrlTtlSec;
    const url = await this.storage.presignGet(d.storage_key, d.filename, ttl, { disposition: action === "view" ? "inline" : "attachment", mime: d.mime });
    return { url, expires_in: ttl, action, mime: d.mime, filename: d.filename };
  }

  /** Document names for the reviewer (id → file name). */
  private async docNames(q: Queryable, w: Worksheet) {
    const ids = worksheetDocIds(w);
    if (!ids.length) return {};
    const rows = (await q.query(`select id, filename, mime from documents where id = any($1::uuid[])`, [ids])).rows;
    return Object.fromEntries(rows.map((x: any) => [x.id, { filename: x.filename, mime: x.mime }]));
  }

  private async lastCaseVisit(q: Queryable, orgId: string) {
    const v = (await q.query(
      `select v.visit_date, v.done_at, v.findings from case_visits v join cases c on c.id = v.case_id where c.org_id = $1 and v.state = 'done' order by v.done_at desc limit 1`, [orgId])).rows[0];
    return v ? { visit_date: isoFromUtcDate(v.visit_date), done_at: v.done_at, findings: v.findings } : null;
  }

  async screening(req: AppRequest, id: string, input: { outcome: "pass" | "return" | "reject"; note?: string | null; issues?: { key?: string | null; msg: string }[] }) {
    return this.db.tx(async (q) => {
      const r = await this.lock(q, id);
      if (r.status === "submitted") await this.move(q, r, "screening", req.user!.id);
      if (r.status !== "screening") throw err.state("Screening", r.status);
      await this.record(q, r, "screening", { outcome: input.outcome, note: input.note ?? null, by: req.user!.id });
      if (input.outcome === "return") return this.returnIt(q, req, r, input.issues ?? [], "screening");
      if (input.outcome === "reject") return this.reject(q, req, r, input.note ?? "");
      await this.move(q, r, (await this.vp(q, r))?.mode === "specified" ? "visit" : "limitcheck", req.user!.id);
      return this.staffGetIn(q, r.id);
    });
  }

  private async returnIt(q: Queryable, req: AppRequest, r: any, issues: { key?: string | null; msg: string }[], stage: string) {
    if (!issues.length) throw err.issues();
    await q.query(`update service_requests set issues = $2, returned_at = now() where id = $1`, [r.id, JSON.stringify(issues.map((i) => ({ key: i.key ?? null, msg: i.msg, done: false, stage })))]);
    await this.move(q, r, "returned", req.user!.id);
    await closeWorkflowTasks(q, "service_request", r.id, req.user!.id);
    await this.notifications.notify(q, { to: { orgId: r.org_id, orgRoles: ["org_admin", "preparer", "approver"] }, event: "worksheet.returned", params: { no: r.request_no ?? "", n: String(issues.length), id: r.id } });
    await this.audit.append(q, { ...actor(req), orgId: r.org_id, action: "service_request.returned", entityType: "service_request", entityId: r.id, after: { issues } });
    return this.staffGetIn(q, r.id);
  }

  private async reject(q: Queryable, req: AppRequest, r: any, note: string) {
    if (note.trim().length < 5) throw new ApiError(422, "REASON_REQUIRED", "A reason is required", "ذکر دلیل الزامی است.");
    await this.move(q, r, "rejected", req.user!.id);
    await closeWorkflowTasks(q, "service_request", r.id, req.user!.id);
    await this.notifications.notify(q, { to: { orgId: r.org_id, orgRoles: ["org_admin", "approver"] }, event: "worksheet.rejected", params: { no: r.request_no ?? "", note, id: r.id } });
    await this.audit.append(q, { ...actor(req), orgId: r.org_id, action: "service_request.rejected", entityType: "service_request", entityId: r.id, after: { note } });
    return this.staffGetIn(q, r.id);
  }

  private async staffGetIn(_q: Queryable, id: string) { return { id, status: (await _q.query(`select status from service_requests where id = $1`, [id])).rows[0].status }; }

  // ------------------------------------------------------------------ a facility that settles an older one (doc 10 C31)
  /** The plan as the older debt stands now, not more than the new facility; what it frees counts for this request. */
  private async settleCredit(q: Queryable, r: any, amount: bigint): Promise<bigint> {
    if (!r.settles_id) return 0n;
    const want = big(r.settles_amount), open = (await q.query(`select status from facility_loans where request_id = $1`, [r.settles_id])).rows[0].status === "active";
    const p = open ? await this.repayments.planSettle(q, r, r.settles_id, want < amount ? want : amount) : null;
    if (!p?.amount) {
      await q.query(`update service_requests set settles_id = null, settles_amount = null, settles_frees = null where id = $1`, [r.id]); // settled meanwhile: nothing is left to plan
      r.settles_id = r.settles_amount = r.settles_frees = null;
      return 0n;
    }
    await q.query(`update service_requests set settles_amount = $2, settles_frees = $3 where id = $1`, [r.id, p.amount.toString(), p.frees.toString()]);
    r.settles_amount = p.amount.toString(); r.settles_frees = p.frees.toString();
    return this.limits.settleCredit(q, r);
  }
  private async settlesView(q: Queryable, r: any, staff: boolean) {
    const old = r.settles_id && (await q.query(`select coalesce(s.request_no, a.application_no) as no, l.application_id from facility_loans l left join service_requests s on s.id = l.request_id left join applications a on a.id = l.application_id where l.request_id = $1`, [r.settles_id])).rows[0];
    const plan = old ? { request_id: r.settles_id, request_no: old.no, amount: String(r.settles_amount), ...(staff ? { frees: String(r.settles_frees ?? 0), crowdfunding: !!old.application_id } : {}) } : null;
    return staff ? { plan, options: maySettle(r) ? await this.repayments.settleable(q, r.org_id, r.id) : [] } : plan;
  }
  /** The expert marks (or clears) it; a letter the limit stopped goes on at once when it fits now. */
  async setSettles(req: AppRequest, id: string, input: { request_id: string | null; amount?: string | null }) {
    return this.db.tx(async (q) => {
      const r = await this.lock(q, id);
      if (!maySettle(r)) throw err.state("Marking the older facility", r.status);
      const before = { settles_id: r.settles_id, settles_amount: r.settles_amount };
      const amount = big(r.worksheet_amount ?? r.amount_rials);
      const p = input.request_id ? await this.repayments.planSettle(q, r, input.request_id, big(input.amount) < amount ? big(input.amount) : amount) : null;
      if (p && p.amount <= 0n) throw err.state("Marking the older facility", "nothing left");
      await q.query(`update service_requests set settles_id = $2, settles_amount = $3, settles_frees = $4, settles_by = $5, settles_at = now(), updated_at = now() where id = $1`,
        [id, input.request_id, p?.amount.toString() ?? null, p?.frees.toString() ?? null, req.user!.id]);
      Object.assign(r, { settles_id: input.request_id, settles_amount: p?.amount.toString() ?? null, settles_frees: p?.frees.toString() ?? null });
      await this.audit.append(q, { ...actor(req), orgId: r.org_id, action: p ? "service_request.settles_marked" : "service_request.settles_cleared", entityType: "service_request", entityId: id, before, after: { settles_id: input.request_id, amount: p?.amount.toString() ?? null, frees: p?.frees.toString() ?? null } });
      const fits = r.status === "limit_short" ? await reopenShortLetter(q, id, this.limits, this.notifications) : null;
      const capacity = r.status === "limit_short" && !fits ? await capacityOf(q, r, this.limits) : null;
      return { ...(await this.staffGetIn(q, id)), fits, capacity: capacity?.toString() ?? null };
    });
  }

  /** The project's fit (S-11 method): the company's limit — the buyer's for leasing and istisna. */
  async limitCheck(req: AppRequest, id: string, input: { ra: number; re: number; reason: string }) {
    return this.db.tx(async (q) => {
      const r = await this.lock(q, id);
      if (r.status !== "limitcheck") throw err.state("A limit check", r.status);
      const holder = TWO_PARTY.includes(r.service) ? r.buyer_org_id : r.org_id;
      const cls = (r.collateral_offered ?? []).includes("property") ? "mortgage_1" : "cheque";
      const fit = await this.limits.projectFit(q, { applicant_org_id: holder, requested_amount: r.worksheet_amount, service_type: r.service === "guarantee" ? "guarantee" : "facility", collateral: cls, credit: await this.settleCredit(q, r, big(r.worksheet_amount)) }, input.ra, input.re);
      const ceiling = toRials(fit.chk.projectCeiling).toString();
      await this.record(q, r, "limitcheck", { ...input, holder, fits: fit.chk.fits, project_ceiling: ceiling, by: req.user!.id });
      if (fit.chk.fits) await this.move(q, r, "visit", req.user!.id);
      await this.audit.append(q, { ...actor(req), orgId: r.org_id, action: fit.chk.fits ? "service_request.limit_ok" : "service_request.limit_short", entityType: "service_request", entityId: id, after: { ...input, project_ceiling: ceiling } });
      return { id, status: r.status, fits: fit.chk.fits, project_ceiling: ceiling };
    });
  }

  /** At the limit check or the visit the reviewer may end the request with a reason (e.g. the project does not fit). */
  async rejectAt(req: AppRequest, id: string, reason: string) {
    return this.db.tx(async (q) => {
      const r = await this.lock(q, id);
      if (!["limitcheck", "visit", "debt_scoring", "fw_check"].includes(r.status)) throw err.state("Rejecting here", r.status);
      await this.record(q, r, r.status, { outcome: "reject", note: reason, by: req.user!.id });
      return this.reject(q, req, r, reason);
    });
  }

  /** A new project visit, or the company's case visit reused if recent enough (D2). */
  async visit(req: AppRequest, id: string, input: { reuse?: boolean; visit_date?: string; findings?: string }) {
    return this.db.tx(async (q) => {
      const r = await this.lock(q, id);
      if (r.status !== "visit") throw err.state("Recording the visit", r.status);
      if (input.reuse) {
        const months = (await this.rules(q)).visitReuseMonths ?? 6;
        const v = await this.lastCaseVisit(q, r.org_id);
        const cut = new Date(Date.parse(`${tehranToday()}T00:00:00Z`)); cut.setUTCMonth(cut.getUTCMonth() - months);
        if (!v || v.visit_date < cut.toISOString().slice(0, 10)) throw err.visit(months);
        await this.record(q, r, "visit", { reused: true, date: v.visit_date, by: req.user!.id });
      } else {
        if (!input.visit_date || !input.findings || input.findings.trim().length < 5) throw new ApiError(422, "VISIT_DETAILS_REQUIRED", "Date and findings are required", "تاریخ و نتیجه‌ی بازدید را ثبت کنید.");
        await this.record(q, r, "visit", { reused: false, date: input.visit_date, findings: input.findings, by: req.user!.id });
      }
      await this.move(q, r, PREDEFENSE[r.service as FacilityRoute] ? "predefense" : "committee", req.user!.id);
      if (r.status === "committee") await closeWorkflowTasks(q, "service_request", id, req.user!.id);
      if (r.status === "committee") await staffTask(q, { title: `کمیته‌ی ${r.request_no ?? ""}`.trim(), linkedType: "service_request", linkedId: id, role: "fund_manager", key: "worksheet.committee", dueInHours: 120 });
      return this.staffGetIn(q, id);
    });
  }

  async predefense(req: AppRequest, id: string, input: { outcome: "pass" | "return" | "reject"; meeting_on: string; note?: string | null; issues?: { key?: string | null; msg: string }[] }) {
    return this.db.tx(async (q) => {
      const r = await this.lock(q, id);
      if (r.status !== "predefense") throw err.state("The pre-defense", r.status);
      await this.record(q, r, "predefense", { outcome: input.outcome, meeting_on: input.meeting_on, note: input.note ?? null, by: req.user!.id });
      if (input.outcome === "return") return this.returnIt(q, req, r, input.issues ?? [], "predefense");
      if (input.outcome === "reject") return this.reject(q, req, r, input.note ?? "");
      await this.move(q, r, "committee", req.user!.id);
      await closeWorkflowTasks(q, "service_request", id, req.user!.id);
      await staffTask(q, { title: `کمیته‌ی ${r.request_no ?? ""}`.trim(), linkedType: "service_request", linkedId: id, role: "fund_manager", key: "worksheet.committee", dueInHours: 120 });
      return this.staffGetIn(q, id);
    });
  }

  /**
   * The committee (recorded by the fund manager): approved amount, the collateral it decided, the commitments the
   * company signs. The approved amount is deducted from the limit (the buyer's for leasing and istisna).
   */
  async committee(req: AppRequest, id: string, input: {
    decision: "approve" | "reject"; meeting_on: string; approved_amount?: string; collateral?: string[]; commitments?: string[]; conditions?: string | null; note?: string | null;
    contract?: ContractInput; framework?: FrameworkInput; use_framework?: boolean;
  }) {
    return this.db.tx(async (q) => {
      const r = await this.lock(q, id);
      if (r.status !== "committee") throw err.state("The committee", r.status);
      if (input.meeting_on > tehranToday()) throw new ApiError(422, "MEETING_IN_FUTURE", "The meeting date cannot be in the future", "تاریخ جلسه‌ی کمیته نمی‌تواند آینده باشد.");
      if (input.decision === "reject") {
        await this.record(q, r, "committee", { decision: "reject", meeting_on: input.meeting_on, note: input.note ?? null, by: req.user!.id });
        return this.reject(q, req, r, input.note ?? "");
      }
      const amount = big(input.approved_amount);
      // debt purchase has no worksheet: the letter's amount (the cheques' face value) is the request (doc 10 C9)
      if (amount <= 0n || amount > big(r.service === "debt" ? r.amount_rials : r.worksheet_amount)) throw err.approved();
      const debtType = r.service === "debt" && await this.contracts.checkCommittee(q, input.contract?.template, amount, input.contract?.values ?? {});
      const lc = r.review?.limitcheck;
      const holder = TWO_PARTY.includes(r.service) ? r.buyer_org_id : r.org_id;
      const vp = await this.vp(q, r);
      // the collateral a VP letter specifies stands instead of a limit: nothing is deducted (doc 09 S28)
      const usageId = vp?.mode === "specified" ? null : uuidv7();
      // what fitted at the limit check may not fit now: another request of the company was approved since (doc 10 C29)
      if (usageId && (lc || r.service === "debt")) {
        const cls = r.service !== "debt" && (r.collateral_offered ?? []).includes("property") ? "mortgage_1" : "cheque";
        const own = lc ? null : await this.limits.activeLimit(q, holder); // a debt purchase has no project check: the case's own Ra × Re
        const fit = await this.limits.projectFit(q, { applicant_org_id: holder, requested_amount: amount.toString(), service_type: r.service === "guarantee" ? "guarantee" : "facility", collateral: cls, credit: await this.settleCredit(q, r, amount) }, Number(lc?.ra ?? own?.ra ?? 1), Number(lc?.re ?? own?.re ?? 1));
        if (!fit.chk.fits) throw err.noLongerFits(toRials(fit.chk.projectCeiling).toString());
      }
      if (usageId) await q.query(
        `insert into limit_usages (id, org_id, source_type, source_id, description, amount_rials, ra, re, created_by) values ($1,$2,'service_request',$3,$4,$5,$6,$7,$8)`,
        [usageId, holder, r.id, `مصوبه‌ی ${r.request_no ?? r.service}`, amount.toString(), lc?.ra ?? 1, lc?.re ?? 1, req.user!.id],
      );
      await q.query(`update service_requests set approved_amount = $2, usage_id = $3 where id = $1`, [id, amount.toString(), usageId]);
      await this.record(q, r, "committee", {
        decision: "approve", meeting_on: input.meeting_on, approved_amount: amount.toString(), collateral: input.collateral ?? [], commitments: input.commitments ?? [], conditions: input.conditions ?? null, by: req.user!.id,
        // debt purchase: the contract is made after the cheques; the committee's numbers wait here
        ...(r.service === "debt" ? { contract_values: input.contract?.values ?? {}, contract_type: debtType } : {}),
      });
      r.review = { ...(r.review ?? {}), committee: { contract_values: input.contract?.values ?? {}, contract_type: debtType || undefined } };
      const rules = await this.rules(q);
      await closeWorkflowTasks(q, "service_request", id, req.user!.id);
      if (r.service === "debt") {
        // debt purchase: the fund manager sets the monthly rate next; the contract follows the approved cheques
        await this.move(q, r, "debt_rate", req.user!.id);
        await staffTask(q, { title: `نرخ خرید دین ${r.request_no ?? ""}`.trim(), linkedType: "service_request", linkedId: id, role: "fund_manager", key: "debt.rate", dueInHours: 48 });
      } else {
        // doc 10 C4–C5: the committee's contracts (template, locked numbers, collateral; a multiple-use contract if decided)
        await this.contracts.createForCommittee(q, req, r, amount, input.contract, input.framework, input.use_framework);
        const needsInnov = !vp && r.service !== "guarantee" && r.service !== "internal" && capCheck(r.service as FacilityRoute, amount, rules) === "innovation_approval";
        if (needsInnov) {
          await this.move(q, r, "innov", req.user!.id);
          await staffTask(q, { title: `تأییدیه‌ی صندوق نوآوری برای ${r.request_no ?? ""}`.trim(), linkedType: "service_request", linkedId: id, role: "credit_manager", key: "worksheet.innov", dueInHours: 240 });
        } else {
          await this.contracts.openDraft(q, r, req.user!.id);
          await this.notifyCommitments(q, r, amount);
        }
      }
      await this.audit.append(q, { ...actor(req), orgId: r.org_id, action: "service_request.committee_approved", entityType: "service_request", entityId: id, after: { approved_amount: amount.toString(), collateral: input.collateral ?? [] } });
      return this.staffGetIn(q, id);
    });
  }

  private async notifyCommitments(q: Queryable, r: any, amount: bigint) {
    await this.notifications.notify(q, { to: { orgId: r.org_id, orgRoles: ["org_admin", "approver"] }, event: "worksheet.approved", params: { no: r.request_no ?? "", amount: amount.toString(), id: r.id } });
  }

  /** Above the route's free cap: the Innovation and Prosperity Fund's approval is recorded. */
  async innov(req: AppRequest, id: string, input: { approved: boolean; letter_no: string; note?: string | null }) {
    return this.db.tx(async (q) => {
      const r = await this.lock(q, id);
      if (r.status !== "innov") throw err.state("Recording the Innovation Fund's answer", r.status);
      await this.record(q, r, "innov", { approved: input.approved, letter_no: input.letter_no, note: input.note ?? null, by: req.user!.id });
      if (!input.approved) {
        await q.query(`update limit_usages set active = false, released_by = $2, released_at = now(), release_reason = 'innovation fund declined' where id = $1`, [r.usage_id, req.user!.id]);
        return this.reject(q, req, r, input.note ?? "صندوق نوآوری و شکوفایی تأیید نکرد.");
      }
      await closeWorkflowTasks(q, "service_request", id, req.user!.id);
      await this.contracts.openDraft(q, r, req.user!.id);
      await this.notifyCommitments(q, r, big(r.approved_amount));
      return this.staffGetIn(q, id);
    });
  }

  async complete(req: AppRequest, id: string) {
    return this.db.tx(async (q) => {
      const r = await this.lock(q, id);
      if (r.status !== "contract") throw err.state("Completing", r.status);
      await this.move(q, r, "completed", req.user!.id);
      await closeWorkflowTasks(q, "service_request", id, req.user!.id);
      await this.audit.append(q, { ...actor(req), orgId: r.org_id, action: "service_request.completed", entityType: "service_request", entityId: id });
      return this.staffGetIn(q, id);
    });
  }
}
