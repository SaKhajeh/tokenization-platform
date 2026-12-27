/**
 * The contract library (doc 10 C22): contract types, their versions, and the default type of each service.
 *
 *   draft     changed by those who prepare it: title, rules, the text here or as a Word file
 *   review    sent for approval; nothing changes
 *   approved  by the fund manager with OTP, never someone who changed it → used for new contracts from then on
 *
 * Contracts keep the version they were made from, so an approved version never changes and nothing is deleted.
 */
import { Inject, Injectable } from "@nestjs/common";
import {
  CONTRACT_SLOTS, LOAN_FEE, TEMPLATES, TYPE_VERSION, baseTitle, builtinRules, classifyField, committeeFields, isLending, isMoneyField, planAllowed, resolveFields, slotAccepts, slotBuiltin,
  textChanges, transition, jalaliText, type ContractRules, type SlotKey, type TemplateId, type TypeVersionStatus,
} from "@tp/domain";
import { DB, type Db, type Queryable } from "../db/db.js";
import { AuditService } from "../audit/audit.service.js";
import { ApiError, Errors } from "../common/errors.js";
import { actor, type AppRequest } from "../common/context.js";
import { uuidv7 } from "../common/ids.js";
import { closeWorkflowTasks, staffTask } from "../common/workflow.js";
import { CONFIG } from "../common/tokens.js";
import type { AppConfig } from "../config.js";
import { type ObjectStorage, STORAGE } from "../integrations/providers.js";
import { tehranToday } from "../applications/applications.service.js";
import { DOCX_MIME, previewTemplate, templateFields, templateFile } from "./templates.js";
import { DocxError, cleanDocx, docxFields, docxLines, docxParagraphs, editDocx, knownFields, type DocxEdit } from "./docx.js";

const MAX_FILE = 5 * 1024 * 1024;
const E = {
  notFound: () => Errors.notFound("Contract type"),
  open: () => new ApiError(409, "TYPE_DRAFT_OPEN", "A change of this type is already open", "نسخه‌ی تازه‌ای از این نوع در دست تهیه یا تأیید است."),
  state: (s: string) => new ApiError(409, "WRONG_STATE", `Not possible in ${s}`, "در این وضعیت ممکن نیست؛ صفحه را تازه کنید."),
  stale: () => new ApiError(409, "TYPE_CHANGED", "Someone else changed the draft", "همکار دیگری این پیش‌نویس را تغییر داده است؛ صفحه را تازه کنید."),
  self: () => new ApiError(403, "SELF_APPROVAL", "Someone who changed it cannot approve it", "کسی که این متن را تغییر داده نمی‌تواند آن را تأیید کند."),
  note: () => new ApiError(422, "NOTE_REQUIRED", "Say what to change", "بنویسید چه چیزی باید اصلاح شود."),
  file: (fa: string) => new ApiError(422, "TYPE_FILE_INVALID", "The Word file cannot be used", fa),
  problems: (p: string[]) => new ApiError(422, "TYPE_INCOMPLETE", "The type cannot be used yet", p.join(" "), { problems: p }),
  upload: () => new ApiError(422, "UPLOAD_INCOMPLETE", "The file was not uploaded completely", "فایل کامل بارگذاری نشد."),
  slot: () => new ApiError(422, "SLOT_INVALID", "This type cannot be the default there", "این نوع قرارداد برای این خدمت نیست یا هنوز تأیید نشده است."),
  inUse: () => new ApiError(409, "TYPE_IS_DEFAULT", "It is a default type", "این نوع پیش‌فرض یک خدمت است؛ ابتدا پیش‌فرض آن خدمت را عوض کنید."),
};
const wrap = <T>(f: () => T): T => { try { return f(); } catch (e) { if (e instanceof DocxError) throw E.file(e.fa); throw e; } };

export interface ContractType { id: string; base: TemplateId; version: number; title: string; rules: ContractRules; fields: string[]; file: Uint8Array }

