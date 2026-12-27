"use client";
import { useState } from "react";
import { useAction, useApi, useStepUp, ErrorBanner } from "@tp/client/react";
import { Button, Check, Chip, JalaliDateInput, KV, Select, TextArea, TextInput, fa, jdate, toman } from "@tp/ui";
import { OUTSIDE_WAYS, OUTSIDE_WAY_FA, type OutsideWay } from "@tp/domain/repayments";
import { R } from "@/components/CommitteeContract";
import { StaffUpload } from "@/components/StaffUpload";
import { useStaff } from "@/lib/me";

export interface Outside { id: string; amount: string; paid_on: string; way: OutsideWay; reference: string | null; reason: string; filename: string; status: "recorded" | "confirmed" | "rejected" | "cancelled"; recorder: string; recorded_by: string; decider: string | null; note: string | null }
export interface LoanForOutside { status: string; outstanding: string; reserved: string; rows: { seq: number; due: string; amount: string; paid: string; state: string }[]; outside: Outside[] }
const ST: Record<Outside["status"], [string, "warning" | "success" | "danger" | "neutral"]> = { recorded: ["منتظر تأیید", "warning"], confirmed: ["تأیید شد", "success"], rejected: ["رد شد", "danger"], cancelled: ["لغو شد", "neutral"] };
const todayIso = () => new Date(Date.now() + 3.5 * 3600_000).toISOString().slice(0, 10);
const left = (r: { amount: string; paid: string }) => BigInt(r.amount) - BigInt(r.paid);
const empty = { amount: "", paid_on: "", way: "", reference: "", reason: "", doc: null as { id: string; name: string } | null };

