"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useAction, useApi, useQuery, useStepUp, ErrorBanner } from "@tp/client/react";
import { Banner, Button, Card, Chip, CopyField, Empty, KV, Select, Status, Tabs, TextInput, fa, jdate, jdatetime, latin, toman } from "@tp/ui";
import { Shell } from "@/components/Shell";
import { useMe } from "@/lib/me";
import { SERIES_FA, SUB_FA, ratePct, type Portfolio, type Subscription } from "@/lib/opportunities";

interface Balances { available: string; reserved_total: string; withdrawal_hold: string; guarantee_deposit: string; total: string }
interface Instructions { payment_id: string | null; collection_iban: string; bank_name: string; account_holder: string; other_accounts?: { iban: string; bank_name: string | null; account_holder: string }[]; allowed_source_accounts: { iban: string; bank_name: string }[]; notes_fa: string[] }
interface Deposit { id: string; amount: string; status: string; source_iban: string | null; received_at?: string; created_at: string }
interface Withdrawal { id: string; amount: string; status: string; iban?: string; bank_account_id: string; created_at: string; failure_reason?: string | null }
interface Account { id: string; iban: string; status: string; withdraw_enabled_at: string | null }
interface Line { id?: string; amount: string; direction?: string; description?: string | null; created_at?: string; posted_at?: string; [k: string]: any }

