"use client";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useAction, useApi, useQuery, useStepUp, ErrorBanner } from "@tp/client/react";
import { Banner, Button, Card, Check, Chip, ContractText, KV, Select, TextArea, TextInput, Toast, fa, jdate, latin, type ContractBlock } from "@tp/ui";
import { SOURCE_FA, type FieldSource } from "@tp/domain/contracts";
import { INSTALMENTS_FA, type ContractRules, type InstalmentMode } from "@tp/domain/contractTypes";
import { Shell } from "@/components/Shell";
import { StaffUpload } from "@/components/StaffUpload";
import { Changes, TextEditor, type Paragraph, type TextChange, type TextEdit } from "@/components/TextEditor";
import { useStaff } from "@/lib/me";

interface Version { version: number; title: string; rules: ContractRules; fields: { label: string; source: FieldSource; known: boolean }[] }
interface Open extends Version { status: "draft" | "review"; revision: number; note: string | null; return_note: string | null; editors: string[]; submitter: string | null; compared_to: { id: string; title: string; version: number; rules: ContractRules } | null; changes: TextChange[]; fields_gone: string[]; fields_new: string[]; problems: string[]; warnings: string[] }
interface D { id: string; base_title: string; builtin: boolean; retired: boolean; lending: boolean; default_for: string[]; versions: { version: number; title: string; status: string; note: string | null; approver: string | null; approved_at: string | null }[]; in_force: Version | null; open: Open | null }

const ruleRows = (r: ContractRules): [string, string][] => [
  ["قسط‌ها", INSTALMENTS_FA[r.instalments]],
  ["حال‌کردن کل بدهی", r.call_after_months ? `با بیش از ${fa(r.call_after_months)} ماه تأخیر در یک قسط` : "از نخستین قسط پرداخت‌نشده"],
  ["رضایت ضامنین برای تغییر قسط‌ها", r.guarantors_consented ? "در متن قرارداد داده شده است" : "هر بار کتبی لازم است"],
  ["پرداخت دیرهنگام", r.late_payment === "pro_rata" ? "به نسبت میان قسط و وجه التزام" : "ابتدا قسط‌های معوق، سپس وجه التزام"],
];

/** The Word file of a version, with its blanks. */
function WordFile({ id, version, children }: { id: string; version: number; children: React.ReactNode }) {
  const api = useApi();
  const go = useAction(async () => { window.location.href = (await api.get<{ url: string }>(`/admin/contract-types/${id}/versions/${version}/file`)).url; });
  return <><Button size="sm" variant="outline" busy={go.busy} onClick={() => go.run()}>{children}</Button><ErrorBanner error={go.error} /></>;
}

function Rules({ value, onValue }: { value: ContractRules; onValue: (r: ContractRules) => void }) {
  return <div className="stack">
    <div className="fieldset-grid">
      <Select label="قسط‌ها" value={value.instalments} onValue={(v) => onValue({ ...value, instalments: v as InstalmentMode })} options={(Object.keys(INSTALMENTS_FA) as InstalmentMode[]).map((k) => [k, INSTALMENTS_FA[k]])} />
      <TextInput label="حال‌کردن کل بدهی پس از چند ماه تأخیر" ltr digits value={String(value.call_after_months)} onValue={(v) => onValue({ ...value, call_after_months: Math.min(12, Number(latin(v).replace(/\D/g, "") || "0")) })} hint="۰ یعنی از نخستین قسط پرداخت‌نشده؛ حداکثر ۱۲" />
      <Select label="پرداخت دیرهنگام" value={value.late_payment} onValue={(v) => onValue({ ...value, late_payment: v as ContractRules["late_payment"] })} options={[["debt_first", "ابتدا قسط‌های معوق، سپس وجه التزام"], ["pro_rata", "به نسبت میان قسط و وجه التزام"]]} />
    </div>
    <Check checked={value.guarantors_consented} onValue={(v) => onValue({ ...value, guarantors_consented: v })}>ضامنین و وثیقه‌گذاران در متن همین قرارداد با تغییر بعدی قسط‌ها موافقت کرده‌اند</Check>
  </div>;
}

