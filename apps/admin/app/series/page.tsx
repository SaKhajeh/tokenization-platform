"use client";
import Link from "next/link";
import { useState } from "react";
import { useApi, useQuery, ErrorBanner } from "@tp/client/react";
import { Card, Empty, Progress, Status, Tabs, jdate, tomanShort } from "@tp/ui";
import { FundCash, type Cash } from "@/components/FundCash";
import { Shell } from "@/components/Shell";

interface Row { id: string; series_code: string; title: string; status: string; legal_name: string; application_no: string; target_amount: string; raised_amount: string; subscription_close_on: string }

/** Crowdfunding offerings (doc 09 S15–S16): terms to publish, open windows, closed and cancelled. */
export default function SeriesList() {
  const api = useApi();
  const [tab, setTab] = useState<"todo" | "open" | "done">("todo");
  const q = useQuery("series", () => api.get<Row[]>("/admin/series"));
  const cash = useQuery("investor-debts", () => api.get<Cash>("/admin/investor-debts"));
  const pick = (r: Row) => (tab === "todo" ? ["draft", "terms_signed"].includes(r.status) : tab === "open" ? r.status === "subscription_open" : !["draft", "terms_signed", "subscription_open"].includes(r.status));
  const rows = q.data?.filter(pick) ?? [];
  return (
    <Shell title="فرصت‌ها و پذیره‌نویسی">
      <div className="stack">
        <p className="t-small t-muted">شرایط هر فرصت را کارشناس توکن‌سازی از درخواست تصویب‌شده در کمیته تهیه می‌کند و مدیرعامل صندوق منتشر می‌کند. برای تهیه‌ی شرایط تازه، از «درخواست‌های تأمین مالی جمعی» درخواست تصویب‌شده را باز کنید.</p>
        <Tabs tabs={[["todo", "تهیه و انتشار"], ["open", "پذیره‌نویسی باز"], ["done", "جاری و پایان‌یافته"]]} value={tab} onChange={setTab} />
        <ErrorBanner error={q.error} />
        {tab === "done" && cash.data && cash.data.items.length > 0 && <FundCash cash={cash.data} list />}
        {q.data && rows.length === 0 && <Empty title="موردی نیست" />}
        <Card>
          <table className="table">
            <thead><tr><th>کد</th><th>عنوان</th><th>شرکت</th><th>وضعیت</th><th>جمع‌شده</th><th>پایان</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.id}>
                <td className="ltr"><Link href={`/series/${r.id}`}>{r.series_code}</Link></td><td>{r.title}</td><td>{r.legal_name}</td><td><Status kind="series" value={r.status} /></td>
                <td style={{ minWidth: 160 }}><Progress value={Number(BigInt(r.raised_amount) / 10n)} max={Number(BigInt(r.target_amount) / 10n)} /><span className="t-small">{tomanShort(r.raised_amount)} / {tomanShort(r.target_amount)}</span></td>
                <td>{jdate(r.subscription_close_on)}</td>
              </tr>
            ))}</tbody>
          </table>
        </Card>
      </div>
    </Shell>
  );
}
