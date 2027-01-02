"use client";
import { useState } from "react";
import { useAction, useApi, useStepUp, ErrorBanner } from "@tp/client/react";
import { Banner, Button, Card, Check, Chip, KV, TextInput, jdatetime, toman } from "@tp/ui";
import { useStaff } from "@/lib/me";
import type { FundAccount } from "./types";

interface Uses { title: string; receives: boolean; pays: boolean; main_in: boolean; main_out: boolean }
const blank: Uses & { iban: string } = { iban: "", title: "", receives: true, pays: false, main_in: false, main_out: false };
const ST = { proposed: ["در انتظار تأیید", "warning"], active: ["فعال", "success"], rejected: ["رد شد", "danger"], disabled: ["بسته شد", "neutral"] } as const;

function UseBoxes({ v, set }: { v: Uses; set: (x: Uses) => void }) {
  return (
    <div className="stack-sm">
      <span className="field-label">کاربرد در سامانه</span>
      <Check checked={v.receives} onValue={(b) => set({ ...v, receives: b, main_in: b && v.main_in })}>دریافت: شرکت‌ها به این حساب واریز می‌کنند</Check>
      {v.receives && <Check checked={v.main_in} onValue={(b) => set({ ...v, main_in: b })}>حساب اصلی دریافت (اول از همه به شرکت‌ها نشان داده می‌شود)</Check>}
      <Check checked={v.pays} onValue={(b) => set({ ...v, pays: b, main_out: b && v.main_out })}>پرداخت: پول از این حساب فرستاده می‌شود</Check>
      {v.pays && <Check checked={v.main_out} onValue={(b) => set({ ...v, main_out: b })}>حساب اصلی پرداخت (پرداخت‌ها اول از این حساب انجام می‌شود)</Check>}
      {!v.receives && !v.pays && <p className="t-small t-muted">حساب بیرون از سامانه: پولی که از آن برسد به موجودی صندوق می‌رود و می‌توان به آن پول فرستاد.</p>}
    </div>
  );
}
const changeFa = (a: FundAccount) => {
  const c = a.change!; if (c.disable) return "بستن این حساب در سامانه";
  const yes = (b?: boolean) => (b ? "بله" : "خیر"), out: string[] = [];
  if (c.title !== a.title) out.push(`عنوان: ${c.title}`);
  for (const [k, l] of [["receives", "دریافت"], ["pays", "پرداخت"], ["main_in", "اصلی دریافت"], ["main_out", "اصلی پرداخت"]] as const) if (c[k] !== a[k]) out.push(`${l}: ${yes(c[k])}`);
  return out.join("، ") || "بدون تفاوت";
};

