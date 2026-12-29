"use client";
import { useEffect, useState } from "react";
import { Button, JalaliDateInput, KV, Select, TextInput, fa, latin, toman } from "@tp/ui";
import { planInterval, profitFirst, type PlanRow } from "@tp/domain/contracts";

export interface PlanValue { rows?: PlanRow[]; error: string | null }
type Mode = "equal" | "profit" | "custom";
interface Line { month: string; due: string; amount: string }
const digits = (s: string) => latin(s).replace(/\D/g, "");
const n = (s: string) => Number(digits(s) || "0");
const todayIso = () => new Date(Date.now() + 3.5 * 3600_000).toISOString().slice(0, 10);

/**
 * How the debt is paid back (doc 10 C18): equal instalments, the profit first and the principal at the end, or any dates
 * and amounts. The pattern only fills the table; every row can be changed as long as the rows add up to the debt.
 */
export function PlanEditor({ principal, debt, regular, fromPayment = false, debtLabel, onMode, onValue }: { principal: bigint; debt: bigint; regular: boolean; fromPayment?: boolean; debtLabel: string; onMode: (own: boolean) => void; onValue: (v: PlanValue) => void }) {
  const [mode, setMode] = useState<Mode>("equal");
  const [every, setEvery] = useState("3");
  const [count, setCount] = useState("4");
  const [dates, setDates] = useState<"month" | "due">("month");
  const [rows, setRows] = useState<Line[]>([]);
  const profit = debt - principal;
  const fill = () => setRows(profit > 0n && n(every) && n(count) && n(count) <= 120 ? profitFirst(principal / 10n, profit / 10n, n(every), n(count)).map((r) => ({ month: String(r.month), due: "", amount: r.amount })) : []);
  useEffect(() => { if (mode === "profit") { setDates("month"); fill(); } }, [mode, every, count, principal, debt]); // eslint-disable-line react-hooks/exhaustive-deps

  // rial-exact: the last row carries the few rials that do not show in toman
  const parts = rows.map((r) => BigInt(digits(r.amount) || "0") * 10n), sum = parts.reduce((a, b) => a + b, 0n), gap = debt - sum;
  const plan: PlanRow[] = rows.map((r, i) => ({ ...(dates === "month" ? { month: n(r.month) } : { due: r.due }), amount: (parts[i] + (i === rows.length - 1 && gap > 0n && gap < 10n ? gap : 0n)).toString() }));
  const ordered = plan.every((r, i) => (dates === "month" ? r.month! > (i ? plan[i - 1].month! : 0) : !!r.due && r.due > (i ? plan[i - 1].due! : todayIso())));
  const error = mode === "equal" ? null
    : debt <= 0n ? `${debtLabel} را وارد کنید.`
    : mode === "profit" && profit <= 0n ? `سودی برای پرداخت دوره‌ای نیست؛ ${debtLabel} باید بیش از مبلغ مصوب باشد.`
    : !rows.length ? "جدول قسط‌ها را پر کنید."
    : parts.some((a) => a <= 0n) ? "مبلغ همه‌ی قسط‌ها را وارد کنید."
    : !ordered ? "زمان قسط‌ها باید پشت سر هم باشد."
    : regular && planInterval(plan) === null ? "طبق متن این قرارداد، فاصله‌ی قسط‌ها باید یکسان باشد؛ فقط مبلغ‌ها می‌تواند متفاوت باشد."
    : gap < 0n || gap >= 10n ? `جمع قسط‌ها باید ${toman(debt)} باشد؛ ${gap > 0n ? `${toman(gap)} کم است` : `${toman(-gap)} زیاد است`}.` : null;
  const key = JSON.stringify([mode, plan, error]);
  useEffect(() => { onMode(mode !== "equal"); onValue({ rows: mode === "equal" ? undefined : plan, error }); }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const upd = (i: number, p: Partial<Line>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));

  return (
    <section className="stack" aria-label="برنامه‌ی قسط‌های قرارداد">
      <Select label="شیوه‌ی بازپرداخت" value={mode} onValue={(v) => { setMode(v as Mode); if (v === "custom" && !rows.length) setRows([{ month: "", due: "", amount: "" }]); }}
        options={[["equal", "قسط‌های مساوی"], ["profit", "سود یا کارمزد دوره‌ای، اصل در پایان"], ["custom", "جدول دلخواه"]]} />
      {mode === "profit" && <div className="fieldset-grid">
        <TextInput label="پرداخت سود هر چند ماه" ltr digits value={every} onValue={(v) => setEvery(digits(v))} />
        <TextInput label="تعداد نوبت‌ها" ltr digits value={count} onValue={(v) => setCount(digits(v))} hint={n(every) && n(count) ? `اصل بدهی در ماه ${fa(n(every) * n(count))} پرداخت می‌شود` : undefined} />
      </div>}
      {mode !== "equal" && <>
        {mode === "custom" && !regular && !fromPayment && <Select label="زمان قسط‌ها" value={dates} onValue={(v) => setDates(v as "month" | "due")} options={[["month", "چند ماه پس از قرارداد"], ["due", "تاریخ مشخص"]]} />}
        {rows.map((r, i) => (
          <div key={i} className="slot-row">
            {dates === "month" ? <TextInput label={`قسط ${fa(i + 1)} — ماه`} ltr digits value={r.month} onValue={(v) => upd(i, { month: digits(v) })} /> : <JalaliDateInput label={`سررسید قسط ${fa(i + 1)}`} value={r.due} onValue={(v) => upd(i, { due: v })} />}
            <TextInput label="مبلغ (تومان)" ltr digits value={r.amount} onValue={(v) => upd(i, { amount: v })} />
            <span /><Button size="sm" variant="ghost" onClick={() => setRows(rows.filter((_, j) => j !== i))}>حذف</Button>
          </div>
        ))}
        <div><Button size="sm" variant="outline" onClick={() => setRows([...rows, { month: "", due: "", amount: "" }])}>افزودن قسط</Button></div>
        <KV rows={[[debtLabel, toman(debt)], ["جمع قسط‌ها", toman(sum + (gap > 0n && gap < 10n ? gap : 0n))]]} />
        {dates === "month" && <p className="t-small t-muted">{fromPayment ? "ماه‌ها از روز انتشار واحدها شمرده می‌شود؛ تاریخ‌های چاپ‌شده در قرارداد تخمینی است و تاریخ‌های قطعی پس از پرداخت به شرکت اعلام می‌شود. " : "ماه‌ها از ۱۰ روز پس از تاریخ قرارداد شمرده می‌شود. "}همین جدول در متن قرارداد چاپ و مبنای یادآوری و وجه التزام می‌شود.</p>}
        {error && <p className="field-error">{error}</p>}
      </>}
    </section>
  );
}
