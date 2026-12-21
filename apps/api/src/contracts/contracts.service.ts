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
  CONTRACT, FRAMEWORK, SERVICE_REQUEST, TEMPLATES, allowedTemplates, daysBetween, debtPrice, defaultTemplate, isMoneyField, jalaliYearOf, resolveFields,
  transition, validateSlots, type CollateralItem, type ContractStatus, type FrameworkStatus, type ResolvedField, type ServiceKind, type ServiceRequestStatus,
  type Slot, type TemplateId,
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
import { DOCX_MIME, fillTemplate, previewTemplate, templateFields, type FieldValues } from "./templates.js";

export const err = {
  state: (what: string, s: string) => new ApiError(409, "WRONG_STATE", `${what} is not possible in state ${s}`, "این کار در وضعیت فعلی ممکن نیست.", { state: s }),
  template: (t: string) => new ApiError(422, "TEMPLATE_NOT_ALLOWED", `Template ${t} does not fit this service`, "این قالب قرارداد برای این خدمت نیست."),
  missing: (labels: string[]) => new ApiError(422, "CONTRACT_INCOMPLETE", `${labels.length} field(s) missing`, `${labels.length} فیلد قرارداد خالی است: ${labels.slice(0, 5).join("، ")}${labels.length > 5 ? "…" : ""}`, { missing: labels }),
  locked: (labels: string[]) => new ApiError(422, "FIELD_LOCKED", "These fields come from the committee or the system", `این فیلدها از مصوبه‌ی کمیته یا سامانه می‌آیند و قابل ویرایش نیستند: ${labels.slice(0, 5).join("، ")}`, { locked: labels }),
  noVersion: () => new ApiError(409, "NO_VERSION", "Save a version of every contract first", "ابتدا از هر قرارداد نسخه‌ای ذخیره کنید."),
  stale: () => new ApiError(409, "VERSION_CHANGED", "The contract changed meanwhile; reload", "قرارداد در این فاصله تغییر کرده است؛ دوباره بارگیری کنید."),
  self: () => new ApiError(403, "SELF_APPROVAL", "The preparer cannot approve", "تهیه‌کننده‌ی قرارداد نمی‌تواند آن را تأیید کند."),
  slots: (p: string[]) => new ApiError(422, "SLOTS_INVALID", p.join("; "), "زمان‌های پیشنهادی معتبر نیست (۲ تا ۴ زمان در روزهای کاری آینده).", { problems: p }),
  slot: () => new ApiError(422, "SLOT_INVALID", "Pick one of the proposed times", "یکی از زمان‌های پیشنهادی را انتخاب کنید."),
};

const big = (x: unknown) => BigInt(String(x ?? "0"));
const LRM = "\u200e";
/** JSON with sorted keys (jsonb does not keep key order). */
const canon = (v: unknown): string => JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x));

export interface ContractInput { template?: TemplateId; values?: Record<string, string>; collateral?: CollateralItem[] }
export interface FrameworkInput { kind: "services" | "guarantee"; ceiling: string; valid_to: string; values?: Record<string, string>; collateral?: CollateralItem[] }

