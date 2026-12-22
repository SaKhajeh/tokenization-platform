"use client";
import type { ReactNode } from "react";
import { useAction, useApi, ErrorBanner } from "@tp/client/react";
import { Button, KV, fa, toman } from "@tp/ui";
import {
  COST_FA, DOC_FA, EMPLOYER_KIND, FEE_MODE, FIELD_FA, GUARANTEE_TYPES, MONEY_FIELDS, ROUTE_COSTS, type CostCode, type Worksheet,
} from "@tp/domain/worksheets";
import type { FacilityRoute, ServiceKind } from "@/lib/services";

const CHOICE: Record<string, [string, string][]> = { gType: GUARANTEE_TYPES, benKind: EMPLOYER_KIND, feeMode: FEE_MODE };
/** Identifiers and phone numbers stay as typed (left to right); other numbers in Persian digits. */
const RAW = /Mobile|Phone|Nid|Nc$|Id$|No$|serial/;
const show = (k: string, v: string): ReactNode => MONEY_FIELDS.includes(k as keyof Worksheet) ? toman(v) : CHOICE[k] ? CHOICE[k].find(([x]) => x === v)?.[1] ?? v : RAW.test(k) ? <span className="ltr">{v}</span> : fa(v);
const money = (v?: string) => (v ? toman(v) : "—");

function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  if (!rows.length) return null;
  return <div className="table-wrap"><table className="table"><thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody></table></div>;
}

/** The company's worksheet, read-only, for the reviewer (doc 09 S21); documents open in a new tab and every open is logged. */
export function WorksheetView({ id, service, w, files }: { id: string; service: ServiceKind; w: Worksheet; files: Record<string, { filename: string; mime: string }> }) {
  const api = useApi();
  const open = useAction(async (_k, docId: string, action: "view" | "download") => {
    const r = await api.get<{ url: string }>(`/admin/service-requests/${id}/files/${docId}/${action}`);
    window.open(r.url, "_blank", "noopener");
  });
  const fields = (Object.keys(FIELD_FA) as (keyof Worksheet)[]).filter((k) => typeof w[k] === "string" && (w[k] as string).trim());
  const costs = service === "guarantee" || service === "debt" ? [] : ROUTE_COSTS[service as FacilityRoute | "internal"].filter((c) => w.costs?.[c]);
  const t = w.targets ?? {};
  const docs = Object.entries(w.docs ?? {}).filter(([, v]) => v);
  return (
    <div>
      <section className="ws-section"><h3>مشخصات</h3><KV rows={fields.map((k) => [FIELD_FA[k]!, show(k, w[k] as string)])} /></section>
      {!!w.spec?.length && <section className="ws-section"><h3>جدول ارتقا</h3><Table head={["مشخصه", "فعلی", "هدف"]} rows={w.spec.map((x) => [x.param ?? "", x.current ?? "", x.target ?? ""])} /></section>}
      {!!w.equipment?.length && <section className="ws-section"><h3>تجهیزات</h3><Table head={["نام", "تعداد", "ساخت"]} rows={w.equipment.map((x) => [x.name ?? "", fa(x.qty ?? ""), x.origin ?? ""])} /></section>}
      {!!w.tests?.length && <section className="ws-section"><h3>آزمون‌ها</h3><Table head={["آزمون", "آزمایشگاه"]} rows={w.tests.map((x) => [x.name ?? "", x.lab ?? ""])} /></section>}
      {!!w.contracts?.length && <section className="ws-section"><h3>قراردادها</h3><Table head={["کارفرما", "موضوع", "مبلغ", "پیش‌پرداخت", "مدت (ماه)", "باقی‌مانده"]} rows={w.contracts.map((c) => [c.employer ?? "", c.subject ?? "", money(c.amount), money(c.prepay), fa(c.months ?? ""), money(c.remaining)])} /></section>}
      {!!w.stages?.length && <section className="ws-section"><h3>مراحل ساخت</h3><Table head={["مرحله", "از", "تا", "هزینه"]} rows={w.stages.map((x) => [x.name ?? "", x.from ?? "", x.to ?? "", money(x.cost)])} /></section>}
      {!!costs.length && (
        <section className="ws-section"><h3>جدول هزینه‌ها</h3>
          <Table head={["ردیف", "کل", "سهم شرکت", "از صندوق"]} rows={costs.map((c: CostCode) => {
            const l = w.costs![c]!, tot = BigInt(l.total || "0"), own = BigInt(l.own || "0");
            return [`${c} — ${COST_FA[c]}`, money(l.total), money(l.own), toman((tot > own ? tot - own : 0n).toString())];
          })} />
        </section>
      )}
      {Object.values(t).some(Boolean) && (
        <section className="ws-section"><h3>شاخص‌های هدف</h3>
          <Table head={["شاخص", "فعلی", "پس از طرح"]} rows={[["مقدار تولید", fa(t.qtyFrom ?? "—"), fa(t.qtyTo ?? "—")], ["فروش", money(t.salesFrom), money(t.salesTo)], ["اشتغال", fa(t.jobsFrom ?? "—"), fa(t.jobsTo ?? "—")], ["سرمایه", money(t.capitalFrom), money(t.capitalTo)]].map((r) => r.map((x) => x ?? "—"))} />
        </section>
      )}
      {w.pre && <section className="ws-section"><h3>خلاصه‌ی پیش‌دفاع</h3><KV rows={[["هدف", w.pre.goal ?? "—"], ["نیاز", w.pre.need ?? "—"], ["خروجی", w.pre.out ?? "—"], ["کارشناس فنی", w.pre.expert ?? "—"]]} /></section>}
      <section className="ws-section"><h3>مدارک</h3>
        {docs.length ? <ul className="list">{docs.map(([k, docId]) => (
          <li key={k}>
            <span className="grow">{DOC_FA[k as keyof typeof DOC_FA]?.[0] ?? k}<div className="t-small t-muted">{files[docId!]?.filename ?? ""}</div></span>
            <Button size="sm" variant="ghost" onClick={() => open.run(docId!, "view")}>نمایش</Button>
            <Button size="sm" variant="ghost" onClick={() => open.run(docId!, "download")}>دریافت</Button>
          </li>
        ))}</ul> : <p className="t-muted">مدرکی ثبت نشده است.</p>}
        <ErrorBanner error={open.error} />
      </section>
    </div>
  );
}
