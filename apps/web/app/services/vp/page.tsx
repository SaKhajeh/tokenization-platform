"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useAction, useApi, useQuery, useStepUp, ErrorBanner } from "@tp/client/react";
import { Banner, Button, Card, Chip, KV, Select, TextInput, Toast, fa, jdate, toman } from "@tp/ui";
import { IMPROVER_KINDS, VP_DOCS, VP_STATUS_FA, type VpStatus } from "@tp/domain/vp";
import { Shell } from "@/components/Shell";
import { FilePick } from "@/components/FilePick";
import { useMe } from "@/lib/me";
import { SERVICE_FA, type ServiceKind } from "@/lib/services";

interface Letter {
  id: string; letter_no: string; letter_date: string; service: ServiceKind; amount_rials: string; mode: "limit" | "specified"; improver_required: boolean; improver_note: string | null;
  status: VpStatus; short_docs: Record<string, string>; short_submitted_at: string | null; short_note: string | null; short_approved_at: string | null;
  improver: { name: string; nid: string; kind: string } | null; improver_status: "none" | "submitted" | "accepted" | "returned"; improver_note_fund: string | null; improver_deadline: string | null;
  reject_reason: string | null; cancel_reason: string | null; limit_valid: boolean; can_start: boolean; service_request: { id: string; request_no: string; status: string } | null; has_letter: boolean;
}
const KIND = Object.fromEntries(IMPROVER_KINDS);
const TONE: Record<VpStatus, "info" | "warning" | "success" | "danger" | "neutral"> = { registered: "info", short_review: "warning", short_returned: "danger", started: "success", rejected: "danger", cancelled: "neutral" };

/** Letters of the Vice Presidency for Science and Technology (doc 09 S28): the fund registers the letter; the company follows its path here. */
export default function VpPage() {
  const api = useApi();
  const { org } = useMe();
  const q = useQuery(org ? "vp-letters" : null, () => api.get<Letter[]>("/vp-letters"));
  const live = q.data?.filter((l) => !["cancelled"].includes(l.status)) ?? [];
  return (
    <Shell title="معرفی‌نامه‌ی معاونت علمی">
      <div className="stack">
        <ErrorBanner error={q.error} />
        {live.map((l) => <LetterCard key={l.id} l={l} reload={q.reload} />)}
        <Card title="چگونه کار می‌کند">
          <p>اگر معاونت علمی و فناوری ریاست جمهوری شرکت شما را برای خدمتی به صندوق معرفی کند، نامه را معاونت مستقیم به صندوق می‌فرستد. کارشناس صندوق مشخصات نامه را برای شناسه‌ی ملی شرکت ثبت می‌کند و فرایند در همین صفحه نمایش داده می‌شود؛ لازم نیست نامه را خودتان بارگذاری کنید.</p>
          <ul>
            <li>خدمت و مبلغ طبق نامه است؛ صندوق عامل است و فقط کارمزد خدمات می‌گیرد.</li>
            <li>اگر نامه با «حد اعتباری صندوق» باشد، پرونده‌ی اعتباری تشکیل می‌دهید؛ اگر تضامین در نامه مشخص باشد، فقط مدارک پرونده‌ی کوتاه لازم است.</li>
            <li>اگر نامه بهبوددهنده‌ی اعتباری خواسته باشد، یک ماه برای معرفی آن فرصت دارید.</li>
          </ul>
        </Card>
        {q.data && !live.length && <Banner tone="info">برای شرکت شما معرفی‌نامه‌ای ثبت نشده است. اگر نامه صادر شده ولی اینجا نمی‌بینید، <Link href="/tickets">درخواست پشتیبانی</Link> ثبت کنید.</Banner>}
      </div>
    </Shell>
  );
}

