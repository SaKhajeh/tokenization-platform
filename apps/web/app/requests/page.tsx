"use client";
import Link from "next/link";
import { useApi, useQuery, ErrorBanner } from "@tp/client/react";
import { Chip, Empty, Status, jdate, tomanShort } from "@tp/ui";
import { Shell } from "@/components/Shell";
import { IconChevron } from "@/components/Icons";
import { useMe } from "@/lib/me";
import { REQUEST_FA, SERVICE_FA, type ServiceRequest } from "@/lib/services";

interface App { id: string; application_no: string | null; status: string; requested_amount: string; initiative_title: string; created_at: string }
interface Inv { id: string; request_no: string; title: string; amount_rials: string; status: string; created_at: string }
const INV_FA: Record<string, [string, any]> = { submitted: ["در دست بررسی", "warning"], more_docs: ["مدارک بیشتر لازم است", "danger"], scoring: ["اعتبارسنجی", "info"], crowdfunding: ["انتخاب برای تأمین مالی جمعی", "success"], rejected: ["پذیرفته نشد", "neutral"], withdrawn: ["پس گرفته شد", "neutral"] };

/** «درخواست‌ها»: every service request of the company, newest first, then its crowdfunding and investment requests (doc 09 S10). */
export default function RequestsPage() {
  const api = useApi();
  const { org } = useMe();
  const k = org?.id ?? null;
  const reqs = useQuery(k && `sreqs:${k}`, () => api.get<ServiceRequest[]>("/service-requests"));
  const apps = useQuery(k && `apps:${k}`, () => api.get<App[]>("/applications"));
  const inv = useQuery(k && `inv:${k}`, () => api.get<Inv[]>("/investment-requests"));
  const none = !!reqs.data && !!apps.data && !!inv.data && !reqs.data.length && !apps.data.length && !inv.data.length;
  return (
    <Shell title="درخواست‌ها">
      <div className="stack">
        <ErrorBanner error={reqs.error ?? apps.error ?? inv.error} />
        {none && <Empty title="درخواستی ندارید" action={<Link className="btn btn-primary" href="/services">مشاهده‌ی خدمات</Link>}>از صفحه‌ی خدمات، خدمت مناسب را انتخاب کنید.</Empty>}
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
        {!!apps.data?.length && <>
          <h2 className="v2-h">تأمین مالی جمعی</h2>
          <div className="v2-list">{apps.data.map((a) => (
            <Link key={a.id} className="v2-item" href={`/applications/${a.id}`}>
              <span className="grow"><span className="v2-item-t">{a.initiative_title} — {tomanShort(a.requested_amount)}</span><span className="v2-item-s">{a.application_no ?? "پیش‌نویس"} · {jdate(a.created_at)}</span></span>
              <Status kind="application" value={a.status} /><IconChevron />
            </Link>))}</div>
        </>}
        {!!inv.data?.length && <>
          <h2 className="v2-h">معرفی طرح برای سرمایه‌گذاری</h2>
          <div className="v2-list">{inv.data.map((x) => (
            <Link key={x.id} className="v2-item" href="/services/invest">
              <span className="grow"><span className="v2-item-t">{x.title} — {tomanShort(x.amount_rials)}</span><span className="v2-item-s">{x.request_no} · {jdate(x.created_at)}</span></span>
              <Chip tone={INV_FA[x.status]?.[1]}>{INV_FA[x.status]?.[0] ?? x.status}</Chip><IconChevron />
            </Link>))}</div>
        </>}
      </div>
    </Shell>
  );
}
