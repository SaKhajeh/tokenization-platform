"use client";
import Link from "next/link";
import { useState } from "react";
import { useApi, useQuery, ErrorBanner } from "@tp/client/react";
import { Card, Empty, Status, Tabs, jdatetime, toman } from "@tp/ui";
import { Shell } from "@/components/Shell";
import { useStaff } from "@/lib/me";

interface Row { id: string; application_no: string; status: string; requested_amount: string; investment_type: string; submitted_at: string | null; legal_name: string; title: string }
const F: [string, string, string[]][] = [
  ["screening", "غربالگری", ["submitted", "resubmitted", "screening"]], ["limit", "بررسی حد", ["credit_assessment"]],
  ["waiting", "نزد متقاضی", ["returned", "awaiting_payment"]], ["dd", "کمیته", ["due_diligence", "committee"]],
  ["offer", "شرایط و انتشار", ["approved", "approved_with_conditions", "terms_negotiation", "terms_signed", "handed_to_tokenisation", "offering_failed"]],
  ["closed", "بسته", ["rejected", "withdrawn", "expired", "closed"]],
];

/** S-10: applications pipeline by stage. */
export default function Applications() {
  const api = useApi();
  const { has } = useStaff();
  // the fund manager starts at the committee, the tokenisation officer at the terms (doc 09 S14–S15)
  const [picked, setF] = useState<string | null>(null);
  const f = picked ?? (has("tokenisation_officer") && !has("analyst") ? "offer" : has("fund_manager") && !has("analyst") ? "dd" : "screening");
  const q = useQuery("apps", () => api.get<Row[]>("/admin/applications"));
  const rows = (q.data ?? []).filter((r) => F.find((x) => x[0] === f)![2].includes(r.status));
  return (
    <Shell title="درخواست‌های تأمین مالی جمعی">
      <div className="stack">
        <Tabs tabs={F.map(([k, l]) => [k, l] as [string, string])} value={f} onChange={setF} />
        <ErrorBanner error={q.error} />
        <Card>
          {rows.length ? (
            <div className="table-wrap"><table className="table">
              <thead><tr><th>شماره</th><th>شرکت</th><th>طرح</th><th>مبلغ</th><th>ارسال</th><th>وضعیت</th></tr></thead>
              <tbody>{rows.map((r) => (
                <tr key={r.id}><td><Link href={`/applications/${r.id}`} className="ltr">{r.application_no}</Link></td><td>{r.legal_name}</td><td>{r.title}</td>
                  <td className="num">{toman(r.requested_amount)}</td><td>{jdatetime(r.submitted_at)}</td><td><Status kind="application" value={r.status} /></td></tr>
              ))}</tbody>
            </table></div>
          ) : q.data ? <Empty title="درخواستی در این مرحله نیست" /> : null}
        </Card>
      </div>
    </Shell>
  );
}
