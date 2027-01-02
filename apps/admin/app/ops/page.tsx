"use client";
import { useState } from "react";
import { useAction, useApi, useQuery, ErrorBanner } from "@tp/client/react";
import { Banner, Button, Card, Empty, KV, Tabs, fa, jdatetime, toman } from "@tp/ui";
import { Shell } from "@/components/Shell";
import { useStaff } from "@/lib/me";

interface TB { balanced: boolean; signed_sum: string; cached_vs_lines_mismatches: number; accounts: { id: string; owner_type: string; owner_id: string | null; kind: string; balance: string }[] }
interface Tx { id: string; purpose: string; ref_type: string; status: string; tx_hash: string | null; attempts: number; last_error: string | null; next_attempt_at: string | null; created_at: string }
interface AuditRow { id: string; at: string; actor_type: string; action: string; entity_type: string; entity_id: string; org_id: string | null }
const KIND_FA: Record<string, string> = { org_available: "موجودی قابل استفاده", org_reserved: "رزرو", org_withdrawal_hold: "در حال برداشت", collection_bank: "حساب بانکی صندوق", bank_transit: "در راه بین حساب‌های صندوق", suspense: "در انتظار بررسی", fund_revenue_services: "درآمد خدمات صندوق", platform_revenue_services: "درآمد خدمات پلتفرم", vat_payable: "مالیات بر ارزش افزوده", fund_revenue_spread: "درآمد فاصله‌ی نرخ", series_escrow: "وجوه جمع‌شده‌ی اوراق (پرداخت‌نشده به شرکت)", series_repayment: "بازپرداخت اوراق (پرداخت‌نشده به دارندگان)" };
const PURPOSE_FA: Record<string, string> = { register_identity: "ثبت شناسه‌ی دیجیتال", revoke_identity: "غیرفعال‌سازی شناسه", reinstate_identity: "فعال‌سازی دوباره‌ی شناسه", update_identity: "به‌روزرسانی شناسه", create_series: "ایجاد توکن اوراق", mint_batch: "صدور واحدها", burn_batch: "ابطال واحدها" };
const TX_FA: Record<string, [string, string]> = { queued: ["در صف", "neutral"], submitted: ["ارسال شده", "info"], confirmed: ["تأیید شده", "success"], failed: ["ناموفق", "danger"] };
const JOBS: [string, string][] = [["sms", "ارسال پیامک‌های صف"], ["invitations", "ارسال کد دعوت‌ها"], ["kyb-expiry", "یادآوری و انقضای احراز هویت"], ["application-expiry", "انقضای درخواست‌های بدون فعالیت"],
  ["ticket-escalation", "ارجاع تیکت‌های بی‌پاسخ"], ["visit-reminders", "یادآوری بازدیدها"], ["case-housekeeping", "انقضای حدها و بستن پرونده‌های بی‌فعالیت"],
  ["series-close", "بستن پذیره‌نویسی‌های پایان‌یافته"], ["disbursements", "پیگیری پرداخت‌ها به شرکت‌های طرح"], ["series-maturity", "یادآوری بازپرداخت و سررسید اوراق"], ["fund-transfers", "پیگیری انتقال‌های کیف پول صندوق"], ["fund-balances", "خواندن موجودی حساب‌های صندوق از بانک"]];

