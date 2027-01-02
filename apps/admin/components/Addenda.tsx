"use client";
import { useState } from "react";
import { useAction, useApi, useQuery, useStepUp, ErrorBanner } from "@tp/client/react";
import { Banner, Button, Card, Check, Chip, ContractText, JalaliDateInput, KV, TextArea, TextInput, fa, jdate, latin, toman, type ContractBlock } from "@tp/ui";
import { ADDENDUM_FA, type AddendumStatus } from "@tp/domain/addenda";
import { NewInstalments, exactItems, toT, type Inst } from "@/components/NewInstalments";
import { Slots } from "@/components/ContractDesk";
import { useStaff } from "@/lib/me";

type Clause = { op: "add"; text: string } | { op: "replace"; i: number; was: string; text: string } | { op: "remove"; i: number; was: string };
interface Para { i: number; text: string; locked: string[] }
export interface Addendum {
  id: string; seq: number; title: string; status: AddendumStatus; in_person: boolean; slots: { place: string | null; items: { date: string; from: string; to: string }[] } | null; slot_chosen: number | null; items: Inst[] | null; valid_to: string | null; document_id: string | null; signed_at: string | null; final_on: string | null; company_note: string | null;
  revision: number; reason: string; clauses: Clause[]; guarantors_ok: boolean; return_note: string | null; editors: string[]; prepared_by: string | null; preparer: string | null; approver: string | null;
}
interface Data {
  contract: { status: string }; loan: { remaining: string; pre_consent: boolean; blocked: string | null } | null; framework: { valid_to: string; status: string } | null; paragraphs: Para[]; addenda: Addendum[];
}
const TONE: Record<AddendumStatus, "neutral" | "warning" | "info" | "success" | "danger"> = { draft: "neutral", review: "warning", published: "info", signed: "warning", slot_pick: "info", in_person: "info", final: "success", declined: "danger", cancelled: "neutral" };
const OP: Record<Clause["op"], [string, "success" | "warning" | "danger"]> = { add: ["بند تازه", "success"], replace: ["جایگزین", "warning"], remove: ["حذف بند", "danger"] };

function What({ a }: { a: Pick<Addendum, "clauses" | "items" | "valid_to"> }) {
  return <>
    {a.clauses.length > 0 && <ol className="changes">{a.clauses.map((c, k) => <li key={k}><Chip tone={OP[c.op][1]}>{OP[c.op][0]}</Chip>{c.op !== "add" && <p className="was">{c.was}</p>}{c.op !== "remove" && <p className="now">{c.text}</p>}</li>)}</ol>}
    {a.items && <KV rows={a.items.map((r, i) => [`قسط تازه‌ی ${fa(i + 1)} — ${jdate(r.due)}`, toman(r.amount)])} />}
    {a.valid_to && <KV rows={[["پایان تازه‌ی قرارداد", jdate(a.valid_to)]]} />}
  </>;
}

