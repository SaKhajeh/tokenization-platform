/**
 * The service flow (doc 09): catalogue and availability, the Ghazal inquiry, the service rules and the request letter.
 *
 * Facilities need the inquiry; the guarantee does not. A signed letter opens the credit case (no case is opened
 * without a reason any more) or, with a valid limit, is checked against it at once.
 */
import { Inject, Injectable } from "@nestjs/common";
import {
  DEFAULT_SERVICE_RATES, DEFAULT_SERVICE_RULES, FACILITY_ROUTES, withDefaultRates, INQUIRY, SERVICES, jalaliYearOf, capCheck, eligibility, isFacility, salesBand, transition, validateRates, validateRules,
  type InquiryStatus, type OfferedCollateral, type ServiceKind, type ServiceRates, type ServiceRules, NOT_LIVE } from "@tp/domain";
import { DB, type Db, type Queryable } from "../db/db.js";
import { AuditService } from "../audit/audit.service.js";
import { ApiError } from "../common/errors.js";
import { actor, type AppRequest } from "../common/context.js";
import { uuidv7 } from "../common/ids.js";
import { closeWorkflowTasks, staffTask } from "../common/workflow.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { AccessService, loadAccess, sodOn } from "../access/access.service.js";
import { CasesService } from "../cases/cases.service.js";
import { LimitsService } from "../cases/limits.service.js";
import { tehranToday } from "../applications/applications.service.js";
import { checkLetter, moveRequest } from "./letters.js";

const REASSESS_MONTHS = 12;

const err = {
  notFound: () => new ApiError(404, "NOT_FOUND", "Not found", "یافت نشد."),
  kyb: () => new ApiError(409, "KYB_REQUIRED", "Submit the organisation's identity verification first", "ابتدا احراز هویت سازمان را ارسال کنید."),
  openInquiry: () => new ApiError(409, "INQUIRY_OPEN", "An inquiry is already under review", "درخواست بررسی قبلی شما هنوز در دست بررسی است."),
  tooSoon: () => new ApiError(409, "REASSESS_TOO_SOON", "A new review needs 12 months since the last one, or a change in Ghazal", "بررسی دوباره یک سال پس از آخرین بررسی، یا با تغییر وضعیت شرکت در غزال ممکن است؛ بنویسید چه چیزی تغییر کرده است."),
  notEligible: (fa: string, code: string) => new ApiError(403, code, "Not eligible under the service rules", fa),
  notOpen: () => new ApiError(403, "SERVICE_NOT_OPEN", "This facility is not open for the organisation", "این خدمت برای شرکت شما باز نیست؛ ابتدا درخواست بررسی غزال بدهید."),
  active: () => new ApiError(409, "REQUEST_ACTIVE", "There is already an active request for this service", "برای این خدمت درخواست در جریان دارید."),
  state: (what: string) => new ApiError(409, "WRONG_STATE", `${what} is not possible in this state`, "این کار در وضعیت فعلی ممکن نیست."),
  overOpened: (max: string) => new ApiError(422, "OVER_OPENED_CEILING", "The amount is above the ceiling opened for this service", "مبلغ از سقف باز شده برای این خدمت بیشتر است.", { max }),
  overCap: () => new ApiError(422, "OVER_SERVICE_CAP", "The amount is above the guideline cap for this service", "مبلغ از سقف دستورالعمل این خدمت بیشتر است."),
  incomplete: (missing: string[]) => new ApiError(422, "LETTER_INCOMPLETE", "Subject, amount and at least one collateral are required", "موضوع، مبلغ و دست‌کم یک وثیقه‌ی قابل ارائه لازم است.", { missing }),
  ghazalFirst: () => new ApiError(409, "GHAZAL_REQUIRED", "Record the Ghazal review first", "ابتدا نتیجه‌ی بررسی غزال را ثبت کنید."),
  openedInvalid: (detail: string) => new ApiError(422, "OPENED_INVALID", detail, "خدمات باز شده با قواعد خدمات نمی‌خواند."),
  rules: (problems: string[]) => new ApiError(422, "RULES_INVALID", problems.join("; "), "قواعد خدمات معتبر نیست.", { problems }),
  noShortOption: () => new ApiError(422, "OPTION_NOT_AVAILABLE", "This option does not resolve the shortfall", "این راه برای این درخواست ممکن نیست."),
};

