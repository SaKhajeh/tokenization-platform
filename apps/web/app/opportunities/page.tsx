"use client";
import Link from "next/link";
import { useApi, useQuery, ErrorBanner } from "@tp/client/react";
import { Chip, Empty, Progress, fa, jdate, tomanShort } from "@tp/ui";
import { Shell } from "@/components/Shell";
import { useMe } from "@/lib/me";
import { SERIES_FA, ratePct, type Opportunity } from "@/lib/opportunities";

/**
 * Investment opportunities (doc 09 S16): projects the fund selected for crowdfunding and published. Every verified
 * company may subscribe from its wallet, except the project's own company.
 */
export default function OpportunitiesPage() {
  const api = useApi();
  const { org } = useMe();
  const list = useQuery(org ? `opps:${org.id}` : null, () => api.get<Opportunity[]>("/opportunities"));
  const open = list.data?.filter((o) => o.status === "subscription_open") ?? [];
  const rest = list.data?.filter((o) => o.status !== "subscription_open") ?? [];
  return (
    <Shell title="فرصت‌های سرمایه‌گذاری">
      <div className="stack">
        <ErrorBanner error={list.error} />
        <p className="t-small t-muted">طرح‌هایی که صندوق پس از بررسی برای تأمین مالی جمعی برگزیده است. سرمایه‌گذاری از موجودی کیف پول شرکت انجام می‌شود.</p>
        {list.data && list.data.length === 0 && <Empty title="فعلاً فرصتی منتشر نشده است">فرصت‌های تازه همین‌جا نمایش داده می‌شوند.</Empty>}
        {open.map((o) => <Card key={o.series_code} o={o} />)}
        {rest.length > 0 && <h2 className="v2-h">فرصت‌های پیشین</h2>}
        {rest.map((o) => <Card key={o.series_code} o={o} />)}
      </div>
    </Shell>
  );
}

function Card({ o }: { o: Opportunity }) {
  const st = SERIES_FA[o.status] ?? [o.status, "neutral"];
  const raised = Number(BigInt(o.raised_amount) / 10n), target = Number(BigInt(o.target_amount) / 10n);
  return (
    <Link className="card opp-card" href={`/opportunities/${o.series_code}`}>
      <div className="row"><span className="grow t-h3">{o.title}</span><Chip tone={(o.status === "subscription_open" && !o.window_open ? "warning" : st[1]) as any}>{o.status === "subscription_open" && !o.window_open ? "به‌زودی" : st[0]}</Chip></div>
      <div className="t-small t-muted">{o.company} · {o.sector} · {o.location}</div>
      <div className="opp-facts">
        <span><b>{ratePct(o.investor_rate)}</b><small>سود سالانه</small></span>
        <span><b>{fa(o.duration_days)} روز</b><small>مدت</small></span>
        <span><b>{tomanShort(o.target_amount)}</b><small>هدف</small></span>
      </div>
      <Progress value={raised} max={target} label="مبلغ جمع‌شده" />
      <div className="row t-small"><span className="grow">{tomanShort(o.raised_amount)} از {tomanShort(o.target_amount)}</span><span>تا {jdate(o.subscription_close_on)}</span></div>
      {o.own && <Chip tone="info">طرح شرکت شما</Chip>}
      {o.my_units && <Chip tone="success">سهم شما: {fa(o.my_units)} واحد</Chip>}
    </Link>
  );
}
