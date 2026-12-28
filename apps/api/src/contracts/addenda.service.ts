/**
 * «الحاقیه» (doc 10 C25): the change of a contract that is already signed.
 *
 *   draft      the expert writes it: clauses added, replaced or removed, new instalments, a longer term
 *   review     another person reads it; nothing changes
 *   published  its Word file is with the company, which signs with OTP or declines with a note
 *   signed     the expert proposes two to four times for the signing in person, as for a contract (C8)
 *   slot_pick  the company picks one, or asks for others (back to signed)
 *   in_person  the company, the fund and (if needed) the guarantors sign on paper; the expert records it
 *   final      in force: new instalments replace the unpaid ones from the company's signature, the longer term applies
 *
 * The signed contract and its file stay as they are. The system acts on the instalments and the term; a clause is text.
 */
import { Inject, Injectable } from "@nestjs/common";
import { ADDENDUM, addendumText, jalaliText, transition, type AddendumBlock, type AddendumClause, type AddendumStatus, type Slot } from "@tp/domain";
import { DB, type Db, type Queryable } from "../db/db.js";
import { AuditService } from "../audit/audit.service.js";
import { ApiError, Errors } from "../common/errors.js";
import { actor, type AppRequest } from "../common/context.js";
import { uuidv7 } from "../common/ids.js";
import { closeWorkflowTasks, staffTask } from "../common/workflow.js";
import { CONFIG } from "../common/tokens.js";
import type { AppConfig } from "../config.js";
import { type ObjectStorage, STORAGE } from "../integrations/providers.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { tehranToday } from "../applications/applications.service.js";
import { DOCX_MIME, fillTemplate } from "./templates.js";
import { bodyDocx, docxParagraphs, lockedFields } from "./docx.js";
import { ContractsService, titleOf } from "./contracts.service.js";
import { RepaymentsService } from "./repayments.service.js";

const iso = (d: unknown) => (d instanceof Date ? d.toISOString() : String(d)).slice(0, 10);
const day = (t: string | Date) => new Date(new Date(t).getTime() + 3.5 * 3600_000).toISOString().slice(0, 10);
const E = {
  contract: () => new ApiError(409, "CONTRACT_NOT_FINAL", "Only a signed contract has addenda", "الحاقیه فقط برای قرارداد نهایی و امضاشده است؛ پیش از امضا، خود متن را تغییر دهید."),
  open: () => new ApiError(409, "ADDENDUM_OPEN", "An addendum of this contract is open", "یک الحاقیه‌ی دیگر برای این قرارداد در جریان است."),
  state: (s: string) => new ApiError(409, "WRONG_STATE", `Not possible in ${s}`, "در این وضعیت ممکن نیست؛ صفحه را تازه کنید."),
  stale: () => new ApiError(409, "ADDENDUM_CHANGED", "Someone else changed it", "همکار دیگری این الحاقیه را تغییر داده است؛ صفحه را تازه کنید."),
  self: () => new ApiError(403, "SELF_APPROVAL", "Whoever wrote it cannot approve it", "کسی که این الحاقیه را نوشته یا فرستاده نمی‌تواند آن را تأیید کند."),
  note: () => new ApiError(422, "NOTE_REQUIRED", "A note is required", "دلیل را بنویسید."),
  empty: () => new ApiError(422, "ADDENDUM_EMPTY", "Nothing changes", "دست‌کم یک تغییر بنویسید."),
  clause: () => new ApiError(422, "CLAUSE_INVALID", "The clause is not in the contract, or is named twice", "بند انتخاب‌شده در متن قرارداد نیست یا دو بار آمده است."),
  term: (from: string) => new ApiError(422, "DATE_INVALID", "The new end must be after the present one", "پایان تازه باید پس از پایان کنونی قرارداد و پس از امروز باشد.", { from }),
  noTerm: () => new ApiError(422, "NOT_A_FRAMEWORK", "Only an active multiple-use contract is extended", "تمدید مدت فقط برای «قرارداد دفعات» فعال است."),
  on: () => new ApiError(422, "DATE_INVALID", "Between the company's signature and today", "تاریخ امضای حضوری باید از روز تأیید شرکت تا امروز باشد."),
};
export interface AddendumInput {
  title: string; reason: string; clauses: ({ op: "add"; text: string } | { op: "replace"; i: number; text: string } | { op: "remove"; i: number })[];
  items?: { due: string; amount: string }[] | null; valid_to?: string | null; in_person: boolean; guarantors_ok: boolean;
}

