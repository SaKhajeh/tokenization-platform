"use client";
import Link from "next/link";
import { useState } from "react";
import { useApi, useQuery, ErrorBanner } from "@tp/client/react";
import { Card, Chip, Empty, STAFF_ROLE_FA, Status, Tabs, jdatetime } from "@tp/ui";
import { Shell } from "@/components/Shell";
import { CATEGORY_FA } from "@/lib/tickets";

interface Row { id: string; ticket_no: string; org_name: string; category: string; subject: string; status: string; assignee_role: string | null; assignee_id: string | null; due_at: string | null; overdue: boolean; updated_at: string }

/** Tickets from companies: the response target is one business day; overdue ones escalate to the fund manager. */
export default function Tickets() {
  const api = useApi();
  const [f, setF] = useState("waiting_fund");
  const [mine, setMine] = useState(false);
  const q = useQuery(`tickets:${f}:${mine}`, () => api.get<Row[]>(`/admin/tickets?status=${f}${mine ? "&mine=true" : ""}`));
  return (
    <Shell title="تیکت‌ها">
      <div className="stack">
        <div className="row-between">
          <Tabs tabs={[["waiting_fund", "در انتظار صندوق"], ["waiting_applicant", "در انتظار شرکت"], ["closed", "بسته"]]} value={f} onChange={setF} />
          <label className="check"><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> فقط تیکت‌های من</label>
        </div>
        <ErrorBanner error={q.error} />
        <Card>
          {q.data?.length ? (
            <div className="table-wrap"><table className="table">
              <thead><tr><th>تیکت</th><th>شرکت</th><th>موضوع</th><th>مسئول</th><th>موعد پاسخ</th><th>وضعیت</th></tr></thead>
              <tbody>{q.data.map((x) => (
                <tr key={x.id}>
                  <td><Link href={`/tickets/${x.id}`}>{x.subject}</Link><div className="t-small t-muted ltr">{x.ticket_no}</div></td>
                  <td>{x.org_name}</td><td>{CATEGORY_FA[x.category] ?? x.category}</td>
                  <td>{x.assignee_id ? "واگذار شده" : x.assignee_role ? STAFF_ROLE_FA[x.assignee_role] : "—"}</td>
                  <td>{jdatetime(x.due_at)} {x.overdue && <Chip tone="danger">گذشته از موعد</Chip>}</td>
                  <td><Status kind="ticket" value={x.status} /></td>
                </tr>
              ))}</tbody>
            </table></div>
          ) : q.data ? <Empty title="تیکتی در این وضعیت نیست" /> : null}
        </Card>
      </div>
    </Shell>
  );
}
