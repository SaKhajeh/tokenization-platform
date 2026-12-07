"use client";
import Link from "next/link";
import { useApi, useQuery, ErrorBanner } from "@tp/client/react";
import { Chip, Empty, jdate, tomanShort } from "@tp/ui";
import { Shell } from "@/components/Shell";
import { IconChevron } from "@/components/Icons";
import { useMe } from "@/lib/me";
import { REQUEST_FA, SERVICE_FA, type ServiceRequest } from "@/lib/services";

/** «درخواست‌ها»: every service request of the company, newest first (doc 09 S10). */
export default function RequestsPage() {
  const api = useApi();
  const { org } = useMe();
  const k = org?.id ?? null;
  const reqs = useQuery(k && `sreqs:${k}`, () => api.get<ServiceRequest[]>("/service-requests"));
  return (
    <Shell title="درخواست‌ها">
      <div className="stack">
        <ErrorBanner error={reqs.error} />
        {reqs.data?.length === 0 && <Empty title="درخواستی ندارید" action={<Link className="btn btn-primary" href="/services">مشاهده‌ی خدمات</Link>}>از صفحه‌ی خدمات، خدمت مناسب را انتخاب کنید.</Empty>}
        <div className="v2-list">
          {reqs.data?.map((r) => (
            <Link key={r.id} className="v2-item" href={`/services/requests/${r.id}`}>
              <span className="grow">
                <span className="v2-item-t">{SERVICE_FA[r.service]}{r.amount_rials ? ` — ${tomanShort(r.amount_rials)}` : ""}</span>
                <span className="v2-item-s">{r.request_no ?? "پیش‌نویس"} · {jdate(r.created_at)}</span>
              </span>
              <Chip tone={REQUEST_FA[r.status]?.[1] as any}>{REQUEST_FA[r.status]?.[0] ?? r.status}</Chip><IconChevron />
            </Link>
          ))}
        </div>
      </div>
    </Shell>
  );
}
