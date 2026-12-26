"use client";
import { useEffect, useState } from "react";
import { useAction, useApi, useQuery, ErrorBanner } from "@tp/client/react";
import { Banner, Button, Card, Chip, KV, Progress, TextArea, TextInput, fa, jdate, latin, toman } from "@tp/ui";
import type { CollateralItem } from "@tp/domain/contracts";
import { CollateralInput, R, cleanCollateral } from "@/components/CommitteeContract";
import { useStaff } from "@/lib/me";

interface Stage { id: string; seq: number; amount: string; spent: string; progress_pct: number; report: string; files: { id: string; filename: string }[]; status: string; approved_amount: string | null; confirmed_pct: number | null; return_reason: string | null; review_note: string | null; reviewer: string | null; requested_at: string }
interface Summary { approved_amount: string; paid: string; left: string; planned: number | null; closed: { at: string; reason: string; unpaid: string } | null; stages: Stage[] }
const ST: Record<string, [string, "warning" | "neutral" | "info" | "success"]> = { submitted: ["برای بررسی", "warning"], returned: ["نزد شرکت برای اصلاح", "neutral"], approved: ["تأیید شد؛ در دست پرداخت", "info"], paid: ["پرداخت شد", "success"], closed: ["بسته شد", "neutral"] };

/** A facility's payments after the first (doc 10 C14): the expert's review of the company's request, and ending the rest. */
export function StageDesk({ id, status, onDone }: { id: string; status: string; onDone: (m: string) => void }) {
  const api = useApi();
  const { can } = useStaff();
  const q = useQuery(`stages:${id}:${status}`, () => api.get<Summary>(`/admin/service-requests/${id}/stages`));
  const x = q.data;
  const cur = x?.stages.find((s) => s.status === "submitted");
  const [f, setF] = useState({ amount: "", pct: "", note: "", reason: "", end: "" });
  const [ending, setEnding] = useState(false);
  const [got, setGot] = useState<CollateralItem[]>([]);
  useEffect(() => { if (cur) setF((o) => ({ ...o, amount: (BigInt(cur.amount) / 10n).toString(), pct: String(cur.progress_pct) })); }, [cur?.id, cur?.requested_at]); // eslint-disable-line react-hooks/exhaustive-deps
  const post = useAction(async (idem, what: string, body: object, m: string) => { await api.post(`/admin/service-requests/${id}/stages/${what}`, body, { idem }); q.reload(); onDone(m); });
  const file = useAction(async (_k, doc: string) => { const r = await api.get<{ url: string }>(`/admin/service-requests/${id}/files/${doc}/view`); window.open(r.url, "_blank", "noopener"); });
  if (!x) return <ErrorBanner error={q.error} />;
  if (x.paid === "0" || (x.left === "0" && !x.stages.length)) return null;
  const amt = R(f.amount), pct = Number(latin(f.pct)), over = !!cur && !!amt && BigInt(amt) > BigInt(cur.amount);
  const files = (s: Stage) => s.files.map((y) => <button key={y.id} type="button" className="linklike" onClick={() => file.run(y.id)}>{y.filename}</button>);
  return (
    <>
      <ErrorBanner error={post.error ?? file.error} />
      {status === "stage_review" && cur && (
        <Card title={`بررسی مرحله‌ی ${fa(cur.seq)} پرداخت`} highlight>
          <div className="stack">
            <KV rows={[["مبلغ درخواستی", toman(cur.amount)], ["هزینه‌کرد تا امروز", `${toman(cur.spent)} از ${toman(x.paid)}`], ["پیشرفت اعلامی", `${fa(cur.progress_pct)}٪`], ["گزارش شرکت", <span key="r" style={{ whiteSpace: "pre-wrap" }}>{cur.report}</span>], ["مدارک", <span key="f" className="row">{files(cur)}</span>]]} />
            {can("stage.review") ? <>
              <div className="fieldset-grid">
                <TextInput label="مبلغ تأییدشده (تومان)" ltr digits value={f.amount} onValue={(v) => setF({ ...f, amount: v })} hint={amt ? toman(amt) : undefined} error={over ? "بیش از مبلغ درخواستی است." : undefined} />
                <TextInput label="پیشرفت تأییدشده (٪)" ltr digits value={f.pct} onValue={(v) => setF({ ...f, pct: v })} />
              </div>
              <TextArea label="یادداشت بررسی (شرکت نمی‌بیند)" rows={2} value={f.note} onValue={(v) => setF({ ...f, note: v })} />
              <CollateralInput value={got} onValue={setGot} label="وثایق تازه‌ای که برای این مرحله تحویل شد" />
              <div><Button busy={post.busy} disabled={!amt || over || f.pct === "" || pct > 100} onClick={() => post.run("review", { decision: "approve", amount: amt, confirmed_pct: pct, note: f.note.trim() || null, received: cleanCollateral(got) }, "تأیید شد؛ دستور پرداخت با واحد مالی است")}>تأیید و ارسال به واحد مالی</Button></div>
              <TextInput label="برای برگشت: چه چیزی باید اصلاح شود؟" value={f.reason} onValue={(v) => setF({ ...f, reason: v })} />
              <div><Button variant="outline" busy={post.busy} disabled={f.reason.trim().length < 3} onClick={() => post.run("review", { decision: "return", reason: f.reason.trim() }, "برای اصلاح به شرکت برگشت")}>برگشت به شرکت</Button></div>
            </> : <p className="t-muted">بررسی با کارشناس صندوق است.</p>}
          </div>
        </Card>
      )}
      <Card title="مرحله‌های پرداخت">
        <div className="stack">
          <Progress value={Number(BigInt(x.paid) / 1_000_000n)} max={Number(BigInt(x.approved_amount) / 1_000_000n) || 1} label="پرداخت‌شده از مبلغ مصوب" />
          <KV rows={[["مبلغ مصوب", toman(x.approved_amount)], ["پرداخت‌شده", toman(x.paid)], ["مانده", toman(x.left)], ...(x.planned ? [["مرحله‌ها طبق قرارداد", fa(x.planned)] as [string, string]] : [])]} />
          {status === "stages" && <Banner tone="info">منتظر درخواست شرکت برای مرحله‌ی بعد</Banner>}
          {x.closed && <Banner tone="info">پرداخت‌ها در {jdate(x.closed.at)} پایان داده شد ({toman(x.closed.unpaid)} پرداخت نشد): {x.closed.reason}</Banner>}
          {x.stages.length > 0 && <div className="table-wrap"><table className="table">
            <thead><tr><th>مرحله</th><th>درخواست</th><th>تأییدشده</th><th>پیشرفت</th><th>مدارک</th><th>بررسی</th><th>وضعیت</th></tr></thead>
            <tbody>{x.stages.map((s) => (
              <tr key={s.id}><td>{fa(s.seq)}</td><td>{toman(s.amount)}<div className="t-small t-muted">{jdate(s.requested_at)}</div></td><td>{s.approved_amount ? toman(s.approved_amount) : "—"}</td><td>{fa(s.confirmed_pct ?? s.progress_pct)}٪</td>
                <td><div className="stack-sm">{files(s)}</div></td><td>{s.reviewer ?? "—"}{(s.return_reason ?? s.review_note) && <div className="t-small">{s.return_reason ?? s.review_note}</div>}</td><td><Chip tone={ST[s.status]?.[1]}>{ST[s.status]?.[0]}</Chip></td></tr>
            ))}</tbody></table></div>}
          {["stages", "stage_review"].includes(status) && can("stage.close") && (ending ? (
            <div className="stack">
              <TextInput label="دلیل پایان پرداخت‌ها (برای شرکت)" value={f.end} onValue={(v) => setF({ ...f, end: v })} hint={`${toman(x.left)} دیگر پرداخت نمی‌شود و از حد اعتباری و قرارداد دفعات آزاد می‌شود. این کار برگشت ندارد.`} />
              <div className="row"><Button variant="danger" busy={post.busy} disabled={f.end.trim().length < 5} onClick={() => post.run("close", { reason: f.end.trim() }, "پرداخت‌ها پایان یافت")}>پایان دادن به پرداخت‌ها</Button><Button variant="ghost" onClick={() => setEnding(false)}>انصراف</Button></div>
            </div>
          ) : <div><Button size="sm" variant="outline" onClick={() => setEnding(true)}>مرحله‌های باقی‌مانده پرداخت نمی‌شود…</Button></div>)}
        </div>
      </Card>
    </>
  );
}