/** The fund's bank accounts: the finance officer adds or changes, the fund manager approves with an SMS code (doc 10 C32). */
export function Accounts({ rows, onDone }: { rows: FundAccount[]; onDone: (m: string) => void }) {
  const api = useApi();
  const stepUp = useStepUp();
  const { me, can } = useStaff();
  const [add, setAdd] = useState<typeof blank | null>(null);
  const [edit, setEdit] = useState<({ id: string } & Uses) | null>(null);
  const [note, setNote] = useState<Record<string, string>>({});
  const act = useAction(async (idem, m: string, path: string, body: object, title?: string) => {
    if (title) await stepUp("POST", path, body, { idem, title }); else await api.post(path, body, { idem });
    setAdd(null); setEdit(null); onDone(m);
  });
  const read = useAction(async (_i, id: string) => { const r = await api.post<{ answered: boolean }>(`/admin/fund-accounts/${id}/balance`); onDone(r.answered ? "موجودی بانک خوانده شد" : "بانک هنوز پاسخ نداده است؛ کمی بعد دوباره بخوانید"); });
  const bad = (v: Uses) => v.title.trim().length < 2;
  return (
    <div className="stack">
      <ErrorBanner error={act.error ?? read.error} />
      {can("fund.accounts") && !add && <div><Button onClick={() => { setEdit(null); setAdd(blank); }}>افزودن حساب</Button></div>}
      {add && <Card title="حساب تازه‌ی صندوق" highlight>
        <div className="stack">
          <div className="fieldset-grid">
            <TextInput label="شماره شبا" ltr value={add.iban} onValue={(v) => setAdd({ ...add, iban: v })} placeholder="IR" />
            <TextInput label="عنوان حساب" value={add.title} onValue={(v) => setAdd({ ...add, title: v })} hint="مثلاً «حساب دریافت، بانک ملت»" />
          </div>
          <UseBoxes v={add} set={(u) => setAdd({ ...add, ...u })} />
          <p className="t-small t-muted">نام بانک و صاحب حساب از بانک پرسیده می‌شود. حساب دریافت یا پرداخت باید پیش‌تر در پنل جیبیت وصل شده باشد.</p>
          <div className="row"><Button busy={act.busy} disabled={bad(add) || add.iban.trim().length < 24} onClick={() => act.run("برای تأیید مدیر صندوق فرستاده شد", "/admin/fund-accounts", { ...add, title: add.title.trim() })}>فرستادن برای تأیید</Button><Button variant="ghost" onClick={() => setAdd(null)}>انصراف</Button></div>
        </div>
      </Card>}
      {rows.map((a) => {
        const waits = a.status === "proposed" || !!a.change, mine = (a.status === "proposed" ? a.proposed_by : a.change_by) === me?.id, on = a.receives || a.pays;
        return (
          <Card key={a.id} highlight={waits && can("fund.accountApprove") && !mine} title={<span className="row">{a.title} <Chip tone={ST[a.status][1]}>{ST[a.status][0]}</Chip>{a.main_in && <Chip tone="info">اصلی دریافت</Chip>}{a.main_out && <Chip tone="info">اصلی پرداخت</Chip>}{a.status !== "rejected" && !on && <Chip>بیرون از سامانه</Chip>}</span>}>
            <div className="stack">
              <KV rows={[["شبا", <span key="i" className="ltr">{a.iban}</span>], ["بانک و صاحب حساب", [a.bank_name, a.owner_names.join("، ")].filter(Boolean).join(" — ") || "—"], ["کاربرد", [a.receives && "دریافت", a.pays && "پرداخت"].filter(Boolean).join(" و ") || "فقط مبدأ یا مقصد انتقال صندوق"],
                ...(on && a.status === "active" ? [["موجودی در دفتر", toman(a.books)], ...(a.on_the_way !== "0" ? [["در راه بانک", toman(a.on_the_way)]] : []), ["موجودی در بانک", a.bank_balance === null ? "هنوز خوانده نشده" : `${toman(a.bank_balance)} (${jdatetime(a.bank_balance_at)})`], ...(a.gap && a.gap !== "0" ? [["اختلاف با دفتر", <b key="g" className="field-error">{toman(a.gap)}</b>]] : [])] as [string, React.ReactNode][] : []),
                ...(a.decision_note ? [["یادداشت مدیر", a.decision_note] as [string, string]] : [])]} />
              {a.matched === false && <Banner tone="warning">بانک این حساب را به نام صندوق تأیید نکرد. پیش از تأیید، نام صاحب حساب را بررسی کنید.</Banner>}
              {a.change && <Banner tone="info">تغییر در انتظار تأیید: {changeFa(a)}</Banner>}
              {waits && (can("fund.accountApprove") && !mine ? <div className="stack-sm">
                <TextInput label="یادداشت (برای رد لازم است)" value={note[a.id] ?? ""} onValue={(v) => setNote({ ...note, [a.id]: v })} />
                <div className="row">
                  <Button busy={act.busy} onClick={() => act.run("تأیید شد", `/admin/fund-accounts/${a.id}/decision`, { decision: "approve", note: note[a.id]?.trim() || null }, a.change ? "تأیید تغییر حساب صندوق" : "تأیید حساب صندوق")}>تأیید با رمز پیامکی</Button>
                  <Button variant="outline" busy={act.busy} disabled={!note[a.id]?.trim()} onClick={() => act.run("رد شد", `/admin/fund-accounts/${a.id}/decision`, { decision: "reject", note: note[a.id]!.trim() }, "رد حساب صندوق")}>رد</Button>
                </div></div> : <p className="t-small t-muted">تأیید با مدیر صندوق (نه ثبت‌کننده) است.</p>)}
              {edit?.id === a.id ? <div className="stack">
                <TextInput label="عنوان حساب" value={edit.title} onValue={(v) => setEdit({ ...edit, title: v })} />
                <UseBoxes v={edit} set={(u) => setEdit({ ...u, id: a.id })} />
                <div className="row"><Button busy={act.busy} disabled={bad(edit)} onClick={() => { const { id, ...u } = edit; void act.run("برای تأیید مدیر صندوق فرستاده شد", `/admin/fund-accounts/${id}/change`, { ...u, title: u.title.trim() }); }}>فرستادن تغییر برای تأیید</Button>
                  <Button variant="danger" busy={act.busy} onClick={() => act.run("برای تأیید مدیر صندوق فرستاده شد", `/admin/fund-accounts/${a.id}/change`, { disable: true })}>بستن حساب</Button><Button variant="ghost" onClick={() => setEdit(null)}>انصراف</Button></div>
              </div> : a.status === "active" && <div className="row">
                {on && can("fund.balance") && <Button size="sm" variant="outline" busy={read.busy} onClick={() => read.run(a.id)}>خواندن موجودی از بانک</Button>}
                {!a.change && can("fund.accounts") && <Button size="sm" variant="ghost" onClick={() => { setAdd(null); setEdit({ id: a.id, title: a.title, receives: a.receives, pays: a.pays, main_in: a.main_in, main_out: a.main_out }); }}>تغییر</Button>}
              </div>}
            </div>
          </Card>
        );
      })}
    </div>
  );
}
