"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useAction, useApi, useQuery, ErrorBanner } from "@tp/client/react";
import { Banner, Button, Card, Chip, KV, fa, tomanShort } from "@tp/ui";
import { Shell } from "@/components/Shell";
import { useMe } from "@/lib/me";
import { AVAIL_FA, INFO, SERVICE_FA, rateText, stepsOf, type Catalog, type ServiceKind, type ServiceRequest } from "@/lib/services";

/** One service: what it is for, its cap, the steps, the documents, and the way in (doc 09 S3–S5). */
export default function ServicePage() {
  const { service } = useParams<{ service: string }>();
  const s = service as ServiceKind;
  const api = useApi();
  const router = useRouter();
  const { org } = useMe();
  const k = org?.id ?? null;
  const cat = useQuery(k && `services:${k}`, () => api.get<Catalog>("/services"));
  const start = useAction(async (idem) => {
    const r = await api.post<ServiceRequest>("/service-requests", { service: s }, { idem });
    router.push(`/services/requests/${r.id}`);
  });
  const info = INFO[s];
  if (!info) return <Shell title="خدمت"><Banner tone="danger">این خدمت وجود ندارد.</Banner></Shell>;
  const row = cat.data?.services.find((x) => x.service === s);
  const canStart = row?.status === "open" && !row.request && (org?.my_role === "org_admin" || org?.my_role === "preparer" || org?.my_role === "approver");
  const isG = s === "guarantee";
  return (
    <Shell title={SERVICE_FA[s]}>
      <div className="stack">
        <ErrorBanner error={cat.error ?? start.error} />
        <Card title={info.need}>
          <p>{info.fit}</p>
          {row && (
            <KV rows={[
              ["وضعیت برای شما", <Chip key="s" tone={AVAIL_FA[row.status][1] as any}>{AVAIL_FA[row.status][0]}</Chip>],
              ...(row.cap ? [["سقف دستورالعمل", `${tomanShort(row.cap.free)}؛ تا ${tomanShort(row.cap.max)} با مصوبه‌ی کمیته‌ی نوآوری`] as [string, string]] : []),
              ...(rateText(s, cat.data?.rates?.bps[s]) ? [["نرخ", `${rateText(s, cat.data?.rates?.bps[s])} (مصوب مدیرعامل صندوق)`] as [string, string]] : []),
              ...(row.max_rials ? [["سقف باز شده برای شما", tomanShort(row.max_rials)] as [string, string]] : []),
              ...(row.note ? [["توضیح صندوق", row.note] as [string, string]] : []),
            ]} />
          )}
        </Card>

        {row?.status === "not_eligible" && <Banner tone="warning">{row.note ?? "با فروش اعلام‌شده، این خدمت شامل شرکت شما نمی‌شود."}</Banner>}
        {row?.status === "inquiry_needed" && <Banner tone="info">برای تسهیلات، ابتدا یک بار درخواست بررسی غزال بدهید؛ صندوق پس از بررسی، خدمات قابل دریافت و سقف هر یک را اعلام می‌کند. <Link href="/services/inquiry">درخواست بررسی</Link></Banner>}
        {row?.status === "waiting" && <Banner tone="info">درخواست بررسی شما در دست کارشناس صندوق است.</Banner>}
        {row?.status === "closed" && <Banner tone="neutral">این خدمت در نتیجه‌ی بررسی برای شما باز نشده است. اگر شرایط شرکت تغییر کرده، <Link href="/services/inquiry">بررسی دوباره</Link> بخواهید.</Banner>}
        {row?.request && <Banner tone="info">درخواست فعال دارید{row.request.request_no ? ` (${row.request.request_no})` : ""}. <Link href={`/services/requests/${row.request.id}`}>مشاهده‌ی درخواست</Link></Banner>}
        {canStart && <div><Button onClick={() => start.run()} busy={start.busy}>شروع نامه‌ی درخواست</Button></div>}

        <Card title="مراحل">
          <ol className="v2-steps">{stepsOf(s).map((x, i) => <li key={x}><span className="step-no">{fa(i + 1)}</span> {x}</li>)}</ol>
          
        </Card>
        <Card title="مدارکی که بعداً لازم است">
          <ul>{info.docs.map((d) => <li key={d}>{d}</li>)}</ul>
          <p className="t-small t-muted">{s === "debt" ? "چک‌ها پس از تعیین نرخ، یکی‌یکی با تصویر ثبت می‌شوند." : "مدارک پس از تعیین حد اعتباری، در کاربرگ خواسته می‌شود."}</p>
        </Card>
      </div>
    </Shell>
  );
}
