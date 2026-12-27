"use client";
import { useState } from "react";
import { useAction, useApi, useStepUp, ErrorBanner } from "@tp/client/react";
import { Banner, Button, Check, Chip, JalaliDateInput, KV, Select, TextArea, TextInput, fa, jdate, toman } from "@tp/ui";
import { R } from "@/components/CommitteeContract";
import { useStaff } from "@/lib/me";

type Kind = "call" | "reschedule" | "waive";
export interface LoanAction { id: string; kind: Kind; status: string; payload: any; effective_on: string | null; reason: string | null; proposer: string | null; proposed_by: string; proposed_at: string; decider: string | null; decision_note: string | null; notice_on: string | null }
export interface LoanForActions { status: string; has_schedule: boolean; remaining: string; overdue: string; penalty: string; called: { on: string; pay_by: string; reason: string } | null; actions: LoanAction[]; callable: boolean; call_after_months: number; pre_consent: boolean; stages_open: boolean }
const KIND: Record<Kind, string> = { call: "حال‌کردن کل بدهی", reschedule: "زمان‌بندی تازه‌ی اقساط", waive: "بخشش وجه التزام" };
const ST: Record<string, [string, "warning" | "info" | "success" | "danger" | "neutral"]> = { proposed: ["منتظر تأیید", "warning"], offered: ["منتظر پاسخ شرکت", "info"], done: ["انجام شد", "success"], rejected: ["رد شد", "danger"], declined: ["شرکت نپذیرفت", "danger"], cancelled: ["لغو شد", "neutral"] };
const T = (r: string) => (BigInt(r) / 10n).toString();
const tomorrow = () => new Date(Date.now() + 27.5 * 3600_000).toISOString().slice(0, 10);

function Details({ a }: { a: LoanAction }) {
  if (a.kind === "waive") return <KV rows={[["مبلغ بخشش", toman(a.payload.amount)]]} />;
  if (a.kind === "call") return <KV rows={[["مهلت پرداخت کل بدهی", jdate(a.payload.pay_by)], ["مبنا", a.payload.ground === "breach" ? "نقض تعهد دیگر قرارداد" : "تأخیر در پرداخت قسط"]]} />;
  return <><KV rows={a.payload.items.map((r: any, i: number) => [`قسط ${fa(i + 1)} — ${jdate(r.due)}`, toman(r.amount)])} />{a.payload.guarantor_consent && <p className="t-small t-muted">رضایت کتبی ضامنین و وثیقه‌گذاران ثبت شده است.</p>}</>;
}

