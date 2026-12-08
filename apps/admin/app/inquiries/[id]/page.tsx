"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useAction, useApi, useQuery, ErrorBanner } from "@tp/client/react";
import { Banner, Button, Card, Check, Chip, KV, Select, TextArea, TextInput, Toast, jdate, jdatetime, tomanShort } from "@tp/ui";
import { Shell } from "@/components/Shell";
import { useStaff } from "@/lib/me";
import { FACILITY_ROUTES, INQUIRY_FA, KB_FA, SERVICE_FA, bnToRials, rialsToBn, type FacilityRoute } from "@/lib/services";

type Opened = Partial<Record<FacilityRoute, { on: boolean; max_rials: string | null; note: string | null }>>;
interface Detail {
  id: string; kind: string; status: string; request_text: string; interests: FacilityRoute[]; change_note: string | null; created_at: string; decided_at: string | null; message: string | null;
  opened: Opened | null; ghazal: Record<string, string> | null; ghazal_at: string | null;
  org: { legal_name: string; national_id: string; province: string | null; kb_status: string | null; activity_field: string | null; sales_last_year: string | null };
  sales_band: 1 | 2 | 3 | null; guide: { service: FacilityRoute; not_eligible: string | null; cap: { free: string; max: string } | null }[]; previous_opened: Opened | null;
}
const KB_OPTS: [string, string][] = ["دانش‌بنیان نوع ۱ — نوپا", "دانش‌بنیان نوع ۲ — تولیدی", "دانش‌بنیان نوع ۳ — صنعتی", "نوآور", "دانش‌بنیان نیست"].map((x) => [x, x]);
const STAGE_OPTS: [string, string][] = ["ایده و نمونه‌ی آزمایشگاهی", "نمونه‌ی صنعتی", "تولید و فروش"].map((x) => [x, x]);
const DEFAULT_MSG = "اطلاعات شرکت در سامانه‌ی غزال بررسی شد. خدمات زیر برای شما باز است؛ برای هر خدمت، نامه‌ی درخواست را با مبلغ و وثایق قابل ارائه بفرستید.";