function Form({ id, d, a, onDone, onClose }: { id: string; d: Data; a?: Addendum; onDone: (m: string) => void; onClose: () => void }) {
  const api = useApi();
  const [f, setF] = useState({ title: a?.title ?? "", reason: a?.reason ?? "", in_person: a?.in_person ?? true, consent: a?.guarantors_ok ?? false, valid_to: a?.valid_to ?? "" });
  const [clauses, setClauses] = useState<Clause[]>(a?.clauses ?? []);
  const [items, setItems] = useState<Inst[] | null>(a?.items ? a.items.map((r) => ({ due: r.due, amount: toT(r.amount) })) : null);
  const [find, setFind] = useState("");
  const [pick, setPick] = useState(false);
  const [open, setOpen] = useState<{ k: number | null; c: Clause } | null>(null); // the clause being written
  const save = useAction(async (idem) => {
    const body = {
      title: f.title.trim(), reason: f.reason.trim(), in_person: f.in_person, guarantors_ok: f.consent, valid_to: f.valid_to || null, items: items ? exactItems(items, d.loan!.remaining).exact : null,
      clauses: clauses.map((c) => (c.op === "add" ? { op: c.op, text: c.text } : c.op === "remove" ? { op: c.op, i: c.i } : { op: c.op, i: c.i, text: c.text })),
    };
    if (a) await api.put(`/admin/addenda/${a.id}`, { ...body, revision: a.revision }); else await api.post(`/admin/contracts/${id}/addenda`, body, { idem });
    onDone("پیش‌نویس الحاقیه ذخیره شد");
  });
  const used = new Set(clauses.map((c) => (c.op === "add" ? -1 : c.i)));
  const shown = d.paragraphs.filter((p) => !used.has(p.i) && (!find.trim() || latin(p.text).includes(latin(find.trim()))));
  const put = (c: Clause, k: number | null = null) => { setClauses(k === null ? [...clauses, c] : clauses.map((x, j) => (j === k ? c : x))); setOpen(null); setPick(false); setFind(""); };
  const locked = open && open.c.op !== "add" ? d.paragraphs.find((p) => p.i === (open.c as { i: number }).i)?.locked ?? [] : [];
  const ready = f.title.trim().length >= 3 && f.reason.trim().length >= 5 && !open && (clauses.length > 0 || items || f.valid_to) && (!items || (exactItems(items, d.loan!.remaining).ok && (d.loan!.pre_consent || f.consent)));
  return (
    <div className="stack">
      <TextInput label="موضوع الحاقیه" value={f.title} onValue={(v) => setF({ ...f, title: v })} />
      <TextArea label="دلیل (فقط همکاران صندوق می‌بینند)" rows={2} value={f.reason} onValue={(v) => setF({ ...f, reason: v })} />
      <section className="card stack" aria-label="تغییر بندها">
        <h3 className="t-h3">تغییر بندها</h3>
        {clauses.length > 0 && <ol className="changes">{clauses.map((c, k) => <li key={k}><Chip tone={OP[c.op][1]}>{OP[c.op][0]}</Chip>{c.op !== "add" && <p className="was">{c.was}</p>}{c.op !== "remove" && <p className="now">{c.text}</p>}
          <div className="row">{c.op !== "remove" && <button type="button" className="linklike" onClick={() => setOpen({ k, c })}>ویرایش</button>}<button type="button" className="linklike" onClick={() => setClauses(clauses.filter((_, j) => j !== k))}>برداشتن</button></div></li>)}</ol>}
        {open ? <div className="stack-sm">
          {open.c.op !== "add" && <><p className="t-small t-muted">بند کنونی قرارداد:</p><p>{open.c.was}</p></>}
          {locked.length > 0 && <Banner tone="warning">در این بند {locked.map((l) => `«${l}»`).join("، ")} آمده است. تغییر متن، عددی را که سامانه با آن کار می‌کند عوض نمی‌کند؛ قسط‌ها و مدت را در بخش خودشان تغییر دهید.</Banner>}
          {open.c.op !== "remove" && <TextArea label={open.c.op === "add" ? "متن بند تازه" : "متن تازه‌ی بند"} rows={5} value={open.c.text} onValue={(v) => setOpen({ ...open, c: { ...open.c, text: v } as Clause })} />}
          <div className="row"><Button size="sm" disabled={open.c.op !== "remove" && (open.c.text.trim().length < 3 || (open.c.op === "replace" && open.c.text.trim() === open.c.was))} onClick={() => put(open.c.op === "remove" ? open.c : { ...open.c, text: open.c.text.trim() }, open.k)}>{open.c.op === "remove" ? "این بند حذف شود" : "ثبت بند"}</Button><Button size="sm" variant="ghost" onClick={() => setOpen(null)}>انصراف</Button></div>
        </div> : pick ? <>
          <TextInput label="جست‌وجو در متن قرارداد" value={find} onValue={setFind} hint={find.trim() ? `${fa(shown.length)} بند` : undefined} />
          <div className="para-list">{shown.map((p) => <div key={p.i} className="para"><p>{p.text}</p><div className="row">
            <button type="button" className="linklike" onClick={() => setOpen({ k: null, c: { op: "replace", i: p.i, was: p.text, text: p.text } })}>جایگزین‌کردن</button>
            <button type="button" className="linklike" onClick={() => setOpen({ k: null, c: { op: "remove", i: p.i, was: p.text } })}>حذف</button></div></div>)}</div>
          <div><Button size="sm" variant="ghost" onClick={() => setPick(false)}>بستن متن</Button></div>
        </> : <div className="row"><Button size="sm" variant="outline" onClick={() => setPick(true)}>انتخاب بند از متن قرارداد</Button><Button size="sm" variant="outline" onClick={() => setOpen({ k: null, c: { op: "add", text: "" } })}>افزودن بند تازه</Button></div>}
      </section>
      {d.loan && <section className="card stack" aria-label="قسط‌های تازه">
        <Check checked={!!items} onValue={(v) => setItems(v ? [{ due: "", amount: toT(d.loan!.remaining) }] : null)} disabled={!items && !!d.loan.blocked}>زمان‌بندی تازه‌ی اقساط</Check>
        {d.loan.blocked && <p className="t-small t-muted">{d.loan.blocked}</p>}
        {items && <><NewInstalments remaining={d.loan.remaining} items={items} onItems={setItems} />
          {!d.loan.pre_consent && <Check checked={f.consent} onValue={(v) => setF({ ...f, consent: v })}>رضایت کتبی ضامنین و وثیقه‌گذاران گرفته شد (یا این قرارداد ضامنی ندارد)</Check>}</>}
      </section>}
      {d.framework?.status === "active" && <JalaliDateInput label="پایان تازه‌ی قرارداد دفعات (اگر تمدید می‌شود)" value={f.valid_to} onValue={(v) => setF({ ...f, valid_to: v })} hint={`پایان کنونی: ${jdate(d.framework.valid_to)}`} />}
      <Check checked={f.in_person} onValue={(v) => setF({ ...f, in_person: v })}>پس از تأیید شرکت با رمز پیامکی، حضوری هم امضا می‌شود (شرکت، صندوق و ضامنین)</Check>
      <ErrorBanner error={save.error} />
      <div className="row"><Button busy={save.busy} disabled={!ready} onClick={() => save.run()}>ذخیره‌ی پیش‌نویس</Button><Button variant="ghost" onClick={onClose}>انصراف</Button></div>
    </div>
  );
}

