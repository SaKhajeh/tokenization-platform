/**
 * Contracts after the committee (doc 10 C5–C8):
 *
 *   committee      the fund manager records, per request, the contract template, its numbers (locked) and collateral,
 *                  and for a trusted company (or a multiple guarantee) a «قرارداد دفعات» with its ceiling
 *   contract_draft the credit expert (analyst) fills what the system cannot (guarantors, collateral details) and saves
 *                  numbered versions — each a filled Word file in the company's documents (internal until published)
 *   contract_review the credit manager approves (≠ the expert who sent it) or returns it with a note; approval
 *                  publishes the final Word file to the company
 *   signing        the company's signatory signs every contract of the request with OTP
 *   slots          the expert proposes 2–4 times on working days; the company picks one (slot_pick)
 *   in_person      the expert records the signing in person and the collateral handed over
 *   activation     a multiple-use contract waits for the fund manager to activate it
 *   then           payout (facility, debt purchase) · deposit → issue (guarantee) · completed
 *
 * Values come from the system, the fund's settings, the company's registration, the request, the committee (locked),
 * calculation, and the expert (@tp/domain/contracts resolveFields).
 */
import { Inject, Injectable } from "@nestjs/common";
import {
  CONTRACT, FRAMEWORK, GUARANTEE_TYPES, SERVICE_REQUEST, TEMPLATES, addJalaliMonthsClamped, allowedTemplates, classifyField, committeeFields, frameworkFits, jalaliText, daysBetween, debtPrice, defaultTemplate, isMoneyField, jalaliYearOf, resolveFields,
  transition, validateSlots, type CollateralItem, type ContractStatus, type FrameworkStatus, type ResolvedField, type ServiceKind, type ServiceRequestStatus,
  type Slot, type TemplateId,
  LOAN_FEE, contractDebt, planAllowed, planInterval, planNumbers, planProblem, slotFor, CONTRACT_SLOTS, textChanges, type PlanRow,
} from "@tp/domain";
import { DB, type Db, type Queryable } from "../db/db.js";
import { AuditService } from "../audit/audit.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { ApiError, Errors } from "../common/errors.js";
import { actor, type AppRequest } from "../common/context.js";
import { uuidv7 } from "../common/ids.js";
import { closeWorkflowTasks, staffTask } from "../common/workflow.js";
import { tehranToday } from "../applications/applications.service.js";
import { CONFIG } from "../common/tokens.js";
import type { AppConfig } from "../config.js";
import { type ObjectStorage, STORAGE } from "../integrations/providers.js";
import { LimitsService } from "../cases/limits.service.js";
import { DOCX_MIME, fillTemplate, previewTemplate, type FieldValues } from "./templates.js";
import { ContractTypesService, type ContractType } from "./types.service.js";
import { DocxError, docxFields, docxLines, docxParagraphs, editDocx, lockedFields, type DocxEdit } from "./docx.js";

export const err = {
  state: (what: string, s: string) => new ApiError(409, "WRONG_STATE", `${what} is not possible in state ${s}`, "این کار در وضعیت فعلی ممکن نیست.", { state: s }),
  textChanged: () => new ApiError(409, "TEXT_CHANGED", "The text was changed meanwhile", "متن این قرارداد در این فاصله تغییر کرده است؛ صفحه را تازه کنید."),
  lockedText: (l: string[]) => new ApiError(422, "TEXT_LOCKED", `Values that must stay: ${l.join(", ")}`, `این مقدارها از مصوبه یا سامانه می‌آید و باید در بند بماند: ${l.map((x) => `«${x}»`).join("، ")}.`, { fields: l }),
  template: (t: string) => new ApiError(422, "TEMPLATE_NOT_ALLOWED", `Template ${t} does not fit this service`, "این قالب قرارداد برای این خدمت نیست."),
  plan: (why: "template" | "dates" | "spacing" | "sum", debt?: bigint) => new ApiError(422, "PLAN_INVALID", `Instalment plan: ${why}`, {
    template: "متن این نوع قرارداد فقط قسط‌های مساوی را می‌پذیرد.", dates: "تاریخ قسط‌ها باید پشت سر هم و پس از امروز باشد.",
    spacing: "طبق متن این قرارداد، فاصله‌ی قسط‌ها باید یکسان باشد؛ فقط مبلغ آن‌ها می‌تواند متفاوت باشد.", sum: "جمع قسط‌ها باید برابر کل بدهی قرارداد باشد.",
  }[why], { why, ...(debt === undefined ? {} : { debt: debt.toString() }) }),
  planPast: () => new ApiError(409, "PLAN_DATE_PASSED", "The first instalment date has passed", "تاریخ اولین قسطی که کمیته تعیین کرده گذشته است؛ این قرارداد با این تاریخ‌ها قابل ارسال نیست."),
  committee: (labels: string[]) => new ApiError(422, "COMMITTEE_VALUES_MISSING", `${labels.length} committee value(s) missing`, `این اعداد مصوبه وارد نشده است: ${labels.map((l) => l.replace(" (عدد)", "")).join("، ")}`, { missing: labels }),
  missing: (labels: string[]) => new ApiError(422, "CONTRACT_INCOMPLETE", `${labels.length} field(s) missing`, `${labels.length} فیلد قرارداد خالی است: ${labels.slice(0, 5).join("، ")}${labels.length > 5 ? "…" : ""}`, { missing: labels }),
  locked: (labels: string[]) => new ApiError(422, "FIELD_LOCKED", "These fields come from the committee or the system", `این فیلدها از مصوبه‌ی کمیته یا سامانه می‌آیند و قابل ویرایش نیستند: ${labels.slice(0, 5).join("، ")}`, { locked: labels }),
  noVersion: () => new ApiError(409, "NO_VERSION", "Save a version of every contract first", "ابتدا از هر قرارداد نسخه‌ای ذخیره کنید."),
  stale: () => new ApiError(409, "VERSION_CHANGED", "The contract changed meanwhile; reload", "قرارداد در این فاصله تغییر کرده است؛ دوباره بارگیری کنید."),
  self: () => new ApiError(403, "SELF_APPROVAL", "The preparer cannot approve", "تهیه‌کننده‌ی قرارداد نمی‌تواند آن را تأیید کند."),
  slots: (p: string[]) => new ApiError(422, "SLOTS_INVALID", p.join("; "), "زمان‌های پیشنهادی معتبر نیست (۲ تا ۴ زمان در روزهای کاری آینده).", { problems: p }),
  slot: () => new ApiError(422, "SLOT_INVALID", "Pick one of the proposed times", "یکی از زمان‌های پیشنهادی را انتخاب کنید."),
};

const big = (x: unknown) => BigInt(String(x ?? "0"));
const iso = (d: unknown) => String(d instanceof Date ? d.toISOString().slice(0, 10) : d).slice(0, 10);
/** The Tehran calendar day of a timestamp. */
const tehranDay = (t: string | Date) => new Date(new Date(t).getTime() + 3.5 * 3600_000).toISOString().slice(0, 10);
/** A contract made before the library has no title of its own. */
export const titleOf = (c: any): string => c.title ?? TEMPLATES[c.template as TemplateId]?.title ?? c.template;
const LRM = "\u200e";
/** JSON with sorted keys (jsonb does not keep key order). */
const canon = (v: unknown): string => JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x));

export interface ContractInput { plan?: PlanRow[]; /** a contract type's id */ template?: string; values?: Record<string, string>; collateral?: CollateralItem[] }
export interface FrameworkInput { kind: "services" | "guarantee"; ceiling: string; valid_to: string; values?: Record<string, string>; collateral?: CollateralItem[] }

/** The fund's lawyer must approve this sentence before real use. */
export const CROWD_CLAUSE = "شرط پرداخت پس از تأمین مالی جمعی: وجه این قرارداد از محل تأمین مالی جمعی فراهم و پس از پایان پذیره‌نویسی یک‌جا به جاعل پرداخت می‌شود. موعد اقساط بر حسب ماه از روز انتشار واحدها حساب می‌شود و تاریخ‌های جدول بالا تخمینی است. صندوق پس از پرداخت، تاریخ قطعی اقساط را از طریق سامانه به جاعل اعلام می‌کند. اگر مبلغ جمع‌شده کمتر از مبلغ این قرارداد باشد، جعل صندوق و همه‌ی اقساط به همان نسبت کم می‌شود. اگر پذیره‌نویسی به نتیجه نرسد و مبلغی پرداخت نشود، جاعل بابت اصل و جعل بدهی ندارد. در موارد این شرط، مفاد دیگر قرارداد درباره‌ی زمان پرداخت و کاهش اقساط اجرا نمی‌شود.";