@Injectable()
export class ContractsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    @Inject(STORAGE) private readonly storage: ObjectStorage,
    @Inject(CONFIG) private readonly cfg: AppConfig,
    private readonly limits: LimitsService,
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
  async createForCommittee(q: Queryable, req: AppRequest, r: any, amount: bigint, main: ContractInput | undefined, fw: FrameworkInput | undefined) {
    const vp = await this.vpOf(q, r);
    // a VP letter registered before its contract type was recorded: jo'ale with a guarantor (the expert may change it)
    const vpType = vp ? { contract_type: (vp.contract_type ?? "jo'ale") as "jo'ale" | "qard", with_guarantor: vp.with_guarantor ?? true } : null;
    const multiple = r.service === "guarantee" && fw?.kind === "guarantee";
    const template = main?.template ?? defaultTemplate({ service: r.service as ServiceKind, vp: vpType, multiple });
    const allowed = allowedTemplates(r.service as ServiceKind, !!vp, r.service);
    if (!allowed.includes(template)) throw err.template(template);
    if (TEMPLATES[template].status !== "active") throw err.template(template);
    const defaults = (await this.settings(q)).data.defaults ?? {};
    const committee = this.committeeValues(template, amount, { ...defaults, ...(main?.values ?? {}) });
    const created: string[] = [];
    // a multiple guarantee is one contract (gm) that is also the framework; otherwise the framework is a second contract (fs)
    if (!(multiple && template === "gm")) created.push(await this.insertContract(q, req, r, template, "main", committee, main?.collateral ?? []));
    if (fw) {
      const ceiling = big(fw.ceiling);
      if (ceiling <= 0n) throw new ApiError(422, "CEILING_INVALID", "The ceiling must be positive", "سقف قرارداد دفعات باید مثبت باشد.");
      // doc 10 C6: the multiple-use contract's ceiling may not exceed the credit limit
      const lim = await this.limits.limitStatus(q, r.org_id, false);
      if (!lim || ceiling > BigInt(lim.limit)) throw new ApiError(422, "CEILING_ABOVE_LIMIT", "The ceiling exceeds the credit limit", "سقف قرارداد دفعات نمی‌تواند از حد اعتباری شرکت بیشتر باشد.", { limit: lim?.limit ?? null });
      if (fw.valid_to <= tehranToday()) throw new ApiError(422, "VALID_TO_PAST", "The contract must be valid in the future", "تاریخ اعتبار قرارداد دفعات باید در آینده باشد.");
      const fwTemplate: TemplateId = fw.kind === "guarantee" ? "gm" : "fs";
      const values = this.committeeValues(fwTemplate, ceiling, { ...defaults, ...(fw.kind === "guarantee" ? main?.values ?? {} : {}), ...(fw.values ?? {}) });
      const cid = await this.insertContract(q, req, r, fwTemplate, "framework", values, fw.collateral ?? main?.collateral ?? []);
      created.push(cid);
      const fid = uuidv7();
      await q.query(`insert into frameworks (id, org_id, kind, ceiling, valid_to, contract_id, request_id) values ($1,$2,$3,$4,$5,$6,$7)`, [fid, r.org_id, fw.kind, ceiling.toString(), fw.valid_to, cid, r.id]);
    }
    return created;
  }

  /** The committee's numbers of a template; the approved amount fills the template's main amount when not given. */
  private committeeValues(template: TemplateId, amount: bigint, given: Record<string, string>) {
    const labels = templateFields(template);
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(given)) {
      if (!labels.includes(k)) continue;
      const s = String(v).trim();
      if (isMoneyField(k) && !/^\d{1,18}$/.test(s)) throw new ApiError(422, "MONEY_INVALID", `${k}: rials, digits only`, `«${k}» باید عدد (ریال) باشد.`);
      out[k] = s;
    }
    const main = ["مبلغ تسهیلات (عدد)", "مبلغ ضمانت‌نامه (عدد)", "ارزش اسمی دیون (عدد)", "مبلغ قرض‌الحسنه (عدد)", "سقف ضمانت‌نامه‌ها (عدد)", "سقف قرارداد (عدد)"].find((l) => labels.includes(l));
    if (main && !out[main]) out[main] = amount.toString();
    return out;
  }

  private async insertContract(q: Queryable, req: AppRequest, r: any, template: TemplateId, role: "main" | "framework", committee: Record<string, string>, collateral: CollateralItem[]) {
    const id = uuidv7();
    await q.query(
      `insert into contracts (id, org_id, request_id, contract_no, template, role, committee, collateral) values ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [id, r.org_id, r.id, await this.nextNo(q), template, role, JSON.stringify(committee), JSON.stringify(collateral)],
    );
    await this.audit.append(q, { ...actor(req), orgId: r.org_id, action: "contract.created", entityType: "contract", entityId: id, after: { template, role } });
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

  /** Every field of a contract with its source and value (what the expert sees and what fills the Word file). */
  async resolve(q: Queryable, c: any, r: any): Promise<{ fields: ResolvedField[]; values: FieldValues }> {
    const set = await this.settings(q);
    const fundOrg = (await q.query(`select legal_name, national_id from orgs where org_kind = 'fund' limit 1`)).rows[0];
    const fund = { ...(fundOrg ? { "نام صندوق": fundOrg.legal_name, "شناسه ملی صندوق": fundOrg.national_id } : {}), ...set.data.fund };
    const vp = await this.vpOf(q, r);
    const w = r.worksheet ?? {};
    const today = tehranToday();
    let debt: any;
    if (r.service === "debt") {
      const cs = (await q.query(`select * from debt_cheques where request_id = $1 and status = 'ok' order by due_on, created_at`, [r.id])).rows;
      const rate = Number(r.debt?.rate_bps ?? 0);
      let face = 0n, price = 0n;
      for (const x of cs) {
        const due = String(x.due_on instanceof Date ? x.due_on.toISOString().slice(0, 10) : x.due_on);
        face += big(x.amount);
        price += debtPrice(big(x.amount), rate, Math.max(0, daysBetween(today, due))).price;
      }
      debt = { cheques: cs.map((x: any) => ({ issuer: x.issuer, sayad: x.sayad, bank: x.bank, due_on: String(x.due_on instanceof Date ? x.due_on.toISOString().slice(0, 10) : x.due_on), amount: big(x.amount) })), face, price, last_due: cs.length ? String(cs[cs.length - 1].due_on instanceof Date ? cs[cs.length - 1].due_on.toISOString().slice(0, 10) : cs[cs.length - 1].due_on) : null };
    }
    const g = r.service === "guarantee" ? (await q.query(`select * from guarantees where request_id = $1 order by created_at desc limit 1`, [r.id])).rows[0] : null;
    const committee: Record<string, string | bigint> = {};
    for (const [k, v] of Object.entries(c.committee ?? {})) committee[k] = isMoneyField(k) && /^\d+$/.test(String(v)) ? big(v) : String(v);
    const fields = resolveFields({
      labels: templateFields(c.template as TemplateId),
      system: { no: `${LRM}${c.contract_no}${LRM}`, date: today, signed_on: c.signed_at ? new Date(c.signed_at).toISOString().slice(0, 10) : null },
      fund, company: await this.companyValues(q, r.org_id),
      request: {
        title: w.project ?? r.subject ?? null, amount: r.approved_amount ? big(r.approved_amount) : r.amount_rials ? big(r.amount_rials) : null,
        guarantee_kind: w.gType ?? null, letter_date: r.signed_at ? new Date(r.signed_at).toISOString().slice(0, 10) : null,
        vp_letter_no: vp?.letter_no ?? null, vp_letter_date: vp?.letter_date ? String(vp.letter_date).slice(0, 10) : null,
      },
      committee, debt,
      guarantee: g ? { deposit: big(g.deposit), fee: big(g.fee), due_on: g.due_on ? String(g.due_on).slice(0, 10) : today } : undefined,
      manual: c.manual ?? {},
    });
    const values: FieldValues = {};
    for (const f of fields) if (!f.missing) values[f.label] = f.value as string | string[];
    return { fields, values };
  }

  // ------------------------------------------------------------------ the fund's side
  private contractView(c: any, extra: Record<string, unknown> = {}) {
    return {
      id: c.id, contract_no: c.contract_no, template: c.template, title: TEMPLATES[c.template as TemplateId]?.title ?? c.template, role: c.role, status: c.status,
      version: c.version, document_id: c.document_id, collateral: c.collateral, return_note: c.return_note, prepared_by: c.prepared_by, approved_by: c.approved_by,
      approved_at: c.approved_at, signed_at: c.signed_at, ...extra,
    };
  }

  async staffList(requestId: string) {
    const q = this.db;
    const r = (await q.query(`select * from service_requests where id = $1`, [requestId])).rows[0];
    if (!r) throw Errors.notFound("Service request");
    const cs = await this.contractsOf(q, requestId);
    const out = [];
    for (const c of cs) {
      const { fields } = await this.resolve(q, c, r);
      const versions = (await q.query(`select version, document_id, created_by, created_at from contract_versions where contract_id = $1 order by version desc`, [c.id])).rows;
      const fw = (await q.query(`select * from frameworks where contract_id = $1`, [c.id])).rows[0] ?? null;
      out.push(this.contractView(c, { fields, versions, framework: fw && this.frameworkView(fw), allowed: allowedTemplates(r.service, !!r.vp_letter_id, r.service) }));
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
      const rows = (await q.query(`select c.*, o.legal_name, r.request_no, r.service from contracts c join orgs o on o.id = c.org_id left join service_requests r on r.id = c.request_id where c.status <> 'cancelled' order by c.created_at desc limit 500`)).rows;
      return rows.map((c: any) => ({ ...this.contractView(c), org_id: c.org_id, org_name: c.legal_name, request_id: c.request_id, request_no: c.request_no, service: c.service }));
    }
    if (kind === "collateral") {
      const rows = (await q.query(`select k.*, o.legal_name, r.request_no from collateral_receipts k join orgs o on o.id = k.org_id left join service_requests r on r.id = k.request_id order by k.received_at desc limit 500`)).rows;
      return rows.map((k: any) => ({ id: k.id, org_id: k.org_id, org_name: k.legal_name, request_no: k.request_no, kind: k.kind, amount: k.amount === null ? null : String(k.amount), qty: k.qty, note: k.note, status: k.status, received_at: k.received_at, returned_at: k.returned_at }));
    }
    const rows = (await q.query(`select c.*, o.legal_name, r.request_no from debt_cheques c join orgs o on o.id = c.org_id join service_requests r on r.id = c.request_id where c.status in ('ok','collected','bounced') order by c.due_on limit 500`)).rows;
    return rows.map((c: any) => ({ id: c.id, org_id: c.org_id, org_name: c.legal_name, request_no: c.request_no, issuer: c.issuer, bank: c.bank, sayad: c.sayad, due_on: String(c.due_on instanceof Date ? c.due_on.toISOString().slice(0, 10) : c.due_on).slice(0, 10), amount: String(c.amount), status: c.status }));
  }

  frameworkView(f: any) {
    return { id: f.id, kind: f.kind, ceiling: String(f.ceiling), valid_to: String(f.valid_to instanceof Date ? f.valid_to.toISOString().slice(0, 10) : f.valid_to), status: f.status, activated_at: f.activated_at };
  }

  /** The expert's values (party, manual, and corrections of fund and company values); committee values stay locked. */
  async update(req: AppRequest, contractId: string, input: { values?: Record<string, string>; collateral?: CollateralItem[] }) {
    return this.db.tx(async (q) => {
      const c = (await q.query(`select * from contracts where id = $1 for update`, [contractId])).rows[0];
      if (!c) throw Errors.notFound("Contract");
      const r = await this.lockRequest(q, c.request_id);
      if (r.status !== "contract_draft" || c.status !== "draft") throw err.state("Editing the contract", `${r.status}/${c.status}`);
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
    const r0 = (await this.db.query(`select * from service_requests where id = $1`, [c0.request_id])).rows[0];
    if (r0.status !== "contract_draft" || c0.status !== "draft") throw err.state("Saving a version", `${r0.status}/${c0.status}`);
    const { values } = await this.resolve(this.db, c0, r0);
    const version = c0.version + 1;
    const docId = uuidv7();
    const file = fillTemplate(c0.template, values);
    const key = `orgs/${c0.org_id}/${docId}`;
    await this.storage.putObject(key, file, DOCX_MIME); // outside the transaction (an orphan file is harmless)
    return this.db.tx(async (q) => {
      const c = (await q.query(`select * from contracts where id = $1 for update`, [contractId])).rows[0];
      if (c.version !== c0.version || canon(c.manual) !== canon(c0.manual)) throw err.stale();
      await this.insertDocument(q, req, c, docId, key, file.length, `${c.contract_no} - نسخه ${version}.docx`, "internal");
      await q.query(`insert into contract_versions (contract_id, version, field_values, document_id, created_by) values ($1,$2,$3,$4,$5)`, [c.id, version, JSON.stringify(values), docId, req.user!.id]);
      await q.query(`update contracts set version = $2, document_id = $3, template_version = $4, updated_at = now() where id = $1`, [c.id, version, docId, TEMPLATES[c.template as TemplateId] ? 1 : null]);
      await this.audit.append(q, { ...actor(req), orgId: c.org_id, action: "contract.version_saved", entityType: "contract", entityId: c.id, after: { version, document_id: docId } });
      return { id: c.id, version, document_id: docId };
    });
  }

  private async insertDocument(q: Queryable, req: AppRequest, c: any, docId: string, key: string, size: number, filename: string, access: "internal" | "owner_org") {
    await q.query(
      `insert into documents (id, owner_type, owner_id, org_id, category, access_level, filename, mime, size_bytes, storage_key, status, uploaded_by, uploaded_at)
       values ($1,'org',$2,$2,'contract',$3,$4,$5,$6,$7,'uploaded',$8,now())`,
      [docId, c.org_id, access, filename, DOCX_MIME, size, key, req.user!.id],
    );
  }

  /** The print view of a contract: its text with each field marked (staff: any status; company: published on). */
  async preview(c: any) {
    const r = (await this.db.query(`select * from service_requests where id = $1`, [c.request_id])).rows[0];
    const { values } = await this.resolve(this.db, c, r);
    return { id: c.id, contract_no: c.contract_no, title: TEMPLATES[c.template as TemplateId]?.title ?? c.template, status: c.status, paragraphs: previewTemplate(c.template, values) };
  }
  async staffPreview(contractId: string) {
    const c = (await this.db.query(`select * from contracts where id = $1`, [contractId])).rows[0];
    if (!c) throw Errors.notFound("Contract");
    return this.preview(c);
  }

  /** The expert sends the request's contracts for approval: each has a saved version with nothing missing. */
  async submit(req: AppRequest, requestId: string) {
    return this.db.tx(async (q) => {
      const r = await this.lockRequest(q, requestId);
      if (r.status !== "contract_draft") throw err.state("Sending the contracts", r.status);
      const cs = await this.contractsOf(q, requestId, true);
      if (!cs.length) throw err.noVersion();
      for (const c of cs) {
        if (!c.version) throw err.noVersion();
        const { fields, values } = await this.resolve(q, c, r);
        const missing = fields.filter((f) => f.missing).map((f) => f.label);
        if (missing.length) throw err.missing(missing);
        const last = (await q.query(`select field_values from contract_versions where contract_id = $1 and version = $2`, [c.id, c.version])).rows[0];
        if (canon(last.field_values) !== canon(values)) throw new ApiError(409, "VERSION_OUTDATED", "Save a new version: the values changed since the last one", "پس از آخرین نسخه، مقادیر تغییر کرده است؛ نسخه‌ی تازه ذخیره کنید.");
        await this.setContract(q, c, "review");
        await q.query(`update contracts set prepared_by = $2, return_note = null where id = $1`, [c.id, req.user!.id]);
      }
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
    const files: { id: string; docId: string; key: string; size: number; values: FieldValues }[] = [];
    if (input.decision === "approve") {
      for (const c of cs0) {
        const { values } = await this.resolve(this.db, c, r0);
        const docId = uuidv7(), key = `orgs/${c.org_id}/${docId}`;
        const file = fillTemplate(c.template, values, { final: true });
        await this.storage.putObject(key, file, DOCX_MIME);
        files.push({ id: c.id, docId, key, size: file.length, values });
      }
    }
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
      for (const c of cs) {
        if (c.prepared_by === req.user!.id) throw err.self();
        const f = files.find((x) => x.id === c.id);
        if (!f) throw err.stale();
        const version = c.version + 1;
        await this.insertDocument(q, req, c, f.docId, f.key, f.size, `${c.contract_no}.docx`, "owner_org");
        await q.query(`insert into contract_versions (contract_id, version, field_values, document_id, created_by) values ($1,$2,$3,$4,$5)`, [c.id, version, JSON.stringify(f.values), f.docId, req.user!.id]);
        await this.setContract(q, c, "published");
        await q.query(`update contracts set version = $2, document_id = $3, approved_by = $4, approved_at = now() where id = $1`, [c.id, version, f.docId, req.user!.id]);
      }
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
      `select c.*, r.request_no, r.service from contracts c join service_requests r on r.id = c.request_id
       where c.org_id = $1 and c.status in ('published','signed','final') ${requestId ? "and c.request_id = $2" : ""} order by c.created_at desc`,
      requestId ? [req.org!.id, requestId] : [req.org!.id],
    )).rows;
    return rows.map((c: any) => ({ ...this.contractView(c), request_id: c.request_id, request_no: c.request_no, service: c.service, prepared_by: undefined, approved_by: undefined, return_note: undefined }));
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

  /** The expert proposes 2–4 times on working days (not Thursday, Friday or a holiday). */
  async proposeSlots(req: AppRequest, requestId: string, slots: Slot[], place: string | null) {
    return this.db.tx(async (q) => {
      const r = await this.lockRequest(q, requestId);
      if (r.status !== "slots") throw err.state("Proposing times", r.status);
      const today = tehranToday();
      const holidays = (await q.query(`select to_char(date, 'YYYY-MM-DD') as d from holidays where date > $1::date`, [today])).rows.map((x: any) => x.d);
      const p = validateSlots(slots, today, holidays);
      if (p.length) throw err.slots(p);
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
        await this.move(q, r, "slots", req.user!.id, input.note ?? "none of the times fit");
        await this.notifications.done(q, r.org_id, `slot.pick:${r.id}`);
        await staffTask(q, { title: `زمان‌های دیگر برای ${r.request_no ?? ""}`.trim(), description: input.note ?? undefined, linkedType: "service_request", linkedId: requestId, role: "analyst", key: "contract.slots", dueInHours: 24 });
        return { request_id: r.id, status: r.status };
      }
      const s = items[input.index ?? -1];
      if (!s) throw err.slot();
      const at = new Date(`${s.date}T${s.from}:00+03:30`).toISOString();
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
      for (const it of input.received) {
        await q.query(
          `insert into collateral_receipts (id, org_id, request_id, contract_id, kind, amount, qty, note, received_by) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [uuidv7(), r.org_id, r.id, cs[0]?.id ?? null, it.kind, it.amount ?? null, it.qty ? Number(it.qty) : null, it.note ?? null, req.user!.id],
        );
      }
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
    const set = await this.settings(q);
    const w = r.worksheet ?? {};
    const amount = big(r.approved_amount ?? w.gAmount ?? r.amount_rials);
    const months = Number(String(w.gMonths ?? "12").replace(/\D/g, "")) || 12;
    const rates = (await q.query(`select bps from service_rates order by version desc limit 1`)).rows[0]?.bps ?? {};
    const feeBps = Number(rates.guarantee ?? 200);
    const alternative = w.feeMode === "deposit";
    const depositPct = set.data.deposit_pct ?? 10, altPct = set.data.alt_deposit_pct ?? 20;
    const deposit = (amount * BigInt(alternative ? altPct : depositPct)) / 100n;
    const fee = alternative ? 0n : (amount * BigInt(feeBps) * BigInt(months)) / (10000n * 12n);
    const due = new Date(Date.now() + months * 30 * 86400_000).toISOString().slice(0, 10);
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
        await this.afterContract(q, r, req.user!.id);
      }
      await this.notifications.notify(q, { to: { orgId: f.org_id, orgRoles: ["org_admin", "approver"] }, event: "framework.active", params: { kind: f.kind, ceiling: String(f.ceiling) } });
      await this.audit.append(q, { ...actor(req), orgId: f.org_id, action: "framework.activated", entityType: "framework", entityId: f.id });
      return this.frameworkView(f);
    });
  }
}
