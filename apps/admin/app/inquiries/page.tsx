"use client";
import Link from "next/link";
import { useState } from "react";
import { useApi, useQuery, ErrorBanner } from "@tp/client/react";
import { Card, Chip, Empty, Tabs, jdate, tomanShort } from "@tp/ui";
import { Shell } from "@/components/Shell";
import { INQUIRY_FA, SERVICE_FA, type ServiceKind } from "@/lib/services";

interface Row { id: string; kind: "first" | "again"; status: string; interests: ServiceKind[]; created_at: string; decided_at: string | null; org: { legal_name: string; national_id: string; sales_last_year: string | null; province: string | null } }

/** Ghazal inquiries (doc 09 S1–S3): the expert reads Ghazal by hand and opens routes with a ceiling each. */
export default function Inquiries() {
  const api = useApi();
  const [tab, setTab] = useState<"submitted" | "done" | "declined">("submitted");
  const q = useQuery(`inquiries:${tab}`, () => api.get<Row[]>(`/admin/service-inquiries?status=${tab}`));
  return (
    <Shell title="استعلام غزال و باز کردن خدمات">
      <div className="stack">
        <Tabs tabs={[["submitted", "در انتظار بررسی"], ["done", "خدمات باز شد"], ["declined", "خدمتی باز نشد"]]} value={tab} onChange={setTab} />
        <ErrorBanner error={q.error} />
        {q.data && q.data.length === 0 && <Empty title="موردی نیست" />}
        {!!q.data?.length && (
          <Card>
            <table className="table">
              <thead><tr><th>شرکت</th><th>نوع</th><th>فروش اعلامی</th><th>استان</th><th>علاقه‌مند به</th><th>ثبت</th><th>وضعیت</th></tr></thead>
              <tbody>{q.data.map((r) => (
                <tr key={r.id}>
                  <td><Link href={`/inquiries/${r.id}`}>{r.org.legal_name}</Link></td>
                  <td>{r.kind === "again" ? "بررسی دوباره" : "نخستین"}</td>
                  <td>{r.org.sales_last_year ? tomanShort(r.org.sales_last_year) : "—"}</td>
                  <td>{r.org.province ?? "—"}</td>
                  <td className="t-small">{r.interests.map((s) => SERVICE_FA[s]).join("، ") || "—"}</td>
                  <td>{jdate(r.created_at)}</td>
                  <td><Chip tone={INQUIRY_FA[r.status]?.[1]}>{INQUIRY_FA[r.status]?.[0]}</Chip></td>
                </tr>
              ))}</tbody>
            </table>
          </Card>
        )}
      </div>
    </Shell>
  );
}
