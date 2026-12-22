"use client";
import Link from "next/link";
import { useApi, useQuery, ErrorBanner } from "@tp/client/react";
import { Banner, Chip, Tracker, fa, tomanShort } from "@tp/ui";
import { Shell } from "@/components/Shell";
import { IconChevron } from "@/components/Icons";
import { useMe } from "@/lib/me";
import { AVAIL_FA, FACILITIES, INFO, JOURNEY, SERVICE_FA, journeyAt, type Catalog, type ServiceRequest } from "@/lib/services";

/**
 * Facilities hub (doc 09 S10): where the journey stands, the Ghazal inquiry, and the seven routes by need.
 * The guarantee has its own page (no inquiry, doc 09 D9). Doc 10 C1: the credit line first, then VP letters and the fund's own services.
 */
export default function ServicesPage() {
  const api = useApi();
  const { org } = useMe();
  const k = org?.id ?? null;
  const cat = useQuery(k && `services:${k}`, () => api.get<Catalog>("/services"));
  const reqs = useQuery(k && `sreqs:${k}`, () => api.get<ServiceRequest[]>("/service-requests"));
  const c = cat.data;
  const at = journeyAt(c, reqs.data);
  const inq = c?.inquiry;
  return (
    <Shell title="تسهیلات">
      <div className="stack">
        <ErrorBanner error={cat.error ?? reqs.error} />
        {c?.sales_band === 3 && <Banner tone="warning">فروش سال گذشته‌ی شرکت از سقف خدمات صندوق ({tomanShort(c.rules.band2)}) بیشتر است؛ تسهیلات و ضمانت‌نامه برای شما باز نمی‌شود.</Banner>}
        {c && c.sales_last_year === null && <Banner tone="info">فروش سال گذشته را در <Link href="/account">اطلاعات شرکت</Link> وارد کنید تا شرایط هر خدمت دقیق نمایش داده شود.</Banner>}
        <div className="v2-row-head"><h2 className="v2-h">خط اعتباری صندوق نوآوری و شکوفایی</h2><Chip tone="info">دانش‌بنیان</Chip></div>
        <section className="card">
          <div className="t-h3">مسیر تسهیلات</div>
          <Tracker steps={JOURNEY} current={at} />
          <div className="row" style={{ marginTop: 12 }}>
            {!inq && <Link className="btn btn-primary" href="/services/inquiry">درخواست بررسی غزال</Link>}
            {inq?.status === "submitted" && <><Chip tone="warning">در دست بررسی</Chip><span className="t-small t-muted grow">کارشناس صندوق اطلاعات غزال شما را بررسی می‌کند.</span><Link className="v2-link" href="/services/inquiry">مشاهده</Link></>}
            {inq && inq.status !== "submitted" && <Link className="btn btn-outline" href="/services/inquiry">نتیجه‌ی بررسی و بررسی دوباره</Link>}
          </div>
        </section>

        <div className="v2-list">
          {FACILITIES.map((s) => {
            const row = c?.services.find((x) => x.service === s);
            const st = row ? AVAIL_FA[row.status] : null;
            return (
              <Link key={s} className="v2-item" href={`/services/${s}`}>
                <span className="grow">
                  <span className="v2-item-t">{INFO[s].need}</span>
                  <span className="v2-item-s">{SERVICE_FA[s]}{row?.cap ? ` · تا ${tomanShort(row.max_rials ?? row.cap.max)}` : ""}</span>
                </span>
                {row?.request ? <Chip tone="info">درخواست فعال</Chip> : st && <Chip tone={st[1] as any}>{st[0]}</Chip>}
                <IconChevron />
              </Link>
            );
          })}
        </div>
        <h2 className="v2-h">با معرفی‌نامه‌ی معاونت علمی</h2>
        <div className="v2-list"><Link className="v2-item" href="/services/vp"><span className="grow"><span className="v2-item-t">تسهیلات با معرفی‌نامه‌ی معاونت</span><span className="v2-item-s">نامه را کارشناس صندوق ثبت می‌کند؛ درخواست معرفی‌شده را از اینجا پیگیری کنید</span></span><IconChevron /></Link></div>
        <h2 className="v2-h">از منابع صندوق</h2>
        <div className="v2-list">{(["internal", "debt"] as const).map((s) => {
          const row = c?.services.find((x) => x.service === s);
          return (
            <Link key={s} className="v2-item" href={`/services/${s}`}>
              <span className="grow"><span className="v2-item-t">{INFO[s].need}</span><span className="v2-item-s">{SERVICE_FA[s]}</span></span>
              {row?.request && <Chip tone="info">درخواست فعال</Chip>}<IconChevron />
            </Link>
          );
        })}</div>
        <p className="t-small t-muted">برای هر خدمت تنها یک درخواست فعال می‌توانید داشته باشید. {c ? `سقف‌ها طبق دستورالعمل صندوق (نسخه‌ی ${fa((c.rules as any).version ?? 1)}).` : ""} <Link href="/services/faq">پرسش‌های پرتکرار</Link></p>
      </div>
    </Shell>
  );
}
