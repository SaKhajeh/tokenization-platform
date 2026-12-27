"use client";
import { useState } from "react";
import { useAction, useApi, useQuery, ErrorBanner } from "@tp/client/react";
import { ApiError } from "@tp/client";
import { Banner, Button, Card, Chip, JalaliDateInput, KV, Progress, Select, TextInput, fa, jdate, latin, toman } from "@tp/ui";
import { R } from "@/components/CommitteeContract";
import { LoanActions, type LoanForActions } from "@/components/LoanActions";
import { OutsidePayments, type LoanForOutside } from "@/components/OutsidePayments";
import { paidHow, type OutsideWay } from "@tp/domain/repayments";
import { useStaff } from "@/lib/me";

interface Loan extends LoanForActions, LoanForOutside {
  penalty_waived: string;
  status: string; has_schedule: boolean; editable: boolean; total: string; repaid: string; remaining: string; overdue: string; penalty: string; penalty_paid: string; outstanding: string; late: { kind: string; rate: string };
  rows: { seq: number; due: string; amount: string; paid: string; state: "paid" | "overdue" | "due"; days_late: number }[];
  payments: { id: string; amount: string; method: string; paid_on: string; way: OutsideWay | null; reference: string | null; from_no: string | null }[];
  cheques: { id: string; bank: string; sayad: string; due_on: string; amount: string; status: string; reason: string | null; outcome_on: string | null }[];
}
export const today = () => new Date(Date.now() + 3.5 * 3600_000).toISOString().slice(0, 10);
export const CH_FA: Record<string, [string, "info" | "success" | "danger" | "neutral"]> = { held: ["نزد صندوق", "info"], ok: ["نزد صندوق", "info"], collected: ["وصول شد", "success"], bounced: ["برگشت خورد", "danger"], returned: ["عودت شد", "neutral"] };

/** The outcome of a cheque the fund holds: collected on a date, bounced with a reason, or handed back. */
export function ChequeOutcome({ path, status, due, canReturn, onDone }: { path: string; status: string; due: string; canReturn?: boolean; onDone: () => void }) {
  const api = useApi();
  const [v, setV] = useState<string>("");
  const [on, setOn] = useState(today());
  const [reason, setReason] = useState("");
  const go = useAction(async (idem) => { await api.post(path, { outcome: v, on: v === "returned" ? null : on, reason: reason.trim() || null }, { idem }); setV(""); onDone(); });
  const reached = due <= today();
  const opts: [string, string][] = [...(reached ? [["collected", "وصول شد"] as [string, string]] : []), ...(reached && status !== "bounced" ? [["bounced", "برگشت خورد"] as [string, string]] : []), ...(canReturn ? [["returned", "به شرکت عودت شد"] as [string, string]] : [])];
  if (!opts.length) return <span className="t-small t-muted">تا سررسید</span>;
  return (
    <div className="stack-sm">
      <Select label={<span className="sr-only">نتیجه‌ی چک</span>} value={v} placeholder="ثبت نتیجه" onValue={setV} options={opts} />
      {v && v !== "returned" && <JalaliDateInput label="تاریخ" value={on} onValue={setOn} />}
      {v === "bounced" && <TextInput label="دلیل (برای شرکت)" value={reason} onValue={setReason} />}
      {v && <Button size="sm" busy={go.busy} disabled={(v === "bounced" && !reason.trim()) || (v !== "returned" && !on)} onClick={() => go.run()}>ثبت</Button>}
      <ErrorBanner error={go.error} />
    </div>
  );
}