@Injectable()
export class ContractsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    @Inject(STORAGE) private readonly storage: ObjectStorage,
    @Inject(CONFIG) private readonly cfg: AppConfig,
    private readonly limits: LimitsService,
    readonly types: ContractTypesService,
  ) {}

  // ------------------------------------------------------------------ helpers
  async move(q: Queryable, r: any, to: ServiceRequestStatus, actorId: string | null, note?: string) {
    transition("service_request", SERVICE_REQUEST, r.status as ServiceRequestStatus, to);
    await q.query(`update service_requests set status = $2, updated_at = now() where id = $1`, [r.id, to]);
    await q.query(`insert into service_request_events (id, request_id, from_status, to_status, actor_id, note) values ($1,$2,$3,$4,$5,$6)`, [uuidv7(), r.id, r.status, to, actorId, note ?? null]);
    r.status = to;
  }
  async lockRequest(q: Queryable, id: string, orgId?: string) {
    const r = (await q.query(`select * from service_requests where id = $1 ${orgId ? "and org_id = $2" : ""} for update`, orgId ? [id, orgId] : [id])).rows[0];
    if (!r) throw Errors.notFound("Service request");
    return r;
  }
  private async setContract(q: Queryable, c: any, to: ContractStatus) {
    transition("contract", CONTRACT, c.status as ContractStatus, to);
    await q.query(`update contracts set status = $2, updated_at = now() where id = $1`, [c.id, to]);
    c.status = to;
  }
  private async setFramework(q: Queryable, f: any, to: FrameworkStatus) {
    transition("framework", FRAMEWORK, f.status as FrameworkStatus, to);
    await q.query(`update frameworks set status = $2 where id = $1`, [f.id, to]);
    f.status = to;
  }
  private async contractsOf(q: Queryable, requestId: string, lock = false) {
    return (await q.query(`select * from contracts where request_id = $1 and status <> 'cancelled' order by role desc, created_at ${lock ? "for update" : ""}`, [requestId])).rows;
  }
  private async nextNo(q: Queryable) {
    const n = Number((await q.query(`select nextval('contract_no_seq') as n`)).rows[0].n);
    return `CT-${jalaliYearOf(tehranToday())}-${String(n).padStart(5, "0")}`;
  }
  private async vpOf(q: Queryable, r: any) {
    if (!r.vp_letter_id) return null;
    return (await q.query(`select * from vp_letters where id = $1`, [r.vp_letter_id])).rows[0] ?? null;
  }

  // ------------------------------------------------------------------ the committee's contracts
  /**
   * Called by the committee (inside its transaction): the request's contract and, if decided, the multiple-use
   * contract. Committee values are locked; money is checked as rials.
   */
  async createForCommittee(q: Queryable, req: AppRequest, r: any, amount: bigint, main: ContractInput | undefined, fw: FrameworkInput | undefined, useFramework = false, pinned?: { id: string; version: number } | null) {
    const vp = await this.vpOf(q, r);
    // a VP letter registered before its contract type was recorded: jo'ale with a guarantor (the expert may change it)
    const vpType = vp ? { contract_type: (vp.contract_type ?? "jo'ale") as "jo'ale" | "qard", with_guarantor: vp.with_guarantor ?? true } : null;
    const multiple = r.service === "guarantee" && fw?.kind === "guarantee";
    // debt purchase: the committee's version, though the contract is made after the cheques
    const template = pinned ? await this.types.at(q, pinned.id, pinned.version) : main?.template ? await this.types.inForce(q, main.template) : await this.types.byDefault(q, slotFor(defaultTemplate({ service: r.service as ServiceKind, vp: vpType, multiple })));
    if (!template || !allowedTemplates(r.service as ServiceKind, !!vp, r.service).includes(template.base)) throw err.template(main?.template ?? "");
    const defaults = await this.defaults(q);
    const created: string[] = [];
    // a later service under an active multiple-use contract is drawn from it: from its ceiling and from the limit (C6)
    if (useFramework) await this.drawServices(q, r, amount);
    // a multiple guarantee is one contract (gm) that is also the framework; otherwise the framework is a second contract (fs)
    if (!(multiple && template.base === "gm")) created.push(await this.insertContract(q, req, r, template, "main", this.committeeValues(template, amount, { ...defaults, ...(main?.values ?? {}) }, main?.plan), main?.collateral ?? [], main?.plan));
    if (fw) {
      const ceiling = big(fw.ceiling);
      if (ceiling <= 0n) throw new ApiError(422, "CEILING_INVALID", "The ceiling must be positive", "سقف قرارداد دفعات باید مثبت باشد.");
      // doc 10 C6: the multiple-use contract's ceiling may not exceed the credit limit
      const lim = await this.limits.limitStatus(q, r.org_id, false);
      if (!lim || ceiling > BigInt(lim.limit)) throw new ApiError(422, "CEILING_ABOVE_LIMIT", "The ceiling exceeds the credit limit", "سقف قرارداد دفعات نمی‌تواند از حد اعتباری شرکت بیشتر باشد.", { limit: lim?.limit ?? null });
      if (fw.valid_to <= tehranToday()) throw new ApiError(422, "VALID_TO_PAST", "The contract must be valid in the future", "تاریخ اعتبار قرارداد دفعات باید در آینده باشد.");
      if (fw.kind === "services" && ceiling < amount) throw new ApiError(422, "CEILING_BELOW_AMOUNT", "The ceiling must cover this service", "سقف قرارداد دفعات باید دست‌کم برابر مبلغ همین خدمت باشد.");
      if ((await q.query(`select 1 from frameworks where org_id = $1 and kind = $2 and status <> 'closed' and valid_to >= $3`, [r.org_id, fw.kind, tehranToday()])).rows[0]) throw new ApiError(409, "FRAMEWORK_EXISTS", "The company already has one", "شرکت از پیش قرارداد دفعات معتبری از این نوع دارد.");
      const fwTemplate = template.base === "gm" ? template : await this.types.byDefault(q, fw.kind === "guarantee" ? "gm" : "fs");
      const values = this.committeeValues(fwTemplate, ceiling, { ...defaults, ...(fw.kind === "guarantee" ? main?.values ?? {} : {}), ...(fw.values ?? {}) });
      const cid = await this.insertContract(q, req, r, fwTemplate, "framework", values, fw.collateral ?? main?.collateral ?? []);
      created.push(cid);
      const fid = uuidv7();
      await q.query(`insert into frameworks (id, org_id, kind, ceiling, valid_to, contract_id, request_id) values ($1,$2,$3,$4,$5,$6,$7)`, [fid, r.org_id, fw.kind, ceiling.toString(), fw.valid_to, cid, r.id]);
    }
    return created;
  }

  /** The committee's numbers of a template; the approved amount fills the template's main amount when not given. */
  private committeeValues(template: ContractType, amount: bigint, given: Record<string, string>, plan?: PlanRow[]) {
    const own = template.fields, mode = template.rules.instalments;
    if (plan && (mode === "equal" || !planAllowed(own))) throw err.plan("template");
    // with its own plan the committee does not give the count, the grace and the interval: they follow from the rows
    const derived = plan ? planNumbers(own, plan) : {};
    const labels = committeeFields(own).filter((l) => !plan || own.includes(l) || l === LOAN_FEE || l in derived);
    given = { ...given, ...derived };
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(given)) {
      if (!labels.includes(k)) continue;
      const s = String(v).trim();
      if (!s) continue;
      if (isMoneyField(k) && !/^\d{1,18}$/.test(s)) throw new ApiError(422, "MONEY_INVALID", `${k}: rials, digits only`, `«${k}» باید عدد (ریال) باشد.`);
      out[k] = s;
    }
    const main = ["مبلغ تسهیلات (عدد)", "مبلغ ضمانت‌نامه (عدد)", "ارزش اسمی دیون (عدد)", "مبلغ قرض‌الحسنه (عدد)", "سقف ضمانت‌نامه‌ها (عدد)", "سقف قرارداد (عدد)"].find((l) => labels.includes(l));
    if (main && !out[main]) out[main] = amount.toString();
    // a committee value is locked in the contract, so a blank one could never be filled later
    const missing = labels.filter((l) => out[l] === undefined);
    if (plan && mode === "regular" && planInterval(plan) === null) throw err.plan("spacing");
    if (missing.length) throw err.committee(missing);
    if (plan) { const p = planProblem(own, plan, contractDebt(out), tehranToday(), mode); if (p) throw err.plan(p, contractDebt(out)); }
    return out;
  }
  /** Debt purchase: the committee's numbers are checked at the meeting though the contract is made after the cheques. */
  async checkCommittee(q: Queryable, template: string | undefined, amount: bigint, given: Record<string, string>) {
    const t = template ? await this.types.inForce(q, template) : await this.types.byDefault(q, "debt");
    if (t?.base !== "debt") throw err.template(template ?? "");
    this.committeeValues(t, amount, { ...(await this.defaults(q)), ...given });
    return { id: t.id, version: t.version };
  }
  /** Values used when the committee leaves them out: the fund's settings, the guarantee's rate and deposits. */
  async defaults(q: Queryable): Promise<Record<string, string>> {
    const set = (await this.settings(q)).data;
    const bps = Number((await q.query(`select bps from service_rates order by version desc limit 1`)).rows[0]?.bps?.guarantee ?? 200);
    return { "درصد سپرده قرض‌الحسنه": String(set.deposit_pct ?? 10), "درصد سپرده جایگزین کارمزد": String(set.alt_deposit_pct ?? 20), "نرخ کارمزد سالانه": String(bps / 100), ...(set.defaults ?? {}) };
  }

  /** The company's active multiple-use contract for services, with what is left of it. */
  async activeServices(q: Queryable, orgId: string) {
    const f = (await q.query(`select * from frameworks where org_id = $1 and kind = 'services' and status = 'active' and valid_to >= $2 order by created_at desc limit 1`, [orgId, tehranToday()])).rows[0];
    if (!f) return null;
    const used = big((await q.query(`select coalesce(sum(amount), 0)::text as s from framework_draws where framework_id = $1 and released_at is null`, [f.id])).rows[0].s);
    return { ...this.frameworkView(f), used: used.toString(), left: (big(f.ceiling) - used).toString() };
  }
  private async drawServices(q: Queryable, r: any, amount: bigint) {
    await q.query(`select id from frameworks where org_id = $1 and kind = 'services' and status = 'active' for update`, [r.org_id]);
    const f = await this.activeServices(q, r.org_id);
    if (!f || r.service === "guarantee" || r.vp_letter_id) throw new ApiError(409, "FRAMEWORK_NOT_ACTIVE", "No active multiple-use contract for this service", "قرارداد دفعات فعالی برای این خدمت نیست.");
    // the limit was already reduced by the committee's usage in this transaction
    if (frameworkFits({ ceiling: big(f.ceiling), used: big(f.used), limitAvailable: amount, amount }) !== "ok") throw new ApiError(422, "ABOVE_FRAMEWORK_CEILING", "Above what is left of the multiple-use contract", "مبلغ از مانده‌ی سقف قرارداد دفعات بیشتر است.", { left: f.left });
    await q.query(`insert into framework_draws (id, framework_id, request_id, amount) values ($1,$2,$3,$4)`, [uuidv7(), f.id, r.id, amount.toString()]);
    await q.query(`update service_requests set framework_id = $2 where id = $1`, [r.id, f.id]);
    r.framework_id = f.id;
  }

  /** What the committee's form needs: the templates allowed, each one's numbers, the defaults, the active contract. */
  async options(requestId: string) {
    const q = this.db;
    const r = (await q.query(`select * from service_requests where id = $1`, [requestId])).rows[0];
    if (!r) throw Errors.notFound("Service request");
    const vp = await this.vpOf(q, r);
    const types = await this.types.usable(q, allowedTemplates(r.service, !!vp, r.service));
    const t = (x: ContractType) => ({ id: x.id, base: x.base, version: x.version, title: x.title, fields: committeeFields(x.fields), own_plan: x.rules.instalments !== "equal" && planAllowed(x.fields), regular: x.rules.instalments === "regular", printed: x.fields.filter((l) => committeeFields([l]).includes(l)) });
    const lim = await this.limits.limitStatus(q, r.org_id, false);
    return {
      default_template: (await this.types.byDefault(q, slotFor(defaultTemplate({ service: r.service, vp: vp ? { contract_type: vp.contract_type ?? "jo'ale", with_guarantor: vp.with_guarantor ?? true } : null })))).id,
      templates: types.map(t), frameworks: { services: t(await this.types.byDefault(q, "fs")), guarantee: t(await this.types.byDefault(q, "gm")) }, defaults: await this.defaults(q),
      active_services: await this.activeServices(q, r.org_id), limit: lim ? { limit: String(lim.limit), available: String(lim.available) } : null,
    };
  }

  private async insertContract(q: Queryable, req: AppRequest, r: any, template: ContractType, role: "main" | "framework", committee: Record<string, string>, collateral: CollateralItem[], plan?: PlanRow[]) {
    const id = uuidv7();
    await q.query(
      `insert into contracts (id, org_id, request_id, contract_no, template, template_version, title, role, committee, collateral, plan) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [id, r.org_id, r.id, await this.nextNo(q), template.id, template.version, template.title, role, JSON.stringify(committee), JSON.stringify(collateral), plan ? JSON.stringify(plan) : null],
    );
    await this.audit.append(q, { ...actor(req), orgId: r.org_id, action: "contract.created", entityType: "contract", entityId: id, after: { template: template.id, template_version: template.version, role, ...(plan ? { plan } : {}) } });
    return id;
  }

  /** The request moves to the contract stage (after the committee, or the Innovation Fund): the expert's task. */
  async openDraft(q: Queryable, r: any, by: string) {
    await this.move(q, r, "contract_draft", by);
    await staffTask(q, { title: `تنظیم قرارداد ${r.request_no ?? ""}`.trim(), linkedType: "service_request", linkedId: r.id, role: "analyst", key: "contract.draft", dueInHours: 72 });
  }

  // ------------------------------------------------------------------ values
  async companyValues(q: Queryable, orgId: string): Promise<Record<string, string>> {
    const o = (await q.query(`select * from orgs where id = $1`, [orgId])).rows[0];
    const k = (await q.query(`select fields, snapshot_id from kyb_cases where org_id = $1 and status = 'approved' order by version desc limit 1`, [orgId])).rows[0];
    const snap = k ? (await q.query(`select data from legal_identity_snapshots where id = $1`, [k.snapshot_id])).rows[0]?.data : null;
    const ceo = (snap?.people ?? []).find((p: any) => (p.roles ?? []).includes("ceo"));
    const f = k?.fields ?? {};
    const v: Record<string, string> = {
      "نام شرکت": o.legal_name, "شناسه ملی شرکت": o.national_id, "شماره ثبت شرکت": o.registration_no ?? "",
      "نشانی شرکت": f.address ?? "", "کدپستی شرکت": f.postal_code ?? "", "شماره تماس شرکت": f.phone ?? "", "پست الکترونیک شرکت": o.contact_email ?? "",
      "نام مدیرعامل شرکت": ceo?.name ?? "", "کد ملی مدیرعامل شرکت": ceo?.nationalCode ?? "",
    };
    return Object.fromEntries(Object.entries(v).filter(([, x]) => x));
  }

  async settings(q: Queryable = this.db): Promise<{ version: number; data: { fund: Record<string, string>; defaults?: Record<string, string>; deposit_pct?: number; alt_deposit_pct?: number } }> {
    const r = (await q.query(`select version, data from contract_settings order by version desc limit 1`)).rows[0];
    return r ?? { version: 0, data: { fund: {}, defaults: {}, deposit_pct: 10, alt_deposit_pct: 20 } };
  }

  async setSettings(req: AppRequest, input: { fund: Record<string, string>; defaults: Record<string, string>; deposit_pct: number; alt_deposit_pct: number; note?: string | null }) {
    return this.db.tx(async (q) => {
      const cur = await this.settings(q);
      const version = cur.version + 1;
      const data = { fund: input.fund, defaults: input.defaults, deposit_pct: input.deposit_pct, alt_deposit_pct: input.alt_deposit_pct };
      await q.query(`insert into contract_settings (version, data, note, created_by) values ($1,$2,$3,$4)`, [version, JSON.stringify(data), input.note ?? null, req.user!.id]);
      await this.audit.append(q, { ...actor(req), action: "contract_settings.set", entityType: "contract_settings", entityId: null, before: cur, after: { version } });
      return { version, data };
    });
  }

  /** The version of the type this contract was made from. */
  typeOf(q: Queryable, c: any): Promise<ContractType> { return this.types.at(q, c.template, c.template_version); }

  /**
   * What this contract says: the standard text of its type, or the copy the expert changed for this company (doc 10 C23).
   * The rules stay the type's.
   */
  async textOf(q: Queryable, c: any): Promise<{ file: Uint8Array; fields: string[]; own: boolean; editors: string[] }> {
    const t = await this.typeOf(q, c);
    const x = c.text_revision ? (await q.query(`select file, editors from contract_texts where contract_id = $1`, [c.id])).rows[0] : null;
    if (!x) return { file: t.file, fields: t.fields, own: false, editors: [] };
    const file = new Uint8Array(x.file);
    return { file, fields: docxFields(file).fields, own: true, editors: x.editors };
  }
  /** What differs from the standard text, for the person who approves the contract; null when nothing was changed. */
  private async textDiff(q: Queryable, c: any) {
    const x = await this.textOf(q, c);
    return x.own ? textChanges(docxLines((await this.typeOf(q, c)).file), docxLines(x.file)) : null;
  }
  /** The paragraphs of a contract, with the values in each that the committee or the system gives and nobody retypes. */
  async text(contractId: string) {
    const c = (await this.db.query(`select * from contracts where id = $1`, [contractId])).rows[0];
    if (!c) throw Errors.notFound("Contract");
    const x = await this.textOf(this.db, c), std = (await this.typeOf(this.db, c)).fields;
    return { id: c.id, revision: c.text_revision, own: x.own, changes: (await this.textDiff(this.db, c)) ?? [], paragraphs: docxParagraphs(x.file).map((p) => ({ ...p, locked: lockedFields(p.text, std) })) };
  }
  private async lockText(q: Queryable, contractId: string, revision: number) {
    const c = (await q.query(`select * from contracts where id = $1 for update`, [contractId])).rows[0];
    if (!c) throw Errors.notFound("Contract");
    const r = c.request_id ? await this.lockRequest(q, c.request_id) : await this.contextOf(q, c);
    if ((c.request_id && r.status !== "contract_draft") || c.status !== "draft") throw err.state("Changing the text", `${r.status}/${c.status}`);
    if (c.text_revision !== revision) throw err.textChanged();
    return { c, r };
  }
  /** One paragraph of this company's contract. The committee's values stay where they are and as many as they were. */
  async editText(req: AppRequest, contractId: string, input: { revision: number; edit: DocxEdit }) {
    await this.db.tx(async (q) => {
      const { c, r } = await this.lockText(q, contractId, input.revision);
      const cur = await this.textOf(q, c), std = (await this.typeOf(q, c)).fields, e = input.edit;
      if (e.op !== "add") {
        const was = lockedFields(docxParagraphs(cur.file)[e.i]?.text ?? "", std), now = e.op === "set" ? lockedFields(e.text, std) : [];
        const lost = was.filter((l, k) => was.slice(0, k + 1).filter((x) => x === l).length > now.filter((x) => x === l).length);
        if (lost.length) throw err.lockedText([...new Set(lost)]);
      }
      let file: Uint8Array;
      try { file = editDocx(cur.file, e); } catch (x) { if (x instanceof DocxError) throw new ApiError(422, "TEXT_INVALID", "This paragraph cannot be changed here", "این بند (جدول یا بند دارای تصویر) در اینجا تغییر نمی‌کند؛ اگر لازم است، نوع قرارداد را تغییر دهید."); throw x; }
      await q.query(`insert into contract_texts (contract_id, file, editors) values ($1,$2,$3)
        on conflict (contract_id) do update set file = $2, updated_at = now(), editors = case when $4::uuid = any(contract_texts.editors) then contract_texts.editors else contract_texts.editors || $4::uuid end`, [c.id, Buffer.from(file), [req.user!.id], req.user!.id]);
      await q.query(`update contracts set text_revision = text_revision + 1, updated_at = now() where id = $1`, [c.id]);
      await this.audit.append(q, { ...actor(req), orgId: r.org_id, action: "contract.text_changed", entityType: "contract", entityId: c.id, after: { edit: e } });
    });
    return this.text(contractId);
  }
  /**
   * A company financed by crowdfunding gets its money after the offering, not on the contract's day (doc 10 C26). Its
   * contract says from when the instalments count and what happens when less is raised. The approver sees it as a change
   * from the standard text, and staff may reword it.
   */
  private async crowdClause(q: Queryable, id: string, file: Uint8Array) {
    const ps = docxParagraphs(file), cell = ps.reduce((a, p, i) => (p.table && p.text.includes("«مبلغ قسط (عدد)»") ? i : a), -1);
    const after = cell >= 0 ? ps.findIndex((p, i) => i > cell && p.editable && p.text.trim()) : ps.findIndex((p) => p.editable && p.text.includes("«مبلغ جعل (عدد)»"));
    if (after < 0) return;
    await q.query(`insert into contract_texts (contract_id, file) values ($1,$2)`, [id, Buffer.from(editDocx(file, { op: "add", after, text: CROWD_CLAUSE }))]);
    await q.query(`update contracts set text_revision = text_revision + 1 where id = $1`, [id]);
  }
  /** Back to the standard text. */
  async resetText(req: AppRequest, contractId: string, revision: number) {
    await this.db.tx(async (q) => {
      const { c, r } = await this.lockText(q, contractId, revision);
      await q.query(`delete from contract_texts where contract_id = $1`, [c.id]);
      if (c.application_id) await this.crowdClause(q, c.id, (await this.typeOf(q, c)).file);
      await q.query(`update contracts set text_revision = text_revision + 1, updated_at = now() where id = $1`, [c.id]);
      await this.audit.append(q, { ...actor(req), orgId: r.org_id, action: "contract.text_reset", entityType: "contract", entityId: c.id });
    });
    return this.text(contractId);
  }

  /** What a contract is about: its service request, or the crowdfunding application in the same shape. */
  async contextOf(q: Queryable, c: any): Promise<any> {
    if (c.request_id) return (await q.query(`select * from service_requests where id = $1`, [c.request_id])).rows[0];
    const a = (await q.query(`select a.*, i.title from applications a join initiatives i on i.id = a.initiative_id where a.id = $1`, [c.application_id])).rows[0];
    return { id: a.id, org_id: a.applicant_org_id, service: "crowdfunding", request_no: a.application_no, approved_amount: a.requested_amount, worksheet: { project: a.title }, signed_at: a.submitted_at, status: a.status };
  }

  /** A guarantee's deposit, fee and end date (doc 10 C11), as of today. */
  private async guaranteeTerms(q: Queryable, r: any) {
    const set = await this.settings(q);
    const w = r.worksheet ?? {};
    const amount = big(r.approved_amount ?? w.gAmount ?? r.amount_rials);
    const months = Number(String(w.gMonths ?? "12").replace(/\D/g, "")) || 12;
    const feeBps = Number((await q.query(`select bps from service_rates order by version desc limit 1`)).rows[0]?.bps?.guarantee ?? 200);
    const alternative = w.feeMode === "deposit";
    const deposit = (amount * BigInt(alternative ? set.data.alt_deposit_pct ?? 20 : set.data.deposit_pct ?? 10)) / 100n;
    const fee = alternative ? 0n : (amount * BigInt(feeBps) * BigInt(months)) / (10000n * 12n);
    return { amount, deposit, fee, due_on: addJalaliMonthsClamped(tehranToday(), months) };
  }

  /** Every field of a contract with its source and value (what the expert sees and what fills the Word file). */
  async resolve(q: Queryable, c: any, r: any): Promise<{ fields: ResolvedField[]; values: FieldValues; terms: Record<string, string> | null }> {
    const set = await this.settings(q);
    const fundOrg = (await q.query(`select legal_name, national_id from orgs where org_kind = 'fund' limit 1`)).rows[0];
    const fund = { ...(fundOrg ? { "نام صندوق": fundOrg.legal_name, "شناسه ملی صندوق": fundOrg.national_id } : {}), ...set.data.fund };
    const vp = await this.vpOf(q, r);
    const w = r.worksheet ?? {};
    const today = tehranToday();
    let debt: any, terms: Record<string, string> | null = null;
    if (r.service === "debt") {
      const cs = (await q.query(`select * from debt_cheques where request_id = $1 and status = 'ok' order by due_on, created_at`, [r.id])).rows;
      const rate = Number(r.debt?.rate_bps ?? 0);
      let face = 0n, price = 0n;
      const cheques = cs.map((x: any) => {
        const due_on = iso(x.due_on), amount = big(x.amount);
        face += amount;
        price += debtPrice(amount, rate, Math.max(0, daysBetween(today, due_on))).price;
        return { issuer: x.issuer, sayad: x.sayad, bank: x.bank, due_on, amount };
      });
      debt = { cheques, face, price, last_due: cheques.length ? cheques[cheques.length - 1].due_on : null };
      terms = { face: face.toString(), price: price.toString() };
    }
    const g = r.service === "guarantee" ? await this.guaranteeTerms(q, r) : null;
    if (g) terms = { deposit: g.deposit.toString(), fee: g.fee.toString(), due_on: g.due_on };
    const fw = c.role === "framework" ? (await q.query(`select valid_to from frameworks where contract_id = $1`, [c.id])).rows[0] : null;
    const committee: Record<string, string | bigint> = {};
    for (const [k, v] of Object.entries(c.committee ?? {})) committee[k] = isMoneyField(k) && /^\d+$/.test(String(v)) ? big(v) : String(v);
    const words = await this.textOf(q, c);
    const fields = resolveFields({
      labels: words.fields, ownText: words.own,
      system: { no: `${LRM}${c.contract_no}${LRM}`, date: today, signed_on: null },
      fund, company: await this.companyValues(q, r.org_id),
      request: {
        title: w.project ?? r.subject ?? null, amount: r.approved_amount ? big(r.approved_amount) : r.amount_rials ? big(r.amount_rials) : null,
        guarantee_kind: w.gType === "other" ? w.gTypeOther ?? null : GUARANTEE_TYPES.find(([k]) => k === w.gType)?.[1] ?? null, guarantee_due: g?.due_on ?? null,
        letter_no: r.request_no ?? null, letter_date: r.signed_at ? tehranDay(r.signed_at) : null, beneficiary: w.beneficiary ?? null, beneficiary_id: w.benNid ?? null, base_contract: w.project ?? null,
        vp_letter_no: vp?.letter_no ?? null, vp_letter_date: vp?.letter_date ? iso(vp.letter_date) : null,
      },
      committee, plan: c.plan, debt, guarantee: g ? { deposit: g.deposit, fee: g.fee, due_on: g.due_on } : undefined, until: fw ? iso(fw.valid_to) : null,
      manual: c.manual ?? {},
    });
    const values: FieldValues = {};
    for (const f of fields) if (!f.missing) values[f.label] = f.value as string | string[];
    return { fields, values, terms };
  }

  /**
   * The values a contract stands at: recalculated only while it is a draft. From the moment it is sent for approval it
   * is what was saved — its date, its price and its amounts do not move with the calendar.
   */
  async current(q: Queryable, c: any): Promise<{ fields: ResolvedField[]; values: FieldValues }> {
    if (c.status === "draft") return this.resolve(q, c, await this.contextOf(q, c));
    const v = (await q.query(`select field_values from contract_versions where contract_id = $1 and version = $2`, [c.id, c.version])).rows[0]?.field_values ?? {};
    const values: FieldValues = { ...v, ...(c.signed_at ? { "تاریخ امضا": jalaliText(tehranDay(c.signed_at)) } : {}) };
    return { values, fields: (await this.textOf(q, c)).fields.map((label) => ({ label, source: classifyField(label), value: (values[label] as string | string[]) ?? "", missing: false, editable: false })) };
  }

  // ------------------------------------------------------------------ the fund's side
  private contractView(c: any, extra: Record<string, unknown> = {}) {
    return {
      id: c.id, contract_no: c.contract_no, template: c.template, template_version: c.template_version, title: titleOf(c), role: c.role, status: c.status,
      version: c.version, document_id: c.document_id, collateral: c.collateral, return_note: c.return_note, prepared_by: c.prepared_by, approved_by: c.approved_by,
      approved_at: c.approved_at, signed_at: c.signed_at, slots: c.slots ?? null, slot_chosen: c.slot_chosen ?? null, ...extra,
    };
  }

  async staffList(requestId: string) {
    const q = this.db;
    const r = (await q.query(`select * from service_requests where id = $1`, [requestId])).rows[0];
    if (!r) throw Errors.notFound("Service request");
    const cs = await this.contractsOf(q, requestId);
    const out = [];
    for (const c of cs) {
      const { fields } = await this.current(q, c);
      const versions = (await q.query(`select version, document_id, created_by, created_at from contract_versions where contract_id = $1 order by version desc`, [c.id])).rows;
      const fw = (await q.query(`select * from frameworks where contract_id = $1`, [c.id])).rows[0] ?? null;
      out.push(this.contractView(c, { fields, versions, framework: fw && this.frameworkView(fw), text_changes: await this.textDiff(q, c), text_editors: (await this.textOf(q, c)).editors }));
    }
    return { request_id: r.id, status: r.status, slots: r.slots, slot_chosen: r.slot_chosen, slot_at: r.slot_at, contracts: out };
  }

  /** Multiple-use contracts with what has been drawn (all companies, or one). */
  async frameworks(orgId?: string) {
    const rows = (await this.db.query(
      `select f.*, o.legal_name, (select coalesce(sum(d.amount), 0)::text from framework_draws d where d.framework_id = f.id and d.released_at is null) as used
       from frameworks f join orgs o on o.id = f.org_id where ($1::uuid is null or f.org_id = $1) order by f.created_at desc limit 300`, [orgId ?? null])).rows;
    return rows.map((f: any) => ({ ...this.frameworkView(f), org_id: f.org_id, org_name: f.legal_name, used: f.used }));
  }

  /** The registers (doc 10 C8): contracts, collateral received, and purchased cheques. */
  async registers(kind: "contracts" | "collateral" | "cheques") {
    const q = this.db;
    if (kind === "contracts") {
      const rows = (await q.query(`select c.*, o.legal_name, coalesce(r.request_no, a.application_no) as request_no, coalesce(r.service, 'crowdfunding') as service from contracts c join orgs o on o.id = c.org_id left join service_requests r on r.id = c.request_id left join applications a on a.id = c.application_id where c.status <> 'cancelled' order by c.created_at desc limit 500`)).rows;
      return rows.map((c: any) => ({ ...this.contractView(c), org_id: c.org_id, org_name: c.legal_name, request_id: c.request_id, application_id: c.application_id, request_no: c.request_no, service: c.service }));
    }
    if (kind === "collateral") {
      const rows = (await q.query(`select k.*, o.legal_name, r.request_no from collateral_receipts k join orgs o on o.id = k.org_id left join service_requests r on r.id = k.request_id order by k.received_at desc limit 500`)).rows;
      return rows.map((k: any) => ({ id: k.id, org_id: k.org_id, org_name: k.legal_name, request_no: k.request_no, kind: k.kind, amount: k.amount === null ? null : String(k.amount), qty: k.qty, note: k.note, status: k.status, received_at: k.received_at, returned_at: k.returned_at }));
    }
    const rows = (await q.query(`select c.*, o.legal_name, r.request_no, r.status = 'completed' as payable from debt_cheques c join orgs o on o.id = c.org_id join service_requests r on r.id = c.request_id where c.status in ('ok','collected','bounced') order by c.due_on limit 500`)).rows;
    return rows.map((c: any) => ({ id: c.id, org_id: c.org_id, org_name: c.legal_name, request_no: c.request_no, issuer: c.issuer, bank: c.bank, sayad: c.sayad, due_on: String(c.due_on instanceof Date ? c.due_on.toISOString().slice(0, 10) : c.due_on).slice(0, 10), amount: String(c.amount), status: c.status, payable: c.payable }));
  }

  frameworkView(f: any) {
    return { id: f.id, kind: f.kind, ceiling: String(f.ceiling), valid_to: String(f.valid_to instanceof Date ? f.valid_to.toISOString().slice(0, 10) : f.valid_to), status: f.status, activated_at: f.activated_at };
  }

  /** The expert's values (party, manual, and corrections of fund and company values); committee values stay locked. */
  async update(req: AppRequest, contractId: string, input: { values?: Record<string, string>; collateral?: CollateralItem[] }) {
    return this.db.tx(async (q) => {
      const c = (await q.query(`select * from contracts where id = $1 for update`, [contractId])).rows[0];
      if (!c) throw Errors.notFound("Contract");
      const r = c.request_id ? await this.lockRequest(q, c.request_id) : await this.contextOf(q, c);
      if ((c.request_id && r.status !== "contract_draft") || c.status !== "draft") throw err.state("Editing the contract", `${r.status}/${c.status}`);
      const { fields } = await this.resolve(q, c, r);
      const by = new Map(fields.map((f) => [f.label, f]));
      const locked = Object.keys(input.values ?? {}).filter((k) => !by.get(k)?.editable);
      if (locked.length) throw err.locked(locked);
      const manual = { ...(c.manual ?? {}) };
      for (const [k, v] of Object.entries(input.values ?? {})) { const s = String(v).trim(); if (s) manual[k] = s; else delete manual[k]; }
      await q.query(`update contracts set manual = $2, collateral = coalesce($3, collateral), updated_at = now() where id = $1`, [c.id, JSON.stringify(manual), input.collateral ? JSON.stringify(input.collateral) : null]);
      c.manual = manual;
      return this.contractView(c, { fields: (await this.resolve(q, c, r)).fields });
    });
  }

  /** Saves a numbered version: the filled Word file goes to the company's documents (internal until published). */
  async saveVersion(req: AppRequest, contractId: string) {
    const c0 = (await this.db.query(`select * from contracts where id = $1`, [contractId])).rows[0];
    if (!c0) throw Errors.notFound("Contract");
    const r0 = await this.contextOf(this.db, c0);
    if ((c0.request_id && r0.status !== "contract_draft") || c0.status !== "draft") throw err.state("Saving a version", `${r0.status}/${c0.status}`);
    const { values, terms } = await this.resolve(this.db, c0, r0);
    const version = c0.version + 1;
    const docId = uuidv7();
    const file = fillTemplate((await this.textOf(this.db, c0)).file, values);
    const key = `orgs/${c0.org_id}/${docId}`;
    await this.storage.putObject(key, file, DOCX_MIME); // outside the transaction (an orphan file is harmless)
    return this.db.tx(async (q) => {
      const c = (await q.query(`select * from contracts where id = $1 for update`, [contractId])).rows[0];
      if (c.version !== c0.version || c.text_revision !== c0.text_revision || canon(c.manual) !== canon(c0.manual)) throw err.stale();
      await this.insertDocument(q, req, c, docId, key, file.length, `${c.contract_no} - نسخه ${version}.docx`, "internal");
      await q.query(`insert into contract_versions (contract_id, version, field_values, document_id, created_by, text_revision) values ($1,$2,$3,$4,$5,$6)`, [c.id, version, JSON.stringify(values), docId, req.user!.id, c.text_revision]);
      await q.query(`update contracts set version = $2, document_id = $3, terms = $4, updated_at = now() where id = $1`, [c.id, version, docId, terms ? JSON.stringify(terms) : null]);
      await this.audit.append(q, { ...actor(req), orgId: c.org_id, action: "contract.version_saved", entityType: "contract", entityId: c.id, after: { version, document_id: docId } });
      return { id: c.id, version, document_id: docId };
    });
  }

  async insertDocument(q: Queryable, req: AppRequest, c: { org_id: string }, docId: string, key: string, size: number, filename: string, access: "internal" | "owner_org") {
    await q.query(
      `insert into documents (id, owner_type, owner_id, org_id, category, access_level, filename, mime, size_bytes, storage_key, status, uploaded_by, uploaded_at)
       values ($1,'org',$2,$2,'contract',$3,$4,$5,$6,$7,'uploaded',$8,now())`,
      [docId, c.org_id, access, filename, DOCX_MIME, size, key, req.user!.id],
    );
  }

  /** The print view of a contract: its text with each field marked (staff: any status; company: published on). */
  async preview(c: any) {
    const { values } = await this.current(this.db, c);
    return { id: c.id, contract_no: c.contract_no, title: titleOf(c), status: c.status, document_id: c.document_id, blocks: previewTemplate((await this.textOf(this.db, c)).file, values) };
  }
  async staffPreview(contractId: string) {
    const c = (await this.db.query(`select * from contracts where id = $1`, [contractId])).rows[0];
    if (!c) throw Errors.notFound("Contract");
    return this.preview(c);
  }
  /** A saved version's Word file for the staff (the latest unless one is named); logged. */
  async staffFile(req: AppRequest, contractId: string, version?: number) {
    const d = (await this.db.query(
      `select d.* from contract_versions v join documents d on d.id = v.document_id join contracts c on c.id = v.contract_id where v.contract_id = $1 and v.version = coalesce($2, c.version)`, [contractId, version ?? null])).rows[0];
    if (!d) throw Errors.notFound("Contract version");
    await this.db.query(`insert into document_access_log (id, document_id, user_id, org_id, action, ip) values ($1,$2,$3,null,'download',$4)`, [uuidv7(), d.id, req.user!.id, req.ip ?? null]);
    return { url: await this.storage.presignGet(d.storage_key, d.filename, this.cfg.documentUrlTtlSec, { disposition: "attachment", mime: d.mime }), filename: d.filename, expires_in: this.cfg.documentUrlTtlSec };
  }

  /** The contract is complete and its last version is what it says now → review, prepared by this person. */
  private async toReview(q: Queryable, req: AppRequest, c: any, r: any) {
    if (!c.version) throw err.noVersion();
    const { fields, values } = await this.resolve(q, c, r);
    const missing = fields.filter((f) => f.missing).map((f) => f.label);
    if (missing.length) throw err.missing(missing);
    // fixed dates set by the committee may have passed while the contract was prepared
    if (c.plan?.[0]?.due && c.plan[0].due <= tehranToday()) throw err.planPast();
    const last = (await q.query(`select field_values, text_revision from contract_versions where contract_id = $1 and version = $2`, [c.id, c.version])).rows[0];
    if (last.text_revision !== c.text_revision || canon(last.field_values) !== canon(values)) throw new ApiError(409, "VERSION_OUTDATED", "Save a new version: the values changed since the last one", "پس از آخرین نسخه، مقادیر تغییر کرده است؛ نسخه‌ی تازه ذخیره کنید.");
    await this.setContract(q, c, "review");
    await q.query(`update contracts set prepared_by = $2, return_note = null where id = $1`, [c.id, req.user!.id]);
  }
  /** The final Word file of the reviewed version (stored before the transaction). */
  private async finalFile(c: any) {
    const { values } = await this.current(this.db, c);
    const docId = uuidv7(), key = `orgs/${c.org_id}/${docId}`;
    const file = fillTemplate((await this.textOf(this.db, c)).file, values, { final: true });
    await this.storage.putObject(key, file, DOCX_MIME);
    return { id: c.id as string, version: c.version as number, docId, key, size: file.length, values };
  }
  private async publish(q: Queryable, req: AppRequest, c: any, f: Awaited<ReturnType<ContractsService["finalFile"]>> | undefined) {
    if (c.prepared_by === req.user!.id || (await this.textOf(q, c)).editors.includes(req.user!.id)) throw err.self();
    if (!f || f.version !== c.version) throw err.stale();
    const version = c.version + 1;
    await this.insertDocument(q, req, c, f.docId, f.key, f.size, `${c.contract_no}.docx`, "owner_org");
    await q.query(`insert into contract_versions (contract_id, version, field_values, document_id, created_by, text_revision) values ($1,$2,$3,$4,$5,$6)`, [c.id, version, JSON.stringify(f.values), f.docId, req.user!.id, c.text_revision]);
    await this.setContract(q, c, "published");
    await q.query(`update contracts set version = $2, document_id = $3, approved_by = $4, approved_at = now() where id = $1`, [c.id, version, f.docId, req.user!.id]);
  }
  async receive(q: Queryable, req: AppRequest, orgId: string, requestId: string | null, contractId: string | null, items: CollateralItem[]) {
    for (const it of items) {
      await q.query(
        `insert into collateral_receipts (id, org_id, request_id, contract_id, kind, amount, qty, note, received_by) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [uuidv7(), orgId, requestId, contractId, it.kind, it.amount ?? null, it.qty ? Number(it.qty) : null, it.note ?? null, req.user!.id],
      );
    }
  }

  /** The expert sends the request's contracts for approval: each has a saved version with nothing missing. */
  async submit(req: AppRequest, requestId: string) {
    return this.db.tx(async (q) => {
      const r = await this.lockRequest(q, requestId);
      if (r.status !== "contract_draft") throw err.state("Sending the contracts", r.status);
      const cs = await this.contractsOf(q, requestId, true);
      if (!cs.length) throw err.noVersion();
      for (const c of cs) await this.toReview(q, req, c, r);
      await this.move(q, r, "contract_review", req.user!.id);
      await closeWorkflowTasks(q, "service_request", requestId, req.user!.id);
      await staffTask(q, { title: `تأیید قرارداد ${r.request_no ?? ""}`.trim(), linkedType: "service_request", linkedId: requestId, role: "credit_manager", key: "contract.approve", dueInHours: 48 });
      await this.audit.append(q, { ...actor(req), orgId: r.org_id, action: "contract.submitted", entityType: "service_request", entityId: requestId, after: { contracts: cs.map((c: any) => c.contract_no) } });
      return this.staffListIn(q, requestId);
    });
  }

  private async staffListIn(q: Queryable, requestId: string) {
    const cs = await this.contractsOf(q, requestId);
    const r = (await q.query(`select status from service_requests where id = $1`, [requestId])).rows[0];
    return { request_id: requestId, status: r.status, contracts: cs.map((c: any) => this.contractView(c)) };
  }

  /**
   * The credit manager approves (a different person from the preparer) — the final Word files are published to the
   * company and it is asked to sign — or returns the contracts to the expert with a note.
   */
  async decide(req: AppRequest, requestId: string, input: { decision: "approve" | "return"; note?: string | null }) {
    const cs0 = await this.contractsOf(this.db, requestId);
    const r0 = (await this.db.query(`select * from service_requests where id = $1`, [requestId])).rows[0];
    if (!r0) throw Errors.notFound("Service request");
    if (r0.status !== "contract_review") throw err.state("Approving the contracts", r0.status);
    if (cs0.some((c: any) => c.prepared_by === req.user!.id)) throw err.self();
    const files = input.decision === "approve" ? await Promise.all(cs0.map((c: any) => this.finalFile(c))) : [];
    return this.db.tx(async (q) => {
      const r = await this.lockRequest(q, requestId);
      if (r.status !== "contract_review") throw err.state("Approving the contracts", r.status);
      const cs = await this.contractsOf(q, requestId, true);
      if (input.decision === "return") {
        if (!input.note?.trim()) throw new ApiError(422, "NOTE_REQUIRED", "Say what to change", "بنویسید چه چیزی باید اصلاح شود.");
        for (const c of cs) { await this.setContract(q, c, "draft"); await q.query(`update contracts set return_note = $2 where id = $1`, [c.id, input.note]); }
        await this.move(q, r, "contract_draft", req.user!.id, input.note);
        await closeWorkflowTasks(q, "service_request", requestId, req.user!.id);
        await staffTask(q, { title: `اصلاح قرارداد ${r.request_no ?? ""}`.trim(), linkedType: "service_request", linkedId: requestId, role: "analyst", key: "contract.draft", dueInHours: 48 });
        await this.audit.append(q, { ...actor(req), orgId: r.org_id, action: "contract.returned", entityType: "service_request", entityId: requestId, after: { note: input.note } });
        return this.staffListIn(q, requestId);
      }
      for (const c of cs) await this.publish(q, req, c, files.find((x) => x.id === c.id));
      await this.move(q, r, "signing", req.user!.id);
      await closeWorkflowTasks(q, "service_request", requestId, req.user!.id);
      await this.notifications.notify(q, { to: { orgId: r.org_id, orgRoles: ["org_admin", "approver"] }, event: "contract.published", params: { no: r.request_no ?? "", id: r.id, count: cs.length }, action: `contract.sign:${r.id}` });
      await this.audit.append(q, { ...actor(req), orgId: r.org_id, action: "contract.approved", entityType: "service_request", entityId: requestId, after: { contracts: cs.map((c: any) => c.contract_no) } });
      return this.staffListIn(q, requestId);
    });
  }

  // ------------------------------------------------------------------ the company's side
  async companyList(req: AppRequest, requestId?: string) {
    const rows = (await this.db.query(
      `select c.*, coalesce(r.request_no, a.application_no) as request_no, coalesce(r.service, 'crowdfunding') as service from contracts c left join service_requests r on r.id = c.request_id left join applications a on a.id = c.application_id
       where c.org_id = $1 and c.status in ('published','signed','final') ${requestId ? "and c.request_id = $2" : ""} order by c.created_at desc`,
      requestId ? [req.org!.id, requestId] : [req.org!.id],
    )).rows;
    return rows.map((c: any) => ({ ...this.contractView(c), request_id: c.request_id, application_id: c.application_id, request_no: c.request_no, service: c.service, prepared_by: undefined, approved_by: undefined, return_note: undefined }));
  }

  async companyPreview(req: AppRequest, contractId: string) {
    const c = (await this.db.query(`select * from contracts where id = $1 and org_id = $2 and status in ('published','signed','final')`, [contractId, req.org!.id])).rows[0];
    if (!c) throw Errors.notFound("Contract");
    return this.preview(c);
  }

  /** The signatory signs every contract of the request (OTP now; the Jibit signature later, doc 09 D5). */
  async sign(req: AppRequest, requestId: string) {
    return this.db.tx(async (q) => {
      const r = await this.lockRequest(q, requestId, req.org!.id);
      if (r.status !== "signing") throw err.state("Signing the contracts", r.status);
      const cs = await this.contractsOf(q, requestId, true);
      for (const c of cs) {
        await this.setContract(q, c, "signed");
        await q.query(`update contracts set signed_by = $2, signed_at = now() where id = $1`, [c.id, req.user!.id]);
      }
      await this.move(q, r, "slots", req.user!.id);
      await this.notifications.done(q, r.org_id, `contract.sign:${r.id}`);
      await staffTask(q, { title: `زمان امضای حضوری ${r.request_no ?? ""}`.trim(), linkedType: "service_request", linkedId: requestId, role: "analyst", key: "contract.slots", dueInHours: 48 });
      await this.audit.append(q, { ...actor(req), orgId: r.org_id, action: "contract.signed", entityType: "service_request", entityId: requestId, after: { contracts: cs.map((c: any) => c.contract_no) } });
      return { request_id: requestId, status: r.status, contracts: cs.map((c: any) => this.contractView(c)) };
    });
  }

  /** Times for a signing in person: a contract's, or an addendum's. */
  async checkSlots(q: Queryable, slots: Slot[]) {
    const today = tehranToday();
    const holidays = (await q.query(`select to_char(date, 'YYYY-MM-DD') as d from holidays where date > $1::date`, [today])).rows.map((x: any) => x.d);
    const p = validateSlots(slots, today, holidays);
    if (p.length) throw err.slots(p);
  }
  chosenSlot(items: Slot[], index?: number) {
    const s = items[index ?? -1];
    if (!s) throw err.slot();
    return { s, at: new Date(`${s.date}T${s.from}:00+03:30`).toISOString() };
  }

  /** The expert proposes 2–4 times on working days (not Thursday, Friday or a holiday). */
  async proposeSlots(req: AppRequest, requestId: string, slots: Slot[], place: string | null) {
    return this.db.tx(async (q) => {
      const r = await this.lockRequest(q, requestId);
      if (r.status !== "slots") throw err.state("Proposing times", r.status);
      await this.checkSlots(q, slots);
      await q.query(`update service_requests set slots = $2, slot_chosen = null, slot_at = null, updated_at = now() where id = $1`, [r.id, JSON.stringify({ place, items: slots })]);
      await this.move(q, r, "slot_pick", req.user!.id);
      await closeWorkflowTasks(q, "service_request", requestId, req.user!.id);
      await this.notifications.notify(q, { to: { orgId: r.org_id, orgRoles: ["org_admin", "approver", "preparer"] }, event: "contract.slots", params: { no: r.request_no ?? "", id: r.id }, action: `slot.pick:${r.id}` });
      return { request_id: r.id, status: r.status, slots: { place, items: slots } };
    });
  }

  /** The company picks one of the times — or asks for others (back to the expert). */
  async pickSlot(req: AppRequest, requestId: string, input: { index?: number; none?: boolean; note?: string | null }) {
    return this.db.tx(async (q) => {
      const r = await this.lockRequest(q, requestId, req.org!.id);
      if (r.status !== "slot_pick") throw err.state("Choosing a time", r.status);
      const items: Slot[] = r.slots?.items ?? [];
      if (input.none) {
        await this.move(q, r, "slots", req.user!.id, input.note ?? "هیچ‌کدام از زمان‌ها مناسب نبود");
        await this.notifications.done(q, r.org_id, `slot.pick:${r.id}`);
        await staffTask(q, { title: `زمان‌های دیگر برای ${r.request_no ?? ""}`.trim(), description: input.note ?? undefined, linkedType: "service_request", linkedId: requestId, role: "analyst", key: "contract.slots", dueInHours: 24 });
        return { request_id: r.id, status: r.status };
      }
      const { s, at } = this.chosenSlot(items, input.index);
      await q.query(`update service_requests set slot_chosen = $2, slot_at = $3, updated_at = now() where id = $1`, [r.id, input.index, at]);
      await this.move(q, r, "in_person", req.user!.id);
      await this.notifications.done(q, r.org_id, `slot.pick:${r.id}`);
      await staffTask(q, { title: `امضای حضوری ${r.request_no ?? ""} — ${s.date} ${s.from}`.trim(), linkedType: "service_request", linkedId: requestId, role: "analyst", key: "contract.in_person", dueInHours: 24 });
      return { request_id: r.id, status: r.status, slot: s };
    });
  }

  /**
   * The expert records the signing in person and the collateral handed over. A multiple-use contract then waits for
   * the fund manager's activation; otherwise the request moves on to its payment (or deposit, for a guarantee).
   */
  async recordInPerson(req: AppRequest, requestId: string, input: { received: CollateralItem[]; note?: string | null }) {
    return this.db.tx(async (q) => {
      const r = await this.lockRequest(q, requestId);
      if (r.status !== "in_person") throw err.state("Recording the signing in person", r.status);
      const cs = await this.contractsOf(q, requestId, true);
      for (const c of cs) await this.setContract(q, c, "final");
      await this.receive(q, req, r.org_id, r.id, cs[0]?.id ?? null, input.received);
      await q.query(`update service_requests set in_person_by = $2, in_person_at = now(), received = $3, updated_at = now() where id = $1`, [r.id, req.user!.id, JSON.stringify({ items: input.received, note: input.note ?? null })]);
      const fws = (await q.query(`select * from frameworks where request_id = $1 and status = 'pending' for update`, [r.id])).rows;
      for (const f of fws) await this.setFramework(q, f, "signed");
      await closeWorkflowTasks(q, "service_request", requestId, req.user!.id);
      if (fws.length) {
        await this.move(q, r, "activation", req.user!.id);
        await staffTask(q, { title: `فعال‌سازی قرارداد دفعات ${r.request_no ?? ""}`.trim(), linkedType: "service_request", linkedId: requestId, role: "fund_manager", key: "framework.activate", dueInHours: 72 });
      } else {
        await this.afterContract(q, r, req.user!.id);
      }
      await this.audit.append(q, { ...actor(req), orgId: r.org_id, action: "contract.in_person", entityType: "service_request", entityId: requestId, after: { received: input.received } });
      return this.staffListIn(q, requestId);
    });
  }

  /** After the contracts: a guarantee pays its deposit and fee; a facility or a debt purchase is paid; else done. */
  async afterContract(q: Queryable, r: any, by: string) {
    if (r.service === "guarantee") {
      await this.move(q, r, "deposit", by);
      await this.openGuarantee(q, r);
      return;
    }
    await this.move(q, r, "payout", by);
    await staffTask(q, { title: `دستور پرداخت ${r.request_no ?? ""}`.trim(), linkedType: "service_request", linkedId: r.id, role: "finance_officer", key: "payout.prepare", dueInHours: 48 });
  }

  /** The guarantee's deposit and fee (doc 10 C11), asked of the company. */
  async openGuarantee(q: Queryable, r: any) {
    const exists = (await q.query(`select id from guarantees where request_id = $1`, [r.id])).rows[0];
    if (exists) return exists.id;
    const w = r.worksheet ?? {};
    // as signed in the contract; under a multiple-use contract (no contract of its own) as of today
    const now = await this.guaranteeTerms(q, r);
    const signed = (await q.query(`select terms from contracts where request_id = $1 and status = 'final' and terms is not null order by created_at limit 1`, [r.id])).rows[0]?.terms;
    const amount = now.amount, deposit = signed ? big(signed.deposit) : now.deposit, fee = signed ? big(signed.fee) : now.fee, due = signed?.due_on ?? now.due_on;
    const id = uuidv7();
    await q.query(
      `insert into guarantees (id, org_id, request_id, framework_id, kind, amount, beneficiary, due_on, deposit, fee) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [id, r.org_id, r.id, r.framework_id ?? null, w.gType ?? null, amount.toString(), w.beneficiary ?? null, due, deposit.toString(), fee.toString()],
    );
    await this.notifications.notify(q, { to: { orgId: r.org_id, orgRoles: ["org_admin", "approver"] }, event: "guarantee.deposit_due", params: { no: r.request_no ?? "", id: r.id, deposit: deposit.toString(), fee: fee.toString() }, action: `guarantee.pay:${r.id}` });
    return id;
  }

  /** The fund manager activates a signed multiple-use contract; the request then moves on. */
  async activate(req: AppRequest, frameworkId: string) {
    return this.db.tx(async (q) => {
      const f = (await q.query(`select * from frameworks where id = $1 for update`, [frameworkId])).rows[0];
      if (!f) throw Errors.notFound("Framework");
      if (f.status !== "signed") throw err.state("Activating", f.status);
      await this.setFramework(q, f, "active");
      await q.query(`update frameworks set activated_by = $2, activated_at = now() where id = $1`, [f.id, req.user!.id]);
      const r = f.request_id ? await this.lockRequest(q, f.request_id) : null;
      if (r && r.status === "activation") {
        await closeWorkflowTasks(q, "service_request", r.id, req.user!.id);
        if (f.kind === "guarantee") await q.query(`update service_requests set framework_id = $2 where id = $1`, [r.id, f.id]);
        r.framework_id = f.kind === "guarantee" ? f.id : r.framework_id;
        // the service it was signed with is its first draw (a guarantee is drawn when issued)
        if (f.kind === "services") {
          const first = big(r.approved_amount);
          if (first > big(f.ceiling)) throw new ApiError(422, "ABOVE_FRAMEWORK_CEILING", "The first service exceeds the ceiling", "مبلغ خدمت اول از سقف قرارداد دفعات بیشتر است.");
          await q.query(`insert into framework_draws (id, framework_id, request_id, amount) values ($1,$2,$3,$4) on conflict do nothing`, [uuidv7(), f.id, r.id, first.toString()]);
        }
        await this.afterContract(q, r, req.user!.id);
      }
      await this.notifications.notify(q, { to: { orgId: f.org_id, orgRoles: ["org_admin", "approver"] }, event: "framework.active", params: { kind: f.kind, ceiling: String(f.ceiling) } });
      await this.audit.append(q, { ...actor(req), orgId: f.org_id, action: "framework.activated", entityType: "framework", entityId: f.id });
      return this.frameworkView(f);
    });
  }

  // ------------------------------------------------------------------ a crowdfunding application's contract (C1: the internal jo'ale)
  /**
   * The same contract, without the request's stages: the fund manager gives the numbers once the committee approved the
   * application; the expert fills it, the credit manager approves, the company signs with OTP, and the expert records
   * the signing in person.
   */
  /** The types the manager may choose for a company financed by crowdfunding: any that could be this family's default. */
  private crowdTypes(q: Queryable) { return this.types.usable(q, CONTRACT_SLOTS.find((s) => s.key === "crowd")!.bases); }
  async appGet(applicationId: string) {
    const q = this.db;
    const c = (await q.query(`select * from contracts where application_id = $1 and status <> 'cancelled'`, [applicationId])).rows[0];
    if (!c) return {
      contract: null, default_template: (await this.types.byDefault(q, "crowd")).id, defaults: await this.defaults(q),
      templates: (await this.crowdTypes(q)).map((type) => ({ id: type.id, title: type.title, fields: committeeFields(type.fields), own_plan: type.rules.instalments !== "equal" && planAllowed(type.fields), regular: type.rules.instalments === "regular", printed: type.fields.filter((l) => committeeFields([l]).includes(l)) })),
    };
    const versions = (await q.query(`select version, document_id, created_by, created_at from contract_versions where contract_id = $1 order by version desc`, [c.id])).rows;
    return { contract: this.contractView(c, { fields: (await this.current(q, c)).fields, versions, framework: null, text_changes: await this.textDiff(q, c), text_editors: (await this.textOf(q, c)).editors }) };
  }
  async appCreate(req: AppRequest, applicationId: string, input: ContractInput) {
    return this.db.tx(async (q) => {
      const a = (await q.query(`select * from applications where id = $1 for update`, [applicationId])).rows[0];
      if (!a) throw Errors.notFound("Application");
      if (!["approved", "approved_with_conditions", "terms_negotiation", "terms_signed", "handed_to_tokenisation"].includes(a.status)) throw err.state("Making the contract", a.status);
      if ((await q.query(`select 1 from contracts where application_id = $1 and status <> 'cancelled'`, [a.id])).rows[0]) throw new ApiError(409, "CONTRACT_EXISTS", "The application already has a contract", "قرارداد این درخواست پیش‌تر ساخته شده است.");
      const template = input.template ? (await this.crowdTypes(q)).find((x) => x.id === input.template) : await this.types.byDefault(q, "crowd");
      if (!template) throw err.template(input.template!);
      const values = this.committeeValues(template, big(a.requested_amount), { ...(await this.defaults(q)), ...(input.values ?? {}) }, input.plan);
      if (input.plan?.some((r) => r.due)) throw err.plan("dates"); // counted from the issue date, which is not known yet
      const id = uuidv7();
      await q.query(`insert into contracts (id, org_id, application_id, contract_no, template, template_version, title, role, committee, collateral, plan) values ($1,$2,$3,$4,$5,$6,$7,'main',$8,$9,$10)`,
        [id, a.applicant_org_id, a.id, await this.nextNo(q), template.id, template.version, template.title, JSON.stringify(values), JSON.stringify(input.collateral ?? []), input.plan ? JSON.stringify(input.plan) : null]);
      await this.crowdClause(q, id, template.file);
      await this.closeAppTasks(q, a.id, req.user!.id);
      await staffTask(q, { title: `تنظیم قرارداد ${a.application_no}`, linkedType: "application", linkedId: a.id, role: "analyst", key: "contract.draft", dueInHours: 72 });
      await this.audit.append(q, { ...actor(req), orgId: a.applicant_org_id, action: "contract.created", entityType: "contract", entityId: id, after: { template: template.id, template_version: template.version, application_id: a.id } });
      return { id, status: "draft" };
    });
  }
  private async lockAppContract(q: Queryable, applicationId: string, orgId?: string) {
    const c = (await q.query(`select * from contracts where application_id = $1 and status <> 'cancelled' ${orgId ? "and org_id = $2" : ""} for update`, orgId ? [applicationId, orgId] : [applicationId])).rows[0];
    if (!c) throw Errors.notFound("Contract");
    return c;
  }
  /** Closes only this contract's tasks: the application has others open (its series terms). */
  private async closeAppTasks(q: Queryable, applicationId: string, by: string) {
    await q.query(`update tasks set status = 'done', completed_by = $2, completed_at = now(), updated_at = now() where linked_type = 'application' and linked_id = $1 and workflow_key like 'contract.%' and status in ('open','in_progress')`, [applicationId, by]);
  }
  async appSubmit(req: AppRequest, applicationId: string) {
    return this.db.tx(async (q) => {
      const c = await this.lockAppContract(q, applicationId);
      if (c.status !== "draft") throw err.state("Sending the contract", c.status);
      const r = await this.contextOf(q, c);
      await this.toReview(q, req, c, r);
      await this.closeAppTasks(q, applicationId, req.user!.id);
      await staffTask(q, { title: `تأیید قرارداد ${r.request_no}`, linkedType: "application", linkedId: applicationId, role: "credit_manager", key: "contract.approve", dueInHours: 48 });
      await this.audit.append(q, { ...actor(req), orgId: c.org_id, action: "contract.submitted", entityType: "contract", entityId: c.id });
      return this.contractView(c);
    });
  }
  async appDecide(req: AppRequest, applicationId: string, input: { decision: "approve" | "return"; note?: string | null }) {
    const c0 = (await this.db.query(`select * from contracts where application_id = $1 and status <> 'cancelled'`, [applicationId])).rows[0];
    if (!c0) throw Errors.notFound("Contract");
    if (c0.status !== "review") throw err.state("Approving the contract", c0.status);
    if (c0.prepared_by === req.user!.id) throw err.self();
    if (input.decision === "return" && !input.note?.trim()) throw new ApiError(422, "NOTE_REQUIRED", "Say what to change", "بنویسید چه چیزی باید اصلاح شود.");
    const f = input.decision === "approve" ? await this.finalFile(c0) : undefined;
    return this.db.tx(async (q) => {
      const c = await this.lockAppContract(q, applicationId);
      if (c.status !== "review") throw err.state("Approving the contract", c.status);
      const r = await this.contextOf(q, c);
      await this.closeAppTasks(q, applicationId, req.user!.id);
      if (input.decision === "return") {
        await this.setContract(q, c, "draft");
        await q.query(`update contracts set return_note = $2 where id = $1`, [c.id, input.note]);
        await staffTask(q, { title: `اصلاح قرارداد ${r.request_no}`, linkedType: "application", linkedId: applicationId, role: "analyst", key: "contract.draft", dueInHours: 48 });
      } else {
        await this.publish(q, req, c, f);
        await this.notifications.notify(q, { to: { orgId: c.org_id, orgRoles: ["org_admin", "approver"] }, event: "contract.published", params: { no: r.request_no, id: applicationId, link: `/applications/${applicationId}` }, action: `contract.sign:${applicationId}` });
      }
      await this.audit.append(q, { ...actor(req), orgId: c.org_id, action: input.decision === "approve" ? "contract.approved" : "contract.returned", entityType: "contract", entityId: c.id, after: { note: input.note ?? null } });
      return this.contractView(c);
    });
  }
  async appSign(req: AppRequest, applicationId: string) {
    return this.db.tx(async (q) => {
      const c = await this.lockAppContract(q, applicationId, req.org!.id);
      if (c.status !== "published") throw err.state("Signing the contract", c.status);
      await this.setContract(q, c, "signed");
      await q.query(`update contracts set signed_by = $2, signed_at = now() where id = $1`, [c.id, req.user!.id]);
      await this.notifications.done(q, c.org_id, `contract.sign:${applicationId}`);
      const r = await this.contextOf(q, c);
      await staffTask(q, { title: `زمان امضای حضوری ${r.request_no}`, linkedType: "application", linkedId: applicationId, role: "analyst", key: "contract.slots", dueInHours: 48 });
      await this.audit.append(q, { ...actor(req), orgId: c.org_id, action: "contract.signed", entityType: "contract", entityId: c.id });
      return this.contractView(c);
    });
  }
  /** The same booking as a service request's (proposeSlots, pickSlot); the times are kept on the contract. */
  async appSlots(req: AppRequest, applicationId: string, slots: Slot[], place: string | null) {
    return this.db.tx(async (q) => {
      const c = await this.lockAppContract(q, applicationId);
      if (c.status !== "signed" || c.slots) throw err.state("Proposing times", c.status);
      await this.checkSlots(q, slots);
      c.slots = { place, items: slots };
      await q.query(`update contracts set slots = $2 where id = $1`, [c.id, JSON.stringify(c.slots)]);
      await this.closeAppTasks(q, applicationId, req.user!.id);
      const r = await this.contextOf(q, c);
      await this.notifications.notify(q, { to: { orgId: c.org_id, orgRoles: ["org_admin", "approver", "preparer"] }, event: "contract.slots", params: { no: r.request_no, id: applicationId, link: `/applications/${applicationId}` }, action: `slot.pick:${applicationId}` });
      await this.audit.append(q, { ...actor(req), orgId: c.org_id, action: "contract.slots_proposed", entityType: "contract", entityId: c.id, after: { slots } });
      return this.contractView(c);
    });
  }
  async appPick(req: AppRequest, applicationId: string, input: { index?: number; none?: boolean; note?: string | null }) {
    return this.db.tx(async (q) => {
      const c = await this.lockAppContract(q, applicationId, req.org!.id);
      if (c.status !== "signed" || !c.slots || c.slot_chosen !== null) throw err.state("Choosing a time", c.status);
      const r = await this.contextOf(q, c), task = { linkedType: "application", linkedId: applicationId, role: "analyst", dueInHours: 24 } as const;
      if (input.none) {
        await q.query(`update contracts set slots = null where id = $1`, [c.id]);
        c.slots = null;
        await staffTask(q, { ...task, title: `زمان‌های دیگر برای ${r.request_no}`, description: input.note ?? undefined, key: "contract.slots" });
      } else {
        const { s, at } = this.chosenSlot(c.slots.items, input.index);
        await q.query(`update contracts set slot_chosen = $2, slot_at = $3 where id = $1`, [c.id, input.index, at]);
        c.slot_chosen = input.index;
        await staffTask(q, { ...task, title: `امضای حضوری ${r.request_no}`, description: `${jalaliText(s.date)}، ساعت ${s.from}`, key: "contract.in_person" });
      }
      await this.notifications.done(q, c.org_id, `slot.pick:${applicationId}`);
      await this.audit.append(q, { ...actor(req), orgId: c.org_id, action: input.none ? "contract.slots_declined" : "contract.slot_picked", entityType: "contract", entityId: c.id, after: { index: input.index ?? null, note: input.note ?? null } });
      return { ...this.contractView(c), prepared_by: undefined, approved_by: undefined, return_note: undefined };
    });
  }
  async appInPerson(req: AppRequest, applicationId: string, received: CollateralItem[]) {
    return this.db.tx(async (q) => {
      const c = await this.lockAppContract(q, applicationId);
      if (c.status !== "signed" || c.slot_chosen === null) throw err.state("Recording the signing in person", c.status);
      await this.setContract(q, c, "final");
      await this.receive(q, req, c.org_id, null, c.id, received);
      await this.closeAppTasks(q, applicationId, req.user!.id);
      await this.audit.append(q, { ...actor(req), orgId: c.org_id, action: "contract.in_person", entityType: "contract", entityId: c.id, after: { received } });
      return this.contractView(c);
    });
  }
}