/** Instalments paid outside the wallet (doc 10 C19): finance ticks them and attaches the document; another person confirms with OTP. */
export function OutsidePayments({ id, x, onDone }: { id: string; x: LoanForOutside; onDone: (m: string) => void }) {
  const api = useApi();
  const stepUp = useStepUp();
  const { me, can } = useStaff();
  const [form, setForm] = useState(false);
  const [f, setF] = useState(empty);
  const [ticked, setTicked] = useState(0);
  const [note, setNote] = useState("");
  const act = useAction(async (idem, m: string, path: string, body: object, title?: string) => {
    if (title) await stepUp("POST", path, body, { idem, title }); else await api.post(path, body, { idem });
    setForm(false); setF(empty); setTicked(0); setNote(""); onDone(m);
  });
  const file = useAction(async (_i, a: Outside) => { const r = await api.get<{ url: string }>(`/admin/outside-payments/${a.id}/file`); window.open(r.url, "_blank", "noopener"); });
  const open = x.rows.filter((r) => r.state !== "paid");
  // money always pays the earliest instalments first, so ticking one ticks those before it
  const tick = (k: number) => { setTicked(k); setF({ ...f, amount: k ? ((open.slice(0, k).reduce((a, r) => a + left(r), 0n) + 9n) / 10n).toString() : "" }); };
  const typed = BigInt(R(f.amount) || "0"), chosen = open.slice(0, ticked).reduce((a, r) => a + left(r), 0n);
  const rial = ticked && typed > chosen && typed - chosen < 10n ? chosen : typed; // the ticked instalments to the rial
  const ready = rial > 0n && f.paid_on && f.paid_on <= todayIso() && f.way && f.reason.trim().length >= 5 && f.doc;
  const active = x.status === "active";
  if (!x.outside.length && !(active && can("repay.outside"))) return null;
  return (
    <section className="stack" aria-label="پرداخت خارج از کیف پول">
      <ErrorBanner error={act.error ?? file.error} />
      {x.outside.length > 0 && <><h3 className="t-h3">پرداخت‌های خارج از کیف پول</h3>{x.outside.map((a) => (
        <div key={a.id} className="stack-sm outside-item">
          <div className="row"><b className="grow">{toman(a.amount)}</b><Chip tone={ST[a.status][1]}>{ST[a.status][0]}</Chip></div>
          <KV rows={[["روش", `${OUTSIDE_WAY_FA[a.way]}${a.reference ? ` — ${a.reference}` : ""}`], ["تاریخ پرداخت", jdate(a.paid_on)], ["توضیح", a.reason], ["ثبت‌کننده", a.recorder], ...(a.decider ? [["تصمیم‌گیرنده", a.decider] as [string, string]] : []), ...(a.note ? [["یادداشت", a.note] as [string, string]] : [])]} />
          <div className="row"><Button size="sm" variant="outline" busy={file.busy} onClick={() => file.run(a)}>دیدن سند</Button>
            {a.status === "recorded" && can("repay.outside") && <Button size="sm" variant="ghost" busy={act.busy} onClick={() => act.run("ثبت پرداخت لغو شد", `/admin/outside-payments/${a.id}/cancel`, {})}>لغو ثبت</Button>}</div>
          {a.status === "recorded" && (can("repay.confirm") && a.recorded_by !== me?.id ? <>
            <TextInput label="یادداشت (برای رد لازم است)" value={note} onValue={setNote} />
            <div className="row">
              <Button size="sm" busy={act.busy} onClick={() => act.run("پرداخت تأیید شد", `/admin/outside-payments/${a.id}/decision`, { decision: "approve", note: note.trim() || null }, "تأیید پرداخت خارج از کیف پول")}>تأیید پرداخت با رمز یکبارمصرف</Button>
              <Button size="sm" variant="outline" busy={act.busy} disabled={!note.trim()} onClick={() => act.run("پرداخت رد شد", `/admin/outside-payments/${a.id}/decision`, { decision: "reject", note: note.trim() }, "رد پرداخت خارج از کیف پول")}>رد</Button>
            </div></> : <p className="t-small t-muted">تأیید با مدیر مالی (نه ثبت‌کننده) است.</p>)}
        </div>))}</>}
      {active && can("repay.outside") && !form && <div><Button size="sm" variant="outline" onClick={() => { setF({ ...empty, paid_on: todayIso() }); setForm(true); }}>ثبت پرداخت به روش دیگر</Button></div>}
      {form && <div className="stack">
        <div><span className="field-label">قسط‌های پرداخت‌شده</span>{open.map((r, i) => <Check key={r.seq} checked={i < ticked} onValue={(on) => tick(on ? i + 1 : i)}>{`قسط ${fa(r.seq)} — ${jdate(r.due)} — ${toman(left(r))}`}</Check>)}</div>
        <div className="fieldset-grid">
          <TextInput label="مبلغ پرداخت‌شده (تومان)" ltr digits value={f.amount} onValue={(v) => { setTicked(0); setF({ ...f, amount: v }); }} hint={`کل مانده با وجه التزام: ${toman(x.outstanding)}. برای پرداخت بخشی از قسط، مبلغ را تغییر دهید.`} />
          <JalaliDateInput label="تاریخ پرداخت" value={f.paid_on} onValue={(v) => setF({ ...f, paid_on: v })} />
          <Select label="روش پرداخت" value={f.way} placeholder="انتخاب کنید" onValue={(v) => setF({ ...f, way: v })} options={OUTSIDE_WAYS.map((w) => [w, OUTSIDE_WAY_FA[w]])} />
          <TextInput label={f.way === "facility" ? "شماره‌ی تسهیلات تازه" : "شماره‌ی پیگیری یا رسید (اختیاری)"} value={f.reference} onValue={(v) => setF({ ...f, reference: v })} />
        </div>
        <TextArea label="توضیح (فقط صندوق می‌بیند)" value={f.reason} onValue={(v) => setF({ ...f, reason: v })} />
        <div className="row"><span className="grow">{f.doc ? f.doc.name : "سند پرداخت (رسید، نامه یا صورت‌حساب)"}</span><StaffUpload urlPath={`/admin/service-requests/${id}/outside-payments/upload-url`} completePath={`/admin/service-requests/${id}/outside-payments/upload-complete`} label={f.doc ? "جایگزینی" : "انتخاب فایل"} onUploaded={(d, file) => setF((y) => ({ ...y, doc: { id: d, name: file.name } }))} /></div>
        <p className="t-small t-muted">پرداخت از همان تاریخ حساب می‌شود؛ وجه التزام پس از آن تاریخ حذف می‌شود. موجودی کیف پول‌ها تغییر نمی‌کند.</p>
        <div className="row"><Button busy={act.busy} disabled={!ready} onClick={() => act.run("برای تأیید مدیر مالی فرستاده شد", `/admin/service-requests/${id}/outside-payments`, { amount: rial.toString(), paid_on: f.paid_on, way: f.way, reference: f.reference.trim() || null, reason: f.reason.trim(), document_id: f.doc!.id })}>ارسال برای تأیید پرداخت</Button><Button variant="ghost" onClick={() => setForm(false)}>انصراف</Button></div>
      </div>}
    </section>
  );
}
