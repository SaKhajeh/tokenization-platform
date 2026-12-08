"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { useAction, useApi, useQuery, ErrorBanner } from "@tp/client/react";
import { Banner, Button, Card, Check, Chip, KV, TextArea, TextInput, Toast, jdate, jdatetime, toman } from "@tp/ui";
import { IMPROVER_KINDS, VP_DOCS, VP_STATUS_FA, type VpStatus } from "@tp/domain/vp";
import { Shell } from "@/components/Shell";
import { useStaff } from "@/lib/me";
import { SERVICE_FA, type ServiceKind } from "@/lib/services";

interface Detail {
  id: string; national_id: string; org: { id: string; legal_name: string } | null; letter_no: string; letter_date: string; service: ServiceKind; amount_rials: string;
  mode: "limit" | "specified"; improver_required: boolean; improver_note: string | null; status: VpStatus; short_docs: Record<string, string>; short_submitted_at: string | null;
  short_note: string | null; short_approved_at: string | null; improver: { name: string; nid: string; kind: string; document_id: string } | null;
  improver_status: string; improver_note_fund: string | null; improver_deadline: string | null; reject_reason: string | null; rejected_at: string | null; cancel_reason: string | null;
  limit_valid: boolean; can_start: boolean; service_request: { id: string; request_no: string; status: string } | null; letter_document_id: string | null;
  files: Record<string, string>; notice: { signed: boolean; sent: boolean; ref: string | null; closed_at: string | null }; created_at: string;
}
const KIND = Object.fromEntries(IMPROVER_KINDS);

