"use client";
import Link from "next/link";
import { useState } from "react";
import { useApi, useQuery, ErrorBanner } from "@tp/client/react";
import { Card, Chip, Empty, KV, Tabs, fa, jdate, toman, tomanShort } from "@tp/ui";
import { Shell } from "@/components/Shell";
import { SERVICE_FA } from "@/lib/services";

interface Row { called: { pay_by: string } | null; request_id: string; request_no: string; service: string; org_name: string; status: string; has_schedule: boolean; total: string; remaining: string; overdue: string; penalty: string; days_late: number; next: { seq: number; due: string; amount: string } | null }

/** Every facility being repaid (doc 10 C15), the most overdue first. */
export default function RepaymentsPage() {
  const api = useApi();
  const [tab, setTab] = useState<"overdue" | "active" | "settled">("active");
  const q = useQuery(`loans:${tab === "settled"}`, () => api.get<Row[]>(`/admin/repayments?status=${tab === "settled" ? "settled" : "active"}`));
  const all = (q.data ?? []).filter((r) => (tab === "settled") === (r.status === "settled"));
  const late = all.filter((r) => r.overdue !== "0"), rows = tab === "overdue" ? late : all;
  const sum = (k: "remaining" | "overdue" | "penalty") => all.reduce((a, r) => a + BigInt(r[k]), 0n);
  return (
    <Shell title="بازپرداخت تسهیلات">
      <div className="stack">
        <Tabs tabs={[["active", "در جریان"], ["overdue", late.length ? `معوق (${fa(late.length)})` : "معوق"], ["settled", "تسویه‌شده"]]} value={tab} onChange={setTab} />
        <ErrorBanner error={q.error} />
        {tab !== "settled" && all.length > 0 && <Card><KV rows={[["مانده‌ی همه‌ی تسهیلات", toman(sum("remaining"))], ["معوق", toman(sum("overdue"))], ["وجه التزام تأخیر", toman(sum("penalty"))]]} /></Card>}
        <Card>{rows.length ? <div className="table-wrap"><table className="table">
          <thead><tr><th>درخواست</th><th>شرکت</th><th>خدمت</th><th>کل</th><th>مانده</th><th>معوق</th><th>قسط بعدی</th><th>وضعیت</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.request_id}>
            <td><Link href={r.service === "crowdfunding" ? `/applications/${r.request_id}` : `/service-requests/${r.request_id}`}>{r.request_no}</Link></td><td>{r.org_name}</td><td>{r.service === "crowdfunding" ? "تأمین مالی جمعی" : SERVICE_FA[r.service as keyof typeof SERVICE_FA]}</td><td>{tomanShort(r.total)}</td><td>{tomanShort(r.remaining)}</td><td>{r.overdue === "0" ? "—" : tomanShort(r.overdue)}</td>
            <td>{r.next ? <>{jdate(r.next.due)}<div className="t-small t-muted">{tomanShort(r.next.amount)}</div></> : "—"}</td>
            <td><Chip tone={r.status === "settled" ? "success" : !r.has_schedule ? "warning" : r.days_late || r.called ? "danger" : "info"}>{r.status === "settled" ? "تسویه شد" : !r.has_schedule ? "بدون جدول" : r.called ? "کل بدهی حال شده" : r.days_late ? `${fa(r.days_late)} روز تأخیر` : "در موعد"}</Chip></td>
          </tr>)}</tbody></table></div> : q.data ? <Empty title={tab === "overdue" ? "قسط معوقی نیست" : "موردی نیست"} /> : null}</Card>
      </div>
    </Shell>
  );
}