/** Problem loans for the fund (doc 10 C17): one person proposes, another approves with OTP; new dates wait for the company. */
export function LoanActions({ id, x, onDone }: { id: string; x: LoanForActions; onDone: (m: string) => void }) {
  const api = useApi();
  const stepUp = useStepUp();
  const { me, can } = useStaff();
  const [kind, setKind] = useState<Kind | null>(null);
  const [f, setF] = useState({ reason: "", ground: "late", pay_by: "", amount: "", consent: false });
  const [items, setItems] = useState<{ due: string; amount: string }[]>([]);
  const [note, setNote] = useState("");
  const [sent, setSent] = useState("");
  const act = useAction(async (idem, m: string, path: string, body: object, title?: string) => {
    if (title) await stepUp("POST", path, body, { idem, title }); else await api.post(path, body, { idem });
    setKind(null); setNote(""); setF({ reason: "", ground: "late", pay_by: "", amount: "", consent: false }); onDone(m);
  });
  const open = x.actions.filter((a) => ["proposed", "offered"].includes(a.status)), past = x.actions.filter((a) => !["proposed", "offered"].includes(a.status));
  const busy = (k: Kind) => open.some((a) => a.kind === k);
  const start = (k: Kind) => { setItems([{ due: "", amount: T(x.remaining) }]); setF({ reason: "", ground: x.callable ? "late" : "breach", pay_by: "", amount: T(x.penalty), consent: false }); setKind(k); };
  const upd = (i: number, p: object) => setItems(items.map((r, j) => (j === i ? { ...r, ...p } : r)));
  // rial-exact: the last instalment carries the few rials that do not show in toman
  const parts = items.map((r) => BigInt(R(r.amount) || "0")), typed = parts.reduce((a, b) => a + b, 0n), gap = BigInt(x.remaining) - typed;
  const exact = items.map((r, i) => ({ due: r.due, amount: (parts[i] + (i === items.length - 1 && gap > 0n && gap < 10n ? gap : 0n)).toString() }));
  const waive = (() => { const v = BigInt(R(f.amount) || "0"), d = BigInt(x.penalty) - v; return d > 0n && d < 10n ? BigInt(x.penalty) : v; })();
  const early = tomorrow();
  const ready = f.reason.trim().length >= 5 && (kind === "call" ? f.pay_by >= early && (f.ground === "breach" || x.callable) : kind === "waive" ? waive > 0n && waive <= BigInt(x.penalty)
    : gap >= 0n && gap < 10n && items.every((r, i) => r.due && parts[i] > 0n && r.due >= (i ? items[i - 1].due : early)) && (x.pre_consent || f.consent));
  const send = () => act.run("برای تأیید فرستاده شد", `/admin/service-requests/${id}/loan-actions`, { kind, reason: f.reason.trim(), ...(kind === "call" ? { ground: f.ground, pay_by: f.pay_by } : kind === "waive" ? { amount: waive.toString() } : { items: exact, guarantor_consent: f.consent }) });
  if (!x.has_schedule) return null;
  const active = x.status === "active", propose = active && can("loan.propose");
  const notice = x.actions.find((a) => a.kind === "call" && a.status === "done" && !a.notice_on);
  if (!x.actions.length && !propose) return null;
  return (
    <section className="stack" aria-label="تصمیم‌های بازپرداخت">
      <ErrorBanner error={act.error} />
      {x.called && active && <Banner tone="danger">کل بدهی در {jdate(x.called.on)} حال شده است؛ مهلت پرداخت {jdate(x.called.pay_by)}.</Banner>}
      {notice && active && x.called && can("loan.propose") && (
        <div className="stack-sm">
          <Banner tone="warning">حال‌شدن بدهی باید کتبی به شرکت و ضامنین و وثیقه‌گذاران ابلاغ شود. پس از ارسال نامه، تاریخ آن را ثبت کنید.</Banner>
          <div className="row" style={{ alignItems: "flex-end" }}><JalaliDateInput label="تاریخ ابلاغ کتبی" value={sent} onValue={setSent} /><Button size="sm" busy={act.busy} disabled={!sent} onClick={() => act.run("تاریخ ابلاغ ثبت شد", `/admin/loan-actions/${notice.id}/notice`, { on: sent })}>ثبت ابلاغ</Button></div>
        </div>
      )}
      {open.map((a) => {
        const cap = a.kind === "waive" ? "loan.waive" : "loan.decide";
        return (
          <div key={a.id} className="card stack">
            <div className="row-between"><h3 className="t-h3">{KIND[a.kind]}</h3><Chip tone={ST[a.status][1]}>{ST[a.status][0]}</Chip></div>
            <Details a={a} />
            <KV rows={[["دلیل", a.reason ?? ""], ["پیشنهاددهنده", `${a.proposer ?? "—"} — ${jdate(a.proposed_at)}`], ...(a.decider ? [["تأییدکننده", a.decider] as [string, string]] : [])]} />
            {a.status === "proposed" && can(cap) && (a.proposed_by === me?.id ? <Banner tone="info">این پیشنهاد را خود شما ثبت کرده‌اید؛ تصمیم با همکار دیگری است.</Banner> : <>
              <TextInput label="دلیل رد (اگر رد می‌کنید)" value={note} onValue={setNote} />
              <div className="row">
                <Button busy={act.busy} onClick={() => act.run(a.kind === "reschedule" ? "تأیید و برای پذیرش به شرکت فرستاده شد" : "تأیید شد", `/admin/loan-actions/${a.id}/${a.kind === "waive" ? "waiver-" : ""}decision`, { decision: "approve" }, `تأیید: ${KIND[a.kind]}`)}>تأیید با رمز یکبارمصرف</Button>
                <Button variant="outline" busy={act.busy} disabled={note.trim().length < 3} onClick={() => act.run("پیشنهاد رد شد", `/admin/loan-actions/${a.id}/${a.kind === "waive" ? "waiver-" : ""}decision`, { decision: "reject", note: note.trim() }, `رد: ${KIND[a.kind]}`)}>رد</Button>
              </div>
            </>)}
            {a.status === "proposed" && !can(cap) && <p className="t-small t-muted">{a.kind === "waive" ? "تصمیم با مدیر صندوق است." : "تصمیم با مدیر اعتبارات یا مدیر صندوق است."}</p>}
            {can("loan.propose") && <div><Button size="sm" variant="ghost" busy={act.busy} onClick={() => act.run("پیشنهاد لغو شد", `/admin/loan-actions/${a.id}/cancel`, {})}>لغو پیشنهاد</Button></div>}
          </div>
        );
      })}
      {kind && (
        <div className="card stack">
          <h3 className="t-h3">پیشنهاد: {KIND[kind]}</h3>
          {kind === "call" && <>
            <Select label="مبنا" value={f.ground} onValue={(v) => setF({ ...f, ground: v })} options={[...(x.callable ? [["late", "تأخیر در پرداخت قسط"] as [string, string]] : []), ["breach", "نقض تعهد دیگر قرارداد (مصرف نادرست، اظهار خلاف واقع، ورشکستگی و …)"]]} />
            {!x.callable && <p className="t-small t-muted">{x.call_after_months ? `طبق این قرارداد، تأخیر فقط پس از بیش از ${x.call_after_months === 1 ? "یک" : "دو"} ماه بدهی را حال می‌کند.` : "قسط سررسیدگذشته‌ای نیست."}</p>}
            <JalaliDateInput label="مهلت پرداخت کل بدهی" value={f.pay_by} onValue={(v) => setF({ ...f, pay_by: v })} hint="وجه التزام همه‌ی بدهی از روز بعد از این تاریخ حساب می‌شود." />
          </>}
          {kind === "waive" && <TextInput label="مبلغ بخشش (تومان)" ltr digits value={f.amount} onValue={(v) => setF({ ...f, amount: v })} hint={`وجه التزام پرداخت‌نشده: ${toman(x.penalty)}`} error={waive > BigInt(x.penalty) ? "بیش از وجه التزام پرداخت‌نشده است." : undefined} />}
          {kind === "waive" && x.overdue !== "0" && <p className="t-small t-muted">تا قسط معوق پرداخت نشود، وجه التزام تازه اضافه می‌شود.</p>}
          {kind === "reschedule" && <>
            <p className="t-small t-muted">مانده‌ی بدهی {toman(x.remaining)} است. قسط‌های تازه جای همه‌ی قسط‌های پرداخت‌نشده را می‌گیرد؛ وجه التزام تا امروز سر جای خود می‌ماند.</p>
            {items.map((r, i) => <div key={i} className="slot-row">
              <JalaliDateInput label={`سررسید تازه‌ی ${fa(i + 1)}`} value={r.due} onValue={(v) => upd(i, { due: v })} />
              <TextInput label="مبلغ (تومان)" ltr digits value={r.amount} onValue={(v) => upd(i, { amount: v })} />
              <span />{items.length > 1 && <Button size="sm" variant="ghost" onClick={() => setItems(items.filter((_, j) => j !== i))}>حذف</Button>}
            </div>)}
            <div className="row"><Button size="sm" variant="outline" onClick={() => setItems([...items, { due: "", amount: gap > 0n ? T(gap.toString()) : "" }])}>افزودن قسط</Button>
              <span className={gap === 0n || (gap > 0n && gap < 10n) ? "t-small t-muted" : "field-error"}>{gap >= 10n ? `${toman(gap)} کمتر از مانده‌ی بدهی` : gap < 0n ? `${toman(-gap)} بیشتر از مانده‌ی بدهی` : "برابر مانده‌ی بدهی"}</span></div>
            {!x.pre_consent && <Check checked={f.consent} onValue={(v) => setF({ ...f, consent: v })}>رضایت کتبی ضامنین و وثیقه‌گذاران گرفته شد (یا این قرارداد ضامنی ندارد)</Check>}
          </>}
          <TextArea label={kind === "waive" ? "دلیل (شرکت نمی‌بیند)" : "دلیل (شرکت می‌بیند)"} rows={2} value={f.reason} onValue={(v) => setF({ ...f, reason: v })} />
          <div className="row"><Button busy={act.busy} disabled={!ready} onClick={send}>ارسال برای تأیید</Button><Button variant="ghost" onClick={() => setKind(null)}>انصراف</Button></div>
        </div>
      )}
      {!kind && propose && <div className="row">
        {!x.stages_open && x.remaining !== "0" && !x.called && !busy("call") && <Button size="sm" variant="outline" onClick={() => start("call")}>حال‌کردن کل بدهی</Button>}
        {!x.stages_open && x.remaining !== "0" && !busy("reschedule") && <Button size="sm" variant="outline" onClick={() => start("reschedule")}>زمان‌بندی تازه‌ی اقساط</Button>}
        {x.penalty !== "0" && !busy("waive") && <Button size="sm" variant="outline" onClick={() => start("waive")}>بخشش وجه التزام</Button>}
        {x.stages_open && <span className="t-small t-muted">حال‌کردن بدهی و زمان‌بندی تازه پس از پایان مرحله‌های پرداخت ممکن است.</span>}
      </div>}
      {past.length > 0 && <details className="faq"><summary>تصمیم‌های پیشین ({fa(past.length)})</summary><ul className="list">{past.map((a) => (
        <li key={a.id} style={{ alignItems: "flex-start" }}><span className="grow"><b>{KIND[a.kind]}</b><span className="v2-item-s t-small t-muted"> {a.kind === "waive" ? toman(a.payload.amount) : a.kind === "call" ? `مهلت ${jdate(a.payload.pay_by)}` : `${fa(a.payload.items.length)} قسط`} · {a.reason} · {[a.proposer, a.decider].filter(Boolean).join("، ")}{a.decision_note ? ` · ${a.decision_note}` : ""}{a.notice_on ? ` · ابلاغ کتبی ${jdate(a.notice_on)}` : ""}</span></span><Chip tone={ST[a.status][1]}>{ST[a.status][0]}{a.effective_on ? ` — ${jdate(a.effective_on)}` : ""}</Chip></li>))}</ul></details>}
    </section>
  );
}