@Injectable()
export class AddendaService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly contracts: ContractsService,
    private readonly repayments: RepaymentsService,
    @Inject(STORAGE) private readonly storage: ObjectStorage,
    @Inject(CONFIG) private readonly cfg: AppConfig,
  ) {}

  // ------------------------------------------------------------------ reading
  private view(a: any, staff: boolean) {
    return {
      id: a.id, seq: a.seq, title: a.title, status: a.status, in_person: a.in_person, items: a.items, valid_to: a.valid_to ? iso(a.valid_to) : null, document_id: a.document_id, slots: a.slots, slot_chosen: a.slot_chosen,
      signed_at: a.signed_at, final_on: a.final_on ? iso(a.final_on) : null, company_note: a.company_note, created_at: a.created_at,
      ...(staff ? { revision: a.revision, reason: a.reason, clauses: a.clauses, guarantors_ok: a.guarantors_ok, return_note: a.return_note, editors: a.editors, prepared_by: a.prepared_by, preparer: a.preparer ?? null, approver: a.approver ?? null, approved_at: a.approved_at } : {}),
    };
  }
  private async rows(q: Queryable, where: string, v: unknown[]) {
    return (await q.query(`select a.*, p.full_name as preparer, d.full_name as approver from contract_addenda a left join users p on p.id = a.prepared_by left join users d on d.id = a.approved_by where ${where} order by a.created_at`, v)).rows;
  }
  /** The clauses of the contract as signed; `locked` names the values in each that the system itself works with. */
  private async paragraphs(q: Queryable, c: any) {
    const { values } = await this.contracts.current(q, c);
    const src = (await this.contracts.textOf(q, c)).file, std = (await this.contracts.typeOf(q, c)).fields;
    const before = docxParagraphs(src).filter((p) => !p.table), after = docxParagraphs(fillTemplate(src, values, { final: true })).filter((p) => !p.table);
    return after.map((p, i) => ({ i, text: p.text.trim(), locked: lockedFields(before[i]?.text ?? "", std) })).filter((p) => p.text);
  }
  private async framework(q: Queryable, contractId: string) {
    const f = (await q.query(`select * from frameworks where contract_id = $1`, [contractId])).rows[0];
    return f ? { id: f.id as string, valid_to: iso(f.valid_to), status: f.status as string } : null;
  }
  async list(contractId: string) {
    const q = this.db, c = (await q.query(`select * from contracts where id = $1`, [contractId])).rows[0];
    if (!c) throw Errors.notFound("Contract");
    const ready = c.status === "final";
    return {
      contract: { id: c.id, contract_no: c.contract_no, title: titleOf(c), status: c.status, request_id: c.request_id },
      loan: ready ? (await this.repayments.ofContract(q, contractId))?.view ?? null : null, framework: ready ? await this.framework(q, contractId) : null,
      paragraphs: ready ? await this.paragraphs(q, c) : [], addenda: (await this.rows(q, "a.contract_id = $1 and a.status <> 'cancelled'", [contractId])).map((a: any) => this.view(a, true)),
    };
  }
  async companyList(req: AppRequest, contractId: string) {
    return (await this.rows(this.db, "a.contract_id = $1 and a.org_id = $2 and a.status in ('published','signed','slot_pick','in_person','final','declined')", [contractId, req.org!.id])).map((a: any) => this.view(a, false));
  }
  private async text(q: Queryable, a: any): Promise<AddendumBlock[]> {
    if (a.content) return a.content;
    const c = (await q.query(`select c.*, o.legal_name from contracts c join orgs o on o.id = c.org_id where c.id = $1`, [a.contract_id])).rows[0];
    const { values } = await this.contracts.current(q, c);
    const v = (l: string) => (typeof values[l] === "string" ? (values[l] as string) : "");
    return addendumText({
      seq: a.seq, date: tehranToday(), fund: v("نام صندوق") || "صندوق", company: v("نام شرکت") || c.legal_name, contract: { no: c.contract_no, title: titleOf(c), signed_on: day(c.signed_at ?? c.created_at) },
      clauses: a.clauses, items: a.items, valid_to: a.valid_to ? iso(a.valid_to) : null,
    });
  }
  private async preview(a: any) {
    const c = (await this.db.query(`select contract_no from contracts where id = $1`, [a.contract_id])).rows[0];
    const seg = (t: string) => [{ text: t }];
    return { ...this.view(a, false), contract_no: c.contract_no, blocks: (await this.text(this.db, a)).map((b) => ("table" in b ? { table: b.table.map((r) => r.map(seg)) } : { p: seg(b.p), bold: b.bold, center: b.center })) };
  }
  async staffPreview(id: string) {
    const a = (await this.rows(this.db, "a.id = $1", [id]))[0];
    if (!a) throw Errors.notFound("Addendum");
    return this.preview(a);
  }
  async companyPreview(req: AppRequest, id: string) {
    const a = (await this.rows(this.db, "a.id = $1 and a.org_id = $2 and a.status in ('published','signed','slot_pick','in_person','final','declined')", [id, req.org!.id]))[0];
    if (!a) throw Errors.notFound("Addendum");
    return this.preview(a);
  }
  async staffFile(req: AppRequest, id: string) {
    const d = (await this.db.query(`select d.* from contract_addenda a join documents d on d.id = a.document_id where a.id = $1`, [id])).rows[0];
    if (!d) throw Errors.notFound("File");
    await this.db.query(`insert into document_access_log (id, document_id, user_id, org_id, action, ip) values ($1,$2,$3,null,'download',$4)`, [uuidv7(), d.id, req.user!.id, req.ip ?? null]);
    return { url: await this.storage.presignGet(d.storage_key, d.filename, this.cfg.documentUrlTtlSec, { disposition: "attachment", mime: DOCX_MIME }), filename: d.filename };
  }

  // ------------------------------------------------------------------ preparing
  /** What is asked for must fit the contract, the loan and the term as they are now. */
  private async fit(q: Queryable, c: any, x: AddendumInput): Promise<AddendumClause[]> {
    if (!x.clauses.length && !x.items?.length && !x.valid_to) throw E.empty();
    const ps = new Map((await this.paragraphs(q, c)).map((p) => [p.i, p.text])), used = new Set<number>();
    const clauses = x.clauses.map((k): AddendumClause => {
      if (k.op === "add") return { op: "add", text: k.text };
      const was = ps.get(k.i);
      if (!was || used.has(k.i)) throw E.clause();
      used.add(k.i);
      return k.op === "remove" ? { op: "remove", i: k.i, was } : { op: "replace", i: k.i, was, text: k.text };
    });
    await this.stillFits(q, c.id, x);
    return clauses;
  }
  private async stillFits(q: Queryable, contractId: string, x: { items?: any[] | null; valid_to?: unknown; guarantors_ok: boolean }) {
    if (x.items?.length) await this.repayments.checkItems(q, contractId, x.items, x.guarantors_ok);
    if (x.valid_to) {
      const f = await this.framework(q, contractId);
      if (!f || f.status !== "active") throw E.noTerm();
      if (iso(x.valid_to) <= f.valid_to || iso(x.valid_to) <= tehranToday()) throw E.term(f.valid_to);
    }
  }
  private async log(q: Queryable, req: AppRequest, a: { id: string; org_id: string }, action: string, after: object = {}) {
    await this.audit.append(q, { ...actor(req), orgId: a.org_id, action: `addendum.${action}`, entityType: "contract_addendum", entityId: a.id, after });
  }
  async create(req: AppRequest, contractId: string, x: AddendumInput) {
    await this.db.tx(async (q) => {
      const c = (await q.query(`select * from contracts where id = $1 for update`, [contractId])).rows[0];
      if (!c) throw Errors.notFound("Contract");
      if (c.status !== "final") throw E.contract();
      if ((await q.query(`select 1 from contract_addenda where contract_id = $1 and status in ('draft','review','published','signed','slot_pick','in_person')`, [contractId])).rows[0]) throw E.open();
      const clauses = await this.fit(q, c, x), id = uuidv7();
      const seq = Number((await q.query(`select count(*)::int as n from contract_addenda where contract_id = $1 and status = 'final'`, [contractId])).rows[0].n) + 1;
      await q.query(`insert into contract_addenda (id, org_id, contract_id, seq, title, reason, clauses, items, valid_to, in_person, guarantors_ok, editors) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [id, c.org_id, contractId, seq, x.title, x.reason, JSON.stringify(clauses), x.items?.length ? JSON.stringify(x.items) : null, x.valid_to ?? null, x.in_person, x.guarantors_ok, [req.user!.id]]);
      await this.log(q, req, { id, org_id: c.org_id }, "created", { contract_id: contractId, seq });
    });
    return this.list(contractId);
  }
  /** The contract first, then the addendum: the same order everywhere. */
  private async lock(q: Queryable, id: string, orgId?: string) {
    const a0 = (await q.query(`select contract_id from contract_addenda where id = $1 ${orgId ? "and org_id = $2" : ""}`, orgId ? [id, orgId] : [id])).rows[0];
    if (!a0) throw Errors.notFound("Addendum");
    const c = (await q.query(`select * from contracts where id = $1 for update`, [a0.contract_id])).rows[0];
    return { c, a: (await q.query(`select * from contract_addenda where id = $1 for update`, [id])).rows[0] };
  }
  private async move(q: Queryable, a: any, to: AddendumStatus) {
    transition("contract_addendum", ADDENDUM, a.status as AddendumStatus, to);
    await q.query(`update contract_addenda set status = $2, updated_at = now() where id = $1`, [a.id, to]);
    a.status = to;
  }
  private expect(a: any, ...s: AddendumStatus[]) { if (!s.includes(a.status)) throw E.state(a.status); }
  private async task(q: Queryable, a: any, c: any, role: "analyst" | "credit_manager", key: string, title: string, dueInHours: number, description?: string) {
    await staffTask(q, { title: `${title} ${c.contract_no}`, description, linkedType: "contract", linkedId: c.id, role, key, dueInHours });
  }

  async update(req: AppRequest, id: string, x: AddendumInput & { revision: number }) {
    const cid = await this.db.tx(async (q) => {
      const { c, a } = await this.lock(q, id);
      this.expect(a, "draft");
      if (a.revision !== x.revision) throw E.stale();
      const clauses = await this.fit(q, c, x);
      await q.query(`update contract_addenda set title = $2, reason = $3, clauses = $4, items = $5, valid_to = $6, in_person = $7, guarantors_ok = $8, revision = revision + 1, updated_at = now(),
          editors = case when $9::uuid = any(editors) then editors else editors || $9::uuid end where id = $1`,
        [id, x.title, x.reason, JSON.stringify(clauses), x.items?.length ? JSON.stringify(x.items) : null, x.valid_to ?? null, x.in_person, x.guarantors_ok, req.user!.id]);
      await this.log(q, req, a, "changed", { clauses, items: x.items ?? null, valid_to: x.valid_to ?? null });
      return c.id as string;
    });
    return this.list(cid);
  }
  async submit(req: AppRequest, id: string) {
    const cid = await this.db.tx(async (q) => {
      const { c, a } = await this.lock(q, id);
      this.expect(a, "draft");
      await this.stillFits(q, c.id, a);
      await this.move(q, a, "review");
      await q.query(`update contract_addenda set prepared_by = $2, return_note = null where id = $1`, [id, req.user!.id]);
      await closeWorkflowTasks(q, "contract", c.id, req.user!.id);
      await this.task(q, a, c, "credit_manager", "addendum.approve", "تأیید الحاقیه‌ی قرارداد", 48);
      await this.log(q, req, a, "submitted");
      return c.id as string;
    });
    return this.list(cid);
  }

  /** Another person approves — the Word file goes to the company to sign — or returns it with a note. */
  async decide(req: AppRequest, id: string, input: { revision: number; decision: "approve" | "return"; note?: string | null }) {
    const a0 = (await this.db.query(`select a.*, c.contract_no from contract_addenda a join contracts c on c.id = a.contract_id where a.id = $1`, [id])).rows[0];
    if (!a0) throw Errors.notFound("Addendum");
    this.expect(a0, "review");
    let f: { docId: string; key: string; size: number; blocks: AddendumBlock[] } | null = null;
    if (input.decision === "approve") {
      const c = (await this.db.query(`select * from contracts where id = $1`, [a0.contract_id])).rows[0];
      const blocks = await this.text(this.db, { ...a0, content: null }), docId = uuidv7(), key = `orgs/${a0.org_id}/${docId}`;
      const { values } = await this.contracts.current(this.db, c);
      const file = bodyDocx(fillTemplate((await this.contracts.textOf(this.db, c)).file, { ...values, "تاریخ قرارداد": jalaliText(tehranToday()) }, { final: true }), blocks); // the page header carries the addendum's own date
      await this.storage.putObject(key, file, DOCX_MIME); // outside the transaction (an orphan file is harmless)
      f = { docId, key, size: file.length, blocks };
    }
    const cid = await this.db.tx(async (q) => {
      const { c, a } = await this.lock(q, id);
      this.expect(a, "review");
      if (a.revision !== input.revision || a.revision !== a0.revision) throw E.stale();
      if (a.prepared_by === req.user!.id || a.editors.includes(req.user!.id)) throw E.self();
      const note = input.note?.trim() || null;
      await closeWorkflowTasks(q, "contract", c.id, req.user!.id);
      if (!f) {
        if (!note) throw E.note();
        await this.move(q, a, "draft");
        await q.query(`update contract_addenda set return_note = $2 where id = $1`, [id, note]);
        await this.task(q, a, c, "analyst", "addendum.fix", "اصلاح الحاقیه‌ی قرارداد", 48, note);
      } else {
        await this.stillFits(q, c.id, a);
        await this.contracts.insertDocument(q, req, c, f.docId, f.key, f.size, `${c.contract_no} - الحاقیه ${a.seq}.docx`, "owner_org");
        await this.move(q, a, "published");
        await q.query(`update contract_addenda set approved_by = $2, approved_at = now(), document_id = $3, content = $4 where id = $1`, [id, req.user!.id, f.docId, JSON.stringify(f.blocks)]);
        await this.notifications.notify(q, { to: { orgId: c.org_id, orgRoles: ["org_admin", "approver"] }, event: "addendum.published", params: { id: c.id, no: c.contract_no, seq: a.seq, title: a.title }, action: `addendum:${id}`, dedupeKey: `addendum:${id}:${a.revision}` });
      }
      await this.log(q, req, a, f ? "approved" : "returned", { note });
      return c.id as string;
    });
    return this.list(cid);
  }
  /** Taken back to be corrected, before the company answers. */
  async recall(req: AppRequest, id: string) {
    const cid = await this.db.tx(async (q) => {
      const { c, a } = await this.lock(q, id);
      this.expect(a, "published");
      await this.move(q, a, "draft");
      // the file the company saw is no longer its document
      await q.query(`update documents set access_level = 'internal' where id = $1`, [a.document_id]);
      await q.query(`update contract_addenda set approved_by = null, approved_at = null, document_id = null, content = null, revision = revision + 1 where id = $1`, [id]);
      await this.notifications.done(q, c.org_id, `addendum:${id}`);
      await this.log(q, req, a, "recalled", { document_id: a.document_id });
      return c.id as string;
    });
    return this.list(cid);
  }
  async cancel(req: AppRequest, id: string, note: string) {
    const cid = await this.db.tx(async (q) => {
      const { c, a } = await this.lock(q, id), told = ["published", "signed", "slot_pick", "in_person"].includes(a.status);
      if (a.status === "review") this.expect(a, "draft"); // the approver returns it first
      await this.move(q, a, "cancelled");
      await closeWorkflowTasks(q, "contract", c.id, req.user!.id);
      if (told) {
        await this.notifications.done(q, c.org_id, `addendum:${id}`);
        await this.notifications.done(q, c.org_id, `addendum.slot:${id}`);
        await this.notifications.notify(q, { to: { orgId: c.org_id, orgRoles: ["org_admin", "approver"] }, event: "addendum.cancelled", params: { id: c.id, no: c.contract_no, seq: a.seq }, dedupeKey: `addendum_cancelled:${id}` });
      }
      await this.log(q, req, a, "cancelled", { note });
      return c.id as string;
    });
    return this.list(cid);
  }

  // ------------------------------------------------------------------ signing
  /** The company signs with OTP, or declines and says why. */
  async answer(req: AppRequest, id: string, input: { accept: boolean; note?: string | null }) {
    const cid = await this.db.tx(async (q) => {
      const { c, a } = await this.lock(q, id, req.org!.id);
      if (["draft", "review", "cancelled"].includes(a.status)) throw Errors.notFound("Addendum"); // nothing the company was shown
      this.expect(a, "published");
      const note = input.note?.trim() || null;
      if (!input.accept) {
        if (!note) throw E.note();
        await this.move(q, a, "declined");
        await q.query(`update contract_addenda set company_note = $2 where id = $1`, [id, note]);
        await this.task(q, a, c, "analyst", "addendum.fix", "شرکت الحاقیه را نپذیرفت:", 48, note);
      } else {
        await this.stillFits(q, c.id, a);
        await this.move(q, a, "signed");
        a.signed_by = req.user!.id;
        a.signed_at = (await q.query(`update contract_addenda set signed_by = $2, signed_at = clock_timestamp() where id = $1 returning signed_at`, [id, req.user!.id])).rows[0].signed_at;
        if (a.in_person) await this.task(q, a, c, "analyst", "addendum.slots", "زمان امضای حضوری الحاقیه‌ی قرارداد", 48);
        else await this.finish(q, c, a, req.user!.id, tehranToday());
      }
      await this.notifications.done(q, c.org_id, `addendum:${id}`);
      await this.log(q, req, a, input.accept ? "signed" : "declined", { note });
      return c.id as string;
    });
    return this.companyList(req, cid);
  }
  /** The expert proposes 2–4 times on working days, as for the contract itself. */
  async proposeSlots(req: AppRequest, id: string, slots: Slot[], place: string | null) {
    const cid = await this.db.tx(async (q) => {
      const { c, a } = await this.lock(q, id);
      this.expect(a, "signed");
      await this.contracts.checkSlots(q, slots);
      await q.query(`update contract_addenda set slots = $2, slot_chosen = null, slot_at = null where id = $1`, [id, JSON.stringify({ place, items: slots })]);
      await this.move(q, a, "slot_pick");
      await closeWorkflowTasks(q, "contract", c.id, req.user!.id);
      await this.notifications.notify(q, { to: { orgId: c.org_id, orgRoles: ["org_admin", "approver", "preparer"] }, event: "addendum.slots", params: { id: c.id, no: c.contract_no, seq: a.seq }, action: `addendum.slot:${id}` });
      await this.log(q, req, a, "slots_proposed", { slots });
      return c.id as string;
    });
    return this.list(cid);
  }
  /** The company picks one of the times — or asks for others (back to the expert). */
  async pickSlot(req: AppRequest, id: string, input: { index?: number; none?: boolean; note?: string | null }) {
    const cid = await this.db.tx(async (q) => {
      const { c, a } = await this.lock(q, id, req.org!.id);
      if (["draft", "review", "cancelled"].includes(a.status)) throw Errors.notFound("Addendum");
      this.expect(a, "slot_pick");
      if (input.none) {
        await this.move(q, a, "signed");
        await this.task(q, a, c, "analyst", "addendum.slots", "زمان‌های دیگر برای امضای الحاقیه‌ی قرارداد", 24, input.note ?? undefined);
      } else {
        const { s, at } = this.contracts.chosenSlot(a.slots?.items ?? [], input.index);
        await q.query(`update contract_addenda set slot_chosen = $2, slot_at = $3 where id = $1`, [id, input.index, at]);
        await this.move(q, a, "in_person");
        await this.task(q, a, c, "analyst", "addendum.in_person", "امضای حضوری الحاقیه‌ی قرارداد", 24, `${jalaliText(s.date)}، ساعت ${s.from}`);
      }
      await this.notifications.done(q, c.org_id, `addendum.slot:${id}`);
      await this.log(q, req, a, input.none ? "slots_declined" : "slot_picked", { index: input.index ?? null, note: input.note ?? null });
      return c.id as string;
    });
    return this.companyList(req, cid);
  }
  /** Signed on paper by both sides (and the guarantors): the addendum is in force. */
  async inPerson(req: AppRequest, id: string, on: string) {
    const cid = await this.db.tx(async (q) => {
      const { c, a } = await this.lock(q, id);
      this.expect(a, "in_person");
      if (on > tehranToday() || on < day(a.signed_at)) throw E.on();
      await closeWorkflowTasks(q, "contract", c.id, req.user!.id);
      await this.finish(q, c, a, req.user!.id, on);
      await this.log(q, req, a, "final", { on });
      return c.id as string;
    });
    return this.list(cid);
  }
  private async finish(q: Queryable, c: any, a: any, by: string, on: string) {
    await this.move(q, a, "final");
    await q.query(`update contract_addenda set final_by = $2, final_on = $3 where id = $1`, [a.id, by, on]);
    if (a.items) await this.repayments.applyItems(q, a, by);
    if (a.valid_to) {
      const f = (await q.query(`select * from frameworks where contract_id = $1 for update`, [c.id])).rows[0];
      if (f?.status !== "active") throw E.noTerm();
      await q.query(`update frameworks set valid_to = $2 where id = $1`, [f.id, iso(a.valid_to)]);
    }
    await this.notifications.notify(q, { to: { orgId: c.org_id, orgRoles: ["org_admin", "approver"] }, event: "addendum.final", params: { id: c.id, no: c.contract_no, seq: a.seq, title: a.title }, dedupeKey: `addendum_final:${a.id}` });
  }
}
