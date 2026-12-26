"use client";
import { useEffect, useState } from "react";
import { useAction, useApi, useQuery, useStepUp, ErrorBanner } from "@tp/client/react";
import { Banner, Button, Card, Chip, KV, Progress, TextArea, TextInput, fa, jdate, latin, toman } from "@tp/ui";
import { DocLink } from "@/components/ContractSteps";
import { FilePick } from "@/components/FilePick";
import { useMe } from "@/lib/me";
import type { ServiceRequest } from "@/lib/services";

interface Stage { id: string; seq: number; amount: string; spent: string; progress_pct: number; report: string; files: { id: string; filename: string }[]; status: "submitted" | "returned" | "approved" | "paid" | "closed"; approved_amount: string | null; confirmed_pct: number | null; return_reason: string | null; requested_at: string }
interface Summary { status: string; approved_amount: string; paid: string; left: string; planned: number | null; closed: { reason: string; unpaid: string } | null; stages: Stage[] }
const ST: Record<Stage["status"], [string, "info" | "danger" | "success" | "neutral"]> = { submitted: ["در بررسی کارشناس", "info"], returned: ["نیاز به اصلاح", "danger"], approved: ["تأیید شد؛ در دست پرداخت", "info"], paid: ["پرداخت شد", "success"], closed: ["بسته شد", "neutral"] };
const digits = (s: string) => latin(s).replace(/\D/g, "");
const rial = (t: string) => (BigInt(digits(t) || "0") * 10n).toString();
const T = (r: string) => (BigInt(r) / 10n).toString();

