"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useAction, useApi, useQuery, useStepUp, ErrorBanner } from "@tp/client/react";
import { Banner, Button, Card, Check, Chip, ContractText, KV, Progress, TextInput, fa, jdate, latin, toman, tomanShort } from "@tp/ui";
import { Shell } from "@/components/Shell";
import { useMe } from "@/lib/me";
import { SERIES_FA, SUB_FA, ratePct, type Opportunity, type Quote } from "@/lib/opportunities";

const RULE_FA = { all_or_nothing: "همه یا هیچ: اگر کل مبلغ هدف جمع نشود، فرصت لغو و مبلغ‌ها برگردانده می‌شود.", keep_raised: "انتشار با مبلغ جمع‌شده" } as const;

/**
 * One opportunity (doc 09 S16): the terms, the amount raised, and subscribing — a preparer asks, an approver confirms
 * with a one-time code and the money is reserved from the wallet; cancelling during the window returns it.
 */
export default function OpportunityPage() {
  const { code } = useParams<{ code: string }>();
  const api = useApi();
  const stepUp = useStepUp();
  const { org, me } = useMe();
  const k = org?.id ?? null;
  const o = useQuery(k && `opp:${code}:${k}`, () => api.get<Opportunity>(`/opportunities/${code}`));
  const [units, setUnits] = useState("");
  const [quote, setQuote] = useState<Quote | null>(null);
  const [okTerms, setOkTerms] = useState(false);
  const [okRisk, setOkRisk] = useState(false);
  const [okFund, setOkFund] = useState(false);
  const u = latin(units).replace(/[^\d]/g, "");
  useEffect(() => {
    if (!u || u === "0") { setQuote(null); return; }
    const h = setTimeout(() => { api.post<Quote>("/subscriptions/quote", { series_code: code, units: u }).then(setQuote).catch(() => setQuote(null)); }, 300);
    return () => clearTimeout(h);
  }, [u, code]);
  const subscribe = useAction(async (idem) => {
    await api.post("/subscriptions", { series_code: code, units: u, terms_hash: d!.terms_hash, accept_terms: okTerms, accept_risk: okRisk, accept_fund_income: okFund }, { idem });
    setUnits(""); setOkTerms(false); setOkRisk(false); setOkFund(false); o.reload();
  });
  const approve = useAction(async (idem, id: string, amount: string) => {
    await stepUp("POST", `/subscriptions/${id}/approve`, {}, { idem, title: "تأیید پذیره‌نویسی", summary: <span>{d!.title} — {toman(amount)}</span> });
    o.reload();
  });
  const cancel = useAction(async (idem, id: string) => { await api.post(`/subscriptions/${id}/cancel`, {}, { idem }); o.reload(); });

  const d = o.data;
  if (!d) return <Shell title="فرصت سرمایه‌گذاری"><ErrorBanner error={o.error} /></Shell>;
  const role = org?.my_role ?? "";
  const canAsk = ["org_admin", "preparer", "approver"].includes(role);
  const canApprove = ["org_admin", "approver"].includes(role);
  const live = d.subscriptions?.find((x) => x.status === "pending_approval" || x.status === "reserved");
  const st = SERIES_FA[d.status] ?? [d.status, "neutral"];
  const raised = Number(BigInt(d.raised_amount) / 10n), target = Number(BigInt(d.target_amount) / 10n);
  const blocking = quote?.errors.filter((e) => e !== "INSUFFICIENT_BALANCE") ?? [];

  return (
    <Shell title="فرصت سرمایه‌گذاری">
      <div className="stack">
        <ErrorBanner error={subscribe.error ?? approve.error ?? cancel.error} />
        <Card title={d.title} action={<Chip tone={st[1] as any}>{d.status === "subscription_open" && !d.window_open ? "به‌زودی" : st[0]}</Chip>}>
          <div className="t-small t-muted">{d.company} · {d.sector} · {d.location} · <span className="ltr">{d.series_code}</span></div>
          <p>{d.summary}</p>
          <Progress value={raised} max={target} label="مبلغ جمع‌شده" />
          <div className="row t-small"><span className="grow">{toman(d.raised_amount)} از {toman(d.target_amount)}</span><span>{fa(d.remaining_units)} واحد باقی‌مانده</span></div>
        </Card>

        <Card title="شرایط">
          <KV rows={[
            ["سود سالانه‌ی سرمایه‌گذار", ratePct(d.investor_rate)],
            ["مدت", `${fa(d.duration_days)} روز — سررسید تقریبی ${jdate(d.expected_maturity)}`],
            ["قیمت هر واحد", toman(d.face_value_per_unit)],
            ["سود پیش‌بینی‌شده‌ی هر واحد تا سررسید", toman(d.expected_return_per_unit)],
            ["پذیره‌نویسی", `${jdate(d.subscription_open_on)} تا ${jdate(d.subscription_close_on)}${d.close_on_target ? " (با رسیدن به هدف زودتر بسته می‌شود)" : ""}`],
            ["خرید هر شرکت", `از ${fa(d.min_units_per_org)}${d.max_units_per_org ? ` تا ${fa(d.max_units_per_org)}` : ""} واحد`],
            ["اگر هدف کامل نشود", d.under_subscription_rule === "keep_raised" ? `${RULE_FA.keep_raised}${d.min_amount ? `، اگر دست‌کم ${tomanShort(d.min_amount)} جمع شود` : ""}` : RULE_FA.all_or_nothing],
          ]} />
          <p className="t-small t-muted">سود و اصل در سررسید یک‌جا پرداخت می‌شود. سرمایه‌گذاری ریسک دارد؛ بازپرداخت به عملکرد طرح بستگی دارد.</p>
        </Card>

        {d.fund_income.per_unit !== "0" && (
          <Card title="درآمد صندوق">
            <p>شرکت افزون بر سهم سرمایه‌گذاران، بابت خدمات زیر به صندوق پرداخت می‌کند:</p>
            {d.fund_income.services.length > 0 && <ul style={{ listStyle: "disc", paddingInlineStart: 20 }}>{d.fund_income.services.map((s) => <li key={s}>{s}</li>)}</ul>}
            <KV rows={[["با جمع‌شدن کل هدف", `${toman(d.fund_income.total)} (${fa(d.fund_income.percent).replace(".", "٫")}٪ مبلغ، برای کل مدت)`]]} />
            <p className="t-small t-muted">سود اعلام‌شده به شما پس از در نظر گرفتن این مبلغ است.{d.investors_first && " بازپرداخت شرکت اول به سرمایه‌گذاران می‌رسد و سپس به صندوق."}</p>
          </Card>
        )}

        {d.investor_text && <details className="faq card" style={{ padding: 16 }}><summary>متن کامل شرایط پذیره‌نویسی</summary><ContractText blocks={d.investor_text.map((b) => ({ ...b, p: [{ text: b.p }] }))} /></details>}

        {d.own && <Banner tone="info">این طرح شرکت شماست؛ مبلغ جمع‌شده را می‌بینید و نمی‌توانید در آن سرمایه‌گذاری کنید.</Banner>}

        {d.subscriptions && d.subscriptions.length > 0 && (
          <Card title="پذیره‌نویسی شما">
            <ul className="list">
              {d.subscriptions.map((x) => (
                <li key={x.id}>
                  <span className="grow">{fa(x.units)} واحد — {toman(x.amount)}<br /><span className="t-small t-muted">{jdate(x.created_at)}{x.closed_reason ? ` · ${x.closed_reason === "cancelled by the company" ? "لغو توسط شرکت" : x.closed_reason}` : ""}</span></span>
                  <Chip tone={SUB_FA[x.status]?.[1] as any}>{SUB_FA[x.status]?.[0] ?? x.status}</Chip>
                  {x.status === "pending_approval" && canApprove && (x.prepared_by !== me?.id || !org?.requires_second_approver) && <Button size="sm" onClick={() => approve.run(x.id, x.amount)} busy={approve.busy}>تأیید و رزرو مبلغ</Button>}
                  {["pending_approval", "reserved"].includes(x.status) && d.status === "subscription_open" && canApprove && <Button size="sm" variant="outline" onClick={() => cancel.run(x.id)} busy={cancel.busy}>لغو</Button>}
                </li>
              ))}
            </ul>
            {live?.status === "pending_approval" && <p className="t-small t-muted">تأیید با مدیر یا تأییدکننده‌ی شرکت است (فردی غیر از ثبت‌کننده، مگر در سازمان تک‌کاربره). مبلغ با تأیید از موجودی رزرو می‌شود.</p>}
          </Card>
        )}

        {!d.own && !live && d.status === "subscription_open" && canAsk && (
          <Card title="سرمایه‌گذاری">
            {!d.window_open ? <Banner tone="info">پذیره‌نویسی از {jdate(d.subscription_open_on)} آغاز می‌شود.</Banner> : (
              <div className="stack">
                <TextInput label="تعداد واحد" digits value={units} onValue={setUnits} hint={`هر واحد ${toman(d.face_value_per_unit)}`} />
                {quote && (
                  <KV rows={[["مبلغ", toman(quote.amount)], ["سود پیش‌بینی‌شده تا سررسید", toman(quote.expected_return)], ["موجودی قابل استفاده", toman(quote.available)]]} />
                )}
                {quote && quote.reasons.length > 0 && <Banner tone={blocking.length ? "danger" : "warning"}>{quote.reasons.join(" ")}{!blocking.length && <> می‌توانید ثبت کنید و پیش از تأیید <Link href="/wallet">کیف پول را شارژ کنید</Link>.</>}</Banner>}
                <Check checked={okTerms} onValue={setOkTerms}>شرایط این فرصت و متن کامل شرایط پذیره‌نویسی را خواندم و می‌پذیرم و به صندوق وکالت می‌دهم از طرف من عمل کند.</Check>
                <Check checked={okRisk} onValue={setOkRisk}>می‌دانم سرمایه‌گذاری ریسک دارد و بازپرداخت به عملکرد طرح بستگی دارد.</Check>
                <Check checked={okFund} onValue={setOkFund}>از درآمد صندوق در این طرح آگاهم و آن را می‌پذیرم.</Check>
                <div><Button onClick={() => subscribe.run()} busy={subscribe.busy} disabled={!quote || blocking.length > 0 || !okTerms || !okRisk || !okFund}>ثبت پذیره‌نویسی</Button></div>
              </div>
            )}
          </Card>
        )}
      </div>
    </Shell>
  );
}