function LetterCard({ l, reload }: { l: Letter; reload: () => void }) {
  const api = useApi();
  const stepUp = useStepUp();
  const router = useRouter();
  const { org } = useMe();
  const role = org?.my_role ?? "";
  const canEdit = ["org_admin", "preparer", "approver"].includes(role), canSend = ["org_admin", "approver"].includes(role);
  const [docs, setDocs] = useState<Record<string, string>>(l.short_docs);
  const [names, setNames] = useState<Record<string, string>>({});
  const [imp, setImp] = useState({ name: "", nid: "", kind: "", document_id: "" });
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => setDocs(l.short_docs), [l.short_docs]);
  const view = useAction(async () => { const r = await api.get<{ url: string }>(`/vp-letters/${l.id}/letter/view`); window.open(r.url, "_blank", "noopener"); });
  const saveDoc = useAction(async (_k, key: string, id: string, name: string) => {
    const next = { ...docs, [key]: id };
    await api.put(`/vp-letters/${l.id}/short`, { docs: next }); setDocs(next); setNames({ ...names, [key]: name });
  });
  const send = useAction(async (idem) => { await stepUp("POST", `/vp-letters/${l.id}/short/submit`, {}, { idem, title: "ارسال پرونده‌ی کوتاه", summary: <span>امضای مدیران با رمز یکبارمصرف؛ امضای دیجیتال جیبیت پس از آماده‌شدن جایگزین می‌شود.</span> }); reload(); setToast("پرونده‌ی کوتاه ارسال شد"); });
  const sendImp = useAction(async (idem) => { await api.post(`/vp-letters/${l.id}/improver`, imp, { idem }); reload(); setToast("بهبوددهنده ثبت شد؛ صندوق آن را بررسی می‌کند"); });
  const start = useAction(async (idem) => { const r = await api.post<{ service_request_id: string }>(`/vp-letters/${l.id}/start`, {}, { idem }); router.push(`/services/requests/${r.service_request_id}`); });
  const spec = l.mode === "specified";
  const shortOpen = spec && ["registered", "short_returned"].includes(l.status) && !l.short_approved_at;
  const done = VP_DOCS.filter(([k]) => docs[k]).length;
  const impOpen = l.improver_required && ["registered", "short_review", "short_returned"].includes(l.status) && ["none", "returned"].includes(l.improver_status);
  const groups = [...new Set(VP_DOCS.map((d) => d[2]))];

  return (
    <>
      <Card title={`نامه‌ی ${l.letter_no}`} highlight action={<Chip tone={TONE[l.status]}>{VP_STATUS_FA[l.status]}</Chip>}>
        <KV rows={[["خدمت", SERVICE_FA[l.service]], ["مبلغ", toman(l.amount_rials)], ["تاریخ نامه", jdate(l.letter_date)],
          ["نوع تأمین", spec ? "با تضامین مشخص (طبق نامه)" : "با حد اعتباری صندوق"],
          ["بهبوددهنده‌ی اعتباری", l.improver_required ? (l.improver_deadline ? `لازم است — مهلت تا ${jdate(l.improver_deadline)}` : `لازم است — مهلت یک ماه از ${spec ? "ارسال پرونده‌ی کوتاه" : "اعلام حد اعتباری"}`) : "لازم نیست"]]} />
        {l.has_letter && <div style={{ marginTop: 8 }}><Button size="sm" variant="ghost" busy={view.busy} onClick={() => view.run()}>مشاهده‌ی نامه</Button></div>}
        <p className="t-small t-muted">نامه را کارشناس صندوق ثبت کرده است؛ صندوق عامل است و فقط کارمزد خدمات دریافت می‌کند.</p>
        {l.status === "rejected" && <Banner tone="danger"><b>درخواست رد شد.</b> {l.reject_reason} صندوق رد درخواست را به معاونت علمی و فناوری اعلام می‌کند. برای معرفی دوباره با معاونت هماهنگ کنید.</Banner>}
      </Card>

      {l.improver_required && !["rejected", "cancelled"].includes(l.status) && (
        <Card title="بهبوددهنده‌ی اعتباری">
          {impOpen ? (
            <div className="stack">
              {l.improver_status === "returned" && <Banner tone="danger">بهبوددهنده‌ی قبلی پذیرفته نشد: {l.improver_note_fund}</Banner>}
              {l.improver_deadline
                ? <Banner tone="warning"><b>مهلت معرفی: {jdate(l.improver_deadline)}</b>{l.improver_note ? ` — طبق نامه: ${l.improver_note}` : ""}. اگر تا این تاریخ معرفی نشود، درخواست رد و به معاونت اعلام می‌شود.</Banner>
                : <Banner tone="info">مهلت یک‌ماهه هنوز شروع نشده است؛ از {spec ? "ارسال پرونده‌ی کوتاه" : "اعلام نتیجه‌ی حد اعتباری"} شمرده می‌شود. می‌توانید از همین حالا بهبوددهنده را معرفی کنید.{l.improver_note ? ` طبق نامه: ${l.improver_note}` : ""}</Banner>}
              <div className="fieldset-grid">
                <TextInput label="نام بهبوددهنده" value={imp.name} onValue={(v) => setImp({ ...imp, name: v })} disabled={!canEdit} />
                <TextInput label="شناسه یا کد ملی بهبوددهنده" ltr digits value={imp.nid} onValue={(v) => setImp({ ...imp, nid: v })} disabled={!canEdit} />
                <Select label="نوع بهبوددهنده" value={imp.kind} onValue={(v) => setImp({ ...imp, kind: v })} options={IMPROVER_KINDS} placeholder="انتخاب کنید" disabled={!canEdit} />
              </div>
              <div className="row"><span>تعهدنامه یا ضمانت‌نامه‌ی بهبوددهنده (با مهر و امضا)</span>
                {imp.document_id ? <Chip tone="success">بارگذاری شد</Chip> : null}
                {canEdit && <FilePick size="sm" label={imp.document_id ? "جایگزینی" : "انتخاب فایل"} category="case_document" onUploaded={(id) => setImp({ ...imp, document_id: id })} />}
              </div>
              <ErrorBanner error={sendImp.error} />
              {canEdit && <Button busy={sendImp.busy} disabled={imp.name.trim().length < 2 || !/^\d{10,11}$/.test(imp.nid) || !imp.kind || !imp.document_id} onClick={() => sendImp.run()}>ثبت بهبوددهنده</Button>}
            </div>
          ) : (
            <>
              <KV rows={[["نام", l.improver?.name ?? "—"], ["شناسه یا کد ملی", <span className="ltr" key="n">{l.improver?.nid ?? "—"}</span>], ["نوع", KIND[l.improver?.kind ?? ""] ?? "—"]]} />
              <div style={{ marginTop: 8 }}><Chip tone={l.improver_status === "accepted" ? "success" : "info"}>{l.improver_status === "accepted" ? "پذیرفته شد" : "در بررسی صندوق"}</Chip></div>
            </>
          )}
        </Card>
      )}

      {!["rejected", "cancelled"].includes(l.status) && (
        <Card title={spec ? "پرونده‌ی کوتاه" : "پرونده و حد اعتباری"}>
          {l.status === "started" && l.service_request ? (
            <div className="stack"><p>درخواست {SERVICE_FA[l.service]} ({l.service_request.request_no}) آغاز شده است.</p><div><Link className="btn btn-primary" href={`/services/requests/${l.service_request.id}`}>پیگیری درخواست</Link></div></div>
          ) : l.can_start ? (
            <div className="stack">
              <p>{spec ? "پرونده‌ی کوتاه تأیید شد." : "حد اعتباری معتبر است."} درخواست با خدمت و مبلغ معرفی‌نامه آماده‌ی تکمیل است؛ نامه‌ی درخواست لازم نیست و مستقیم به کاربرگ می‌روید.</p>
              <ErrorBanner error={start.error} />
              {canEdit && <Button busy={start.busy} onClick={() => start.run()}>شروع درخواست معرفی‌شده</Button>}
            </div>
          ) : spec ? (
            <div className="stack">
              {l.short_approved_at ? <Banner tone="success">پرونده‌ی کوتاه تأیید شد.{l.improver_required && l.improver_status !== "accepted" ? " پس از پذیرش بهبوددهنده درخواست را آغاز می‌کنید." : ""}</Banner>
                : l.status === "short_review" ? <Banner tone="info">پرونده‌ی کوتاه ارسال شده و در دست بررسی است.</Banner>
                : <>
                  <Banner tone="info">تضامین در نامه مشخص است؛ تشکیل پرونده‌ی اعتباری و تعیین حد لازم نیست. فقط مدارک پرونده‌ی کوتاه را بارگذاری کنید.</Banner>
                  {l.status === "short_returned" && <Banner tone="danger"><b>پیام صندوق:</b> {l.short_note}</Banner>}
                </>}
              {groups.map((g) => (
                <div key={g}>
                  <h3 className="t-h3 sec">مدارک {g === "حساب" ? "حساب بانکی" : g}</h3>
                  <ul className="list">{VP_DOCS.filter((d) => d[2] === g).map(([k, title]) => (
                    <li key={k}><span className="grow">{title}{names[k] ? <div className="t-small t-muted">{names[k]}</div> : null}</span>
                      {docs[k] ? <Chip tone="success">بارگذاری شد</Chip> : <Chip>بارگذاری نشده</Chip>}
                      {shortOpen && canEdit && <FilePick size="sm" label={docs[k] ? "جایگزینی" : "انتخاب فایل"} category="case_document" onUploaded={(id, f) => saveDoc.run(k, id, f.name)} />}
                    </li>
                  ))}</ul>
                </div>
              ))}
              <ErrorBanner error={saveDoc.error ?? send.error} />
              {shortOpen && <>
                <p className="t-small t-muted">{fa(done)} از {fa(VP_DOCS.length)} مدرک بارگذاری شده است. امضای مدیران با رمز یکبارمصرف تأییدکننده انجام می‌شود (امضای دیجیتال جیبیت پس از آماده‌شدن جایگزین می‌شود).{l.improver_required && !l.improver_deadline ? " با ارسال، مهلت یک‌ماهه‌ی بهبوددهنده شروع می‌شود." : ""}</p>
                {canSend ? <Button busy={send.busy} disabled={done < VP_DOCS.length} onClick={() => send.run()}>ارسال پرونده‌ی کوتاه</Button> : <p className="t-small t-muted">ارسال با مدیر یا تأییدکننده‌ی شرکت است.</p>}
              </>}
            </div>
          ) : (
            <div className="stack">
              <Banner tone="info">این خدمت با حد اعتباری صندوق است؛ ابتدا پرونده‌ی اعتباری شرکت تشکیل و حد تعیین می‌شود. مدارک ثبتی و مالی در همان پرونده بارگذاری می‌شوند.</Banner>
              {l.limit_valid && l.improver_required && <Banner tone="warning">حد اعتباری معتبر است؛ پس از پذیرش بهبوددهنده درخواست را آغاز می‌کنید.</Banner>}
              <div><Link className="btn btn-outline" href="/case">پرونده و حد اعتباری</Link></div>
            </div>
          )}
        </Card>
      )}
      <Toast message={toast} onDone={() => setToast(null)} />
    </>
  );
}