/** A facility paid in stages (doc 10 C14): what was paid, what is left, and the company's request for the next payment. */
export function PaymentStages({ d, reload }: { d: ServiceRequest; reload: () => void }) {
  const api = useApi();
  const stepUp = useStepUp();
  const { org } = useMe();
  const q = useQuery(org ? `stages:${d.id}:${d.status}` : null, () => api.get<Summary>(`/service-requests/${d.id}/stages`));
  const [f, setF] = useState({ amount: "", spent: "", pct: "", report: "", files: [] as { id: string; name: string }[] });
  const x = q.data;
  const back = x?.stages.find((s) => s.status === "returned");
  // a returned request opens with what the company wrote
  useEffect(() => { if (back) setF({ amount: T(back.amount), spent: T(back.spent), pct: String(back.progress_pct), report: back.report, files: back.files.map((y) => ({ id: y.id, name: y.filename })) }); }, [back?.id, back?.requested_at]); // eslint-disable-line react-hooks/exhaustive-deps
  const next = x ? back?.seq ?? Math.max(1, ...x.stages.map((s) => s.seq)) + 1 : 2;
  const send = useAction(async (idem) => {
    await stepUp("POST", `/service-requests/${d.id}/stages`, { amount: rial(f.amount), spent: rial(f.spent), progress_pct: Number(digits(f.pct)), report: f.report.trim(), document_ids: f.files.map((y) => y.id) },
      { idem, title: `درخواست مرحله‌ی ${fa(next)} پرداخت`, summary: <span>{toman(rial(f.amount))}</span> });
    q.reload(); reload();
  });
  if (!x) return <ErrorBanner error={q.error} />;
  if (x.paid === "0" || (x.left === "0" && !x.stages.length)) return null; // not paid yet, or paid at once
  const canSend = ["org_admin", "approver"].includes(org?.my_role ?? "");
  const min = Math.max(0, ...x.stages.filter((s) => s.status === "paid").map((s) => s.confirmed_pct ?? 0));
  const pct = Number(digits(f.pct));
  const overLeft = BigInt(rial(f.amount)) > BigInt(x.left), overSpent = BigInt(rial(f.spent)) > BigInt(x.paid);
  const ready = rial(f.amount) !== "0" && !overLeft && digits(f.spent) !== "" && !overSpent && digits(f.pct) !== "" && pct >= min && pct <= 100 && f.report.trim().length >= 10 && f.files.length > 0;
  return (
    <>
      <Card title="پرداخت‌های تسهیلات">
        <div className="stack-sm">
          <Progress value={Number(BigInt(x.paid) / 1_000_000n)} max={Number(BigInt(x.approved_amount) / 1_000_000n) || 1} label="پرداخت‌شده از مبلغ مصوب" />
          <KV rows={[["مبلغ مصوب", toman(x.approved_amount)], ["پرداخت‌شده", toman(x.paid)], [x.closed ? "پرداخت‌نشده" : "مانده", toman(x.left)], ...(x.planned ? [["مرحله‌ها طبق قرارداد", `${fa(x.planned)} مرحله`] as [string, string]] : [])]} />
          {x.closed && <Banner tone="info">صندوق پرداخت مرحله‌های باقی‌مانده را پایان داد: {x.closed.reason}</Banner>}
          {x.stages.length > 0 && <ul className="list">{x.stages.map((s) => (
            <li key={s.id} style={{ alignItems: "flex-start" }}>
              <span className="grow">مرحله‌ی {fa(s.seq)} — {toman(s.approved_amount ?? s.amount)}<span className="v2-item-s">پیشرفت {fa(s.confirmed_pct ?? s.progress_pct)}٪ · درخواست {jdate(s.requested_at)}</span>
                {s.status !== "returned" && <span className="row" style={{ gap: 12 }}>{s.files.map((y) => <DocLink key={y.id} id={y.id}>{y.filename}</DocLink>)}</span>}</span>
              <Chip tone={ST[s.status][1]}>{ST[s.status][0]}</Chip>
            </li>
          ))}</ul>}
        </div>
      </Card>
      {d.status === "stages" && (
        <Card title={back ? `مرحله‌ی ${fa(next)}: اصلاح و ارسال دوباره` : `درخواست مرحله‌ی ${fa(next)} پرداخت`} highlight>
          {!canSend ? <p className="t-muted">این درخواست را مدیر یا تأییدکننده‌ی شرکت می‌فرستد.</p> : <div className="stack">
            {back?.return_reason && <Banner tone="danger">{back.return_reason}</Banner>}
            <p className="t-small t-muted">هر وقت طرح به اندازه‌ی کافی پیش رفت، بفرستید. طبق قرارداد، پرداخت پس از تأیید پیشرفت و هزینه‌کرد انجام می‌شود.</p>
            <div className="fieldset-grid">
              <TextInput label="مبلغ این مرحله (تومان)" ltr digits value={f.amount} onValue={(v) => setF({ ...f, amount: v })} hint={`حداکثر ${toman(x.left)}`} error={overLeft ? "بیش از مانده است." : undefined} />
              <TextInput label="هزینه‌کرد تا امروز از پرداخت‌های قبل (تومان)" ltr digits value={f.spent} onValue={(v) => setF({ ...f, spent: v })} hint={`از ${toman(x.paid)}`} error={overSpent ? "بیش از مبلغ دریافتی است." : undefined} />
              <TextInput label="پیشرفت طرح (٪)" ltr digits value={f.pct} onValue={(v) => setF({ ...f, pct: v })} error={f.pct && (pct > 100 || pct < min) ? `بین ${fa(min)} و ${fa(100)}` : undefined} />
            </div>
            <TextArea label="گزارش پیشرفت" rows={4} value={f.report} onValue={(v) => setF({ ...f, report: v })} />
            <div className="row"><span>فاکتورها و مدارک</span>{f.files.map((y) => <Chip key={y.id}>{y.name} <button type="button" className="linklike" aria-label={`حذف ${y.name}`} onClick={() => setF({ ...f, files: f.files.filter((z) => z.id !== y.id) })}>×</button></Chip>)}
              {f.files.length < 20 && <FilePick size="sm" label="پیوست مدرک" onUploaded={(id, file) => setF((o) => ({ ...o, files: [...o.files, { id, name: file.name }] }))} />}</div>
            <ErrorBanner error={send.error} />
            <div><Button busy={send.busy} disabled={!ready} onClick={() => send.run()}>امضا و ارسال درخواست</Button></div>
          </div>}
        </Card>
      )}
    </>
  );
}
