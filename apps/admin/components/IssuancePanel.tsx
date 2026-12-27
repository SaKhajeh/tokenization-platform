"use client";
import { useState } from "react";
import { useAction, useApi, ErrorBanner } from "@tp/client/react";
import { Banner, Button, Card, Check, KV, Select, Status, TextArea, fa, jdate, toman } from "@tp/ui";
import { useStaff } from "@/lib/me";

export interface Issuance {
  issue_date: string | null; maturity_date: string | null; issued_units: string | null; issued_amount: string | null; investor_total_per_unit: string | null;
  applicant_total_per_unit: string | null; spread_per_unit: string | null; waterfall_order: string | null; token_address: string | null; token_symbol: string | null; default_reason: string | null;
  due: string | null; repaid: string; escrow_balance: string; repayment_balance: string;
  disbursements: { id: string; amount: string; destination_iban: string; status: string; prepared_by: string; approved_by: string | null; jibit_state: string | null; bank_reference: string | null; closed_reason: string | null; created_at: string }[];
  payout_runs: { id: string; kind: string; final: boolean; status: string; collected_total: string; to_fund: string; to_investors: string; per_unit: string; prepared_by: string; created_at: string; lines: { legal_name: string; units: string; amount: string }[] }[];
  applicant_accounts: { id: string; iban: string; bank_name: string | null }[];
  chain_txs: { id: string; purpose: string; status: string; tx_hash: string | null; attempts: number; last_error: string | null }[];
  holders: { org_id: string; legal_name: string; units: string }[];
}
const TX: Record<string, string> = { create_series: "ایجاد توکن", mint_batch: "صدور واحدها", burn_batch: "ابطال واحدها" };
const TXS: Record<string, [string, string]> = { queued: ["در صف", "neutral"], submitted: ["ارسال شده", "info"], confirmed: ["تأیید شده", "success"], failed: ["ناموفق", "danger"] };
const DS: Record<string, [string, string]> = { prepared: ["منتظر تأیید مدیرعامل", "warning"], approved: ["آماده‌ی ارسال", "info"], sent: ["ارسال به بانک", "warning"], completed: ["واریز شد", "success"], failed: ["ناموفق", "danger"], cancelled: ["لغو", "neutral"] };
const WF: Record<string, string> = { fund_first: "اول سهم صندوق", investors_first: "اول سرمایه‌گذاران", pro_rata: "به نسبت" };

/**
 * After the window closes (doc 09 S17–S20): issuance, the chain, disbursement to the project company, repayment,
 * maturity payouts, default and recovery runs. Maker–checker throughout: finance prepares, a fund manager approves.
 */