/** A-20 … A-25: balances, deposit by payment ID (Cobank), withdrawals (D24), statement. */
export default function WalletPage() {
  const api = useApi();
  const stepUp = useStepUp();
  const { org } = useMe();
  const k = org?.id ?? null;
  const [tab, setTab] = useState<"deposit" | "withdraw" | "history" | "investments">("deposit");
  // a notice opens the tab it is about
  useEffect(() => { const t = new URLSearchParams(window.location.search).get("tab"); if (t && ["deposit", "withdraw", "history", "investments"].includes(t)) setTab(t as typeof tab); }, []);
  const bal = useQuery(k && `bal:${k}`, () => api.get<Balances>("/balances"));
  const ins = useQuery(k && org?.kyb_status === "approved" ? `ins:${k}` : null, () => api.get<Instructions>("/deposit-instructions"));
  const deps = useQuery(k && `deps:${k}`, () => api.get<Deposit[]>("/deposits"));
  const wds = useQuery(k && `wds:${k}`, () => api.get<Withdrawal[]>("/withdrawals"));
  const accts = useQuery(k && `accts:${k}`, () => api.get<Account[]>("/bank-accounts"));
  const stmt = useQuery(k && tab === "history" ? `stmt:${k}` : null, () => api.get<Line[]>("/ledger/statement"));

  const [amount, setAmount] = useState("");
  const [acct, setAcct] = useState("");
  const usable = (accts.data ?? []).filter((a) => a.status === "verified");
  const rials = latin(amount).replace(/\D/g, "") ? (BigInt(latin(amount).replace(/\D/g, "")) * 10n).toString() : "";
  const request = useAction(async (idem) => {
    await api.post("/withdrawals", { bank_account_id: acct, amount: rials }, { idem });
    setAmount("");
    wds.reload(); bal.reload();
  });
  const approve = useAction(async (idem, w: Withdrawal) => {
    await stepUp("POST", `/withdrawals/${w.id}/approve`, {}, { idem, title: "تأیید برداشت", summary: <span>برداشت {toman(w.amount)}</span> });
    wds.reload(); bal.reload();
  });
  const cancel = useAction(async (_k, w: Withdrawal) => { await api.post(`/withdrawals/${w.id}/cancel`, { reason: "انصراف درخواست‌کننده" }); wds.reload(); bal.reload(); });
  const canApprove = org && ["org_admin", "approver"].includes(org.my_role);

  return (
    <Shell title="دارایی">
      <div className="stack">
        <Card dark>
          <div className="row-between">
            <div className="hero-figure">
              <span className="t-small t-muted">موجودی قابل استفاده</span>
              <span className="t-display">{bal.data ? toman(bal.data.available) : "—"}</span>
            </div>
            <KV rows={[["رزرو شده", bal.data ? toman(bal.data.reserved_total) : "—"], ["در حال برداشت", bal.data ? toman(bal.data.withdrawal_hold) : "—"], ...(bal.data && bal.data.guarantee_deposit !== "0" ? [["ودیعه‌ی ضمانت‌نامه‌ها", toman(bal.data.guarantee_deposit)] as [string, string]] : [])]} />
          </div>
        </Card>
        <Tabs tabs={[["deposit", "واریز"], ["withdraw", "برداشت"], ["history", "گردش حساب"], ["investments", "سرمایه‌گذاری‌ها"]]} value={tab} onChange={setTab} />
        <ErrorBanner error={bal.error} />
        {tab === "investments" && <Investments orgId={org?.id ?? null} />}

        {tab === "deposit" && (
          org?.kyb_status !== "approved" ? <Banner tone="warning">واریز پس از تأیید احراز هویت سازمان ممکن است.</Banner> :
          ins.data ? (
            <div className="grid-2" style={{ alignItems: "start" }}>
              <Card title={ins.data.payment_id ? "واریز با شناسه‌ی پرداخت" : "واریز از حساب شرکت"}>
                <div className="stack">
                  {ins.data.payment_id && <CopyField label="شناسه‌ی پرداخت (حتماً وارد کنید)" value={ins.data.payment_id} />}
                  <CopyField label={`شبای حساب ${ins.data.account_holder} — ${ins.data.bank_name}`} value={ins.data.collection_iban} />
                  {!!ins.data.other_accounts?.length && <details><summary className="t-small">حساب‌های دیگر صندوق</summary><div className="stack-sm" style={{ marginTop: 8 }}>{ins.data.other_accounts.map((o) => <CopyField key={o.iban} label={`شبای حساب ${o.account_holder}${o.bank_name ? ` — ${o.bank_name}` : ""}`} value={o.iban} />)}</div></details>}
                  <ul className="stack-sm t-small" style={{ margin: 0, paddingInlineStart: 18 }}>{ins.data.notes_fa.map((n) => <li key={n}>{n}</li>)}</ul>
                  {!ins.data.allowed_source_accounts.length && <Banner tone="warning">ابتدا <Link href="/bank">حساب بانکی سازمان</Link> را ثبت کنید.</Banner>}
                </div>
              </Card>
              <Card title="واریزهای اخیر">
                {deps.data?.length ? (
                  <ul className="list">{deps.data.map((d) => (
                    <li key={d.id}><div><div>{toman(d.amount)}</div><div className="t-small t-muted">{jdatetime(d.received_at ?? d.created_at)}</div></div><Status kind="deposit" value={d.status} /></li>
                  ))}</ul>
                ) : <Empty title="واریزی ثبت نشده است">پس از انتقال، واریز اینجا دیده می‌شود.</Empty>}
              </Card>
            </div>
          ) : <ErrorBanner error={ins.error} />
        )}

        {tab === "withdraw" && (
          <div className="grid-2" style={{ alignItems: "start" }}>
            <Card title="درخواست برداشت">
              <form className="stack" onSubmit={(e) => { e.preventDefault(); void request.run(); }}>
                <TextInput label="مبلغ (تومان)" digits ltr value={amount} onValue={setAmount} hint={bal.data ? `حداکثر ${toman(bal.data.available)}` : undefined} />
                <Select label="به حساب" value={acct} onValue={setAcct} options={usable.map((a) => [a.id, a.iban])} placeholder={usable.length ? "انتخاب حساب" : "حساب تأییدشده ندارید"} />
                <ErrorBanner error={request.error} />
                <Button type="submit" busy={request.busy} disabled={!rials || !acct}>ثبت درخواست</Button>
                <p className="t-small t-muted">درخواست پس از تأیید تأییدکننده‌ی سازمان (با رمز یکبارمصرف) به واحد مالی صندوق می‌رود.</p>
              </form>
            </Card>
            <Card title="برداشت‌ها">
              <ErrorBanner error={approve.error ?? cancel.error} />
              {wds.data?.length ? (
                <ul className="list">{wds.data.map((w) => (
                  <li key={w.id}>
                    <div><div>{toman(w.amount)}</div><div className="t-small t-muted">{jdatetime(w.created_at)}</div></div>
                    <div className="row">
                      <Status kind="withdrawal" value={w.status} />
                      {w.status === "requested" && canApprove && <Button size="sm" onClick={() => approve.run(w)}>تأیید</Button>}
                      {["requested", "org_approved"].includes(w.status) && <Button size="sm" variant="ghost" onClick={() => cancel.run(w)}>لغو</Button>}
                    </div>
                  </li>
                ))}</ul>
              ) : <Empty title="برداشتی ثبت نشده است" />}
            </Card>
          </div>
        )}

        {tab === "history" && (
          <Card>
            {stmt.data?.length ? (
              <div className="table-wrap"><table className="table">
                <thead><tr><th>تاریخ</th><th>شرح</th><th>مبلغ</th></tr></thead>
                <tbody>{stmt.data.map((l, i) => (
                  <tr key={l.id ?? i}><td>{jdatetime(l.posted_at ?? l.created_at)}</td><td>{l.description ?? l.kind ?? "—"}</td><td className="num">{toman(l.amount)}</td></tr>
                ))}</tbody>
              </table></div>
            ) : <Empty title="گردشی ثبت نشده است" />}
          </Card>
        )}
      </div>
    </Shell>
  );
}