function Text({ id, rev }: { id: string; rev: string }) {
  const api = useApi();
  const q = useQuery(`addt:${id}:${rev}`, () => api.get<{ blocks: ContractBlock[] }>(`/admin/addenda/${id}/preview`));
  return <><ErrorBanner error={q.error} />{q.data && <ContractText blocks={q.data.blocks} />}</>;
}

function One({ a, onEdit, onDone }: { a: Addendum; onEdit: () => void; onDone: (m: string) => void }) {
  const api = useApi();
  const stepUp = useStepUp();
  const { me, can } = useStaff();
  const [note, setNote] = useState("");
  const [why, setWhy] = useState<string | null>(null);
  const chosen = a.slots && a.slot_chosen !== null ? a.slots.items[a.slot_chosen] : null;
  const [on, setOn] = useState("");
  const act = useAction(async (idem, m: string, path: string, body: object, title?: string) => {
    const url = `/admin/addenda/${a.id}/${path}`;
    if (title) await stepUp("POST", url, body, { idem, title }); else await api.post(url, body, { idem });
    setNote(""); setWhy(null); onDone(m);
  });
  const word = useAction(async () => { const r = await api.get<{ url: string }>(`/admin/addenda/${a.id}/file`); window.location.href = r.url; });
  const mine = !!me && (a.prepared_by === me.id || a.editors.includes(me.id)), prep = can("addendum.prepare");
  return (
    <div className="card stack" aria-label={`الحاقیه‌ی ${fa(a.seq)}`}>
      <div className="row-between"><h3 className="t-h3">{a.status === "declined" ? "الحاقیه" : `الحاقیه‌ی شماره‌ی ${fa(a.seq)}`}: {a.title}</h3><Chip tone={TONE[a.status]}>{ADDENDUM_FA[a.status]}</Chip></div>
      <ErrorBanner error={act.error ?? word.error} />
      {a.status === "draft" && a.return_note && <Banner tone="warning">برای اصلاح برگشت: {a.return_note}</Banner>}
      {a.status === "declined" && <Banner tone="danger">شرکت نپذیرفت: {a.company_note}</Banner>}
      <What a={a} />
      <KV rows={[["دلیل", a.reason], ...(a.preparer ? [["تهیه‌کننده", a.preparer] as [string, string]] : []), ...(a.approver ? [["تأییدکننده", a.approver] as [string, string]] : []), ...(a.signed_at ? [["تأیید شرکت با رمز پیامکی", jdate(a.signed_at)] as [string, string]] : []), ...(a.final_on ? [["نافذ از", jdate(a.final_on)] as [string, string]] : [])]} />
      <details className="faq"><summary>متن کامل الحاقیه</summary><Text id={a.id} rev={`${a.revision}:${a.status}`} />{a.document_id && <button type="button" className="linklike" onClick={() => word.run()}>دریافت فایل Word</button>}</details>
      {a.status === "review" && (can("addendum.approve") ? (mine ? <Banner tone="info">شما در تهیه‌ی این الحاقیه نقش داشته‌اید؛ تأیید با همکار دیگری است.</Banner> : <>
        <TextInput label="توضیح (اگر برای اصلاح برمی‌گردانید)" value={note} onValue={setNote} />
        <div className="row"><Button busy={act.busy} onClick={() => act.run("الحاقیه برای تأیید به شرکت فرستاده شد", "decision", { revision: a.revision, decision: "approve" }, "تأیید الحاقیه")}>تأیید و ارسال به شرکت</Button>
          <Button variant="outline" busy={act.busy} disabled={note.trim().length < 3} onClick={() => act.run("برای اصلاح برگشت", "decision", { revision: a.revision, decision: "return", note: note.trim() }, "برگرداندن الحاقیه")}>برگرداندن برای اصلاح</Button></div>
      </>) : <p className="t-small t-muted">تأیید با مدیر اعتبارات یا مدیر صندوق است.</p>)}
      {a.status === "signed" && prep && <Slots path={`/admin/addenda/${a.id}/slots`} onDone={onDone} />}
      {a.status === "slot_pick" && a.slots && <Banner tone="info">منتظر انتخاب زمان توسط شرکت: {a.slots.items.map((s) => `${jdate(s.date)} ساعت ${fa(s.from)}`).join("، ")}</Banner>}
      {a.status === "in_person" && chosen && <KV rows={[["قرار امضای حضوری", `${jdate(chosen.date)}، ساعت ${fa(chosen.from)} تا ${fa(chosen.to)}${a.slots?.place ? ` — ${a.slots.place}` : ""}`]]} />}
      {a.status === "in_person" && prep && <>
        <p className="t-small t-muted">پس از امضای شرکت، صندوق و ضامنین، تاریخ امضا را ثبت کنید تا الحاقیه نافذ شود.</p>
        <div className="row" style={{ alignItems: "flex-end" }}><JalaliDateInput label="تاریخ امضای حضوری" value={on} onValue={setOn} /><Button busy={act.busy} disabled={!on} onClick={() => act.run("الحاقیه نافذ شد", "in-person", { on })}>ثبت امضای حضوری</Button></div>
      </>}
      {prep && ["draft", "published", "signed", "slot_pick", "in_person"].includes(a.status) && <div className="row">
        {a.status === "draft" && <><Button busy={act.busy} onClick={() => act.run("برای تأیید فرستاده شد", "submit", {})}>ارسال برای تأیید</Button><Button variant="outline" onClick={onEdit}>ویرایش</Button></>}
        {a.status === "published" && <Button variant="outline" busy={act.busy} onClick={() => act.run("به پیش‌نویس برگشت", "recall", {})}>پس‌گرفتن برای اصلاح</Button>}
        {why === null ? <Button variant="ghost" onClick={() => setWhy("")}>لغو الحاقیه</Button> : <><TextInput label="دلیل لغو" value={why} onValue={setWhy} /><Button variant="danger" busy={act.busy} disabled={why.trim().length < 3} onClick={() => act.run("الحاقیه لغو شد", "cancel", { note: why.trim() })}>لغو شود</Button></>}
      </div>}
    </div>
  );
}