/** One contract type (doc 10 C22): its text and rules in force, and the change being prepared or approved. */
export default function ContractTypePage() {
  const { id } = useParams<{ id: string }>();
  const api = useApi();
  const router = useRouter();
  const stepUp = useStepUp();
  const { me, can } = useStaff();
  const base = `/admin/contract-types/${id}`;
  const q = useQuery(`ctype:${id}`, () => api.get<D>(base));
  const d = q.data, o = d?.open ?? null;
  const [view, setView] = useState<number | null>(null);
  const [edit, setEdit] = useState(false);
  const shown = view ?? o?.version ?? d?.in_force?.version ?? null;
  const text = useQuery(shown ? `ctext:${id}:${shown}:${shown === o?.version ? o.revision : 0}` : null, () => api.get<{ version: number; revision: number; blocks: ContractBlock[]; paragraphs: Paragraph[] }>(`${base}/versions/${shown}/text`));
  // the text on screen stays until the next one arrives, so an open clause is not lost when the page refreshes
  const [words, setWords] = useState<typeof text.data>(undefined);
  useEffect(() => { if (text.data) setWords(text.data); }, [text.data]);
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [rules, setRules] = useState<ContractRules | null>(null);
  const [back, setBack] = useState("");
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => { if (o) { setTitle(o.title); setNote(o.note ?? ""); setRules(o.rules); } }, [o?.version, o?.status]); // eslint-disable-line react-hooks/exhaustive-deps
  const act = useAction(async (idem, m: string, path: string, body: object = {}, otp?: string) => {
    if (otp) await stepUp("POST", `${base}${path}`, body, { idem, title: otp }); else await api.post(`${base}${path}`, body, { idem });
    setBack(""); q.reload(); setToast(m);
  });
  const save = useAction(async () => { await api.put(`${base}/draft`, { revision: o!.revision, title: title.trim(), rules, note: note.trim() || null }); q.reload(); setToast("ذخیره شد"); });
  const para = useAction(async (idem, e: TextEdit) => { await api.post(`${base}/draft/edits`, { revision: words!.revision, edit: e }, { idem }); q.reload(); setToast("متن تغییر کرد"); return true; });
  const drop = useAction(async (idem) => { const r = await api.post<{ exists: boolean }>(`${base}/draft/discard`, {}, { idem }); if (r.exists) { setEdit(false); setView(null); q.reload(); } else router.push("/contract-types"); });
  if (!d) return <Shell title="نوع قرارداد"><ErrorBanner error={q.error} /></Shell>;
  const prepare = can("ctype.prepare"), approve = can("ctype.approve"), mine = !!o && !!me && o.editors.includes(me.id);
  const dirty = !!o && !!rules && (title.trim() !== o.title || (note.trim() || null) !== o.note || JSON.stringify(rules) !== JSON.stringify(o.rules));
  return (
    <Shell title={d.in_force?.title ?? o?.title ?? "نوع قرارداد"} action={d.retired ? <Chip>کنار گذاشته شد</Chip> : o ? <Chip tone="warning">{o.status === "review" ? "منتظر تأیید" : "در دست تهیه"}</Chip> : <Chip tone="success">در حال استفاده</Chip>}>
      <div className="stack">
        <ErrorBanner error={q.error ?? act.error ?? para.error ?? drop.error} />
        {o && (
          <Card title={`نسخه‌ی ${fa(o.version)} — ${o.status === "review" ? "برای تأیید مدیر صندوق" : "پیش‌نویس"}`} highlight>
            <div className="stack">
              {o.return_note && <Banner tone="danger"><b>برای اصلاح برگشت:</b> {o.return_note}</Banner>}
              {o.problems.map((p) => <Banner key={p} tone="danger">{p}</Banner>)}
              {o.warnings.map((p) => <Banner key={p} tone="warning">{p}</Banner>)}
              {o.status === "draft" && prepare && rules ? <>
                <div className="fieldset-grid"><TextInput label="عنوان" value={title} onValue={setTitle} /><TextInput label="چرا تغییر می‌کند؟" value={note} onValue={setNote} /></div>
                {d.lending && <><h3 className="t-h3">قواعد این قرارداد</h3><p className="t-small t-muted">سامانه طبق این قواعد کار می‌کند، نه طبق متن؛ هر دو را با هم تغییر دهید.</p><Rules value={rules} onValue={setRules} /></>}
                <ErrorBanner error={save.error} />
                <div><Button size="sm" busy={save.busy} disabled={!dirty || title.trim().length < 3} onClick={() => save.run()}>ذخیره‌ی عنوان و قواعد</Button></div>
                <h3 className="t-h3">متن</h3>
                <div className="row"><Button size="sm" variant="outline" onClick={() => { setView(null); setEdit(!edit); }}>{edit ? "بستن ویرایش" : "ویرایش متن در همین صفحه"}</Button><WordFile id={id} version={o.version}>دریافت Word برای ویرایش</WordFile>
                  <StaffUpload urlPath={`${base}/draft/upload-url`} completePath={`${base}/draft/upload-complete`} accept=".docx" label="بارگذاری Word ویرایش‌شده" onUploaded={() => { q.reload(); setToast("متن تازه جایگزین شد"); }} /></div>
                <p className="t-small t-muted">جای خالی را با گیومه بنویسید، مانند «نام شرکت». نام‌های آشنا را سامانه پر می‌کند و نام‌های تازه را کارشناس. بارگذاری Word، متن پیش‌نویس را جایگزین می‌کند.</p>
              </> : <>{o.note && <KV rows={[["دلیل تغییر", o.note]]} />}</>}
              {o.compared_to && <><h3 className="t-h3">تفاوت با «{o.compared_to.title}» (نسخه‌ی {fa(o.compared_to.version)})</h3>
                {d.lending && ruleRows(o.compared_to.rules).map(([k, was], i) => { const now = ruleRows(o.rules)[i][1]; return was === now ? null : <p key={k}><b>{k}:</b> <s className="t-muted">{was}</s> ← {now}</p>; })}
                {o.fields_new.length > 0 && <KV rows={[["جاهای خالی تازه", o.fields_new.join("، ")]]} />}
                {o.fields_gone.length > 0 && <KV rows={[["جاهای خالی حذف‌شده", o.fields_gone.join("، ")]]} />}
                <Changes list={o.changes} /></>}
              {o.status === "draft" && prepare && <div className="row"><Button busy={act.busy} disabled={o.problems.length > 0 || dirty} onClick={() => act.run("برای تأیید فرستاده شد", "/draft/submit")}>ارسال برای تأیید مدیر صندوق</Button>{!(d.builtin && o.version === 1) && <Button variant="ghost" busy={drop.busy} onClick={() => drop.run()}>دور انداختن پیش‌نویس</Button>}{dirty && <span className="t-small t-muted">ابتدا عنوان و قواعد را ذخیره کنید.</span>}</div>}
              {o.status === "review" && (approve && !mine ? <>
                {d.lending && <KV rows={ruleRows(o.rules)} />}
                <TextArea label="برای برگشت: چه چیزی باید اصلاح شود؟" rows={2} value={back} onValue={setBack} />
                <div className="row"><Button busy={act.busy} onClick={() => act.run("تأیید شد و از این پس به کار می‌رود", "/decision", { revision: o.revision, decision: "approve" }, "تأیید نوع قرارداد")}>تأیید با رمز یکبارمصرف</Button><Button variant="outline" busy={act.busy} disabled={back.trim().length < 3} onClick={() => act.run("برای اصلاح برگشت", "/decision", { revision: o.revision, decision: "return", note: back.trim() }, "برگرداندن نوع قرارداد")}>برگشت برای اصلاح</Button></div>
              </> : <p className="t-small t-muted">{mine && approve ? "شما این متن را تغییر داده‌اید؛ تأیید با همکار دیگری است." : `تأیید با مدیر صندوق است${o.submitter ? ` (ارسال: ${o.submitter})` : ""}.`}</p>)}
            </div>
          </Card>
        )}
        {d.in_force && <Card title={`در حال استفاده — نسخه‌ی ${fa(d.in_force.version)}`}><div className="stack">
          <KV rows={[["خدمت", d.base_title], ...(d.default_for.length ? [["پیش‌فرض", d.default_for.join("، ")] as [string, string]] : []), ...(d.lending ? ruleRows(d.in_force.rules) : [])]} />
          <div className="row">
            {prepare && !o && !d.retired && <Button size="sm" busy={act.busy} onClick={() => act.run("پیش‌نویس نسخه‌ی تازه ساخته شد", "/versions")}>تغییر متن یا قواعد</Button>}
            <WordFile id={id} version={d.in_force.version}>دریافت Word</WordFile>
            {approve && !d.builtin && <Button size="sm" variant="ghost" busy={act.busy} onClick={() => act.run(d.retired ? "دوباره در دسترس است" : "کنار گذاشته شد", "/retire", { retired: !d.retired })}>{d.retired ? "بازگرداندن به فهرست" : "کنار گذاشتن این نوع"}</Button>}
          </div>
          <p className="t-small t-muted">قراردادهایی که پیش‌تر ساخته شده‌اند، با نسخه‌ی زمان ساخت خود می‌مانند.</p>
        </div></Card>}
        {d.versions.length > 1 && <Card title="نسخه‌ها"><ul className="list">{d.versions.map((v) => <li key={v.version}><span className="grow">نسخه‌ی {fa(v.version)}<div className="t-small t-muted">{[v.approved_at && `تأیید ${v.approver ?? ""} در ${jdate(v.approved_at)}`, v.note].filter(Boolean).join(" · ")}</div></span><button type="button" className="linklike" onClick={() => { setEdit(false); setView(v.version); }}>دیدن متن</button></li>)}</ul></Card>}
        <ErrorBanner error={text.error} />
        {words && (edit && o?.status === "draft" && words.version === o.version
          ? <Card title="ویرایش متن"><TextEditor paragraphs={words.paragraphs} busy={para.busy} onEdit={async (e) => (await para.run(e)) === true} /></Card>
          : <Card title={`متن نسخه‌ی ${fa(words.version)} با مقدارهای نمونه`}><ContractText blocks={words.blocks} mark /></Card>)}
      </div>
      <Toast message={toast} onDone={() => setToast(null)} />
    </Shell>
  );
}
