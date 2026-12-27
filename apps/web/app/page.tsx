"use client";
import Link from "next/link";
import type { ReactNode } from "react";
import { useApi, useQuery } from "@tp/client/react";
import { ApiError } from "@tp/client";
import { Chip, Status, fa, jdate, tomanShort } from "@tp/ui";
import { Shell } from "@/components/Shell";
import { IconChevron, IconConsult, IconFacility, IconGuarantee, IconInvest } from "@/components/Icons";
import { useMe } from "@/lib/me";
import type { Case } from "@/lib/case";
import { COMPANY_TURN, FACILITIES, REQUEST_FA, SERVICE_FA, type Catalog, type ServiceRequest } from "@/lib/services";
import type { Obligation, Opportunity, Subscription } from "@/lib/opportunities";

type Tone = "danger" | "warning" | "success" | "info" | "calm";
interface Next { tone: Tone; kicker: string; title: string; sub?: string; label: string; href: string }

/**
 * Home, design v2 (doc 09 S10, approved 2026-12-07): one next step, four choices, what is in progress, help.
 * Everything else is one level down; the balance lives in the assets tab.
 */
export default function Home() {
  const api = useApi();
  const { me, org } = useMe();
  const k = org?.id ?? null;
  const cat = useQuery(k && `services:${k}`, () => api.get<Catalog>("/services"));
  const reqs = useQuery(k && `sreqs:${k}`, () => api.get<ServiceRequest[]>("/service-requests"));
  const opps = useQuery(k && `opps:${k}`, () => api.get<Opportunity[]>("/opportunities"));
  const subs = useQuery(k && `subs:${k}`, () => api.get<Subscription[]>("/subscriptions"));
  const obl = useQuery(k && `obligations:${k}`, () => api.get<Obligation[]>("/obligations"));
  const loans = useQuery(k && `loans:${k}`, () => api.get<{ request_id: string; request_no: string; service: string; status: string; overdue: string; penalty: string; days_late: number; called: { pay_by: string } | null; outstanding: string; offer: boolean; next: { due: string; amount: string } | null }[]>("/repayments"));
  const vp = useQuery(k && `vp:${k}`, () => api.get<{ id: string; letter_no: string; status: string; can_start: boolean; improver_required: boolean; improver_status: string; improver_deadline: string | null; mode: string; short_approved_at: string | null }[]>("/vp-letters"));
  const cs = useQuery(k && `case:${k}`, () => api.get<Case>("/case").catch((e: ApiError) => (e.code === "NO_CASE" ? null : Promise.reject(e))));
  if (!org) return <Shell><span /></Shell>;

  const c = cs.data, rs = reqs.data ?? [], catalog = cat.data;
  const nexts: Next[] = [];
  const add = (n: Next) => nexts.push(n);
  if (org.kyb_status !== "approved" && org.kyb_status !== "in_review" && org.kyb_status !== "submitted") add({ tone: "warning", kicker: "قدم بعدی", title: "احراز هویت سازمان را تکمیل کنید", label: "احراز هویت", href: "/kyb" });
  if (c?.state === "returned") add({ tone: "danger", kicker: "قدم بعدی", title: "پرونده‌ی اعتباری برای رفع نقص برگشته است", label: "اصلاح موارد", href: "/case" });
  for (const r of rs.filter((x) => x.status === "limit_short")) add({ tone: "danger", kicker: "قدم بعدی", title: "حد اعتباری کمتر از درخواست است", sub: SERVICE_FA[r.service], label: "انتخاب راه ادامه", href: `/services/requests/${r.id}` });
  if (rs.some((x) => x.status === "limit") && c && ["opened", "in_preparation", "under_review"].includes(c.state)) add({ tone: "warning", kicker: "قدم بعدی", title: "پرونده‌ی اعتباری را تکمیل و ارسال کنید", sub: "نامه‌ی درخواست شما منتظر تعیین حد است", label: "تکمیل پرونده", href: "/case" });
  for (const r of rs.filter((x) => x.status === "returned")) add({ tone: "danger", kicker: "قدم بعدی", title: "کاربرگ برای رفع نقص برگشته است", sub: SERVICE_FA[r.service], label: "اصلاح و ارسال", href: `/services/requests/${r.id}` });
  for (const r of rs.filter((x) => COMPANY_TURN[x.status])) add({ tone: "success", kicker: "نوبت شماست", title: COMPANY_TURN[r.status].title, sub: `${SERVICE_FA[r.service]}${r.request_no ? ` · ${r.request_no}` : ""}`, label: COMPANY_TURN[r.status].label, href: `/services/requests/${r.id}` });
  for (const r of rs.filter((x) => x.status === "commitments")) add({ tone: "success", kicker: "مصوبه‌ی کمیته", title: "تعهدات را امضا کنید", sub: SERVICE_FA[r.service], label: "مشاهده و امضا", href: `/services/requests/${r.id}` });
  for (const r of rs.filter((x) => x.status === "worksheet")) add({ tone: "success", kicker: "حد اعتباری با درخواست شما می‌خواند", title: "کاربرگ را کامل کنید", sub: SERVICE_FA[r.service], label: "ادامه", href: `/services/requests/${r.id}` });
  for (const r of rs.filter((x) => x.status === "letter")) add({ tone: "info", kicker: "ناتمام", title: "نامه‌ی درخواست را کامل و امضا کنید", sub: SERVICE_FA[r.service], label: "ادامه", href: `/services/requests/${r.id}` });
  for (const o of (obl.data ?? []).filter((o) => BigInt(o.remaining) > 0n && o.maturity_date && (o.status === "matured" || o.status === "defaulted" || Date.parse(o.maturity_date) - Date.now() < 30 * 86400_000))) {
    add({ tone: o.status === "active" ? "warning" : "danger", kicker: o.status === "active" ? "بازپرداخت نزدیک است" : "سررسید گذشته است", title: `مانده‌ی بدهی ${o.title}: ${tomanShort(o.remaining)}`, sub: `سررسید ${jdate(o.maturity_date)}`, label: "پرداخت از کیف پول", href: "/financing" });
  }
  // instalments (doc 10 C15): overdue ones come before everything else, the next one in its last two weeks
  for (const l of (loans.data ?? []).filter((x) => x.status === "active")) {
    const href = `/services/requests/${l.request_id}`;
    if (l.offer) add({ tone: "warning", kicker: "نوبت شماست", title: "پیشنهاد زمان‌بندی تازه‌ی اقساط", sub: l.request_no, label: "دیدن و پاسخ", href });
    if (l.called) nexts.unshift({ tone: "danger", kicker: "کل بدهی حال شده است", title: `پرداخت ${tomanShort(l.outstanding)}`, sub: `مهلت ${jdate(l.called.pay_by)} · ${l.request_no}`, label: "پرداخت از کیف پول", href });
    else if (l.overdue !== "0" || l.penalty !== "0") nexts.unshift({ tone: "danger", kicker: "سررسید گذشته است", title: `قسط معوق: ${tomanShort((BigInt(l.overdue) + BigInt(l.penalty)).toString())}`, sub: `${l.request_no}${l.days_late ? ` · ${fa(l.days_late)} روز تأخیر` : ""}`, label: "پرداخت از کیف پول", href });
    else if (l.next && Date.parse(l.next.due) - Date.now() < 14 * 86400_000) add({ tone: "warning", kicker: "قسط نزدیک است", title: `قسط ${tomanShort(l.next.amount)}`, sub: `سررسید ${jdate(l.next.due)} · ${l.request_no}`, label: "مشاهده و پرداخت", href });
  }
  // a VP letter (doc 09 S28): the request to start, an improver due, the short case to send or fix
  for (const l of (vp.data ?? []).filter((x) => ["registered", "short_returned", "short_review"].includes(x.status))) {
    const imp = l.improver_required && ["none", "returned"].includes(l.improver_status);
    if (l.can_start) add({ tone: "success", kicker: "معرفی‌نامه‌ی معاونت", title: "درخواست معرفی‌شده را آغاز کنید", sub: `نامه‌ی ${l.letter_no}`, label: "شروع", href: "/services/vp" });
    else if (l.status === "short_returned") add({ tone: "danger", kicker: "معرفی‌نامه‌ی معاونت", title: "پرونده‌ی کوتاه برای رفع نقص برگشته است", sub: `نامه‌ی ${l.letter_no}`, label: "اصلاح و ارسال", href: "/services/vp" });
    else if (imp) add({ tone: l.improver_deadline ? "warning" : "info", kicker: "معرفی‌نامه‌ی معاونت", title: "بهبوددهنده‌ی اعتباری را معرفی کنید", sub: l.improver_deadline ? `مهلت تا ${jdate(l.improver_deadline)}` : `نامه‌ی ${l.letter_no}`, label: "ادامه‌ی فرایند", href: "/services/vp" });
    else if (l.mode === "specified" && l.status === "registered" && !l.short_approved_at) add({ tone: "info", kicker: "معرفی‌نامه‌ی معاونت", title: "مدارک پرونده‌ی کوتاه را بفرستید", sub: `نامه‌ی ${l.letter_no}`, label: "ادامه‌ی فرایند", href: "/services/vp" });
  }
  if (["org_admin", "approver"].includes(org.my_role)) for (const x of (subs.data ?? []).filter((x) => x.status === "pending_approval")) add({ tone: "warning", kicker: "منتظر تأیید شما", title: "پذیره‌نویسی را تأیید کنید", sub: x.title, label: "بررسی و تأیید", href: `/opportunities/${x.series_code}` });
  const fresh = !catalog?.inquiry && rs.length === 0;
  const first = nexts[0] ?? (fresh
    ? { tone: "info" as Tone, kicker: "شروع", title: "کدام خدمت مناسب شماست؟", sub: "خدمات صندوق، شرایط و سقف هر یک را ببینید.", label: "مشاهده‌ی خدمات", href: "/services" }
    : { tone: "calm" as Tone, kicker: "", title: "کار فوری‌ای ندارید", sub: "وضعیت درخواست‌ها را پایین همین صفحه ببینید.", label: "", href: "" });

  const facOpen = catalog?.services.filter((s) => FACILITIES.includes(s.service) && s.status === "open").length ?? 0;
  const facState: [string, string] = catalog?.sales_band === 3 ? ["در دسترس نیست", "neutral"] : !catalog?.inquiry ? ["اول بررسی غزال", "neutral"]
    : catalog.inquiry.status === "submitted" && !facOpen ? ["در انتظار بررسی", "warning"] : [facOpen ? `${fa(facOpen)} خدمت باز` : "خدمتی باز نیست", facOpen ? "success" : "neutral"];
  const g = rs.find((r) => r.service === "guarantee" && r.status !== "cancelled");
  const live = rs.filter((r) => r.status !== "cancelled" && r.status !== "letter").slice(0, 3);
  const openOpps = opps.data?.filter((o) => o.status === "subscription_open" && !o.own).length ?? 0;
  const firstName = (me?.full_name ?? "").split(" ")[0];

  return (
    <Shell>
      <header className="v2-head">
        <div><div className="v2-hello">سلام{firstName ? `، ${firstName}` : ""}</div><div className="v2-co">{org.legal_name}</div></div>
        <Link className="v2-limit" href={c ? "/case" : "/services"}><span>پرونده‌ی اعتباری</span>{c ? <Status kind="case" value={c.state} /> : <Chip>بدون پرونده</Chip>}</Link>
      </header>

      <section className={`v2-hero tone-${first.tone}`}>
        {first.kicker && <div className="v2-hero-k">{first.kicker}</div>}
        <div className="v2-hero-t">{first.title}</div>
        {first.sub && <div className="v2-hero-s">{first.sub}</div>}
        {(first.label || nexts.length > 1) && (
          <div className="v2-hero-a">
            {first.label && <Link className="btn btn-primary" href={first.href}>{first.label}</Link>}
            {nexts.length > 1 && <Link className="v2-link" href="/requests">{fa(nexts.length - 1)} کار دیگر</Link>}
          </div>
        )}
      </section>

      <h2 className="v2-h">چه نیازی دارید؟</h2>
      <div className="v2-tiles">
        <Tile href="/services" icon={<IconFacility />} k="facility" t="تسهیلات" d="منابع مالی برای ساخت، تولید یا قرارداد" s={facState} />
        <Tile href="/services/guarantee" icon={<IconGuarantee />} k="guarantee" t="ضمانت‌نامه" d="برای کارفرما یا مناقصه" s={g ? REQUEST_FA[g.status] as [string, string] : ["بدون استعلام", "neutral"]} />
        <Tile href="/services/invest" icon={<IconInvest />} k="invest" t="جذب سرمایه" d="معرفی طرح برای سرمایه‌گذاری صندوق یا تأمین مالی جمعی" s={["معرفی طرح", "neutral"]} />
        <Tile href="/services/consult" icon={<IconConsult />} k="enable" t="مشاوره" d="راهنمایی تخصصی، با رزرو وقت" s={["رزرو وقت", "neutral"]} />
      </div>

      <Link className="card opp-banner" href="/opportunities">
        <span className="grow"><span className="v2-item-t">فرصت‌های سرمایه‌گذاری</span><span className="v2-item-s">{openOpps ? `${fa(openOpps)} فرصت در حال پذیره‌نویسی` : "طرح‌های برگزیده‌ی صندوق برای تأمین مالی جمعی"}</span></span>
        <IconChevron />
      </Link>

      {live.length > 0 && (
        <>
          <div className="v2-row-head"><h2 className="v2-h">در جریان</h2><Link className="v2-link" href="/requests">همه</Link></div>
          <div className="v2-list">
            {live.map((r) => (
              <Link key={r.id} className="v2-item" href={`/services/requests/${r.id}`}>
                <span className="grow"><span className="v2-item-t">{SERVICE_FA[r.service]}</span><span className="v2-item-s">{r.amount_rials ? tomanShort(r.amount_rials) : ""}</span></span>
                <Chip tone={REQUEST_FA[r.status]?.[1] as any}>{REQUEST_FA[r.status]?.[0] ?? r.status}</Chip><IconChevron />
              </Link>
            ))}
          </div>
        </>
      )}

      <div className="v2-list v2-help">
        <Link className="v2-item" href="/services"><span className="grow"><span className="v2-item-t">خدمات صندوق و شرایط هر یک</span></span><IconChevron /></Link>
        <Link className="v2-item" href="/services/faq"><span className="grow"><span className="v2-item-t">پرسش‌های پرتکرار</span></span><IconChevron /></Link>
        <Link className="v2-item" href="/services/vp"><span className="grow"><span className="v2-item-t">معرفی‌نامه‌ی معاونت علمی</span></span><IconChevron /></Link>
      </div>
    </Shell>
  );
}

function Tile({ href, icon, k, t, d, s }: { href: string; icon: ReactNode; k: string; t: string; d: string; s: [string, string] }) {
  return (
    <Link className="v2-tile" href={href}>
      <span className={`v2-tile-ic v2-ic-${k}`}>{icon}</span>
      <span className="v2-tile-t">{t}</span>
      <span className="v2-tile-d">{d}</span>
      <span className={`v2-tile-s tone-${s[1]}`}>{s[0]}</span>
    </Link>
  );
}
