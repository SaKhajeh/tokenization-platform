"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useAction, useApi, useQuery, ErrorBanner } from "@tp/client/react";
import { Button, Card, Check, Chip, Empty, JalaliDateInput, Select, Tabs, TextInput, jdate, latin, tomanShort } from "@tp/ui";
import { VP_STATUS_FA, type VpStatus } from "@tp/domain/vp";
import { Shell } from "@/components/Shell";
import { StaffUpload } from "@/components/StaffUpload";
import { useStaff } from "@/lib/me";
import { SERVICES, SERVICE_FA, type ServiceKind } from "@/lib/services";

interface Row { id: string; national_id: string; legal_name: string | null; letter_no: string; service: ServiceKind; amount_rials: string; mode: string; status: VpStatus; improver_required: boolean; improver_status: string; improver_deadline: string | null; short_review: boolean; notice_open: boolean; created_at: string }
const TONE: Record<VpStatus, "info" | "warning" | "success" | "danger" | "neutral"> = { registered: "info", short_review: "warning", short_returned: "neutral", started: "success", rejected: "danger", cancelled: "neutral" };

/** Letters of the Vice Presidency for Science and Technology (doc 09 S28): register a letter; what needs the fund; all. */
export default function VpLetters() {
  const api = useApi();
  const router = useRouter();
  const { has, can: cap } = useStaff();
  const can = cap("vp.letters");
  const [tab, setTab] = useState<"todo" | "live" | "all" | "new">("todo");
  const q = useQuery("vp-letters", () => api.get<Row[]>("/admin/vp-letters"));
  const [f, setF] = useState({ national_id: "", letter_no: "", letter_date: "", service: "growth", amount: "", mode: "limit", contract: "jo'ale", guarantor: "yes", improver: false, improver_note: "", doc: "", docName: "" });
  const save = useAction(async (idem) => {
    const r = await api.post<{ id: string }>("/admin/vp-letters", {
      national_id: latin(f.national_id).replace(/\D/g, ""), letter_no: f.letter_no.trim(), letter_date: f.letter_date, service: f.service,
      amount_rials: (BigInt(latin(f.amount).replace(/\D/g, "") || "0") * 10n).toString(), mode: f.mode, improver_required: f.improver, improver_note: f.improver_note.trim() || null, letter_document_id: f.doc, contract_type: f.contract, with_guarantor: f.guarantor === "yes",
    }, { idem });
    router.push(`/vp-letters/${r.id}`);
  });
  const todo = (r: Row) => r.short_review || r.improver_status === "submitted" || r.notice_open;
  const rows = (q.data ?? []).filter((r) => tab === "todo" ? todo(r) : tab === "live" ? ["registered", "short_review", "short_returned"].includes(r.status) : true);
  const ok = /^\d{11}$/.test(latin(f.national_id).replace(/\D/g, "")) && f.letter_no.trim() && f.letter_date && Number(latin(f.amount).replace(/\D/g, "")) > 0 && f.doc;
  return (
    <Shell title="معرفی‌نامه‌های معاونت علمی و فناوری">
      <div className="stack">
        <Tabs tabs={[["todo", "کار صندوق"], ["live", "در جریان"], ["all", "همه"], ...(can ? [["new", "ثبت نامه‌ی تازه"] as ["new", string]] : [])]} value={tab} onChange={setTab} />
        {tab === "new" ? (
          <Card title="مشخصات نامه">
            <p className="t-small t-muted">نامه‌ی رسیده از معاونت را برای شناسه‌ی ملی شرکت ثبت کنید. شرکت (اگر ثبت‌نام کرده یا بعداً ثبت‌نام کند) فرایند را در سامانه می‌بیند و نامه را خودش بارگذاری نمی‌کند.</p>
            <div className="fieldset-grid">
              <TextInput label="شناسه‌ی ملی شرکت" ltr digits value={f.national_id} onValue={(v) => setF({ ...f, national_id: v })} />
              <TextInput label="شماره‌ی نامه" value={f.letter_no} onValue={(v) => setF({ ...f, letter_no: v })} />
              <JalaliDateInput label="تاریخ نامه" value={f.letter_date} onValue={(v) => setF({ ...f, letter_date: v })} />
              <Select label="خدمت" value={f.service} onValue={(v) => setF({ ...f, service: v })} options={SERVICES.filter((s) => s !== "internal" && s !== "debt").map((s) => [s, SERVICE_FA[s]])} />
              <TextInput label="مبلغ (تومان)" ltr digits value={f.amount} onValue={(v) => setF({ ...f, amount: v })} />
              <Select label="نوع تأمین طبق نامه" value={f.mode} onValue={(v) => setF({ ...f, mode: v })} options={[["limit", "با حد اعتباری صندوق — فرایند تعیین حد"], ["specified", "با تضامین مشخص — پرونده‌ی کوتاه، بدون حد"]]} />
              {f.service !== "guarantee" && <>
                <Select label="نوع قرارداد طبق نامه" value={f.contract} onValue={(v) => setF({ ...f, contract: v })} options={[["jo'ale", "جعاله"], ["qard", "قرض‌الحسنه"]]} />
                <Select label="ضامن" value={f.guarantor} onValue={(v) => setF({ ...f, guarantor: v })} options={[["yes", "با ضامن"], ["no", "بدون ضامن"]]} />
              </>}
            </div>
            <Check checked={f.improver} onValue={(v) => setF({ ...f, improver: v })}>بهبوددهنده‌ی اعتباری لازم است (مهلت یک ماه)</Check>
            {f.improver && <TextInput label="شرط بهبوددهنده طبق نامه" value={f.improver_note} onValue={(v) => setF({ ...f, improver_note: v })} placeholder="مثلاً ضمانت بانکی معادل ۳۰٪ مبلغ" />}
            <div className="row" style={{ margin: "10px 0" }}><span>تصویر نامه‌ی معاونت</span>{f.doc ? <Chip tone="success">{f.docName}</Chip> : null}
              <StaffUpload urlPath="/admin/vp-letters/upload-url" completePath="/admin/vp-letters/upload-complete" label={f.doc ? "جایگزینی" : "انتخاب فایل"} onUploaded={(id, file) => setF({ ...f, doc: id, docName: file.name })} />
            </div>
            <ErrorBanner error={save.error} />
            <Button busy={save.busy} disabled={!ok} onClick={() => save.run()}>ثبت و اطلاع به شرکت</Button>
            <p className="t-small t-muted">با ثبت، پیامک برای مدیر، تأییدکننده و تهیه‌کننده‌ی شرکت فرستاده می‌شود.{f.improver ? ` مهلت یک‌ماهه‌ی بهبوددهنده از ${f.mode === "limit" ? "اعلام نتیجه‌ی حد اعتباری" : "ارسال پرونده‌ی کوتاه"} شمرده می‌شود.` : ""}</p>
          </Card>
        ) : <>
          <ErrorBanner error={q.error} />
          {q.data && !rows.length && <Empty title="موردی نیست" />}
          {!!rows.length && (
            <Card>
              <table className="table">
                <thead><tr><th>نامه</th><th>شرکت</th><th>خدمت</th><th>مبلغ</th><th>نوع</th><th>بهبوددهنده</th><th>وضعیت</th></tr></thead>
                <tbody>{rows.map((r) => (
                  <tr key={r.id}>
                    <td><Link href={`/vp-letters/${r.id}`}>{r.letter_no}</Link></td>
                    <td>{r.legal_name ?? <span className="t-muted">ثبت‌نام نکرده — <span className="ltr">{r.national_id}</span></span>}</td>
                    <td>{SERVICE_FA[r.service]}</td><td>{tomanShort(r.amount_rials)}</td><td>{r.mode === "specified" ? "تضامین مشخص" : "حد صندوق"}</td>
                    <td className="t-small">{!r.improver_required ? "—" : r.improver_status === "accepted" ? "پذیرفته شد" : r.improver_status === "submitted" ? "در بررسی" : r.improver_deadline ? `مهلت ${jdate(r.improver_deadline)}` : "لازم"}</td>
                    <td><Chip tone={TONE[r.status]}>{r.notice_open ? "رد — اعلام به معاونت" : r.short_review ? "پرونده‌ی کوتاه در بررسی" : VP_STATUS_FA[r.status]}</Chip></td>
                  </tr>
                ))}</tbody>
              </table>
            </Card>
          )}
        </>}
      </div>
    </Shell>
  );
}