/** Operations (finance, super admin, auditor): ledger trial balance, blockchain outbox, background jobs, audit log. */
export default function Ops() {
  const api = useApi();
  const { has, can } = useStaff();
  const tabs: [string, string][] = [
    ...(can("ledger.view") ? [["tb", "تراز دفتر کل"] as [string, string]] : []),
    ...(can("chain.view") ? [["chain", "تراکنش‌های زنجیره"] as [string, string]] : []),
    ...(can("jobs.run") ? [["jobs", "کارهای زمان‌بندی‌شده"] as [string, string]] : []),
    ...(has("auditor", "super_admin") ? [["audit", "سابقه‌ی ممیزی"] as [string, string]] : []),
  ];
  // the permissions arrive after the first render: the first tab follows them until the person picks one
  const [picked, setTab] = useState<string | null>(null);
  const tab = picked && tabs.some((t) => t[0] === picked) ? picked : tabs[0]?.[0] ?? "";
  const [txStatus, setTxStatus] = useState("");
  const tb = useQuery(tab === "tb" ? "tb" : null, () => api.get<TB>("/admin/ledger/trial-balance"));
  const txs = useQuery(tab === "chain" ? `tx:${txStatus}` : null, () => api.get<Tx[]>(`/admin/chain/txs${txStatus ? `?status=${txStatus}` : ""}`));
  const audit = useQuery(tab === "audit" ? "audit" : null, () => api.get<AuditRow[]>("/admin/audit?limit=100"));
  const [verify, setVerify] = useState<{ ok: boolean; checked: number; firstBadId: string | null } | null>(null);
  const [jobOut, setJobOut] = useState<Record<string, string>>({});
  const retry = useAction(async (_k, id: string) => { await api.post(`/admin/chain/txs/${id}/retry`); txs.reload(); });
  const process = useAction(async () => { await api.post("/admin/chain/process"); txs.reload(); });
  const runJob = useAction(async (_k, name: string) => { const r = await api.post(`/admin/jobs/${name}/run`); setJobOut((o) => ({ ...o, [name]: JSON.stringify(r) })); });
  const check = useAction(async () => setVerify(await api.get("/admin/audit/verify")));

  return (
    <Shell title="عملیات">
      <div className="stack">
        <Tabs tabs={tabs} value={tab} onChange={setTab} />
        {tab === "tb" && (<>
          <ErrorBanner error={tb.error} />
          {tb.data && (<>
            {tb.data.balanced ? <Banner tone="success">دفتر کل تراز است: جمع ثبت‌ها صفر و مانده‌ها با سطرهای ثبت یکسان است.</Banner>
              : <Banner tone="danger">دفتر کل تراز نیست: جمع {fa(tb.data.signed_sum)} و {fa(tb.data.cached_vs_lines_mismatches)} مغایرت.</Banner>}
            <Card>
              {tb.data.accounts.length ? (
                <div className="table-wrap"><table className="table">
                  <thead><tr><th>حساب</th><th>مالک</th><th>مانده</th></tr></thead>
                  <tbody>{tb.data.accounts.filter((a) => a.balance !== "0").map((a) => (
                    <tr key={a.id}><td>{KIND_FA[a.kind] ?? a.kind}</td><td>{a.owner_type === "platform" ? "صندوق/پلتفرم" : a.owner_type === "series" ? "اوراق" : "سازمان"}</td><td className="num">{toman(a.balance)}</td></tr>
                  ))}</tbody>
                </table></div>
              ) : <Empty title="هنوز ثبتی در دفتر کل نیست" />}
            </Card>
          </>)}
        </>)}

        {tab === "chain" && (
          <Card action={can("chain.ops") ? <Button size="sm" variant="secondary" busy={process.busy} onClick={() => process.run()}>پردازش صف اکنون</Button> : null}
            title={<Tabs tabs={[["", "همه"], ["queued", "در صف"], ["submitted", "ارسال شده"], ["failed", "ناموفق"], ["confirmed", "تأیید شده"]]} value={txStatus} onChange={setTxStatus} />}>
            <ErrorBanner error={txs.error ?? retry.error ?? process.error} />
            {txs.data?.length ? (
              <div className="table-wrap"><table className="table">
                <thead><tr><th>کار</th><th>وضعیت</th><th>تلاش</th><th>هش تراکنش</th><th>خطای آخر</th><th>زمان</th><th /></tr></thead>
                <tbody>{txs.data.map((x) => (
                  <tr key={x.id}><td>{PURPOSE_FA[x.purpose] ?? x.purpose}</td><td><span className={`chip chip-${TX_FA[x.status]?.[1] ?? "neutral"}`}>{TX_FA[x.status]?.[0] ?? x.status}</span></td>
                    <td>{fa(x.attempts)}</td><td className="ltr t-small">{x.tx_hash ? `${x.tx_hash.slice(0, 12)}…` : "—"}</td><td className="t-small">{x.last_error ?? ""}</td><td>{jdatetime(x.created_at)}</td>
                    <td>{x.status === "failed" && can("chain.ops") && <Button size="sm" variant="ghost" onClick={() => retry.run(x.id)}>تلاش دوباره</Button>}</td></tr>
                ))}</tbody>
              </table></div>
            ) : txs.data ? <Empty title="تراکنشی نیست" /> : null}
          </Card>
        )}

        {tab === "jobs" && (
          <Card title="اجرای دستی (کارگر هر چند ثانیه این‌ها را خودکار اجرا می‌کند)">
            <ErrorBanner error={runJob.error} />
            <ul className="list">{JOBS.map(([k, l]) => (
              <li key={k}><span>{l}{jobOut[k] && <div className="t-small t-muted ltr">{jobOut[k]}</div>}</span><Button size="sm" variant="secondary" onClick={() => runJob.run(k)}>اجرا</Button></li>
            ))}</ul>
          </Card>
        )}

        {tab === "audit" && (<>
          <Card>
            <div className="row-between"><span>هر رویداد با هش رویداد قبلی زنجیر شده است؛ هر تغییر در سابقه این زنجیر را می‌شکند.</span>
              <Button size="sm" busy={check.busy} onClick={() => check.run()}>بررسی سلامت زنجیره</Button></div>
            {verify && (verify.ok ? <Banner tone="success">سالم است: {fa(verify.checked)} رویداد بررسی شد.</Banner> : <Banner tone="danger">زنجیره از رویداد {verify.firstBadId} به بعد دست‌کاری شده است.</Banner>)}
          </Card>
          <Card title="آخرین رویدادها">
            <ErrorBanner error={audit.error} />
            <div className="table-wrap"><table className="table">
              <thead><tr><th>زمان</th><th>کار</th><th>موضوع</th><th>انجام‌دهنده</th></tr></thead>
              <tbody>{audit.data?.map((r) => (
                <tr key={r.id}><td>{jdatetime(r.at)}</td><td className="ltr t-small">{r.action}</td><td className="t-small">{r.entity_type}</td><td className="t-small">{r.actor_type === "staff" ? "کارمند صندوق" : r.actor_type === "system" ? "سامانه" : "کاربر سازمان"}</td></tr>
              ))}</tbody>
            </table></div>
          </Card>
        </>)}
      </div>
    </Shell>
  );
}
