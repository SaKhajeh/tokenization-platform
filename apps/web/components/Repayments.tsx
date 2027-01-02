"use client";
import Link from "next/link";
import { useState } from "react";
import { useAction, useApi, useQuery, useStepUp, ErrorBanner } from "@tp/client/react";
import { ApiError } from "@tp/client";
import { Banner, Button, Card, Chip, KV, Progress, TextInput, fa, jdate, latin, toman } from "@tp/ui";
import { paidHow, type OutsideWay } from "@tp/domain/repayments";
import { useMe } from "@/lib/me";

interface Row { seq: number; due: string; amount: string; paid: string; state: "paid" | "overdue" | "due"; days_late: number }
interface Loan {
  status: "active" | "settled"; has_schedule: boolean; total: string; repaid: string; remaining: string; overdue: string; penalty: string; outstanding: string; late: { kind: "daily" | "annual"; rate: string };
  called: { pay_by: string; reason: string } | null; penalty_waived: string; actions: { id: string; kind: string; status: string; payload: { items?: { due: string; amount: string }[] } }[];
  next: { seq: number; due: string; amount: string } | null; rows: Row[]; payments: { id: string; amount: string; method: "wallet" | "cheque" | "outside" | "facility"; paid_on: string; way: OutsideWay | null; reference: string | null; from_no: string | null }[]; reserved: string;
  cheques: { id: string; bank: string; sayad: string; due_on: string; amount: string; status: "held" | "collected" | "bounced" | "returned"; reason: string | null }[];
}
const CH: Record<string, [string, "info" | "success" | "danger" | "neutral"]> = { held: ["نزد صندوق", "info"], collected: ["وصول شد", "success"], bounced: ["برگشت خورد", "danger"], returned: ["به شما برگردانده شد", "neutral"] };
const digits = (s: string) => latin(s).replace(/\D/g, "");
const up = (r: string) => ((BigInt(r) + 9n) / 10n).toString(); // rials to toman, rounded up so nothing stays behind