export interface OpenedService { on: boolean; max_rials?: string | null; note?: string | null }

@Injectable()
export class ServicesService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly cases: CasesService,
    private readonly limits: LimitsService,
    private readonly access: AccessService,
  ) {}

  // ================================================================== parameter changes with a second approver (doc 09 S11, "param2")
  private async propose(q: Queryable, req: AppRequest, kind: "service_rules" | "service_rates", payload: unknown, note: string | null) {
    if ((await q.query(`select 1 from param_changes where kind = $1 and status = 'pending'`, [kind])).rows[0])
      throw new ApiError(409, "CHANGE_PENDING", "A change is already waiting for approval", "تغییر دیگری در انتظار تأیید است؛ ابتدا آن را تأیید یا رد کنید.");
    const id = uuidv7();
    await q.query(`insert into param_changes (id, kind, payload, note, proposed_by) values ($1,$2,$3,$4,$5)`, [id, kind, JSON.stringify(payload), note, req.user!.id]);
    await this.audit.append(q, { ...actor(req), action: `${kind}.proposed`, entityType: "param_change", entityId: id, after: payload });
    return { pending: true, change_id: id };
  }

  async paramChanges() {
    const r = await this.db.query(`select c.*, u.full_name as proposed_by_name from param_changes c join users u on u.id = c.proposed_by order by c.proposed_at desc limit 50`);
    return r.rows.map((c: any) => ({ id: c.id, kind: c.kind, payload: c.payload, note: c.note, status: c.status, proposed_by: c.proposed_by, proposed_by_name: c.proposed_by_name, proposed_at: c.proposed_at, decided_at: c.decided_at, decision_note: c.decision_note }));
  }

  /** A second person who holds the parameter's capability approves (it takes effect) or rejects the proposal. */
  async decideParamChange(req: AppRequest, id: string, approve: boolean, note: string | null) {
    return this.db.tx(async (q) => {
      const c = (await q.query(`select * from param_changes where id = $1 for update`, [id])).rows[0];
      if (!c) throw new ApiError(404, "NOT_FOUND", "Change not found", "مورد درخواستی یافت نشد.");
      if (c.status !== "pending") throw new ApiError(409, "WRONG_STATE", "Already decided", "این تغییر پیش‌تر بررسی شده است.");
      if (c.proposed_by === req.user!.id) throw new ApiError(403, "SELF_APPROVAL", "The proposer cannot approve", "پیشنهاددهنده نمی‌تواند تغییر خود را تأیید کند.");
      const cap = c.kind === "service_rules" ? "param.rules" : "param.rates";
      if (!(await this.access.capsOf(req.user!.staffRoles)).includes(cap)) throw new ApiError(403, "FORBIDDEN", "Not the parameter's owner", "تأیید این تغییر با مالک این پارامتر است.");
      await q.query(`update param_changes set status = $2, decided_by = $3, decided_at = now(), decision_note = $4 where id = $1`, [id, approve ? "approved" : "rejected", req.user!.id, note]);
      let result: unknown = null;
      if (approve) result = c.kind === "service_rules" ? await this.applyRules(q, req, c.payload, c.note, c.proposed_by) : await this.applyRates(q, req, c.payload, c.note, c.proposed_by);
      await this.audit.append(q, { ...actor(req), action: `${c.kind}.${approve ? "approved" : "rejected"}`, entityType: "param_change", entityId: id, after: { note } });
      return { id, status: approve ? "approved" : "rejected", result };
    });
  }

  // ================================================================== rules (versioned)

  async rules(q: Queryable = this.db): Promise<ServiceRules> {
    const r = (await q.query(`select version, rules from service_rules order by version desc limit 1`)).rows[0];
    return r ? { ...r.rules, version: r.version } : DEFAULT_SERVICE_RULES;
  }

  async rulesHistory() {
    const rows = (await this.db.query(`select r.version, r.rules, r.note, r.created_at, u.full_name as by from service_rules r left join users u on u.id = r.created_by order by r.version desc limit 30`)).rows;
    return { current: await this.rules(), history: rows.map((r: any) => ({ version: r.version, rules: r.rules, note: r.note, created_at: r.created_at, by: r.by })) };
  }

  // ================================================================== rates (S25; versioned, fund manager)
  async rates(q: Queryable = this.db): Promise<ServiceRates> {
    const r = (await q.query(`select version, bps from service_rates order by version desc limit 1`)).rows[0];
    // rates saved before internal facilities and debt purchase existed take those two from the defaults (doc 10 C1)
    return r ? withDefaultRates({ version: r.version, bps: r.bps }) : DEFAULT_SERVICE_RATES;
  }

  async ratesHistory() {
    const rows = (await this.db.query(`select r.version, r.bps, r.note, r.created_at, u.full_name as by from service_rates r left join users u on u.id = r.created_by order by r.version desc limit 30`)).rows;
    return { current: await this.rates(), history: rows.map((r: any) => ({ version: r.version, bps: withDefaultRates(r).bps, note: r.note, created_at: r.created_at, by: r.by })) };
  }

  async setRates(req: AppRequest, input: { bps: Record<string, number>; note?: string | null }) {
    const p = validateRates(input.bps);
    if (p.length) throw new ApiError(422, "RATES_INVALID", p.join("; "), "نرخ‌ها معتبر نیست.", { problems: p });
    return this.db.tx(async (q) => {
      if (sodOn(await loadAccess(q), "param2")) return this.propose(q, req, "service_rates", { bps: input.bps }, input.note ?? null);
      return this.applyRates(q, req, { bps: input.bps }, input.note ?? null, req.user!.id);
    });
  }

  private async applyRates(q: Queryable, req: AppRequest, input: { bps: Record<string, number> }, note: string | null, by: string) {
    const cur = await this.rates(q);
    const version = cur.version + 1;
    await q.query(`insert into service_rates (version, bps, note, created_by) values ($1,$2,$3,$4)`, [version, JSON.stringify(input.bps), note, by]);
    await this.audit.append(q, { ...actor(req), action: "service_rates.set", entityType: "service_rates", entityId: null, before: cur, after: { version, bps: input.bps } });
    return { version, bps: input.bps };
  }

  async setRules(req: AppRequest, input: Omit<ServiceRules, "version"> & { note?: string | null }) {
    const { note, ...rules } = input;
    const p = validateRules(rules);
    if (p.length) throw err.rules(p);
    return this.db.tx(async (q) => {
      if (sodOn(await loadAccess(q), "param2")) return this.propose(q, req, "service_rules", rules, note ?? null);
      return this.applyRules(q, req, rules, note ?? null, req.user!.id);
    });
  }

  private async applyRules(q: Queryable, req: AppRequest, rules: any, note: string | null, by: string) {
    const cur = await this.rules(q);
    const version = cur.version + 1;
    await q.query(`insert into service_rules (version, rules, note, created_by) values ($1,$2,$3,$4)`, [version, JSON.stringify(rules), note, by]);
    await this.audit.append(q, { ...actor(req), action: "service_rules.set", entityType: "service_rules", entityId: null, before: cur, after: { ...rules, version } });
    return { ...rules, version };
  }

  // ================================================================== what the company sees

  private async org(q: Queryable, orgId: string) {
    return (await q.query(`select * from orgs where id = $1`, [orgId])).rows[0];
  }
  private async latestInquiry(q: Queryable, orgId: string) {
    return (await q.query(`select * from service_inquiries where org_id = $1 order by created_at desc limit 1`, [orgId])).rows[0] ?? null;
  }
  /**
   * The inquiry whose result applies: the latest one that opened services (a running or declined reassessment keeps
   * it), else the latest declined one.
   */
  private async decidedInquiry(q: Queryable, orgId: string) {
    return (await q.query(`select * from service_inquiries where org_id = $1 and status in ('done','declined') order by (status = 'done') desc, decided_at desc limit 1`, [orgId])).rows[0] ?? null;
  }

  private availability(service: ServiceKind, org: any, rules: ServiceRules, latest: any, decided: any) {
    const sales = org.sales_last_year === null || org.sales_last_year === undefined ? null : BigInt(org.sales_last_year);
    const no = eligibility(service, sales, rules);
    if (no) return { status: "not_eligible", note: no.fa };
    if (!isFacility(service)) return { status: "open", max_rials: null, note: null };
    if (!decided) return { status: latest?.status === "submitted" ? "waiting" : "inquiry_needed" };
    const o: OpenedService | undefined = decided.status === "done" ? decided.opened?.[service] : undefined;
    return o?.on ? { status: "open", max_rials: o.max_rials ?? null, note: o.note ?? null } : { status: "closed", note: o?.note ?? decided.message ?? null };
  }

  async catalog(req: AppRequest) {
    const orgId = req.org!.id, q = this.db;
    const [org, rules, latest, decided] = [await this.org(q, orgId), await this.rules(q), await this.latestInquiry(q, orgId), await this.decidedInquiry(q, orgId)];
    const active = (await q.query(`select id, service, status, request_no from service_requests where org_id = $1 and status <> all($2::text[]) order by created_at desc`, [orgId, NOT_LIVE])).rows;
    return {
      sales_last_year: org.sales_last_year === null ? null : String(org.sales_last_year),
      sales_band: org.sales_last_year === null ? null : salesBand(BigInt(org.sales_last_year), rules),
      rules,
      rates: await this.rates(q),
      inquiry: latest ? this.inquiryView(latest, false) : null,
      services: SERVICES.map((s) => ({
        service: s, ...this.availability(s, org, rules, latest, decided),
        cap: isFacility(s) ? rules.caps[s] ?? null : null,
        request: active.find((r: any) => r.service === s) ?? null,
      })),
    };
  }

  private inquiryView(i: any, staff: boolean) {
    return {
      id: i.id, kind: i.kind, status: i.status, request_text: i.request_text, interests: i.interests, change_note: i.change_note,
      opened: i.opened, message: i.message, created_at: i.created_at, decided_at: i.decided_at,
      ghazal: i.ghazal ? (staff ? i.ghazal : { kb: i.ghazal.kb, kb_valid_to: i.ghazal.kb_valid_to, products: i.ghazal.products, stage: i.ghazal.stage }) : null,
      ...(staff ? { org_id: i.org_id, ghazal_by: i.ghazal_by, ghazal_at: i.ghazal_at, decided_by: i.decided_by, submitted_by: i.submitted_by } : {}),
    };
  }

  // ================================================================== the Ghazal inquiry

  async submitInquiry(req: AppRequest, input: { request_text: string; interests: string[]; change_note?: string | null }) {
    const orgId = req.org!.id;
    return this.db.tx(async (q) => {
      const org = (await q.query(`select * from orgs where id = $1 for update`, [orgId])).rows[0];
      if (org.kyb_status === "not_started") throw err.kyb();
      const rules = await this.rules(q);
      const above = eligibility("guarantee", org.sales_last_year === null ? null : BigInt(org.sales_last_year), rules);
      if (above?.code === "SALES_ABOVE_BAND") throw err.notEligible(above.fa, above.code);
      const latest = await this.latestInquiry(q, orgId);
      if (latest?.status === "submitted") throw err.openInquiry();
      const decided = await this.decidedInquiry(q, orgId);
      let kind: "first" | "again" = "first";
      if (decided) {
        kind = "again";
        const months = monthsSince(isoOf(decided.decided_at));
        if (months < REASSESS_MONTHS && !(input.change_note ?? "").trim()) throw err.tooSoon();
      }
      const id = uuidv7();
      const interests = input.interests.filter((s) => (FACILITY_ROUTES as readonly string[]).includes(s));
      await q.query(`insert into service_inquiries (id, org_id, kind, request_text, interests, change_note, submitted_by) values ($1,$2,$3,$4,$5,$6,$7)`,
        [id, orgId, kind, input.request_text, interests, input.change_note ?? null, req.user!.id]);
      await staffTask(q, { title: `بررسی غزال و تعیین خدمات — ${org.legal_name}`, linkedType: "service_inquiry", linkedId: id, role: "analyst", key: "service.inquiry", dueInHours: 72 });
      await this.audit.append(q, { ...actor(req), orgId, action: `service_inquiry.submitted`, entityType: "service_inquiry", entityId: id, after: { kind, interests } });
      return { id, status: "submitted", kind };
    });
  }

  async myInquiry(req: AppRequest) {
    const i = await this.latestInquiry(this.db, req.org!.id);
    return i ? this.inquiryView(i, false) : null;
  }

  async staffInquiries(status?: string) {
    const r = await this.db.query(
      `select i.*, o.legal_name, o.national_id, o.sales_last_year, o.province from service_inquiries i join orgs o on o.id = i.org_id ${status ? "where i.status = $1" : ""} order by i.created_at desc limit 200`,
      status ? [status] : [],
    );
    return r.rows.map((i: any) => ({ ...this.inquiryView(i, true), org: { legal_name: i.legal_name, national_id: i.national_id, sales_last_year: i.sales_last_year === null ? null : String(i.sales_last_year), province: i.province } }));
  }

  async staffInquiry(id: string) {
    const i = (await this.db.query(`select * from service_inquiries where id = $1`, [id])).rows[0];
    if (!i) throw err.notFound();
    const org = await this.org(this.db, i.org_id), rules = await this.rules();
    const previous = await this.decidedInquiry(this.db, i.org_id);
    const sales = org.sales_last_year === null ? null : BigInt(org.sales_last_year);
    return {
      ...this.inquiryView(i, true),
      org: { id: org.id, legal_name: org.legal_name, national_id: org.national_id, province: org.province, kb_status: org.kb_status, activity_field: org.activity_field, sales_last_year: sales === null ? null : sales.toString() },
      rules, sales_band: sales === null ? null : salesBand(sales, rules),
      guide: FACILITY_ROUTES.map((s) => ({ service: s, not_eligible: eligibility(s, sales, rules)?.fa ?? null, cap: rules.caps[s] ?? null })),
      previous_opened: previous && previous.id !== i.id ? previous.opened : null,
    };
  }

  /** The expert reads Ghazal by hand (no integration) and records what was seen. */
  async recordGhazal(req: AppRequest, id: string, ghazal: Record<string, string>) {
    return this.db.tx(async (q) => {
      const i = await this.lockInquiry(q, id);
      if (i.status !== "submitted") throw err.state("Recording Ghazal");
      await q.query(`update service_inquiries set ghazal = $2, ghazal_by = $3, ghazal_at = now() where id = $1`, [id, JSON.stringify(ghazal), req.user!.id]);
      await this.audit.append(q, { ...actor(req), orgId: i.org_id, action: "service_inquiry.ghazal_recorded", entityType: "service_inquiry", entityId: id, after: ghazal });
      return { id, ghazal };
    });
  }

  async decideInquiry(req: AppRequest, id: string, input: { decision: "open" | "decline"; opened?: Record<string, OpenedService>; message: string }) {
    return this.db.tx(async (q) => {
      const i = await this.lockInquiry(q, id);
      if (i.status !== "submitted") throw err.state("Deciding");
      if (!i.ghazal) throw err.ghazalFirst();
      const org = await this.org(q, i.org_id), rules = await this.rules(q);
      const sales = org.sales_last_year === null ? null : BigInt(org.sales_last_year);
      let opened: Record<string, OpenedService> | null = null;
      if (input.decision === "open") {
        opened = {};
        for (const s of FACILITY_ROUTES) {
          const o = input.opened?.[s] ?? { on: false };
          if (o.on) {
            const no = eligibility(s, sales, rules);
            if (no) throw err.openedInvalid(`${s}: ${no.code}`);
            if (!o.max_rials || !/^[1-9]\d{0,17}$/.test(o.max_rials)) throw err.openedInvalid(`${s}: max_rials required`);
            if (capCheck(s, BigInt(o.max_rials), rules) === "over") throw err.openedInvalid(`${s}: above the guideline cap`);
          }
          opened[s] = { on: !!o.on, max_rials: o.on ? o.max_rials! : null, note: o.note ?? null };
        }
        if (!Object.values(opened).some((o) => o.on)) throw err.openedInvalid("open at least one service, or decline");
      }
      // a declined reassessment leaves the previous result in force (decidedInquiry prefers the latest 'done')
      const to: InquiryStatus = input.decision === "open" ? "done" : "declined";
      transition("service_inquiry", INQUIRY, i.status as InquiryStatus, to);
      await q.query(`update service_inquiries set status = $2, opened = $3, message = $4, decided_by = $5, decided_at = now() where id = $1`,
        [id, to, opened ? JSON.stringify(opened) : null, input.message, req.user!.id]);
      await closeWorkflowTasks(q, "service_inquiry", id, req.user!.id);
      const n = opened ? Object.values(opened).filter((o) => o.on).length : 0;
      await this.notifications.notify(q, { to: { orgId: i.org_id }, event: to === "done" ? "service.inquiry_done" : "service.inquiry_declined", params: { n: String(n), message: input.message } });
      await this.audit.append(q, { ...actor(req), orgId: i.org_id, action: `service_inquiry.${to}`, entityType: "service_inquiry", entityId: id, after: { opened, message: input.message } });
      return { id, status: to, opened };
    });
  }

  private async lockInquiry(q: Queryable, id: string) {
    const i = (await q.query(`select * from service_inquiries where id = $1 for update`, [id])).rows[0];
    if (!i) throw err.notFound();
    return i;
  }

  // ================================================================== the request letter

  private view(r: any) {
    return {
      id: r.id, request_no: r.request_no, service: r.service, status: r.status, subject: r.subject, amount_rials: r.amount_rials === null ? null : String(r.amount_rials),
      collateral_offered: r.collateral_offered, signed_at: r.signed_at, limit_capacity: r.limit_capacity === null ? null : String(r.limit_capacity), created_at: r.created_at, updated_at: r.updated_at,
      slots: r.slots ?? null, slot_chosen: r.slot_chosen ?? null, slot_at: r.slot_at ?? null, approved_amount: r.approved_amount == null ? null : String(r.approved_amount), framework_id: r.framework_id ?? null, vp_letter: !!r.vp_letter_id, end_reason: r.end_reason ?? null,
    };
  }

  private async lockRequest(q: Queryable, id: string, orgId: string) {
    const r = (await q.query(`select * from service_requests where id = $1 and org_id = $2 for update`, [id, orgId])).rows[0];
    if (!r) throw err.notFound();
    return r;
  }

  /** Checks a letter's amount against the opened ceiling and the guideline cap. */
  private async checkAmount(q: Queryable, orgId: string, service: ServiceKind, amount: bigint) {
    const rules = await this.rules(q);
    if (capCheck(service, amount, rules) === "over") throw err.overCap();
    if (isFacility(service)) {
      const d = await this.decidedInquiry(q, orgId);
      const o: OpenedService | undefined = d?.status === "done" ? d.opened?.[service] : undefined;
      if (!o?.on) throw err.notOpen();
      if (o.max_rials && amount > BigInt(o.max_rials)) throw err.overOpened(o.max_rials);
    }
  }

  async createLetter(req: AppRequest, service: ServiceKind) {
    const orgId = req.org!.id;
    return this.db.tx(async (q) => {
      const org = (await q.query(`select * from orgs where id = $1 for update`, [orgId])).rows[0];
      if (org.kyb_status === "not_started") throw err.kyb();
      const rules = await this.rules(q);
      const a = this.availability(service, org, rules, await this.latestInquiry(q, orgId), await this.decidedInquiry(q, orgId));
      if (a.status === "not_eligible") throw err.notEligible(a.note!, "NOT_ELIGIBLE");
      if (a.status !== "open") throw err.notOpen();
      const dup = (await q.query(`select id from service_requests where org_id = $1 and service = $2 and status <> all($3::text[])`, [orgId, service, NOT_LIVE])).rows[0];
      if (dup) throw err.active();
      const d = isFacility(service) ? await this.decidedInquiry(q, orgId) : null;
      const id = uuidv7();
      await q.query(`insert into service_requests (id, org_id, service, inquiry_id, created_by) values ($1,$2,$3,$4,$5)`, [id, orgId, service, d?.id ?? null, req.user!.id]);
      await q.query(`insert into service_request_events (id, request_id, from_status, to_status, actor_id) values ($1,$2,null,'letter',$3)`, [uuidv7(), id, req.user!.id]);
      await this.audit.append(q, { ...actor(req), orgId, action: "service_request.created", entityType: "service_request", entityId: id, after: { service } });
      return this.view((await q.query(`select * from service_requests where id = $1`, [id])).rows[0]);
    });
  }

  async updateLetter(req: AppRequest, id: string, input: { subject?: string; amount_rials?: string | null; collateral_offered?: OfferedCollateral[] }) {
    const orgId = req.org!.id;
    return this.db.tx(async (q) => {
      const r = await this.lockRequest(q, id, orgId);
      if (r.status !== "letter") throw err.state("Editing the letter");
      if (input.amount_rials) await this.checkAmount(q, orgId, r.service, BigInt(input.amount_rials));
      await q.query(
        `update service_requests set subject = coalesce($2, subject), amount_rials = case when $3::boolean then $4::bigint else amount_rials end,
           collateral_offered = coalesce($5, collateral_offered), updated_at = now() where id = $1`,
        [id, input.subject ?? null, input.amount_rials !== undefined, input.amount_rials ?? null, input.collateral_offered ?? null],
      );
      return this.view((await q.query(`select * from service_requests where id = $1`, [id])).rows[0]);
    });
  }

  /**
   * Signing (the signatory, OTP step-up; the Jibit signature replaces it once its API is confirmed). The letter then
   * opens the credit case if the company has no valid limit, or is checked against the valid limit at once.
   */
  async signLetter(req: AppRequest, id: string) {
    const orgId = req.org!.id;
    return this.db.tx(async (q) => {
      const r = await this.lockRequest(q, id, orgId);
      if (r.status !== "letter") throw err.state("Signing");
      const missing = [!r.subject?.trim() && "subject", !r.amount_rials && "amount_rials", !r.collateral_offered?.length && "collateral_offered"].filter(Boolean) as string[];
      if (missing.length) throw err.incomplete(missing);
      await this.checkAmount(q, orgId, r.service, BigInt(r.amount_rials));
      const n = Number((await q.query(`select nextval('service_request_no_seq') as n`)).rows[0].n);
      r.request_no = `SR-${jalaliYearOf(tehranToday())}-${String(n).padStart(5, "0")}`;
      await q.query(`update service_requests set request_no = $2, signed_by = $3, signed_at = now() where id = $1`, [id, r.request_no, req.user!.id]);
      await q.query(`update orgs set wants_financing = true, updated_at = now() where id = $1`, [orgId]);
      const status = await checkLetter(q, r, this.limits, this.notifications, req.user!.id);
      let caseId: string | null = null;
      if (status === "limit") caseId = await this.cases.openIfEligible(q, orgId, req.user!.id);
      await this.audit.append(q, { ...actor(req), orgId, action: "service_request.signed", entityType: "service_request", entityId: id, after: { request_no: r.request_no, status } });
      return { ...this.view(r), status, case_id: caseId };
    });
  }

  async resolveShort(req: AppRequest, id: string, action: "reduce" | "add_property" | "cancel") {
    const orgId = req.org!.id;
    return this.db.tx(async (q) => {
      const r = await this.lockRequest(q, id, orgId);
      if (r.status !== "limit_short" && !(action === "cancel" && ["letter", "limit"].includes(r.status))) throw err.state("Resolving");
      if (action === "cancel") await moveRequest(q, r, "cancelled", req.user!.id);
      else if (action === "reduce") {
        if (!r.limit_capacity || BigInt(r.limit_capacity) <= 0n) throw err.noShortOption();
        await q.query(`update service_requests set amount_rials = limit_capacity where id = $1`, [id]);
        r.amount_rials = r.limit_capacity;
        await checkLetter(q, r, this.limits, null, req.user!.id);
      } else {
        if (r.collateral_offered.includes("property")) throw err.noShortOption();
        r.collateral_offered = [...r.collateral_offered, "property"];
        await q.query(`update service_requests set collateral_offered = $2 where id = $1`, [id, r.collateral_offered]);
        await checkLetter(q, r, this.limits, null, req.user!.id);
      }
      await this.audit.append(q, { ...actor(req), orgId, action: `service_request.${action}`, entityType: "service_request", entityId: id, after: { status: r.status } });
      return this.view((await q.query(`select * from service_requests where id = $1`, [id])).rows[0]);
    });
  }

  async myRequests(req: AppRequest) {
    return (await this.db.query(`select * from service_requests where org_id = $1 order by created_at desc`, [req.org!.id])).rows.map((r: any) => this.view(r));
  }
  async myRequest(req: AppRequest, id: string) {
    const r = (await this.db.query(`select * from service_requests where id = $1 and org_id = $2`, [id, req.org!.id])).rows[0];
    if (!r) throw err.notFound();
    const events = (await this.db.query(`select from_status, to_status, at from service_request_events where request_id = $1 order by at`, [id])).rows;
    return { ...this.view(r), events };
  }
  async staffRequests() {
    const r = await this.db.query(`select r.*, o.legal_name from service_requests r join orgs o on o.id = r.org_id where r.status <> 'letter' order by r.updated_at desc limit 300`);
    return r.rows.map((x: any) => ({ ...this.view(x), org_id: x.org_id, legal_name: x.legal_name }));
  }

  // ================================================================== registration facts and crowdfunding

  async setProfile(req: AppRequest, input: { kb_status?: string; activity_field?: string; province?: string; sales_last_year?: string | null; contact_email?: string | null; heard_from?: string | null }) {
    const orgId = req.org!.id;
    return this.db.tx(async (q) => {
      const before = (await q.query(`select kb_status, activity_field, province, sales_last_year, contact_email, heard_from from orgs where id = $1 for update`, [orgId])).rows[0];
      const next = { ...before, ...Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined)) };
      await q.query(`update orgs set kb_status=$2, activity_field=$3, province=$4, sales_last_year=$5, contact_email=$6, heard_from=$7, updated_at=now() where id=$1`,
        [orgId, next.kb_status, next.activity_field, next.province, next.sales_last_year, next.contact_email, next.heard_from]);
      await this.audit.append(q, { ...actor(req), orgId, action: "org.profile_set", entityType: "org", entityId: orgId, before, after: next });
      return { ...next, sales_last_year: next.sales_last_year === null || next.sales_last_year === undefined ? null : String(next.sales_last_year) };
    });
  }

  async profile(req: AppRequest) {
    const o = (await this.db.query(`select kb_status, activity_field, province, sales_last_year, contact_email, heard_from, crowdfunding_enabled from orgs where id = $1`, [req.org!.id])).rows[0];
    return { ...o, sales_last_year: o.sales_last_year === null ? null : String(o.sales_last_year) };
  }

  /** The fund opens the tokenised financing application (crowdfunding) for a company after an investment review. */
  async setCrowdfunding(req: AppRequest, orgId: string, enabled: boolean, note: string) {
    return this.db.tx(async (q) => {
      const o = (await q.query(`select crowdfunding_enabled from orgs where id = $1 for update`, [orgId])).rows[0];
      if (!o) throw err.notFound();
      // doc 09 S14: crowdfunding opens only through an investment request the fund selects; this switch only closes it
      if (enabled) throw new ApiError(409, "USE_INVESTMENT_REQUEST", "Crowdfunding opens through the company's investment request", "تأمین مالی جمعی فقط از مسیر درخواست سرمایه‌گذاری شرکت باز می‌شود.");
      await q.query(`update orgs set crowdfunding_enabled = $2, crowdfunding_enabled_by = $3, updated_at = now() where id = $1`, [orgId, enabled, req.user!.id]);
      await this.audit.append(q, { ...actor(req), orgId, action: "org.crowdfunding_set", entityType: "org", entityId: orgId, before: o, after: { enabled, note } });
      return { org_id: orgId, crowdfunding_enabled: enabled };
    });
  }
}

const isoOf = (d: unknown) => (d instanceof Date ? d.toISOString() : String(d)).slice(0, 10);
/** Whole months between an ISO date and today (Tehran), by calendar months. */
function monthsSince(iso: string) {
  const [y1, m1, d1] = iso.split("-").map(Number), [y2, m2, d2] = tehranToday().split("-").map(Number);
  return (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0);
}