type Line = { due: string; amount: string; sayad: string };
/** Repayment of a facility for the fund (doc 10 C15): the instalments, the cheques received, and a schedule when the contract has none. */
export function RepaymentDesk({ id, onDone }: { id: string; onDone: (m: string) => void }) {
  const api = useApi();
  const { can } = useStaff();
  const q = useQuery(`loan:${id}`, () => api.get<Loan>(`/admin/service-requests/${id}/repayments`).catch((e: ApiError) => (e.status === 404 ? null : Promise.reject(e))));
  const [form, setForm] = useState<"cheques" | "schedule" | null>(null);
  const [bank, setBank] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const x = q.data;
  const save = useAction(async (idem) => {
    if (form === "cheques") await api.post(`/admin/service-requests/${id}/repayments/cheques`, { items: lines.map((l) => ({ bank: bank.trim(), sayad: latin(l.sayad).replace(/\D/g, ""), due_on: l.due, amount: R(l.amount) })) }, { idem });
    else await api.put(`/admin/service-requests/${id}/repayments/schedule`, { items: lines.map((l) => ({ due: l.due, amount: R(l.amount) })) });
    setForm(null); q.reload(); onDone(form === "cheques" ? "چک‌ها ثبت شد" : "جدول بازپرداخت ثبت شد");
  });
  if (!x) return q.error ? <ErrorBanner error={q.error} /> : null;
  const upd = (i: number, p: Partial<Line>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...p } : l)));
  const covered = new Set(x.cheques.filter((c) => c.status === "held").map((c) => c.due_on));
  // one line for each unpaid instalment that has no cheque yet, with its date and amount
  const open = (f: "cheques" | "schedule") => { setLines(f === "cheques" ? x.rows.filter((r) => r.state !== "paid" && !covered.has(r.due)).map((r) => ({ due: r.due, amount: ((BigInt(r.amount) - BigInt(r.paid)) / 10n).toString(), sayad: "" })) : [{ due: "", amount: "", sayad: "" }]); setForm(f); };
  const ready = lines.length > 0 && lines.every((l) => l.due && R(l.amount) && (form === "schedule" || latin(l.sayad).replace(/\D/g, "").length === 16)) && (form === "schedule" || bank.trim().length >= 2);
  return (
    <Card title="بازپرداخت" highlight={x.overdue !== "0" || !x.has_schedule} action={<Chip tone={x.status === "settled" ? "success" : x.overdue !== "0" ? "danger" : "info"}>{x.status === "settled" ? "تسویه شد" : x.called ? "حال‌شده" : x.overdue !== "0" ? "معوق" : "در جریان"}</Chip>}>
      <div className="stack">
        {!x.has_schedule ? <Banner tone="warning">این قرارداد جدول قسط ندارد؛ {can("repay.schedule") ? "تاریخ و مبلغ بازپرداخت‌ها (اصل و سهم سود) را ثبت کنید." : "مدیر اعتبارات آن را ثبت می‌کند."}</Banner> : <>
          <Progress value={Number(BigInt(x.repaid) / 1_000_000n)} max={Number(BigInt(x.total) / 1_000_000n) || 1} label="بازپرداخت‌شده" />
          <KV rows={[["کل بدهی", toman(x.total)], ["پرداخت‌شده", toman(x.repaid)], ["مانده", toman(x.remaining)], ["معوق", toman(x.overdue)], ["وجه التزام تأخیر تا امروز", `${toman(x.penalty)} (${fa(x.late.rate.replace(".", "٫"))} ${x.late.kind === "daily" ? "در هزار روزانه" : "٪ سالانه"})`], ...(x.penalty_paid !== "0" ? [["وجه التزام دریافت‌شده", toman(x.penalty_paid)] as [string, string]] : []), ...(x.penalty_waived !== "0" ? [["وجه التزام بخشیده‌شده", toman(x.penalty_waived)] as [string, string]] : [])]} />
          <div className="table-wrap"><table className="table"><thead><tr><th>قسط</th><th>سررسید</th><th>مبلغ</th><th>پرداخت‌شده</th><th>وضعیت</th></tr></thead>
            <tbody>{x.rows.map((r) => <tr key={r.seq}><td>{fa(r.seq)}</td><td>{jdate(r.due)}</td><td className="num">{toman(r.amount)}</td><td className="num">{toman(r.paid)}</td><td><Chip tone={r.state === "paid" ? "success" : r.state === "overdue" ? "danger" : "neutral"}>{r.state === "paid" ? "پرداخت شد" : r.state === "overdue" ? `${fa(r.days_late)} روز تأخیر` : "در موعد"}</Chip></td></tr>)}</tbody></table></div>
        </>}
        <LoanActions id={id} x={x} onDone={(m) => { q.reload(); onDone(m); }} />
        {x.reserved !== "0" && <Banner tone="info">یک دستور پرداخت تسهیلات تازه، {toman(x.reserved)} از این بدهی را تسویه می‌کند.</Banner>}
        {x.has_schedule && <OutsidePayments id={id} x={x} onDone={(m) => { q.reload(); onDone(m); }} />}
        {x.cheques.length > 0 && <><h3 className="t-h3">چک‌های اقساط</h3><div className="table-wrap"><table className="table"><thead><tr><th>بانک و صیاد</th><th>سررسید</th><th>مبلغ</th><th>وضعیت</th><th /></tr></thead>
          <tbody>{x.cheques.map((c) => <tr key={c.id}><td>{c.bank}<div className="t-small"><span className="ltr">{c.sayad}</span></div></td><td>{jdate(c.due_on)}</td><td className="num">{toman(c.amount)}</td>
            <td><Chip tone={CH_FA[c.status][1]}>{CH_FA[c.status][0]}</Chip>{(c.outcome_on || c.reason) && <div className="t-small">{[c.outcome_on && jdate(c.outcome_on), c.reason].filter(Boolean).join(" — ")}</div>}</td>
            <td>{can("repay.collect") && ["held", "bounced"].includes(c.status) && <ChequeOutcome path={`/admin/instalment-cheques/${c.id}/outcome`} status={c.status} due={c.due_on} canReturn onDone={() => { q.reload(); onDone("نتیجه‌ی چک ثبت شد"); }} />}</td></tr>)}</tbody></table></div></>}
        {x.payments.length > 0 && <><h3 className="t-h3">پرداخت‌ها</h3><ul className="list">{x.payments.map((p) => <li key={p.id}><span className="grow">{toman(p.amount)}</span><span className="t-small t-muted">{paidHow(p)} — {jdate(p.paid_on)}</span></li>)}</ul></>}
        {form && <div className="stack">
          {form === "cheques" && <TextInput label="بانک چک‌ها" value={bank} onValue={setBank} />}
          {lines.map((l, i) => <div key={i} className="slot-row">
            <JalaliDateInput label={`سررسید ${fa(i + 1)}`} value={l.due} onValue={(v) => upd(i, { due: v })} />
            <TextInput label="مبلغ (تومان)" ltr digits value={l.amount} onValue={(v) => upd(i, { amount: v })} />
            {form === "cheques" ? <TextInput label="شناسه‌ی صیادی" ltr digits value={l.sayad} onValue={(v) => upd(i, { sayad: v })} /> : <span />}
            <Button size="sm" variant="ghost" onClick={() => setLines(lines.filter((_, j) => j !== i))}>حذف</Button>
          </div>)}
          <div><Button size="sm" variant="outline" onClick={() => setLines([...lines, { due: "", amount: "", sayad: "" }])}>افزودن ردیف</Button></div>
          <ErrorBanner error={save.error} />
          <div className="row"><Button busy={save.busy} disabled={!ready} onClick={() => save.run()}>{form === "cheques" ? "ثبت چک‌ها" : "ثبت جدول بازپرداخت"}</Button><Button variant="ghost" onClick={() => setForm(null)}>انصراف</Button></div>
        </div>}
        {!form && x.status === "active" && <div className="row">
          {x.has_schedule && can("repay.cheques") && <Button size="sm" variant="outline" onClick={() => open("cheques")}>ثبت چک‌های اقساط</Button>}
          {x.editable && can("repay.schedule") && <Button size="sm" variant="outline" onClick={() => open("schedule")}>{x.has_schedule ? "ثبت دوباره‌ی جدول" : "ثبت جدول بازپرداخت"}</Button>}
        </div>}
      </div>
    </Card>
  );
}
