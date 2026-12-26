"use client";
import { useState } from "react";
import { useAction, useApi, useQuery, ErrorBanner } from "@tp/client/react";
import { Banner, Button, Card, Chip, JalaliDateInput, KV, Select, TextArea, TextInput, fa, jdate, latin, toman } from "@tp/ui";
import { R } from "@/components/CommitteeContract";
import { ChequeOutcome } from "@/components/RepaymentDesk";
import { useStaff } from "@/lib/me";

interface Cheque { id: string; issuer: string; issuer_id: string | null; bank: string; sayad: string; due_on: string; amount: string; image_ids: string[]; status: string; reason: string | null; days: number; price: string | null }
interface Debt { note: string | null; letter_amount: string; terms: { ceiling: string; max_months: number; valid_to: string; rate_bps: number | null } | null; approved_amount: string | null; approved_face: string; approved_price: string; contract: { face: string; price: string } | null; cheques: Cheque[] }
const ST: Record<string, [string, "neutral" | "info" | "success" | "danger"]> = { draft: ["نزد شرکت", "neutral"], sent: ["برای بررسی", "info"], ok: ["تأیید", "success"], fix: ["برگشت برای اصلاح", "danger"], out: ["کنار گذاشته شد", "danger"], collected: ["وصول شد", "success"], bounced: ["برگشت خورد", "danger"] };

