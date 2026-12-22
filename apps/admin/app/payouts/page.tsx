"use client";
import { useState } from "react";
import { useApi, useQuery, ErrorBanner } from "@tp/client/react";
import { Card, Empty, Tabs } from "@tp/ui";
import { Shell } from "@/components/Shell";
import { PayoutTable, type Payout } from "@/components/ContractDesk";

/** Payouts after contracts (doc 10 C10): the finance officer prepares, a finance manager approves, the officer sends. */
export default function PayoutsPage() {
  const api = useApi();
  const [tab, setTab] = useState("prepared");
  const q = useQuery(`payouts:${tab}`, () => api.get<Payout[]>(`/admin/service-payouts?status=${tab}`));
  return (
    <Shell title="پرداخت‌های پس از قرارداد">
      <div className="stack">
        <p className="t-small t-muted">دستور پرداخت در صفحه‌ی هر درخواست ثبت می‌شود؛ تأیید با مدیر مالی (نه تهیه‌کننده) و ارسال به بانک با کارشناس مالی است.</p>
        <Tabs tabs={[["prepared", "در انتظار تأیید"], ["approved", "آماده‌ی ارسال"], ["sent", "در راه بانک"], ["completed", "پرداخت‌شده"], ["failed", "ناموفق"]]} value={tab} onChange={setTab} />
        <ErrorBanner error={q.error} />
        <Card>{q.data?.length ? <PayoutTable rows={q.data} reload={q.reload} link /> : q.data ? <Empty title="موردی در این وضعیت نیست" /> : null}</Card>
      </div>
    </Shell>
  );
}