/** What the company owes on a facility (doc 10 C15): the instalments, the penalty if late, and paying from the wallet. */
export function Repayments({ requestId }: { requestId: string }) {
  const api = useApi();
  const stepUp = useStepUp();
  const { org } = useMe();
  const q = useQuery(org ? `loan:${requestId}` : null, () => api.get<Loan>(`/service-requests/${requestId}/repayments`).catch((e: ApiError) => (e.status === 404 ? null : Promise.reject(e))));
  const bal = useQuery(org && q.data?.status === "active" ? `bal:${org.id}` : null, () => api.get<{ available: string }>("/balances"));
  const [amt, setAmt] = useState("");
  const x = q.data;
  const rial = (() => { const v = BigInt(digits(amt) || "0") * 10n; return x && v > BigInt(x.outstanding) - BigInt(x.reserved) && v - BigInt(x.outstanding) + BigInt(x.reserved) < 10n ? BigInt(x.outstanding) - BigInt(x.reserved) : v; })();
  const pay = useAction(async (idem) => {
    await stepUp("POST", `/service-requests/${requestId}/repayments`, { amount: rial.toString() }, { idem, title: "پرداخت قسط از کیف پول", summary: <span>{toman(rial)}</span> });
    setAmt(""); q.reload(); bal.reload();
  });
  const answer = useAction(async (idem, id: string, accept: boolean) => {
    await stepUp("POST", `/service-requests/${requestId}/loan-actions/${id}/answer`, { accept }, { idem, title: accept ? "پذیرش قسط‌های تازه" : "نپذیرفتن قسط‌های تازه" });
    q.reload();
  });
  if (!x) return q.error ? <ErrorBanner error={q.error} /> : null;
  if (!x.has_schedule) return <Card title="بازپرداخت"><p className="t-muted">جدول بازپرداخت این قرارداد را صندوق ثبت می‌کند.</p></Card>;
  const late = BigInt(x.overdue) > 0n || BigInt(x.penalty) > 0n;
  const now = BigInt(x.overdue) + BigInt(x.penalty);
  const max = BigInt(x.outstanding) - BigInt(x.reserved); // a payout under way settles the rest
  const over = rial > max, short = !!bal.data && rial > BigInt(bal.data.available);
  const canPay = ["org_admin", "approver"].includes(org?.my_role ?? "");
  const cheque = x.cheques.some((c) => c.status === "held");
  const offer = x.actions.find((a) => a.status === "offered");
  return (<>
    {offer && (
      <Card title="پیشنهاد زمان‌بندی تازه‌ی اقساط" highlight>
        <div className="stack">
          <p>صندوق پیشنهاد داده است مانده‌ی بدهی ({toman(x.remaining)}) با این قسط‌ها پرداخت شود:</p>
          <ul className="list">{offer.payload.items!.map((r, i) => <li key={r.due}><span className="grow">{fa(i + 1)}. {toman(r.amount)}</span><span className="t-small t-muted">{jdate(r.due)}</span></li>)}</ul>
          {x.penalty !== "0" && <p className="t-small t-muted">وجه التزام تأخیر تا امروز ({toman(x.penalty)}) جداگانه باقی می‌ماند.</p>}
          {cheque && <p className="t-small t-muted">پس از پذیرش، کارشناس صندوق برای عوض‌کردن چک‌های اقساط با شما هماهنگ می‌کند.</p>}
          <ErrorBanner error={answer.error} />
          {canPay ? <div className="row"><Button busy={answer.busy} onClick={() => answer.run(offer.id, true)}>می‌پذیرم؛ تأیید با رمز پیامکی</Button><Button variant="ghost" busy={answer.busy} onClick={() => answer.run(offer.id, false)}>نمی‌پذیرم</Button></div> : <p className="t-small t-muted">پاسخ با مدیر یا تأییدکننده‌ی شرکت است.</p>}
        </div>
      </Card>
    )}
    <Card title="بازپرداخت" highlight={late || !!x.called} action={x.status === "settled" ? <Chip tone="success">تسویه شد</Chip> : late ? <Chip tone="danger">معوق</Chip> : undefined}>
      <div className="stack">
        <Progress value={Number(BigInt(x.repaid) / 1_000_000n)} max={Number(BigInt(x.total) / 1_000_000n) || 1} label="بازپرداخت‌شده" />
        <KV rows={[["کل بازپرداخت", toman(x.total)], ["پرداخت‌شده", toman(x.repaid)], ["مانده", toman(x.remaining)],
          ...(late ? [["معوق", toman(x.overdue)], ["وجه التزام تأخیر تا امروز", toman(x.penalty)]] as [string, string][] : x.next ? [["قسط بعدی", `${toman(x.next.amount)} — ${jdate(x.next.due)}`]] as [string, string][] : [])]} />
        {x.called && x.status === "active" && <Banner tone="danger">صندوق طبق قرارداد کل بدهی را حال کرده است؛ مهلت پرداخت {jdate(x.called.pay_by)}. دلیل: {x.called.reason}</Banner>}
        {x.penalty_waived !== "0" && <Banner tone="success">{toman(x.penalty_waived)} از وجه التزام تأخیر بخشیده شد.</Banner>}
        {x.overdue !== "0" && <Banner tone="danger">تا پرداخت قسط معوق، هر روز وجه التزام ({fa(x.late.rate.replace(".", "٫"))} {x.late.kind === "daily" ? "در هزار روزانه" : "درصد سالانه"} طبق قرارداد) اضافه می‌شود.</Banner>}
        {x.reserved !== "0" && <Banner tone="info">{toman(x.reserved)} از این بدهی با پرداخت تسهیلات تازه‌ی شما تسویه می‌شود.</Banner>}
        {x.status === "active" && (canPay ? <>
          {cheque && !late && <p className="t-small t-muted">برای قسط‌ها چک داده‌اید؛ صندوق آن‌ها را در سررسید وصول می‌کند. اگر از کیف پول بپردازید، چک همان قسط را از صندوق پس بگیرید.</p>}
          <TextInput label="مبلغ پرداخت از کیف پول (تومان)" ltr digits value={amt} onValue={setAmt} hint={bal.data ? `موجودی: ${toman(bal.data.available)}` : undefined} error={over ? "بیش از مانده‌ی بدهی است." : undefined} />
          <div className="row">
            {late ? <Button size="sm" variant="outline" onClick={() => setAmt(up(now.toString()))}>همه‌ی معوق</Button> : x.next && <Button size="sm" variant="outline" onClick={() => setAmt(up(x.next!.amount))}>قسط بعدی</Button>}
            <Button size="sm" variant="ghost" onClick={() => setAmt(up(max.toString()))}>کل مانده</Button>
          </div>
          {short && <Banner tone="warning">موجودی کافی نیست؛ ابتدا <Link href="/wallet">واریز کنید</Link>.</Banner>}
          <ErrorBanner error={pay.error} />
          <div><Button busy={pay.busy} disabled={rial <= 0n || over || short || !bal.data} onClick={() => pay.run()}>پرداخت</Button></div>
        </> : <p className="t-small t-muted">پرداخت با مدیر یا تأییدکننده‌ی شرکت است.</p>)}
        <details className="faq" open={x.rows.length <= 6}><summary>قسط‌ها ({fa(x.rows.length)})</summary><ul className="list">{x.rows.map((r) => (
          <li key={r.seq}><span className="grow">{fa(r.seq)}. {toman(r.amount)}<span className="v2-item-s">{jdate(r.due)}{r.state !== "paid" && r.paid !== "0" ? ` · ${toman(r.paid)} پرداخت شده` : ""}</span></span>
            <Chip tone={r.state === "paid" ? "success" : r.state === "overdue" ? "danger" : "neutral"}>{r.state === "paid" ? "پرداخت شد" : r.state === "overdue" ? `${fa(r.days_late)} روز تأخیر` : "در موعد"}</Chip></li>
        ))}</ul></details>
        {x.cheques.length > 0 && <details className="faq"><summary>چک‌های اقساط ({fa(x.cheques.length)})</summary><ul className="list">{x.cheques.map((c) => (
          <li key={c.id}><span className="grow">{toman(c.amount)}<span className="v2-item-s">{c.bank} · سررسید {jdate(c.due_on)}{c.reason ? ` · ${c.reason}` : ""}</span></span><Chip tone={CH[c.status][1]}>{CH[c.status][0]}</Chip></li>))}</ul></details>}
        {x.payments.length > 0 && <details className="faq"><summary>پرداخت‌ها ({fa(x.payments.length)})</summary><ul className="list">{x.payments.map((p) => (
          <li key={p.id}><span className="grow">{toman(p.amount)}<span className="v2-item-s">{jdate(p.paid_on)}</span></span><span className="t-small t-muted">{paidHow(p)}</span></li>))}</ul></details>}
      </div>
    </Card>
  </>);
}