/** Debt purchase for the fund (doc 10 C9): scoring, the monthly rate, and the review of each cheque. */
export function DebtDesk({ id, status, defaultRate, onDone }: { id: string; status: string; defaultRate?: number; onDone: (m: string) => void }) {
  const api = useApi();
  const { can } = useStaff();
  const q = useQuery(`debt:${id}:${status}`, () => api.get<Debt>(`/admin/service-requests/${id}/debt`));
  const [f, setF] = useState({ ceiling: "", months: "3", until: "", note: "", rate: defaultRate ? String(defaultRate / 100) : "3" });
  const [dec, setDec] = useState<Record<string, { decision: string; reason: string }>>({});
  const post = useAction(async (idem, what: string, body: object, m: string) => { await api.post(`/admin/service-requests/${id}/${what}`, body, { idem }); setDec({}); q.reload(); onDone(m); });
  const file = useAction(async (_k, doc: string) => { const r = await api.get<{ url: string }>(`/admin/service-requests/${id}/files/${doc}/view`); window.open(r.url, "_blank", "noopener"); });
  const x = q.data;
  if (!x) return <ErrorBanner error={q.error} />;
  const sent = x.cheques.filter((c) => c.status === "sent");
  const bps = Math.round(Number(latin(f.rate).replace("٫", ".")) * 100);
  const ready = sent.length > 0 && sent.every((c) => { const d = dec[c.id]; return d?.decision && (d.decision === "ok" || d.reason.trim().length > 0); });
  return (
    <>
      <ErrorBanner error={post.error ?? file.error} />
      {status === "debt_scoring" && can("contract.draft") && (
        <Card title="امتیازدهی خرید دین" highlight>
          <div className="stack">
            <div className="fieldset-grid">
              <TextInput label="سقف پیشنهادی (تومان)" ltr digits value={f.ceiling} onValue={(v) => setF({ ...f, ceiling: v })} hint={`حداکثر مبلغ نامه: ${toman(x.letter_amount)}`} />
              <Select label="حداکثر فاصله تا سررسید" value={f.months} onValue={(v) => setF({ ...f, months: v })} options={["1", "2", "3", "4", "5", "6"].map((m) => [m, `${fa(m)} ماه`])} />
              <JalaliDateInput label="اعتبار شرایط تا" value={f.until} onValue={(v) => setF({ ...f, until: v })} />
            </div>
            <TextArea label="توضیح برای کمیته (شرکت نمی‌بیند)" rows={2} value={f.note} onValue={(v) => setF({ ...f, note: v })} />
            <div><Button busy={post.busy} disabled={!R(f.ceiling) || !f.until} onClick={() => post.run("debt-scoring", { ceiling: R(f.ceiling), max_months: Number(f.months), valid_to: f.until, note: f.note.trim() || null }, "برای کمیته فرستاده شد")}>ارسال به کمیته</Button></div>
          </div>
        </Card>
      )}
      {status === "debt_rate" && (can("contract.activate") ? (
        <Card title="نرخ خرید دین" highlight>
          <div className="stack">
            <TextInput label="نرخ تنزیل ماهانه (٪)" ltr value={f.rate} onValue={(v) => setF({ ...f, rate: v })} />
            <p className="t-small t-muted">بهای هر چک = مبلغ اسمی − مبلغ اسمی × نرخ × روز مانده ÷ ۳۰</p>
            <div><Button busy={post.busy} disabled={!(bps > 0 && bps <= 2000)} onClick={() => post.run("debt-rate", { monthly_bps: bps }, "نرخ ثبت و به شرکت اعلام شد")}>ثبت نرخ و درخواست چک‌ها</Button></div>
          </div>
        </Card>
      ) : <Banner tone="info">نرخ را مدیر صندوق تعیین می‌کند.</Banner>)}
      <Card title="خرید دین" highlight={status === "cheque_review"}>
        <div className="stack">
          {x.terms ? <KV rows={[["سقف پیشنهادی کارشناس", toman(x.terms.ceiling)], ["حداکثر سررسید", `${fa(x.terms.max_months)} ماه`], ["اعتبار شرایط تا", jdate(x.terms.valid_to)], ...(x.approved_amount ? [["سقف مصوب", toman(x.approved_amount)] as [string, string]] : []), ...(x.terms.rate_bps ? [["نرخ ماهانه", `${fa(String(x.terms.rate_bps / 100).replace(".", "٫"))}٪`] as [string, string]] : []), ...(x.note ? [["توضیح کارشناس", x.note] as [string, string]] : [])]} /> : <p className="t-muted">هنوز امتیازدهی نشده است.</p>}
          {x.cheques.length > 0 && <div className="table-wrap"><table className="table">
            <thead><tr><th>صادرکننده</th><th>بانک و صیاد</th><th>سررسید</th><th>مبلغ</th><th>بهای امروز</th><th>تصویر</th><th>وضعیت</th></tr></thead>
            <tbody>{x.cheques.map((c) => {
              const d = dec[c.id] ?? { decision: "", reason: "" };
              return (
                <tr key={c.id}>
                  <td>{c.issuer}{c.issuer_id && <div className="t-small t-muted ltr">{c.issuer_id}</div>}</td><td>{c.bank}<div className="t-small"><span className="ltr">{c.sayad}</span></div></td>
                  <td>{jdate(c.due_on)}<div className="t-small t-muted">{fa(c.days)} روز</div></td><td className="num">{toman(c.amount)}</td><td className="num">{c.price ? toman(c.price) : "—"}</td>
                  <td><div className="stack-sm">{c.image_ids.map((i, n) => <button key={i} type="button" className="linklike" onClick={() => file.run(i)}>تصویر {fa(n + 1)}</button>)}</div></td>
                  <td>{status === "cheque_review" && c.status === "sent" && can("contract.draft") ? (
                    <div className="stack-sm">
                      <Select label={<span className="sr-only">تصمیم چک {c.issuer}</span>} value={d.decision} placeholder="تصمیم" onValue={(v) => setDec({ ...dec, [c.id]: { ...d, decision: v } })} options={[["ok", "تأیید"], ["fix", "برگشت برای اصلاح"], ["out", "کنار گذاشتن"]]} />
                      {d.decision && d.decision !== "ok" && <TextInput label="دلیل (برای شرکت)" value={d.reason} onValue={(v) => setDec({ ...dec, [c.id]: { ...d, reason: v } })} />}
                    </div>
                  ) : <><Chip tone={ST[c.status]?.[1]}>{ST[c.status]?.[0]}</Chip>{c.reason && <div className="t-small">{c.reason}</div>}{status === "completed" && ["ok", "bounced"].includes(c.status) && can("repay.collect") && <ChequeOutcome path={`/admin/debt-cheques/${c.id}/outcome`} status={c.status} due={c.due_on} onDone={() => { q.reload(); onDone("نتیجه‌ی چک ثبت شد"); }} />}</>}</td>
                </tr>
              );
            })}</tbody>
          </table></div>}
          {x.contract ? <KV rows={[["مبلغ اسمی در قرارداد", toman(x.contract.face)], ["بهای خرید در قرارداد", <b key="p">{toman(x.contract.price)}</b>]]} />
            : x.approved_face !== "0" && <KV rows={[["جمع تأییدشده", toman(x.approved_face)], ["بهای امروز", toman(x.approved_price)]]} />}
          {status === "cheque_review" && can("contract.draft") && <div><Button busy={post.busy} disabled={!ready} onClick={() => post.run("cheques/review", { items: sent.map((c) => ({ id: c.id, decision: dec[c.id].decision, reason: dec[c.id].decision === "ok" ? null : dec[c.id].reason.trim() })) }, "بررسی چک‌ها ثبت شد")}>ثبت بررسی چک‌ها</Button></div>}
        </div>
      </Card>
    </>
  );
}
