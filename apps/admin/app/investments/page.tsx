"use client";
import { useState } from "react";
import { useAction, useApi, useQuery, ErrorBanner } from "@tp/client/react";
import { Banner, Button, Card, Chip, Empty, KV, Select, TextArea, Tabs, jdate, toman } from "@tp/ui";
import { Shell } from "@/components/Shell";
import { useStaff } from "@/lib/me";

interface Inv { id: string; request_no: string; title: string; summary: string; stage: string; amount_rials: string; status: string; company_note: string | null; decision_note: string | null; legal_name: string; created_at: string; decided_at: string | null; recommend_note: string | null; recommended_at: string | null }
const ST: Record<string, [string, string]> = { submitted: ["منتظر بررسی", "warning"], more_docs: ["مدارک بیشتر", "info"], scoring: ["اعتبارسنجی", "info"], crowdfunding: ["تأمین مالی جمعی", "success"], rejected: ["رد", "neutral"], withdrawn: ["پس گرفته شد", "neutral"] };
const STAGE: Record<string, string> = { idea: "ایده", prototype: "نمونه‌ی اولیه", pilot: "تولید آزمایشی", sales: "فروش", growth: "توسعه" };

/**
 * Investment requests (doc 09 S13, D7): more documents, credit scoring, crowdfunding (fund manager only) or reject.
 * The investment assessment itself happens outside the system.
 */
export default function Investments() {
  const api = useApi();
  const { has, can } = useStaff();
  const [tab, setTab] = useState<"open" | "all">("open");
  const q = useQuery("investments", () => api.get<Inv[]>("/admin/investment-requests"));
  const [sel, setSel] = useState<string | null>(null);
  const [dec, setDec] = useState("more_docs");
  const [note, setNote] = useState("");
  const decide = useAction(async (idem) => { await api.post(`/admin/investment-requests/${sel}/decision`, { decision: dec, note: note.trim() }, { idem }); setNote(""); setSel(null); q.reload(); });
  const recommend = useAction(async (idem) => { await api.post(`/admin/investment-requests/${sel}/recommend`, { note: note.trim() }, { idem }); setNote(""); q.reload(); });
  const rows = q.data?.filter((x) => tab === "all" || x.status === "submitted") ?? [];
  const cur = q.data?.find((x) => x.id === sel);
  const opts: [string, string][] = [["more_docs", "مدارک بیشتر"], ["scoring", "ارجاع به اعتبارسنجی"], ...(has("fund_manager") && can("inv.decide") ? [["crowdfunding", "انتخاب برای تأمین مالی جمعی"] as [string, string]] : can("inv.recommend") && !cur?.recommended_at ? [["recommend", "پیشنهاد به مدیر صندوق برای تأمین مالی جمعی"] as [string, string]] : []), ["rejected", "رد"]];
  return (
    <Shell title="درخواست‌های سرمایه‌گذاری">
      <div className="stack">
        <Tabs tabs={[["open", "منتظر بررسی"], ["all", "همه"]]} value={tab} onChange={setTab} />
        <ErrorBanner error={q.error} />
        {q.data && rows.length === 0 && <Empty title="موردی نیست" />}
        <div className="grid-2" style={{ alignItems: "start" }}>
          <Card>
            <ul className="list">{rows.map((x) => (
              <li key={x.id}><button className="linklike" onClick={() => { setSel(x.id); setDec(x.recommended_at && has("fund_manager") ? "crowdfunding" : "more_docs"); }}>{x.request_no} — {x.legal_name}: {x.title}</button><Chip tone={ST[x.status]?.[1] as any}>{ST[x.status]?.[0]}</Chip></li>
            ))}</ul>
          </Card>
          {cur && (
            <Card highlight title={`${cur.request_no} — ${cur.title}`}>
              <KV rows={[["شرکت", cur.legal_name], ["مبلغ", toman(cur.amount_rials)], ["مرحله", STAGE[cur.stage] ?? cur.stage], ["ثبت", jdate(cur.created_at)], ["شرح", cur.summary],
                ...(cur.company_note ? [["پاسخ شرکت", cur.company_note] as [string, string]] : []), ...(cur.decision_note ? [["تصمیم پیشین", cur.decision_note] as [string, string]] : [])]} />
              {cur.status === "submitted" ? (
                <div className="stack" style={{ marginTop: 12 }}>
                  {cur.recommended_at && <Banner tone="success">کارشناس توکن‌سازی این طرح را برای تأمین مالی جمعی پیشنهاد کرده است ({jdate(cur.recommended_at)}): {cur.recommend_note}{!has("fund_manager") && " — منتظر تصمیم مدیر صندوق."}</Banner>}
                  {can("inv.recommend") && !cur.recommended_at && !has("fund_manager") && <p className="t-small t-muted">اگر طرح برای تأمین مالی جمعی مناسب است، «پیشنهاد به مدیر صندوق» را بزنید؛ باز کردن آن با مدیر صندوق است.</p>}
                  <Select label="تصمیم" value={dec} onValue={setDec} options={opts} />
                  <TextArea label={dec === "recommend" ? "دلیل پیشنهاد (فقط صندوق می‌بیند)" : "پیام به شرکت"} value={note} onValue={setNote} rows={3} />
                  {dec === "crowdfunding" && <Banner tone="info">تأمین مالی جمعی برای شرکت باز می‌شود و پرونده‌ی اعتباری آن (برای حد اعتباری) باز می‌شود.</Banner>}
                  <ErrorBanner error={decide.error ?? recommend.error} />
                  <Button busy={decide.busy || recommend.busy} disabled={note.trim().length < 5} onClick={() => (dec === "recommend" ? recommend.run() : decide.run())}>{dec === "recommend" ? "ارسال پیشنهاد" : "ثبت تصمیم"}</Button>
                </div>
              ) : <p className="t-small t-muted">تصمیم گرفته شده است.</p>}
            </Card>
          )}
        </div>
      </div>
    </Shell>
  );
}
