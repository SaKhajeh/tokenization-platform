"use client";
import Link from "next/link";
import { useState } from "react";
import { useApi, useQuery, ErrorBanner } from "@tp/client/react";
import { Card, Chip, Empty, Tabs, jdate, tomanShort } from "@tp/ui";
import { Shell } from "@/components/Shell";
import { useStaff } from "@/lib/me";
import { REQUEST_FA, SERVICE_FA, STAGE_ROLES, type ServiceKind } from "@/lib/services";

interface Row { id: string; request_no: string | null; service: ServiceKind; status: string; amount_rials: string | null; legal_name: string; updated_at: string }
const REVIEW = ["submitted", "screening", "limitcheck", "visit", "predefense", "committee", "innov"];
const AFTER = ["commitments", "contract"];

/** Service requests (doc 09 S21–S24): my stage first, then every stage, then the company's side and the closed ones. */
export default function ServiceRequests() {
  const api = useApi();
  const { has } = useStaff();
  const [tab, setTab] = useState<"mine" | "review" | "after" | "company" | "closed">("mine");
  const q = useQuery("service-requests", () => api.get<Row[]>("/admin/service-requests"));
  const pick = (r: Row) => tab === "mine" ? (STAGE_ROLES[r.status] ?? []).some((x) => has(x))
    : tab === "review" ? REVIEW.includes(r.status) : tab === "after" ? AFTER.includes(r.status)
    : tab === "company" ? ["limit", "limit_short", "worksheet", "returned"].includes(r.status) : ["completed", "rejected", "cancelled"].includes(r.status);
  const rows = q.data?.filter(pick) ?? [];
  return (
    <Shell title="درخواست‌های خدمات">
      <div className="stack">
        <p className="t-small t-muted">نامه‌های امضاشده و کاربرگ‌ها. «کار من» درخواست‌هایی است که مرحله‌ی فعلی‌شان با نقش شماست.</p>
        <Tabs tabs={[["mine", "کار من"], ["review", "در بررسی صندوق"], ["after", "تعهدات و قرارداد"], ["company", "در دست شرکت"], ["closed", "بسته‌شده"]]} value={tab} onChange={setTab} />
        <ErrorBanner error={q.error} />
        {q.data && rows.length === 0 && <Empty title="موردی نیست" />}
        {!!rows.length && (
          <Card>
            <table className="table">
              <thead><tr><th>شماره</th><th>شرکت</th><th>خدمت</th><th>مبلغ نامه</th><th>وضعیت</th><th>آخرین تغییر</th></tr></thead>
              <tbody>{rows.map((r) => (
                <tr key={r.id}>
                  <td className="ltr"><Link href={`/service-requests/${r.id}`}>{r.request_no ?? "—"}</Link></td>
                  <td>{r.legal_name}</td><td>{SERVICE_FA[r.service]}</td><td>{r.amount_rials ? tomanShort(r.amount_rials) : "—"}</td>
                  <td><Chip tone={REQUEST_FA[r.status]?.[1]}>{REQUEST_FA[r.status]?.[0] ?? r.status}</Chip></td><td>{jdate(r.updated_at)}</td>
                </tr>
              ))}</tbody>
            </table>
          </Card>
        )}
      </div>
    </Shell>
  );
}