/** «الحاقیه» (doc 10 C25): the only way a signed contract changes; the contract itself stays as signed. */
export function Addenda({ id }: { id: string }) {
  const api = useApi();
  const { can } = useStaff();
  const q = useQuery(`addenda:${id}`, () => api.get<Data>(`/admin/contracts/${id}/addenda`));
  const [form, setForm] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const d = q.data;
  if (!d) return <ErrorBanner error={q.error} />;
  if (d.contract.status !== "final") return null;
  const live = d.addenda.some((a) => ["draft", "review", "published", "signed", "slot_pick", "in_person"].includes(a.status)), done = (m: string) => { setForm(null); setMsg(m); q.reload(); };
  if (!d.addenda.length && !can("addendum.prepare")) return null;
  return (
    <Card title="الحاقیه‌ها" className="no-print">
      <div className="stack">
        {msg && <Banner tone="success">{msg}</Banner>}
        {!d.addenda.length && form === null && <p className="t-muted">قرارداد امضاشده عوض نمی‌شود. هر تغییر بند، قسط یا مدت با الحاقیه انجام می‌شود که تأیید صندوق و امضای شرکت را می‌خواهد.</p>}
        {d.addenda.map((a) => (form === a.id ? <Form key={a.id} id={id} d={d} a={a} onDone={done} onClose={() => setForm(null)} /> : <One key={`${a.id}:${a.revision}:${a.status}`} a={a} onEdit={() => { setMsg(""); setForm(a.id); }} onDone={done} />))}
        {form === "new" ? <Form id={id} d={d} onDone={done} onClose={() => setForm(null)} /> : !live && can("addendum.prepare") && <div><Button variant="outline" onClick={() => { setMsg(""); setForm("new"); }}>الحاقیه‌ی تازه</Button></div>}
      </div>
    </Card>
  );
}
