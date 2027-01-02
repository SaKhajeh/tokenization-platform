"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { useApi } from "@tp/client/react";
import { Banner, Button, STAFF_ROLE_FA } from "@tp/ui";
import { useStaff } from "@/lib/me";

type Item = [href: string, label: string, caps: string[]];
/** The menu follows the permission matrix (doc 09 S29): an item shows when the person holds one of its capabilities. */
const NAV: [string | null, Item[]][] = [
  [null, [["/", "داشبورد", []], ["/guide", "راهنما و آموزش", []]]],
  ["صف‌ها", [
    ["/kyb", "احراز هویت سازمان‌ها", ["kyb.view"]],
    ["/bank", "حساب‌های بانکی", ["kyb.view"]],
    ["/withdrawals", "برداشت‌ها", ["money.view"]],
    ["/deposits", "واریزهای در انتظار", ["money.depositsView"]],
    ["/tickets", "تیکت‌ها", ["tickets.view"]],
  ]],
  ["اعتبارسنجی", [
    ["/cases", "پرونده‌های اعتباری", ["cases.view"]],
    ["/applications", "درخواست‌های تأمین مالی جمعی", ["apps.view"]],
  ]],
  ["خدمات", [
    ["/inquiries", "استعلام غزال", ["inq.view"]],
    ["/service-requests", "درخواست‌های خدمات", ["sr.view"]],
    ["/contracts", "قراردادها و دفاتر", ["contract.view"]],
    ["/vp-letters", "معرفی‌نامه‌های معاونت", ["vp.view"]],
    ["/consultations", "مشاوره و تقویم", ["consult.view", "param.calendar"]],
    ["/service-rules", "قواعد و نرخ خدمات", ["param.rules", "param.rates", "param.view"]],
  ]],
  ["تأمین مالی جمعی", [["/investments", "درخواست‌های سرمایه‌گذاری", ["inv.view"]], ["/series", "فرصت‌ها و پذیره‌نویسی", ["series.view"]]]],
  ["مالی", [["/fund-wallet", "کیف پول و حساب‌های صندوق", ["fund.view"]], ["/payouts", "پرداخت‌های پس از قرارداد", ["srpay.view"]], ["/repayments", "بازپرداخت تسهیلات", ["repay.view"]], ["/invoices", "صورتحساب‌ها", ["fees.view"]]]],
  ["تنظیمات", [["/config", "تعرفه و روش محاسبه", ["param.view"]], ["/contract-types", "انواع قرارداد", ["ctype.view"]], ["/contract-settings", "مشخصات صندوق در قراردادها", ["contract.settings", "contract.draft"]],
    ["/ops", "عملیات و ممیزی", ["chain.view", "ledger.view", "jobs.run"]],
    ["/access", "کاربران، نقش‌ها و زنجیره‌ها", ["admin.users"]]]],
];

/** Staff layout: sign-in gate, staff-only gate, role-filtered sidebar. */
export function Shell({ title, action, children }: { title?: ReactNode; action?: ReactNode; children: ReactNode }) {
  const api = useApi();
  const router = useRouter();
  const path = usePathname();
  const { me, access, loading, can } = useStaff();
  useEffect(() => { if (!api.signedIn) router.replace(`/login?next=${encodeURIComponent(path)}`); }, [api.signedIn, router, path]);
  if (!api.signedIn || loading || !me) return <div className="auth"><span style={{ color: "#fff" }}>در حال بارگذاری…</span></div>;
  if (!me.staff_roles.length) return (
    <div className="auth"><div className="card stack">
      <Banner tone="warning">این حساب نقش کارمند صندوق ندارد. اگر کارمند هستید از مدیر سامانه بخواهید نقش شما را ثبت کند.</Banner>
      <Button variant="outline" onClick={async () => { await api.logout(); router.replace("/login"); }}>خروج</Button>
    </div></div>
  );
  const active = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));
  return (
    <div className="layout">
      <aside className="side" aria-label="منوی پنل">
        <div className="brand">پنل صندوق پژوهش و فناوری</div>
        {NAV.map(([group, items]) => {
          const visible = items.filter(([, , caps]) => !caps.length || can(...caps));
          if (!visible.length) return null;
          return (
            <div key={group ?? "root"}>
              {group && <div className="group">{group}</div>}
              {visible.map(([href, label]) => <Link key={href} href={href} aria-current={active(href) ? "page" : undefined}>{label}</Link>)}
            </div>
          );
        })}
        <div className="who">
          <div style={{ color: "#fff" }}>{me.full_name ?? <span className="ltr">{me.mobile}</span>}</div>
          <div>{(access?.own_roles ?? me.staff_roles).map((r) => STAFF_ROLE_FA[r] ?? r).join("، ")}</div>
          {!!access?.acting_for.length && <div style={{ color: "#ffd88a" }}>جانشین: {access.acting_for.map((a) => a.roles.map((r) => STAFF_ROLE_FA[r] ?? r).join("، ")).join(" · ")}</div>}
          <button className="btn btn-ghost btn-sm" style={{ color: "#dbe5fb", paddingInline: 0 }} onClick={async () => { await api.logout(); router.replace("/login"); }}>خروج</button>
        </div>
      </aside>
      <main className="content">
        {(title || action) && <div className="head">{typeof title === "string" ? <h1 className="t-h1">{title}</h1> : title}{action}</div>}
        {children}
      </main>
    </div>
  );
}