/** One VP letter (doc 09 S28): the letter, the short case and the improver to review, the rejection notice, cancel. */
export default function VpLetter() {
  const api = useApi();
  const { id } = useParams<{ id: string }>();
  const { has } = useStaff();
  const can = has("analyst", "credit_manager");
  const q = useQuery(`vp:${id}`, () => api.get<Detail>(`/admin/vp-letters/${id}`));
  const [note, setNote] = useState("");
  const [impNote, setImpNote] = useState("");
  const [cancelR, setCancelR] = useState("");
  const [n, setN] = useState<{ signed: boolean; sent: boolean; ref: string } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const open = useAction(async (_k, docId: string) => { const r = await api.get<{ url: string }>(`/admin/vp-letters/${id}/files/${docId}/view`); window.open(r.url, "_blank", "noopener"); });
  const post = useAction(async (idem, path: string, body: object, msg: string) => { await api.post(`/admin/vp-letters/${id}/${path}`, body, { idem }); setNote(""); setImpNote(""); q.reload(); setToast(msg); });
  const d = q.data;
  if (!d) return <Shell title="نامه‌ی معاونت"><ErrorBanner error={q.error} /></Shell>;
  const nn = n ?? { signed: d.notice.signed, sent: d.notice.sent, ref: d.notice.ref ?? "" };
  const live = ["registered", "short_review", "short_returned"].includes(d.status);
  const fileBtn = (docId?: string | null) => docId ? <Button size="sm" variant="ghost" onClick={() => open.run(docId)}>نمایش</Button> : <Chip>بارگذاری نشده</Chip>;
  return (
    <Shell title={<div><Link href="/vp-letters" className="t-small">معرفی‌نامه‌های معاونت</Link><h1 className="t-h1">نامه‌ی {d.letter_no} — {d.org?.legal_name ?? "شرکت ثبت‌نام نکرده"}</h1></div>} action={<Chip tone={d.status === "rejected" ? "danger" : d.status === "started" ? "success" : "info"}>{VP_STATUS_FA[d.status]}</Chip>}>
      <div className="stack">
        <div className="grid-2" style={{ alignItems: "start" }}>
          <Card title="نامه">
            <KV rows={[["شناسه‌ی ملی", <span className="ltr" key="n">{d.national_id}</span>], ["خدمت", SERVICE_FA[d.service]], ["مبلغ", toman(d.amount_rials)], ["تاریخ نامه", jdate(d.letter_date)],
              ["نوع تأمین", d.mode === "specified" ? "تضامین مشخص — پرونده‌ی کوتاه" : "حد اعتباری صندوق"], ["بهبوددهنده", d.improver_required ? `لازم${d.improver_note ? ` — ${d.improver_note}` : ""}` : "لازم نیست"],
              ["ثبت", jdatetime(d.created_at)], ["تصویر نامه", fileBtn(d.letter_document_id)]]} />
          </Card>
          <Card title="مسیر">
            <KV rows={[
              ...(d.mode === "limit" ? [["حد اعتباری شرکت", d.limit_valid ? "معتبر" : "هنوز صادر نشده"] as [string, string]] : [["پرونده‌ی کوتاه", d.short_approved_at ? `تأیید ${jdate(d.short_approved_at)}` : d.short_submitted_at ? `ارسال ${jdate(d.short_submitted_at)}` : "ارسال نشده"] as [string, string]]),
              ...(d.improver_required ? [["مهلت بهبوددهنده", d.improver_deadline ? jdate(d.improver_deadline) : "شروع نشده"] as [string, string]] : []),
              ["آغاز درخواست", d.service_request ? <Link key="sr" href={`/service-requests/${d.service_request.id}`}>{d.service_request.request_no}</Link> : d.can_start ? "شرکت می‌تواند آغاز کند" : "—"],
            ]} />
            {d.reject_reason && <Banner tone="danger">{d.reject_reason}</Banner>}
            {d.cancel_reason && <Banner tone="neutral">لغو: {d.cancel_reason}</Banner>}
          </Card>
        </div>
        {d.mode === "specified" && (
          <Card title="پرونده‌ی کوتاه" highlight={d.status === "short_review"}>
            <ul className="list">{VP_DOCS.map(([k, title]) => <li key={k}><span className="grow">{title}{d.short_docs[k] ? <div className="t-small t-muted">{d.files[d.short_docs[k]]}</div> : null}</span>{fileBtn(d.short_docs[k])}</li>)}</ul>
            {d.status === "short_review" && can && (
              <div className="stack" style={{ marginTop: 10 }}>
                <TextArea label="پیام به شرکت (برای برگشت)" rows={2} value={note} onValue={setNote} />
                <ErrorBanner error={post.error} />
                <div className="row">
                  <Button busy={post.busy} onClick={() => post.run("short", { decision: "approve" }, "پرونده‌ی کوتاه تأیید شد")}>تأیید پرونده‌ی کوتاه</Button>
                  <Button variant="outline" busy={post.busy} disabled={note.trim().length < 5} onClick={() => post.run("short", { decision: "return", note: note.trim() }, "برای رفع نقص برگشت")}>بازگرداندن برای رفع نقص</Button>
                </div>
              </div>
            )}
            {d.short_note && d.status === "short_returned" && <Banner tone="warning">برگشت داده شد: {d.short_note}</Banner>}
          </Card>
        )}
        {d.improver_required && (
          <Card title="بهبوددهنده‌ی اعتباری" highlight={d.improver_status === "submitted"}>
            {d.improver ? <KV rows={[["نام", d.improver.name], ["شناسه یا کد ملی", <span className="ltr" key="i">{d.improver.nid}</span>], ["نوع", KIND[d.improver.kind] ?? d.improver.kind], ["تعهدنامه یا ضمانت‌نامه", fileBtn(d.improver.document_id)]]} /> : <p className="t-muted">هنوز معرفی نشده است.</p>}
            <div style={{ marginTop: 8 }}><Chip tone={d.improver_status === "accepted" ? "success" : d.improver_status === "submitted" ? "warning" : "neutral"}>{{ none: "معرفی نشده", submitted: "در انتظار بررسی", accepted: "پذیرفته شد", returned: "برگشت داده شد" }[d.improver_status]}</Chip></div>
            {d.improver_status === "submitted" && live && can && (
              <div className="stack" style={{ marginTop: 10 }}>
                <TextArea label="پیام به شرکت (برای برگشت)" rows={2} value={impNote} onValue={setImpNote} />
                <div className="row">
                  <Button busy={post.busy} onClick={() => post.run("improver", { decision: "accept" }, "بهبوددهنده پذیرفته شد")}>پذیرش بهبوددهنده</Button>
                  <Button variant="outline" busy={post.busy} disabled={impNote.trim().length < 5} onClick={() => post.run("improver", { decision: "return", note: impNote.trim() }, "برگشت داده شد")}>بازگرداندن</Button>
                </div>
              </div>
            )}
            {d.improver_note_fund && <p className="t-small t-muted">پیام پیشین صندوق: {d.improver_note_fund}</p>}
          </Card>
        )}
        {d.status === "rejected" && (
          <Card title="اعلام رد به معاونت" highlight={!d.notice.closed_at}>
            <p>{d.org?.legal_name ?? d.national_id} بهبوددهنده‌ی اعتباری را در مهلت معرفی نکرد. درخواست در سامانه رد و به شرکت اطلاع داده شد. برای نامه‌ی {d.letter_no}:</p>
            <div className="stack">
              <Check checked={nn.signed} disabled={!!d.notice.closed_at} onValue={(v) => setN({ ...nn, signed: v })}>رد درخواست را در سامانه‌ی داخلی به امضای مدیرعامل صندوق رساندم</Check>
              <Check checked={nn.sent} disabled={!!d.notice.closed_at} onValue={(v) => setN({ ...nn, sent: v })}>رد درخواست را از طریق «سامانه‌ی خدمت» به معاونت علمی و فناوری اعلام کردم</Check>
              <TextInput label="شماره‌ی نامه در سامانه‌ی خدمت" value={nn.ref} disabled={!!d.notice.closed_at} onValue={(v) => setN({ ...nn, ref: v })} />
              <ErrorBanner error={post.error} />
              {d.notice.closed_at ? <Chip tone="success">انجام شد — {jdatetime(d.notice.closed_at)}</Chip> : has("analyst", "credit_manager", "fund_manager") && (
                <div className="row">
                  <Button busy={post.busy} disabled={!(nn.signed && nn.sent && nn.ref.trim())} onClick={() => post.run("notice", { signed: nn.signed, sent: nn.sent, ref: nn.ref.trim() }, "وظیفه بسته شد")}>بستن وظیفه</Button>
                  <Button variant="ghost" busy={post.busy} onClick={() => post.run("notice", { signed: nn.signed, sent: nn.sent, ref: nn.ref.trim() || null }, "ذخیره شد")}>ذخیره</Button>
                </div>
              )}
            </div>
          </Card>
        )}
        {live && can && (
          <Card title="لغو نامه">
            <TextInput label="دلیل (برای شرکت)" value={cancelR} onValue={setCancelR} placeholder="مثلاً نامه از سوی معاونت اصلاح شد" />
            <Button variant="danger" size="sm" busy={post.busy} disabled={cancelR.trim().length < 5} onClick={() => post.run("cancel", { reason: cancelR.trim() }, "نامه لغو شد")}>لغو نامه</Button>
          </Card>
        )}
      </div>
      <Toast message={toast} onDone={() => setToast(null)} />
    </Shell>
  );
}
