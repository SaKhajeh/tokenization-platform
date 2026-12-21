/**
 * Letters of the Vice Presidency for Science and Technology (doc 09 S28): the fund registers the letter against a
 * national ID; the company follows the credit case ("limit") or sends the short case ("specified"); a credit improver
 * may be required within one Jalali month; when ready the company starts the service request, which opens at the
 * worksheet. A missed deadline rejects the letter and leaves the fund a task to tell the Vice Presidency.
 */
import { Inject, Injectable } from "@nestjs/common";
import {
  SERVICE_REQUEST, VP_DOCS, VP_LETTER, addJalaliMonth, formatJalali, isoFromUtcDate, jalaliYearOf, transition, vpCanStart,
  type ImproverStatus, type ServiceKind, type ServiceRequestStatus, type VpMode, type VpStatus, NOT_LIVE } from "@tp/domain";
import { DB, type Db, type Queryable } from "../db/db.js";
import { AuditService } from "../audit/audit.service.js";
import { ApiError, Errors } from "../common/errors.js";
import { actor, type AppRequest } from "../common/context.js";
import { uuidv7 } from "../common/ids.js";
import { closeWorkflowTasks, staffTask } from "../common/workflow.js";
import { withLease } from "../common/lease.js";
import { CONFIG } from "../common/tokens.js";
import type { AppConfig } from "../config.js";
import { type ObjectStorage, STORAGE } from "../integrations/providers.js";
import { ALLOWED_MIME } from "../documents/documents.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { LimitsService } from "../cases/limits.service.js";
import { tehranToday } from "../applications/applications.service.js";

const err = {
  state: (s: string) => new ApiError(409, "WRONG_STATE", `Not possible in state ${s}`, "این کار در وضعیت فعلی ممکن نیست.", { state: s }),
  doc: () => new ApiError(422, "DOCUMENT_INVALID", "Documents must be this company's uploaded documents", "مدارک باید از مدارک بارگذاری‌شده‌ی همین شرکت باشند."),
  letterDoc: () => new ApiError(422, "LETTER_REQUIRED", "Upload the letter first", "تصویر نامه‌ی معاونت را بارگذاری کنید."),
  missing: (n: number) => new ApiError(422, "SHORT_CASE_INCOMPLETE", `${n} document(s) missing`, `${n} مدرک از پرونده‌ی کوتاه بارگذاری نشده است.`),
  notSpecified: () => new ApiError(409, "NOT_SPECIFIED_MODE", "This letter goes through the credit case", "این نامه با حد اعتباری صندوق است و پرونده‌ی کوتاه ندارد."),
  noImprover: () => new ApiError(409, "IMPROVER_NOT_REQUIRED", "The letter does not require an improver", "این نامه بهبوددهنده لازم ندارد."),
  notReady: () => new ApiError(409, "VP_NOT_READY", "The letter's path is not complete", "پیش از آغاز درخواست، مسیر نامه (پرونده یا حد، و بهبوددهنده) باید کامل شود."),
  live: () => new ApiError(409, "VP_LETTER_LIVE", "A live letter exists for this company and service", "برای این شرکت و این خدمت نامه‌ی جاری دیگری ثبت شده است."),
  requestOpen: () => new ApiError(409, "REQUEST_OPEN", "A live request for this service exists", "برای این خدمت درخواست جاری دیگری دارید."),
  reason: () => new ApiError(422, "REASON_REQUIRED", "A reason is required", "ذکر دلیل الزامی است."),
};
const iso = (d: any) => (d === null || d === undefined ? null : typeof d === "string" ? d.slice(0, 10) : isoFromUtcDate(d));
const LIVE: VpStatus[] = ["registered", "short_review", "short_returned"];