export function IssuancePanel({ seriesId, status, closeResult, iss, reload }: { seriesId: string; status: string; closeResult: { action: string } | null; iss: Issuance; reload: () => void }) {
  const api = useApi();
  const { me, has, can } = useStaff();
  const [acct, setAcct] = useState(iss.applicant_accounts[0]?.id ?? "");
  const [reason, setReason] = useState("");
  const [final, setFinal] = useState(false);
  const act = useAction(async (idem, path: string, body: object = {}) => { await api.post(path, body, { idem }); setReason(""); reload(); });
  const fm = can("payout.approve", "series.publish"), fin = can("payout.prepare");
  const live = iss.disbursements.find((d) => ["prepared", "approved", "sent", "completed"].includes(d.status));
  const openRun = iss.payout_runs.find((r) => r.status === "prepared");
  const short = iss.due ? BigInt(iss.due) - BigInt(iss.repaid) : 0n;

  return (
    <div className="stack">
      <ErrorBanner error={act.error} />
      {status === "subscription_closed" && closeResult?.action === "issue" && fm && (
        <Card highlight title="تأیید انتشار">
          <p className="t-small t-muted">با تأیید، مبالغ رزروشده به حساب اوراق منتقل می‌شود، تاریخ انتشار و سررسید ثبت و ساخت توکن و صدور واحدها در صف زنجیره قرار می‌گیرد.</p>
          <Button busy={act.busy} onClick={() => act.run(`/admin/series/${seriesId}/issue`)}>تأیید انتشار و صدور واحدها</Button>
        </Card>
      )}
      {iss.issue_date && (
        <Card title="اوراق منتشرشده">
          <KV rows={[
            ["انتشار / سررسید", `${jdate(iss.issue_date)} — ${jdate(iss.maturity_date)}`], ["واحدها", fa(iss.issued_units ?? "0")], ["مبلغ", toman(iss.issued_amount)],
            ["دریافتی سرمایه‌گذار در هر واحد", toman(iss.investor_total_per_unit)], ["بدهی شرکت در هر واحد", toman(iss.applicant_total_per_unit)], ["سهم صندوق در هر واحد", toman(iss.spread_per_unit)],
            ["ترتیب تقسیم وصولی", WF[iss.waterfall_order ?? ""] ?? "—"], ["توکن", iss.token_address ? <span key="t" className="ltr t-small">{iss.token_symbol} · {iss.token_address}</span> : "در انتظار زنجیره"],
            ["مانده‌ی وجوه پرداخت‌نشده به شرکت", toman(iss.escrow_balance)], ["بدهی شرکت / پرداخت‌شده", `${toman(iss.due)} / ${toman(iss.repaid)}`], ["مانده‌ی وصولی تقسیم‌نشده", toman(iss.repayment_balance)],
          ]} />
          {iss.default_reason && <Banner tone="danger">نکول: {iss.default_reason}</Banner>}
          <table className="table" style={{ marginTop: 8 }}><thead><tr><th>زنجیره</th><th>وضعیت</th><th>تلاش</th><th>خطا</th></tr></thead>
            <tbody>{iss.chain_txs.map((x) => <tr key={x.id}><td>{TX[x.purpose] ?? x.purpose}</td><td><span className={`chip chip-${TXS[x.status]?.[1]}`}>{TXS[x.status]?.[0] ?? x.status}</span></td><td>{fa(x.attempts)}</td><td className="t-small">{x.last_error ?? ""}</td></tr>)}</tbody></table>
          {iss.holders.length > 0 && <table className="table"><thead><tr><th>دارنده</th><th>واحد (روی زنجیره)</th></tr></thead><tbody>{iss.holders.map((h) => <tr key={h.org_id}><td>{h.legal_name}</td><td>{fa(h.units)}</td></tr>)}</tbody></table>}
        </Card>
      )}

      {iss.issue_date && (
        <Card title="پرداخت وجوه به شرکت طرح">
          <div className="stack">
            {iss.disbursements.map((d) => (
              <div key={d.id} className="row">
                <span className="grow">{toman(d.amount)} به <span className="ltr">{d.destination_iban}</span>{d.closed_reason ? ` — ${d.closed_reason}` : ""}{d.bank_reference ? ` — مرجع ${d.bank_reference}` : ""}</span>
                <span className={`chip chip-${DS[d.status]?.[1]}`}>{DS[d.status]?.[0] ?? d.status}</span>
                {d.status === "prepared" && fm && d.prepared_by !== me?.id && <Button size="sm" busy={act.busy} onClick={() => act.run(`/admin/disbursements/${d.id}/approve`)}>تأیید</Button>}
                {d.status === "approved" && fin && <Button size="sm" busy={act.busy} onClick={() => act.run(`/admin/disbursements/${d.id}/send`)}>ارسال به بانک</Button>}
                {["prepared", "approved"].includes(d.status) && can("payout.cancel") && <Button size="sm" variant="ghost" busy={act.busy} onClick={() => act.run(`/admin/disbursements/${d.id}/cancel`, { reason: "لغو توسط صندوق" })}>لغو</Button>}
              </div>
            ))}
            {!live && fin && BigInt(iss.escrow_balance) > 0n && (iss.applicant_accounts.length ? (
              <div className="row" style={{ alignItems: "end" }}>
                <div className="grow"><Select label="حساب تأییدشده‌ی شرکت" value={acct} onValue={setAcct} options={iss.applicant_accounts.map((a) => [a.id, `${a.bank_name ?? ""} ${a.iban}`])} /></div>
                <Button busy={act.busy} disabled={!acct} onClick={() => act.run(`/admin/series/${seriesId}/disbursements`, { bank_account_id: acct })}>تهیه‌ی پرداخت {toman(iss.escrow_balance)}</Button>
              </div>
            ) : <Banner tone="warning">شرکت طرح حساب بانکی تأییدشده ندارد.</Banner>)}
            {!iss.disbursements.length && !fin && <p className="t-small t-muted">کارشناس مالی پرداخت را تهیه می‌کند.</p>}
          </div>
        </Card>
      )}

      {["matured", "defaulted", "paid_out", "redeemed", "closed"].includes(status) && (
        <Card title={status === "defaulted" ? "نکول و پرداخت از وصولی" : "پرداخت سررسید"}>
          <div className="stack">
            {iss.payout_runs.map((r) => (
              <details key={r.id} className="faq" open={r.status === "prepared"}>
                <summary>{r.kind === "maturity" ? "سررسید" : "از وصولی"}{r.final ? " (نهایی)" : ""} — به دارندگان {toman(r.to_investors)}، سهم صندوق {toman(r.to_fund)} — <Status kind="payout" value={r.status} /></summary>
                <p className="t-small">هر واحد: {toman(r.per_unit)} · جمع وصولی تا این مرحله: {toman(r.collected_total)}</p>
                <table className="table"><tbody>{r.lines.map((l, i) => <tr key={i}><td>{l.legal_name}</td><td>{fa(l.units)} واحد</td><td>{toman(l.amount)}</td></tr>)}</tbody></table>
                {r.status === "prepared" && (
                  <div className="row">
                    {fm && r.prepared_by !== me?.id && <Button busy={act.busy} onClick={() => act.run(`/admin/payout-runs/${r.id}/approve`)}>تأیید و واریز به دارندگان</Button>}
                    <Button variant="ghost" busy={act.busy} onClick={() => act.run(`/admin/payout-runs/${r.id}/cancel`)}>لغو</Button>
                  </div>
                )}
              </details>
            ))}
            {fin && !openRun && (status === "matured" || status === "defaulted") && (
              <div className="row" style={{ alignItems: "center" }}>
                {status === "defaulted" && <Check checked={final} onValue={setFinal}>پرداخت نهایی (ابطال واحدها)</Check>}
                <Button busy={act.busy} onClick={() => act.run(`/admin/series/${seriesId}/payout-runs`, { final })}>تهیه‌ی پرداخت</Button>
              </div>
            )}
            {status === "matured" && short > 0n && <Banner tone="warning">مانده‌ی بدهی شرکت {toman(short)} است؛ پرداخت سررسید تا وصول کامل ممکن نیست.</Banner>}
            {status === "matured" && short > 0n && fm && (
              <div className="stack">
                <TextArea label="دلیل اعلام نکول" value={reason} onValue={setReason} rows={2} />
                <Button variant="danger" busy={act.busy} disabled={reason.trim().length < 5} onClick={() => act.run(`/admin/series/${seriesId}/default`, { reason: reason.trim() })}>اعلام نکول</Button>
              </div>
            )}
          </div>
        </Card>
      )}
    </div>
  );
}