/** doc 09 S16, S20: a company may receive services and invest; its holdings, subscriptions and payouts show here. */
function Investments({ orgId }: { orgId: string | null }) {
  const api = useApi();
  const subs = useQuery(orgId && `subs:${orgId}`, () => api.get<Subscription[]>("/subscriptions"));
  const pf = useQuery(orgId && `portfolio:${orgId}`, () => api.get<Portfolio>("/portfolio"));
  const open = subs.data?.filter((x) => x.status === "pending_approval" || x.status === "reserved") ?? [];
  const holdings = pf.data?.holdings.filter((h) => h.units !== "0") ?? [];
  const reserved = open.filter((x) => x.status === "reserved").reduce((a, x) => a + BigInt(x.amount), 0n);
  const empty = subs.data && pf.data && !open.length && !holdings.length && !pf.data.minting.length && !pf.data.payouts.length;
  return (
    <Card title="سرمایه‌گذاری‌های شما" action={<Link className="v2-link" href="/opportunities">فرصت‌ها</Link>}>
      <ErrorBanner error={subs.error ?? pf.error} />
      {empty ? (
        <Empty title="هنوز در طرحی سرمایه‌گذاری نکرده‌اید" action={<Link className="btn btn-primary" href="/opportunities">مشاهده‌ی فرصت‌ها</Link>}>طرح‌هایی که صندوق برای تأمین مالی جمعی منتشر می‌کند در «فرصت‌های سرمایه‌گذاری» است.</Empty>
      ) : (
        <div className="stack">
          {holdings.length > 0 && (<div>
            <div className="t-small t-muted">واحدهای شما</div>
            <div className="v2-list">{holdings.map((h) => (
              <Link key={h.series_code} className="v2-item" href={`/opportunities/${h.series_code}`}>
                <span className="grow"><span className="v2-item-t">{h.title}</span><span className="v2-item-s">{fa(h.units)} واحد · سود {ratePct(h.investor_rate)} · سررسید {jdate(h.maturity_date)}{h.expected_payout ? ` · دریافتی در سررسید ${toman(h.expected_payout)}` : ""}</span></span>
                <Chip tone={SERIES_FA[h.status]?.[1] as any}>{SERIES_FA[h.status]?.[0] ?? h.status}</Chip>
              </Link>
            ))}</div>
          </div>)}
          {pf.data?.minting.map((m) => <Banner key={m.series_code} tone="info">{fa(m.units)} واحد از {m.series_code} در حال صدور روی زنجیره است.</Banner>)}
          {open.length > 0 && (<div>
            <div className="t-small t-muted">پذیره‌نویسی‌های باز{reserved > 0n ? ` — جمع مبلغ رزروشده: ${toman(reserved)}` : ""}</div>
            <div className="v2-list">{open.map((x) => (
              <Link key={x.id} className="v2-item" href={`/opportunities/${x.series_code}`}>
                <span className="grow"><span className="v2-item-t">{x.title}</span><span className="v2-item-s">{fa(x.units)} واحد · {toman(x.amount)} · سود {ratePct(x.investor_rate)}</span></span>
                <Chip tone={SUB_FA[x.status]?.[1] as any}>{SUB_FA[x.status]?.[0] ?? x.status}</Chip>
              </Link>
            ))}</div>
          </div>)}
          {pf.data && pf.data.payouts.length > 0 && (<div>
            <div className="t-small t-muted">پرداخت‌های دریافتی</div>
            <ul className="list">{pf.data.payouts.map((p, i) => <li key={i}><span className="grow">{p.series_code} — {p.kind === "maturity" ? "سررسید" : "پرداخت از وصولی"}<br /><span className="t-small t-muted">{jdate(p.at)} · {fa(p.units)} واحد</span></span><b>{toman(p.amount)}</b></li>)}</ul>
          </div>)}
        </div>
      )}
    </Card>
  );
}