@Injectable()
export class VpService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly limits: LimitsService,
    @Inject(STORAGE) private readonly storage: ObjectStorage,
    @Inject(CONFIG) private readonly cfg: AppConfig,
  ) {}

  private async move(q: Queryable, v: any, to: VpStatus) {
    transition("vp_letter", VP_LETTER, v.status as VpStatus, to);
    v.status = to;
    await q.query(`update vp_letters set status = $2, updated_at = now() where id = $1`, [v.id, to]);
  }

  private async lock(q: Queryable, id: string) {
    const v = (await q.query(`select * from vp_letters where id = $1 for update`, [id])).rows[0];
    if (!v) throw Errors.notFound("VP letter");
    return v;
  }

  /** The company's letter, locked; matched by the company's national ID (the letter may predate its registration). */
  private async lockMine(q: Queryable, req: AppRequest, id: string) {
    const v = (await q.query(`select l.* from vp_letters l join orgs o on o.national_id = l.national_id where l.id = $1 and o.id = $2 for update of l`, [id, req.org!.id])).rows[0];
    if (!v) throw Errors.notFound("VP letter");
    return v;
  }

  private async view(q: Queryable, v: any, staff: boolean) {
    const limitValid = v.org_id ? !!(await this.limits.activeLimit(q, v.org_id)) : false;
    const sr = v.service_request_id ? (await q.query(`select id, request_no, status from service_requests where id = $1`, [v.service_request_id])).rows[0] ?? null : null;
    const base = {
      id: v.id, national_id: v.national_id, letter_no: v.letter_no, letter_date: iso(v.letter_date), service: v.service as ServiceKind, amount_rials: String(v.amount_rials),
      mode: v.mode as VpMode, improver_required: v.improver_required, improver_note: v.improver_note, status: v.status as VpStatus, contract_type: v.contract_type ?? null, with_guarantor: v.with_guarantor ?? null,
      short_docs: v.short_docs ?? {}, short_submitted_at: v.short_submitted_at, short_note: v.short_note, short_approved_at: v.short_approved_at,
      improver: v.improver, improver_status: v.improver_status as ImproverStatus, improver_note_fund: v.improver_note_fund, improver_deadline: iso(v.improver_deadline),
      reject_reason: v.reject_reason, rejected_at: v.rejected_at, cancel_reason: v.cancel_reason, created_at: v.created_at,
      limit_valid: limitValid, service_request: sr, has_letter: !!v.letter_document_id,
      can_start: vpCanStart({ status: v.status, mode: v.mode, improver_required: v.improver_required, improver_status: v.improver_status, short_approved: !!v.short_approved_at, limit_valid: limitValid }),
    };
    if (!staff) return base;
    const org = v.org_id ? (await q.query(`select id, legal_name from orgs where id = $1`, [v.org_id])).rows[0] : null;
    const ids = [...Object.values(v.short_docs ?? {}), v.improver?.document_id, v.letter_document_id].filter(Boolean) as string[];
    const files = ids.length ? Object.fromEntries((await q.query(`select id, filename from documents where id = any($1::uuid[])`, [ids])).rows.map((d: any) => [d.id, d.filename])) : {};
    return { ...base, org, files, letter_document_id: v.letter_document_id, notice: { signed: v.notice_signed, sent: v.notice_sent, ref: v.notice_ref, closed_at: v.notice_closed_at } };
  }

  // ================================================================== fund
  async uploadUrl(req: AppRequest, input: { filename: string; mime: string; size: number }) {
    if (!(ALLOWED_MIME as readonly string[]).includes(input.mime)) throw new ApiError(422, "MIME_NOT_ALLOWED", "File type not allowed", "این نوع فایل پذیرفته نمی‌شود.");
    const id = uuidv7(), key = `platform/vp-letters/${id}`;
    await this.db.query(
      `insert into documents (id, owner_type, owner_id, org_id, category, access_level, filename, mime, size_bytes, storage_key, uploaded_by)
       values ($1,'platform',$2,null,'vp_letter','issuer_and_fund',$3,$4,$5,$6,$2)`, [id, req.user!.id, input.filename, input.mime, input.size, key]);
    const url = await this.storage.presignPut(key, input.mime, input.size, this.cfg.documentUrlTtlSec);
    return { document_id: id, upload_url: url, method: "PUT", headers: { "content-type": input.mime } };
  }

  async uploadComplete(documentId: string, sha256: string) {
    const d = (await this.db.query(`select * from documents where id = $1 and category = 'vp_letter'`, [documentId])).rows[0];
    if (!d) throw Errors.notFound("Document");
    const head = await this.storage.head(d.storage_key);
    if (!head || head.size !== Number(d.size_bytes)) throw new ApiError(422, "UPLOAD_INCOMPLETE", "The file was not uploaded completely", "فایل کامل بارگذاری نشد.");
    await this.db.query(`update documents set status = 'uploaded', sha256 = $2, uploaded_at = now() where id = $1`, [documentId, sha256]);
    return { document_id: documentId, filename: d.filename };
  }

  async register(req: AppRequest, input: { national_id: string; letter_no: string; letter_date: string; service: ServiceKind; amount_rials: string; mode: VpMode; improver_required: boolean; improver_note?: string | null; letter_document_id: string; contract_type?: "jo'ale" | "qard"; with_guarantor?: boolean }) {
    return this.db.tx(async (q) => {
      const d = (await q.query(`select 1 from documents where id = $1 and category = 'vp_letter' and status = 'uploaded'`, [input.letter_document_id])).rows[0];
      if (!d) throw err.letterDoc();
      if ((await q.query(`select 1 from vp_letters where national_id = $1 and service = $2 and status = any($3)`, [input.national_id, input.service, LIVE])).rows[0]) throw err.live();
      const org = (await q.query(`select id from orgs where national_id = $1`, [input.national_id])).rows[0] ?? null;
      const id = uuidv7();
      const deadline = input.improver_required && input.mode === "limit" && org && (await this.limits.activeLimit(q, org.id)) ? addJalaliMonth(tehranToday()) : null;
      await q.query(
        `insert into vp_letters (id, national_id, org_id, letter_no, letter_date, service, amount_rials, mode, improver_required, improver_note, letter_document_id, improver_deadline, registered_by, contract_type, with_guarantor)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
        [id, input.national_id, org?.id ?? null, input.letter_no, input.letter_date, input.service, input.amount_rials, input.mode, input.improver_required, input.improver_note ?? null, input.letter_document_id, deadline, req.user!.id,
          input.contract_type ?? "jo'ale", input.with_guarantor ?? true]);
      if (org) await this.notifications.notify(q, { to: { orgId: org.id, orgRoles: ["org_admin", "approver", "preparer"] }, event: "vp.registered", params: { no: input.letter_no } });
      await this.audit.append(q, { ...actor(req), orgId: org?.id ?? null, action: "vp_letter.registered", entityType: "vp_letter", entityId: id, after: input });
      return this.view(q, (await q.query(`select * from vp_letters where id = $1`, [id])).rows[0], true);
    });
  }

  async list() {
    const rows = (await this.db.query(`select l.*, o.legal_name from vp_letters l left join orgs o on o.national_id = l.national_id order by l.created_at desc limit 300`)).rows;
    return rows.map((v: any) => ({
      id: v.id, national_id: v.national_id, legal_name: v.legal_name ?? null, letter_no: v.letter_no, service: v.service, amount_rials: String(v.amount_rials), mode: v.mode,
      status: v.status, improver_required: v.improver_required, improver_status: v.improver_status, improver_deadline: iso(v.improver_deadline),
      short_review: v.status === "short_review", notice_open: v.status === "rejected" && !v.notice_closed_at, created_at: v.created_at,
    }));
  }

  async get(id: string) {
    const v = (await this.db.query(`select * from vp_letters where id = $1`, [id])).rows[0];
    if (!v) throw Errors.notFound("VP letter");
    if (!v.org_id) await this.link(this.db, v);
    return this.view(this.db, v, true);
  }

  private async link(q: Queryable, v: any) {
    const org = (await q.query(`select id from orgs where national_id = $1`, [v.national_id])).rows[0];
    if (org) { v.org_id = org.id; await q.query(`update vp_letters set org_id = $2 where id = $1 and org_id is null`, [v.id, org.id]); }
  }

  async shortDecision(req: AppRequest, id: string, decision: "approve" | "return", note: string | null) {
    return this.db.tx(async (q) => {
      const v = await this.lock(q, id);
      if (v.status !== "short_review") throw err.state(v.status);
      if (decision === "return") {
        if (!note || note.trim().length < 5) throw err.reason();
        await q.query(`update vp_letters set short_note = $2 where id = $1`, [id, note.trim()]);
        await this.move(q, v, "short_returned");
        await this.notifications.notify(q, { to: { orgId: v.org_id, orgRoles: ["org_admin", "approver", "preparer"] }, event: "vp.short_returned", params: { no: v.letter_no, note: note.trim() } });
      } else {
        await q.query(`update vp_letters set short_approved_by = $2, short_approved_at = now(), short_note = null where id = $1`, [id, req.user!.id]);
        await this.move(q, v, "registered");
        await this.notifications.notify(q, { to: { orgId: v.org_id, orgRoles: ["org_admin", "approver", "preparer"] }, event: "vp.short_approved", params: { no: v.letter_no } });
      }
      await closeWorkflowTasks(q, "vp_letter", id, req.user!.id);
      await this.audit.append(q, { ...actor(req), orgId: v.org_id, action: `vp_letter.short_${decision}`, entityType: "vp_letter", entityId: id, after: { note } });
      return this.view(q, await this.lock(q, id), true);
    });
  }

  async improverDecision(req: AppRequest, id: string, decision: "accept" | "return", note: string | null) {
    return this.db.tx(async (q) => {
      const v = await this.lock(q, id);
      if (v.improver_status !== "submitted" || !LIVE.includes(v.status)) throw err.state(`${v.status}/${v.improver_status}`);
      if (decision === "return" && (!note || note.trim().length < 5)) throw err.reason();
      await q.query(`update vp_letters set improver_status = $2, improver_note_fund = $3, improver_decided_by = $4, updated_at = now() where id = $1`, [id, decision === "accept" ? "accepted" : "returned", note?.trim() || null, req.user!.id]);
      await closeWorkflowTasks(q, "vp_letter", id, req.user!.id);
      await this.notifications.notify(q, { to: { orgId: v.org_id, orgRoles: ["org_admin", "approver", "preparer"] }, event: decision === "accept" ? "vp.improver_accepted" : "vp.improver_returned", params: { no: v.letter_no, note: note?.trim() ?? "" } });
      await this.audit.append(q, { ...actor(req), orgId: v.org_id, action: `vp_letter.improver_${decision}`, entityType: "vp_letter", entityId: id, after: { note } });
      return this.view(q, await this.lock(q, id), true);
    });
  }

  async cancel(req: AppRequest, id: string, reason: string) {
    return this.db.tx(async (q) => {
      const v = await this.lock(q, id);
      await q.query(`update vp_letters set cancel_reason = $2 where id = $1`, [id, reason.trim()]);
      await this.move(q, v, "cancelled");
      await closeWorkflowTasks(q, "vp_letter", id, req.user!.id);
      if (v.org_id) await this.notifications.notify(q, { to: { orgId: v.org_id, orgRoles: ["org_admin", "approver", "preparer"] }, event: "vp.cancelled", params: { no: v.letter_no, reason: reason.trim() } });
      await this.audit.append(q, { ...actor(req), orgId: v.org_id, action: "vp_letter.cancelled", entityType: "vp_letter", entityId: id, after: { reason } });
      return this.view(q, v, true);
    });
  }

  /** After a rejection: the fund manager signed it internally, it was announced in «سامانه‌ی خدمت», with the reference. */
  async notice(req: AppRequest, id: string, input: { signed: boolean; sent: boolean; ref: string | null }) {
    return this.db.tx(async (q) => {
      const v = await this.lock(q, id);
      if (v.status !== "rejected" || v.notice_closed_at) throw err.state(v.status);
      const done = input.signed && input.sent && !!input.ref?.trim();
      await q.query(`update vp_letters set notice_signed = $2, notice_sent = $3, notice_ref = $4, notice_closed_by = $5, notice_closed_at = $6 where id = $1`,
        [id, input.signed, input.sent, input.ref?.trim() || null, done ? req.user!.id : null, done ? new Date() : null]);
      if (done) await closeWorkflowTasks(q, "vp_letter", id, req.user!.id);
      await this.audit.append(q, { ...actor(req), orgId: v.org_id, action: done ? "vp_letter.notice_closed" : "vp_letter.notice_updated", entityType: "vp_letter", entityId: id, after: input });
      return this.view(q, await this.lock(q, id), true);
    });
  }

  /** The company sees the letter the fund registered for it. */
  async letterFor(req: AppRequest, id: string, action: "view" | "download") {
    const v = (await this.db.query(`select l.letter_document_id from vp_letters l join orgs o on o.national_id = l.national_id where l.id = $1 and o.id = $2`, [id, req.org!.id])).rows[0];
    if (!v?.letter_document_id) throw Errors.notFound("File");
    return this.openFile(req, id, v.letter_document_id, action, true);
  }

  async openFile(req: AppRequest, id: string, docId: string, action: "view" | "download", mine = false) {
    const v = mine ? (await this.db.query(`select l.* from vp_letters l join orgs o on o.national_id = l.national_id where l.id = $1 and o.id = $2`, [id, req.org!.id])).rows[0]
      : (await this.db.query(`select * from vp_letters where id = $1`, [id])).rows[0];
    const allowed = v ? (mine ? [v.letter_document_id] : [...Object.values(v.short_docs ?? {}), v.improver?.document_id, v.letter_document_id]) : [];
    if (!v || !allowed.includes(docId)) throw Errors.notFound("File");
    const d = (await this.db.query(`select storage_key, filename, mime, status from documents where id = $1`, [docId])).rows[0];
    if (!d || d.status !== "uploaded") throw Errors.notFound("File");
    await this.db.query(`insert into document_access_log (id, document_id, user_id, org_id, action, ip) values ($1,$2,$3,$4,$5,$6)`, [uuidv7(), docId, req.user!.id, mine ? req.org!.id : null, action, req.ip ?? null]);
    const ttl = this.cfg.documentUrlTtlSec;
    const url = await this.storage.presignGet(d.storage_key, d.filename, ttl, { disposition: action === "view" ? "inline" : "attachment", mime: d.mime });
    return { url, expires_in: ttl, mime: d.mime, filename: d.filename };
  }

  // ================================================================== company
  async mine(req: AppRequest) {
    const org = (await this.db.query(`select national_id from orgs where id = $1`, [req.org!.id])).rows[0];
    const rows = (await this.db.query(`select * from vp_letters where national_id = $1 order by created_at desc`, [org.national_id])).rows;
    const out = [];
    for (const v of rows) { if (!v.org_id) await this.link(this.db, v); out.push(await this.view(this.db, v, false)); }
    return out;
  }

  private async ownDocs(q: Queryable, orgId: string, ids: string[]) {
    if (!ids.length) return;
    const ok = (await q.query(`select id from documents where id = any($1::uuid[]) and org_id = $2 and status = 'uploaded'`, [ids, orgId])).rows.length;
    if (ok !== new Set(ids).size) throw err.doc();
  }

  async saveShort(req: AppRequest, id: string, docs: Record<string, string>) {
    return this.db.tx(async (q) => {
      const v = await this.lockMine(q, req, id);
      if (v.mode !== "specified") throw err.notSpecified();
      if (!["registered", "short_returned"].includes(v.status) || v.short_approved_at) throw err.state(v.status);
      const keys = new Set(VP_DOCS.map((d) => d[0]));
      const clean = Object.fromEntries(Object.entries(docs).filter(([k, d]) => keys.has(k) && d));
      await this.ownDocs(q, req.org!.id, Object.values(clean));
      await q.query(`update vp_letters set short_docs = $2, updated_at = now() where id = $1`, [id, JSON.stringify(clean)]);
      return this.view(q, { ...v, short_docs: clean }, false);
    });
  }

  /** The approver sends the short case with OTP (the directors' Jibit signature replaces it, D5); the improver clock starts. */
  async submitShort(req: AppRequest, id: string) {
    return this.db.tx(async (q) => {
      const v = await this.lockMine(q, req, id);
      if (v.mode !== "specified") throw err.notSpecified();
      if (!["registered", "short_returned"].includes(v.status) || v.short_approved_at) throw err.state(v.status);
      const n = VP_DOCS.filter(([k]) => !(v.short_docs ?? {})[k]).length;
      if (n) throw err.missing(n);
      await this.move(q, v, "short_review");
      const deadline = v.improver_required && !v.improver_deadline && !["submitted", "accepted"].includes(v.improver_status) ? addJalaliMonth(tehranToday()) : null;
      await q.query(`update vp_letters set short_submitted_by = $2, short_submitted_at = now(), org_id = $3, improver_deadline = coalesce(improver_deadline, $4) where id = $1`, [id, req.user!.id, req.org!.id, deadline]);
      await staffTask(q, { title: `بررسی پرونده‌ی کوتاه — نامه‌ی معاونت ${v.letter_no}`, linkedType: "vp_letter", linkedId: id, role: "analyst", key: "vp.short_review", dueInHours: 72 });
      await this.audit.append(q, { ...actor(req), orgId: req.org!.id, action: "vp_letter.short_submitted", entityType: "vp_letter", entityId: id });
      return this.view(q, await this.lock(q, id), false);
    });
  }

  async submitImprover(req: AppRequest, id: string, input: { name: string; nid: string; kind: string; document_id: string }) {
    return this.db.tx(async (q) => {
      const v = await this.lockMine(q, req, id);
      if (!v.improver_required) throw err.noImprover();
      if (!LIVE.includes(v.status) || !["none", "returned"].includes(v.improver_status)) throw err.state(`${v.status}/${v.improver_status}`);
      await this.ownDocs(q, req.org!.id, [input.document_id]);
      await q.query(`update vp_letters set improver = $2, improver_status = 'submitted', improver_note_fund = null, org_id = $3, updated_at = now() where id = $1`, [id, JSON.stringify(input), req.org!.id]);
      await staffTask(q, { title: `بررسی بهبوددهنده — نامه‌ی معاونت ${v.letter_no}`, linkedType: "vp_letter", linkedId: id, role: "analyst", key: "vp.improver", dueInHours: 72 });
      await this.audit.append(q, { ...actor(req), orgId: req.org!.id, action: "vp_letter.improver_submitted", entityType: "vp_letter", entityId: id, after: { name: input.name, kind: input.kind } });
      return this.view(q, await this.lock(q, id), false);
    });
  }

  /** The service request the letter introduces: service and amount from the letter, straight to the worksheet. */
  async start(req: AppRequest, id: string) {
    return this.db.tx(async (q) => {
      const v = await this.lockMine(q, req, id);
      const limitValid = !!(await this.limits.activeLimit(q, req.org!.id));
      if (!vpCanStart({ status: v.status, mode: v.mode, improver_required: v.improver_required, improver_status: v.improver_status, short_approved: !!v.short_approved_at, limit_valid: limitValid })) throw err.notReady();
      if ((await q.query(`select 1 from service_requests where org_id = $1 and service = $2 and status <> all($3::text[])`, [req.org!.id, v.service, NOT_LIVE])).rows[0]) throw err.requestOpen();
      const rid = uuidv7();
      const n = Number((await q.query(`select nextval('service_request_no_seq') as n`)).rows[0].n);
      const no = `SR-${jalaliYearOf(tehranToday())}-${String(n).padStart(5, "0")}`;
      await q.query(
        `insert into service_requests (id, org_id, request_no, service, status, subject, amount_rials, collateral_offered, signed_by, signed_at, created_by, vp_letter_id)
         values ($1,$2,$3,$4,'letter',$5,$6,'{}',$7,now(),$7,$8)`,
        [rid, req.org!.id, no, v.service, `معرفی‌نامه‌ی معاونت علمی و فناوری شماره‌ی ${v.letter_no} مورخ ${formatJalali(iso(v.letter_date)!)}`, String(v.amount_rials), req.user!.id, id]);
      await q.query(`insert into service_request_events (id, request_id, from_status, to_status, actor_id) values ($1,$2,null,'letter',$3)`, [uuidv7(), rid, req.user!.id]);
      transition("service_request", SERVICE_REQUEST, "letter" as ServiceRequestStatus, "worksheet");
      await q.query(`update service_requests set status = 'worksheet', updated_at = now() where id = $1`, [rid]);
      await q.query(`insert into service_request_events (id, request_id, from_status, to_status, actor_id, note) values ($1,$2,'letter','worksheet',$3,$4)`, [uuidv7(), rid, req.user!.id, "معرفی‌نامه‌ی معاونت"]);
      await q.query(`update vp_letters set service_request_id = $2 where id = $1`, [id, rid]);
      await this.move(q, v, "started");
      await this.audit.append(q, { ...actor(req), orgId: req.org!.id, action: "vp_letter.started", entityType: "vp_letter", entityId: id, after: { service_request_id: rid } });
      return { id, status: v.status, service_request_id: rid, request_no: no };
    });
  }

  // ================================================================== job
  /** Starts the improver clock once a "limit" letter's company has a limit; rejects letters whose deadline passed. */
  async deadlines() {
    const res = await withLease(this.db, "vp.deadlines", 300, async () => {
      const today = tehranToday();
      let started = 0, rejected = 0;
      const waiting = (await this.db.query(`select * from vp_letters where mode = 'limit' and improver_required and improver_deadline is null and status = any($1) and improver_status in ('none','returned')`, [LIVE])).rows;
      for (const v of waiting) {
        if (!v.org_id) await this.link(this.db, v);
        if (!v.org_id || !(await this.limits.activeLimit(this.db, v.org_id))) continue;
        const d = addJalaliMonth(today);
        await this.db.tx(async (q) => {
          const r = await q.query(`update vp_letters set improver_deadline = $2 where id = $1 and improver_deadline is null returning id`, [v.id, d]);
          if (!r.rows[0]) return;
          await this.notifications.notify(q, { to: { orgId: v.org_id, orgRoles: ["org_admin", "approver", "preparer"] }, event: "vp.improver_due", params: { no: v.letter_no, date: formatJalali(d) } });
          started++;
        });
      }
      const late = (await this.db.query(`select * from vp_letters where improver_required and improver_deadline < $1 and status = any($2) and improver_status not in ('submitted','accepted')`, [today, LIVE])).rows;
      for (const v of late) {
        await this.db.tx(async (q) => {
          const x = await this.lock(q, v.id);
          if (!LIVE.includes(x.status) || ["submitted", "accepted"].includes(x.improver_status)) return;
          const reason = `بهبوددهنده‌ی اعتباری تا ${formatJalali(iso(x.improver_deadline)!)} معرفی نشد.`;
          await q.query(`update vp_letters set reject_reason = $2, rejected_at = now() where id = $1`, [x.id, reason]);
          await this.move(q, x, "rejected");
          await closeWorkflowTasks(q, "vp_letter", x.id, null);
          if (x.org_id) await this.notifications.notify(q, { to: { orgId: x.org_id, orgRoles: ["org_admin", "approver", "preparer"] }, event: "vp.rejected", params: { no: x.letter_no, reason } });
          await staffTask(q, { title: `رد نامه‌ی معاونت ${x.letter_no}: امضای مدیرعامل و اعلام در سامانه‌ی خدمت`, linkedType: "vp_letter", linkedId: x.id, role: "credit_manager", key: "vp.rejection_notice", dueInHours: 72, priority: "p1" });
          await this.audit.append(q, { actorType: "system", actorUserId: null, orgId: x.org_id, action: "vp_letter.rejected", entityType: "vp_letter", entityId: x.id, after: { reason } });
          rejected++;
        });
      }
      return { started, rejected };
    });
    return res ?? { skipped: "another worker holds the lease" };
  }
}