@Injectable()
export class ContractTypesService {
  /** approved versions never change */
  private readonly cache = new Map<string, ContractType>();
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
    @Inject(STORAGE) private readonly storage: ObjectStorage,
    @Inject(CONFIG) private readonly cfg: AppConfig,
  ) {}

  private shape(r: any): ContractType {
    const file = r.file ? new Uint8Array(r.file) : templateFile(r.base);
    return { id: r.type_id, base: r.base, version: r.version, title: r.title, rules: r.rules ?? builtinRules(r.base), file, fields: r.file ? docxFields(file).fields : templateFields(r.base) };
  }
  /** One version, whatever its state: a contract is read with the version it was made from. */
  async at(q: Queryable, id: string, version: number): Promise<ContractType> {
    const key = `${id}@${version}`, hit = this.cache.get(key);
    if (hit) return hit;
    const r = (await q.query(`select v.*, t.base from contract_type_versions v join contract_types t on t.id = v.type_id where v.type_id = $1 and v.version = $2`, [id, version])).rows[0];
    if (!r) throw E.notFound();
    const t = this.shape(r);
    if (r.status === "approved") this.cache.set(key, t);
    return t;
  }
  /** The version new contracts use, or null (never approved, or retired). */
  async inForce(q: Queryable, id: string): Promise<ContractType | null> {
    const r = (await q.query(`select max(v.version) as v from contract_type_versions v join contract_types t on t.id = v.type_id where v.type_id = $1 and v.status = 'approved' and not t.retired`, [id])).rows[0];
    return r?.v ? this.at(q, id, r.v) : null;
  }
  async byDefault(q: Queryable, slot: SlotKey): Promise<ContractType> {
    const d = (await q.query(`select type_id from contract_type_defaults where slot = $1`, [slot])).rows[0]?.type_id;
    const t = (d && (await this.inForce(q, d))) || (await this.inForce(q, slotBuiltin(slot)));
    if (!t) throw E.notFound();
    return t;
  }
  /** The types the committee may choose for these families: the built-in ones first. */
  async usable(q: Queryable, bases: readonly string[]): Promise<ContractType[]> {
    const ids = (await q.query(`select t.id from contract_types t where t.base = any($1) and not t.retired and exists (select 1 from contract_type_versions v where v.type_id = t.id and v.status = 'approved') order by t.builtin desc, array_position($1::text[], t.base), t.created_at`, [bases])).rows;
    return Promise.all(ids.map(async (x: any) => (await this.inForce(q, x.id))!));
  }

  // ------------------------------------------------------------------ the library
  async list() {
    const q = this.db;
    const rows = (await q.query(
      `select t.*, (select max(version) from contract_type_versions v where v.type_id = t.id and v.status = 'approved') as in_force,
         (select row_to_json(x) from (select version, title, status from contract_type_versions v where v.type_id = t.id and v.status in ('draft','review')) x) as open,
         (select title from contract_type_versions v where v.type_id = t.id order by (v.status = 'approved') desc, v.version desc limit 1) as title,
         (select count(*)::int from contracts c where c.template = t.id and c.status <> 'cancelled') as used
       from contract_types t order by t.builtin desc, t.created_at`)).rows;
    const defaults = Object.fromEntries(await Promise.all(CONTRACT_SLOTS.map(async (s) => [s.key, (await this.byDefault(q, s.key)).id])));
    const shown = rows.filter((t: any) => t.in_force || t.open);
    return {
      slots: CONTRACT_SLOTS.map((s) => ({ key: s.key, title: s.title, default: defaults[s.key], options: shown.filter((t: any) => t.in_force && !t.retired && slotAccepts(s.key, t.base)).map((t: any) => ({ id: t.id, title: t.title })) })),
      types: shown.map((t: any) => ({ id: t.id, base: t.base, base_title: baseTitle(t.base), aqd: TEMPLATES[t.base as TemplateId].aqd, builtin: t.builtin, retired: t.retired, title: t.title, in_force: t.in_force, open: t.open, used: t.used, default_for: CONTRACT_SLOTS.filter((s) => defaults[s.key] === t.id).map((s) => s.title) })),
    };
  }

  async get(id: string) {
    const q = this.db;
    const t = (await q.query(`select * from contract_types where id = $1`, [id])).rows[0];
    if (!t) throw E.notFound();
    const vs = (await q.query(
      `select v.version, v.title, v.status, v.revision, v.note, v.return_note, v.editors, v.submitted_at, v.approved_at, v.created_at, v.compared_to, s.full_name as submitter, a.full_name as approver
       from contract_type_versions v left join users s on s.id = v.submitted_by left join users a on a.id = v.approved_by where v.type_id = $1 and v.status <> 'cancelled' order by v.version desc`, [id])).rows;
    if (!vs.length) throw E.notFound();
    const list = await this.list();
    const open = vs.find((v: any) => ["draft", "review"].includes(v.status)), force = vs.find((v: any) => v.status === "approved");
    return {
      id: t.id, base: t.base, base_title: baseTitle(t.base), builtin: t.builtin, retired: t.retired, lending: isLending(t.base), default_for: list.types.find((x) => x.id === id)?.default_for ?? [],
      versions: vs.map(({ editors: _e, compared_to: _c, ...v }: any) => v), in_force: force ? await this.describe(q, await this.at(q, id, force.version)) : null,
      open: open ? { ...(await this.describe(q, await this.at(q, id, open.version))), status: open.status, revision: open.revision, note: open.note, return_note: open.return_note, editors: open.editors, submitter: open.submitter, ...(await this.compare(q, id, open)) } : null,
    };
  }
  private async describe(_q: Queryable, t: ContractType) {
    const known = knownFields();
    return { version: t.version, title: t.title, rules: t.rules, fields: t.fields.map((label) => ({ label, source: classifyField(label), known: [...known.values()].includes(label) })) };
  }
  /** What the approver reads: the changed paragraphs, the blanks that came and went, the rules, and what is wrong. */
  private async compare(q: Queryable, id: string, v: any) {
    const now = await this.at(q, id, v.version);
    const from = v.compared_to ? await this.at(q, v.compared_to.type_id, v.compared_to.version) : null;
    const gone = from ? from.fields.filter((f) => !now.fields.includes(f)) : [], came = from ? now.fields.filter((f) => !from.fields.includes(f)) : [];
    return {
      compared_to: from && { id: from.id, title: from.title, version: from.version, rules: from.rules }, changes: from ? textChanges(docxLines(from.file), docxLines(now.file)) : [], fields_gone: gone, fields_new: came,
      ...this.check(now, came),
    };
  }
  /** `problems` stop the approval; `warnings` are for the people who read it. */
  private check(t: ContractType, came: string[] = []): { problems: string[]; warnings: string[] } {
    const problems: string[] = [], warnings: string[] = [], has = (l: string) => t.fields.includes(l), q = (l: string[]) => l.map((x) => `«${x}»`).join("، ");
    const need = ["نام صندوق", "نام شرکت", "شماره قرارداد"].filter((l) => templateFields(t.base).includes(l) && !has(l));
    if (need.length) problems.push(`این جاهای خالی باید در متن باشد: ${q(need)}.`);
    const main = { gs: "مبلغ ضمانت‌نامه (عدد)", gm: "سقف ضمانت‌نامه‌ها (عدد)", fs: "سقف قرارداد (عدد)", debt: "شماره چک" }[t.base as string];
    if (main && templateFields(t.base).includes(main) && !has(main)) problems.push(`جای خالی ${q([main])} در متن نیست.`);
    if (isLending(t.base)) {
      const debt = ["مبلغ جعل (عدد)", "مبلغ تسهیلات (عدد)", "مبلغ فروش اقساطی (عدد)"].some(has);
      if (t.rules.instalments !== "equal") {
        if (!planAllowed(t.fields)) problems.push("برای قسط‌های نامساوی، متن باید جدول اقساط داشته باشد: یک ردیف با «مبلغ قسط (عدد)»، «روز»، «ماه» و «سال».");
        else if (["مبلغ قسط (عدد)", "مبلغ قسط (حروف)"].some((l) => docxFields(t.file).outside.includes(l))) problems.push("وقتی قسط‌ها نامساوی است، «مبلغ قسط» فقط باید در جدول باشد، نه در متن بندها.");
        if (/متساو[يی]/.test(docxLines(t.file).join(" "))) warnings.push("در متن هنوز از قسط‌های «متساوی» نوشته شده است؛ با قاعده‌ی قسط‌های نامساوی بسنجید.");
      } else if (t.base !== "ip" && debt && !has("روز") && !has("تاریخ اولین قسط")) warnings.push("متن نه جدول قسط دارد و نه «تاریخ اولین قسط»؛ مدیر اعتبارات باید جدول بازپرداخت را دستی ثبت کند.");
      if (!debt && t.base !== "ip") warnings.push("مبلغ بدهی («مبلغ جعل»، «مبلغ تسهیلات» یا «مبلغ فروش اقساطی») در متن نیست؛ مدیر اعتبارات باید جدول بازپرداخت را دستی ثبت کند.");
      if (!has("نرخ وجه التزام روزانه") && !has("نرخ خسارت تأخیر سالانه")) warnings.push("نرخ وجه التزام تأخیر در متن نیست؛ برای دیرکرد مبلغی حساب نمی‌شود.");
    }
    const odd = came.filter((l) => ![...knownFields().values()].includes(l));
    if (odd.length) warnings.push(`سامانه این جاهای خالی را نمی‌شناسد و ${odd.some((l) => committeeFields([l]).includes(l)) ? "کمیته یا کارشناس" : "کارشناس"} باید آن‌ها را پر کند: ${q(odd)}. اگر جای خالی نیست، گیومه‌ی « » را بردارید.`);
    if (docxLines(t.file).some((l) => /[.…]{6,}|_{4,}/.test(l.replace(/«[^»]*»/g, "")))) warnings.push("در متن نقطه‌چین یا خط خالی مانده است؛ سامانه آن را پر نمی‌کند. به‌جای آن «نام فیلد» بنویسید.");
    return { problems, warnings };
  }

  /** The text of a version: filled with sample values, or as it is with its blanks; with the paragraphs that can be changed here. */
  async text(id: string, version: number) {
    // the revision is read first: a text newer than its revision is refused as stale, never edited at the wrong place
    const revision = (await this.db.query(`select revision from contract_type_versions where type_id = $1 and version = $2`, [id, version])).rows[0]?.revision;
    const t = await this.at(this.db, id, version);
    return { title: t.title, version, revision, blocks: previewTemplate(t.file, this.sample(t)), paragraphs: docxParagraphs(t.file) };
  }
  private sample(t: ContractType) {
    const committee = Object.fromEntries(committeeFields(t.fields).map((l) => [l, l === LOAN_FEE ? 40_000_000n : isMoneyField(l) ? 1_200_000_000n : /نرخ|درصد/.test(l) ? "4" : "3"]));
    const today = tehranToday(), cheque = { issuer: "شرکت نمونه", sayad: "1234567890123456", bank: "بانک نمونه", due_on: today, amount: 600_000_000n };
    const f = resolveFields({
      labels: t.fields, system: { no: "CT-نمونه", date: today }, fund: {}, company: {}, request: { title: "طرح نمونه", amount: 1_200_000_000n, guarantee_kind: "حسن انجام تعهدات", guarantee_due: today, letter_no: "SR-نمونه", letter_date: today },
      committee, manual: {}, until: today, debt: { cheques: [cheque, cheque], face: 1_200_000_000n, price: 1_100_000_000n, last_due: today }, guarantee: { deposit: 120_000_000n, fee: 24_000_000n, due_on: today },
    });
    return Object.fromEntries(f.map((x) => [x.label, x.missing ? `نمونه‌ی ${x.label}` : x.value]).filter(([l]) => l !== "تاریخ امضا"));
  }
  /** The Word file with its blanks, to be changed in Word. */
  async download(req: AppRequest, id: string, version: number) {
    const t = await this.at(this.db, id, version);
    const key = `platform/contract-types/${id}/${version}-${uuidv7()}`, filename = `${t.title.replace(/[^\p{L}\p{N} ._-]/gu, " ")} - نسخه ${version}.docx`;
    await this.storage.putObject(key, t.file, DOCX_MIME);
    await this.audit.append(this.db, { ...actor(req), action: "contract_type.downloaded", entityType: "contract_type", entityId: null, after: { id, version } });
    return { url: await this.storage.presignGet(key, filename, this.cfg.documentUrlTtlSec, { disposition: "attachment", mime: DOCX_MIME }), filename };
  }

  // ------------------------------------------------------------------ preparing
  private async log(q: Queryable, req: AppRequest, action: string, id: string, after: object) {
    await this.audit.append(q, { ...actor(req), action: `contract_type.${action}`, entityType: "contract_type", entityId: null, after: { id, ...after } });
  }
  /** A new type begins as a copy of another, in the family (service) where it will be used. */
  async create(req: AppRequest, input: { copy_of: string; base: TemplateId; title: string }) {
    const id = await this.db.tx(async (q) => {
      const from = await this.inForce(q, input.copy_of);
      if (!from) throw E.notFound();
      const id = uuidv7();
      await q.query(`insert into contract_types (id, base, created_by) values ($1,$2,$3)`, [id, input.base, req.user!.id]);
      await this.insertDraft(q, req, id, 1, input.title, from);
      await this.log(q, req, "created", id, { copy_of: from.id, base: input.base, title: input.title });
      return id;
    });
    return this.get(id);
  }
  private async insertDraft(q: Queryable, req: AppRequest, id: string, version: number, title: string, from: ContractType) {
    await q.query(`insert into contract_type_versions (type_id, version, title, file, rules, compared_to, editors) values ($1,$2,$3,$4,$5,$6,$7)`,
      [id, version, title, Buffer.from(from.file), JSON.stringify(from.rules), JSON.stringify({ type_id: from.id, version: from.version }), [req.user!.id]]);
  }
  /** A new version of a type, starting from the one in force. */
  async startVersion(req: AppRequest, id: string) {
    await this.db.tx(async (q) => {
      const t = (await q.query(`select * from contract_types where id = $1 for update`, [id])).rows[0];
      if (!t || t.retired) throw E.notFound();
      if ((await q.query(`select 1 from contract_type_versions where type_id = $1 and status in ('draft','review')`, [id])).rows[0]) throw E.open();
      const from = await this.inForce(q, id);
      if (!from) throw E.notFound();
      const version = Number((await q.query(`select max(version) as v from contract_type_versions where type_id = $1`, [id])).rows[0].v) + 1;
      await this.insertDraft(q, req, id, version, from.title, from);
      await this.log(q, req, "version_started", id, { version });
    });
    return this.get(id);
  }
  private async lockOpen(q: Queryable, id: string, status: TypeVersionStatus, revision?: number) {
    const v = (await q.query(`select v.*, t.base from contract_type_versions v join contract_types t on t.id = v.type_id where v.type_id = $1 and v.status in ('draft','review') for update of v`, [id])).rows[0];
    if (!v) throw E.notFound();
    if (v.status !== status) throw E.state(v.status);
    if (revision !== undefined && v.revision !== revision) throw E.stale();
    return v;
  }
  /** Every change names who made it (they may not approve) and raises the revision. */
  private async change(q: Queryable, req: AppRequest, v: any, set: { file?: Uint8Array; title?: string; rules?: ContractRules; note?: string | null }) {
    await q.query(`update contract_type_versions set file = coalesce($3, file), title = coalesce($4, title), rules = coalesce($5, rules), note = case when $6 then $7 else note end, revision = revision + 1,
        editors = case when $8::uuid = any(editors) then editors else editors || $8::uuid end where type_id = $1 and version = $2`,
      [v.type_id, v.version, set.file ? Buffer.from(set.file) : null, set.title ?? null, set.rules ? JSON.stringify(set.rules) : null, set.note !== undefined, set.note ?? null, req.user!.id]);
  }
  async update(req: AppRequest, id: string, input: { revision: number; title: string; rules: ContractRules; note?: string | null }) {
    await this.db.tx(async (q) => {
      const v = await this.lockOpen(q, id, "draft", input.revision);
      await this.change(q, req, v, { title: input.title, rules: input.rules, note: input.note?.trim() || null });
      await this.log(q, req, "rules_changed", id, { version: v.version, title: input.title, rules: input.rules });
    });
    return this.get(id);
  }
  async edit(req: AppRequest, id: string, input: { revision: number; edit: DocxEdit }) {
    await this.db.tx(async (q) => {
      const v = await this.lockOpen(q, id, "draft", input.revision);
      await this.change(q, req, v, { file: wrap(() => editDocx(this.shape(v).file, input.edit)) });
      await this.log(q, req, "text_changed", id, { version: v.version, edit: input.edit });
    });
    return this.get(id);
  }
  async uploadUrl(id: string, size: number) {
    await this.lockOpen(this.db, id, "draft");
    const key = `platform/contract-types/${id}/upload-${uuidv7()}`;
    return { document_id: key.split("/").pop()!, upload_url: await this.storage.presignPut(key, DOCX_MIME, size, this.cfg.documentUrlTtlSec), method: "PUT", headers: { "content-type": DOCX_MIME } };
  }
  /** The uploaded Word file replaces the draft's text; read and cleaned before the transaction. */
  async uploaded(req: AppRequest, id: string, uploadId: string) {
    const key = `platform/contract-types/${id}/${uploadId}`, head = await this.storage.head(key);
    if (!head || head.size > MAX_FILE) throw E.upload();
    const raw = await this.storage.getObject(key);
    if (!raw) throw E.upload();
    const file = wrap(() => { const f = cleanDocx(raw); docxParagraphs(f); return f; });
    await this.db.tx(async (q) => {
      const v = await this.lockOpen(q, id, "draft");
      await this.change(q, req, v, { file });
      await this.log(q, req, "file_uploaded", id, { version: v.version, size: file.length });
    });
    return this.get(id);
  }
  async submit(req: AppRequest, id: string) {
    await this.db.tx(async (q) => {
      const v = await this.lockOpen(q, id, "draft");
      const { problems } = this.check(this.shape(v));
      if (problems.length) throw E.problems(problems);
      transition("contract_type_version", TYPE_VERSION, v.status, "review");
      await q.query(`update contract_type_versions set status = 'review', submitted_by = $3, submitted_at = now(), return_note = null where type_id = $1 and version = $2`, [id, v.version, req.user!.id]);
      await closeWorkflowTasks(q, "contract_type", id, req.user!.id);
      await staffTask(q, { title: `تأیید نوع قرارداد: ${v.title}`, linkedType: "contract_type", linkedId: id, role: "fund_manager", key: "ctype.approve", dueInHours: 72 });
      await this.log(q, req, "submitted", id, { version: v.version });
    });
    return this.get(id);
  }
  async discard(req: AppRequest, id: string) {
    return this.db.tx(async (q) => {
      const v = await this.lockOpen(q, id, "draft");
      // the platform's own text that was never approved would be lost: it can be changed, not discarded
      if (v.version === 1 && (await q.query(`select builtin from contract_types where id = $1`, [id])).rows[0].builtin) throw E.state(v.status);
      transition("contract_type_version", TYPE_VERSION, v.status, "cancelled");
      await q.query(`update contract_type_versions set status = 'cancelled' where type_id = $1 and version = $2`, [id, v.version]);
      await closeWorkflowTasks(q, "contract_type", id, req.user!.id);
      await this.log(q, req, "discarded", id, { version: v.version });
      return { id, exists: !!(await q.query(`select 1 from contract_type_versions where type_id = $1 and status <> 'cancelled'`, [id])).rows[0] };
    });
  }

  // ------------------------------------------------------------------ the fund manager
  async decide(req: AppRequest, id: string, input: { revision: number; decision: "approve" | "return"; note?: string | null }) {
    await this.db.tx(async (q) => {
      const v = await this.lockOpen(q, id, "review", input.revision);
      if (v.editors.includes(req.user!.id) || v.submitted_by === req.user!.id) throw E.self();
      await closeWorkflowTasks(q, "contract_type", id, req.user!.id);
      if (input.decision === "return") {
        const note = input.note?.trim();
        if (!note) throw E.note();
        transition("contract_type_version", TYPE_VERSION, v.status, "draft");
        await q.query(`update contract_type_versions set status = 'draft', return_note = $3 where type_id = $1 and version = $2`, [id, v.version, note]);
        await staffTask(q, { title: `اصلاح نوع قرارداد: ${v.title}`, description: note, linkedType: "contract_type", linkedId: id, role: "credit_manager", key: "ctype.fix", dueInHours: 72 });
      } else {
        const { problems } = this.check(this.shape(v));
        if (problems.length) throw E.problems(problems);
        transition("contract_type_version", TYPE_VERSION, v.status, "approved");
        await q.query(`update contract_type_versions set status = 'approved', approved_by = $3, approved_at = now() where type_id = $1 and version = $2`, [id, v.version, req.user!.id]);
      }
      await this.log(q, req, input.decision === "approve" ? "approved" : "returned", id, { version: v.version, note: input.note ?? null });
    });
    return this.get(id);
  }
  async setDefault(req: AppRequest, slot: SlotKey, id: string) {
    await this.db.tx(async (q) => {
      const t = await this.inForce(q, id);
      if (!t || !slotAccepts(slot, t.base)) throw E.slot();
      await q.query(`insert into contract_type_defaults (slot, type_id, set_by) values ($1,$2,$3) on conflict (slot) do update set type_id = $2, set_by = $3, set_at = now()`, [slot, id, req.user!.id]);
      await this.log(q, req, "default_set", id, { slot });
    });
    return this.list();
  }
  /** A retired type is not offered for new contracts; its contracts stay as they are. */
  async retire(req: AppRequest, id: string, retired: boolean) {
    await this.db.tx(async (q) => {
      const t = (await q.query(`select * from contract_types where id = $1 for update`, [id])).rows[0];
      if (!t) throw E.notFound();
      // the built-in type also stands behind a default that is missing, so it stays
      if (retired) for (const s of CONTRACT_SLOTS) if ((await this.byDefault(q, s.key)).id === id || slotBuiltin(s.key) === id) throw E.inUse();
      await q.query(`update contract_types set retired = $2 where id = $1`, [id, retired]);
      await this.log(q, req, retired ? "retired" : "restored", id, {});
    });
    return this.get(id);
  }
}