/** One inquiry: record what Ghazal shows (by hand, D1), then open routes with a ceiling each or decline (S2). */
export default function Inquiry() {
  const api = useApi();
  const { id } = useParams<{ id: string }>();
  const { has } = useStaff();
  const q = useQuery(`inquiry:${id}`, () => api.get<Detail>(`/admin/service-inquiries/${id}`));
  const d = q.data;
  const can = has("analyst", "credit_manager") && d?.status === "submitted";
  const [g, setG] = useState({ kb: KB_OPTS[1][0], kb_valid_to: "", products: "", stage: STAGE_OPTS[2][0], sales: "", remarks: "" });
  const [op, setOp] = useState<Record<string, { on: boolean; bn: string; note: string }>>({});
  const [msg, setMsg] = useState(DEFAULT_MSG);
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => {
    if (!d) return;
    if (d.ghazal) setG((x) => ({ ...x, ...d.ghazal }));
    setOp(Object.fromEntries(d.guide.map((r) => [r.service, {
      on: !r.not_eligible && d.interests.includes(r.service), bn: rialsToBn(r.cap?.max ?? null),
      note: r.not_eligible ? "طبق دستورالعمل، با فروش سالانه‌ی شرکت ارائه نمی‌شود." : "",
    }])));
  }, [d?.id, d?.ghazal]); // eslint-disable-line react-hooks/exhaustive-deps
  const ghazal = useAction(async (idem) => {
    const body = Object.fromEntries(Object.entries(g).filter(([, v]) => v.trim()).map(([k, v]) => [k, v.trim()]));
    await api.post(`/admin/service-inquiries/${id}/ghazal`, body, { idem }); q.reload(); setToast("نتیجه‌ی غزال ثبت شد");
  });
  const decide = useAction(async (idem, decision: "open" | "decline") => {
    const opened = Object.fromEntries(Object.entries(op).map(([k, o]) => [k, { on: o.on, max_rials: o.on ? bnToRials(o.bn) || null : null, note: o.note.trim() || null }]));
    await api.post(`/admin/service-inquiries/${id}/decision`, { decision, ...(decision === "open" ? { opened } : {}), message: msg.trim() }, { idem });
    q.reload(); setToast("نتیجه به شرکت اعلام شد");
  });
  if (!d) return <Shell title="استعلام"><ErrorBanner error={q.error} /></Shell>;
  const anyOn = Object.values(op).some((o) => o.on);
  const noCeiling = Object.values(op).some((o) => o.on && !bnToRials(o.bn));
  const band = d.sales_band === 1 ? "همه‌ی خدمات مجاز" : d.sales_band === 2 ? "همه به‌جز موارد علامت‌خورده" : d.sales_band === 3 ? "هیچ خدمتی مجاز نیست" : "فروش ثبت نشده — تصمیم با کارشناس";
  return (
    <Shell title={<div><Link href="/inquiries" className="t-small">استعلام‌ها</Link><h1 className="t-h1">بررسی استعلام — {d.org.legal_name}</h1></div>} action={<Chip tone={INQUIRY_FA[d.status]?.[1]}>{INQUIRY_FA[d.status]?.[0]}</Chip>}>
      <div className="stack">
        <div className="grid-2" style={{ alignItems: "start" }}>
          <Card title="درخواست شرکت">
            <KV rows={[["شناسه‌ی ملی", <span className="ltr" key="n">{d.org.national_id}</span>], ["فروش اعلامی", d.org.sales_last_year ? tomanShort(d.org.sales_last_year) : "—"],
              ["استان", d.org.province ?? "—"], ["حوزه", d.org.activity_field ?? "—"], ["دانش‌بنیانی (اظهار شرکت)", KB_FA[d.org.kb_status ?? ""] ?? "—"],
              ["نوع", d.kind === "again" ? "بررسی دوباره" : "نخستین"], ["تاریخ", jdate(d.created_at)], ["علاقه‌مند به", d.interests.map((s) => SERVICE_FA[s]).join("، ") || "—"]]} />
            <p style={{ whiteSpace: "pre-line", marginTop: 8 }}>{d.request_text}</p>
            {d.change_note && <Banner tone="info">آنچه در غزال تغییر کرده: {d.change_note}</Banner>}
            {d.previous_opened && <p className="t-small t-muted">نتیجه‌ی پیشین: {Object.entries(d.previous_opened).filter(([, o]) => o?.on).map(([k, o]) => `${SERVICE_FA[k as FacilityRoute]} (${tomanShort(o!.max_rials)})`).join("، ") || "هیچ"}</p>}
          </Card>
          <Card title="بررسی سامانه‌ی غزال (دستی)" action={d.ghazal_at ? <Chip>{jdatetime(d.ghazal_at)}</Chip> : undefined}>
            {d.ghazal && !can ? (
              <KV rows={[["وضعیت دانش‌بنیانی", d.ghazal.kb], ["اعتبار گواهی تا", d.ghazal.kb_valid_to ?? "—"], ["محصولات", d.ghazal.products], ["مرحله", d.ghazal.stage], ["فروش در غزال", d.ghazal.sales ?? "—"], ["ملاحظات", d.ghazal.remarks ?? "—"]]} />
            ) : (
              <div className="stack">
                <p className="t-small t-muted">غزال به سامانه وصل نیست: اطلاعات شرکت را در سامانه‌ی غزال ببینید و نتیجه را اینجا ثبت کنید.</p>
                <div className="fieldset-grid">
                  <Select label="وضعیت دانش‌بنیانی" value={g.kb} onValue={(v) => setG({ ...g, kb: v })} options={KB_OPTS} disabled={!can} />
                  <TextInput label="اعتبار گواهی تا" value={g.kb_valid_to} onValue={(v) => setG({ ...g, kb_valid_to: v })} placeholder="۱۴۰۶/۰۵/۱۸" disabled={!can} />
                  <TextInput label="محصولات ثبت‌شده" value={g.products} onValue={(v) => setG({ ...g, products: v })} disabled={!can} />
                  <Select label="مرحله‌ی محصول" value={g.stage} onValue={(v) => setG({ ...g, stage: v })} options={STAGE_OPTS} disabled={!can} />
                  <TextInput label="فروش ثبت‌شده در غزال" value={g.sales} onValue={(v) => setG({ ...g, sales: v })} disabled={!can} />
                  <TextInput label="سابقه‌ی تسهیلات و ملاحظات" value={g.remarks} onValue={(v) => setG({ ...g, remarks: v })} disabled={!can} />
                </div>
                <ErrorBanner error={ghazal.error} />
                {can && <Button variant={d.ghazal ? "outline" : "primary"} busy={ghazal.busy} disabled={g.products.trim().length < 2} onClick={() => ghazal.run()}>{d.ghazal ? "اصلاح نتیجه‌ی غزال" : "ثبت نتیجه‌ی بررسی غزال"}</Button>}
              </div>
            )}
          </Card>
        </div>
        {can && d.ghazal && (
          <Card title="تعیین خدمات قابل دریافت" highlight>
            <Banner tone={d.sales_band === 3 ? "warning" : "info"}>راهنمای دستورالعمل: فروش اعلامی {d.org.sales_last_year ? tomanShort(d.org.sales_last_year) : "—"} — {band}. سقف هر خدمت از «قواعد خدمات» پیش‌پر شده است (میلیارد تومان).</Banner>
            <table className="table rules-table">
              <thead><tr><th>خدمت</th><th>باز شود</th><th>سقف (میلیارد تومان)</th><th>توضیح برای شرکت</th></tr></thead>
              <tbody>{FACILITY_ROUTES.map((k) => {
                const o = op[k] ?? { on: false, bn: "", note: "" }, no = d.guide.find((x) => x.service === k)?.not_eligible;
                const cap = d.guide.find((x) => x.service === k)?.cap;
                return (
                  <tr key={k}>
                    <td>{SERVICE_FA[k]}{no && <div className="t-small field-error">طبق دستورالعمل مجاز نیست</div>}{cap && <div className="t-small t-muted">آزاد {tomanShort(cap.free)}، حداکثر {tomanShort(cap.max)}</div>}</td>
                    <td><Check checked={o.on} disabled={!!no} onValue={(v) => setOp({ ...op, [k]: { ...o, on: v } })}><span className="sr-only">باز شود — {SERVICE_FA[k]}</span></Check></td>
                    <td><input className="input input-ltr" aria-label={`سقف ${SERVICE_FA[k]}`} value={o.bn} disabled={!o.on} onChange={(e) => setOp({ ...op, [k]: { ...o, bn: e.target.value } })} /></td>
                    <td><input className="input" aria-label={`توضیح ${SERVICE_FA[k]}`} value={o.note} placeholder={o.on ? "اختیاری" : "دلیل باز نشدن"} onChange={(e) => setOp({ ...op, [k]: { ...o, note: e.target.value } })} /></td>
                  </tr>
                );
              })}</tbody>
            </table>
            {noCeiling && <Banner tone="warning">برای هر خدمتی که باز می‌کنید سقف را بنویسید.</Banner>}
            <TextArea label="پیام به شرکت" rows={3} value={msg} onValue={setMsg} />
            <ErrorBanner error={decide.error} />
            <div className="row">
              <Button busy={decide.busy} disabled={!anyOn || noCeiling || msg.trim().length < 5} onClick={() => decide.run("open")}>ثبت و اطلاع به شرکت</Button>
              <Button variant="danger" busy={decide.busy} disabled={msg.trim().length < 5} onClick={() => decide.run("decline")}>هیچ خدمتی قابل ارائه نیست</Button>
            </div>
          </Card>
        )}
        {d.status !== "submitted" && (
          <Card title="نتیجه‌ی اعلام‌شده">
            <KV rows={[["تاریخ", jdatetime(d.decided_at)], ["خدمات", d.status === "declined" ? "هیچ خدمتی باز نشد" : Object.entries(d.opened ?? {}).filter(([, o]) => o?.on).map(([k, o]) => `${SERVICE_FA[k as FacilityRoute]} (${tomanShort(o!.max_rials)})`).join("، ")], ["پیام", d.message ?? "—"]]} />
          </Card>
        )}
      </div>
      <Toast message={toast} onDone={() => setToast(null)} />
    </Shell>
  );
}
