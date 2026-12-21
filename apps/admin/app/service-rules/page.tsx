"use client";
import { useEffect, useState } from "react";
import { useAction, useApi, useQuery, useStepUp, ErrorBanner } from "@tp/client/react";
import { Banner, Button, Card, Check, Tabs, TextArea, Toast, fa, jdatetime, tomanShort } from "@tp/ui";
import { Shell } from "@/components/Shell";
import { useStaff } from "@/lib/me";
import { FACILITY_ROUTES, RATE_KIND, SERVICES, SERVICE_FA, bnToRials, rialsToBn, type FacilityRoute, type ServiceKind } from "@/lib/services";

interface Rules { version: number; band1: string; band2: string; midExcluded: FacilityRoute[]; caps: Partial<Record<FacilityRoute, { free: string; max: string }>>; visitReuseMonths?: number }
interface RatesH { current: { version: number; bps: Record<ServiceKind, number> }; history: { version: number; bps: Record<ServiceKind, number>; note: string | null; created_at: string; by: string | null }[] }
interface Change { id: string; kind: "service_rules" | "service_rates"; payload: any; note: string | null; status: string; proposed_by: string; proposed_by_name: string | null; proposed_at: string }
interface RulesH { current: Rules; history: { version: number; rules: Rules; note: string | null; created_at: string; by: string | null }[] }
const KIND_FA = { fee: "کارمزد", profit: "نرخ سود", annual_fee: "کارمزد سالانه", monthly: "نرخ ماهانه‌ی تنزیل" } as const;
const pctOf = (bps: number) => String(bps / 100);
const bpsOf = (s: string) => Math.round(Number(s.replace("٫", ".").replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))) * 100);

/**
 * Service rules (S4: sales bands and caps per route; credit manager or analyst) and service rates (S25: fee or profit
 * rate per service; fund manager, with OTP). Both versioned; the company sees them on each service page.
 */
export default function ServiceRules() {
  const [tab, setTab] = useState<"rules" | "rates">("rules");
  return (
    <Shell title="قواعد و نرخ خدمات">
      <div className="stack">
        <Tabs tabs={[["rules", "قواعد خدمات"], ["rates", "نرخ‌ها و کارمزدها"]]} value={tab} onChange={setTab} />
        {tab === "rules" ? <RulesTab /> : <RatesTab />}
      </div>
    </Shell>
  );
}

function RulesTab() {
  const api = useApi();
  const { can: cap } = useStaff();
  const can = cap("param.rules");
  const q = useQuery("service-rules-h", () => api.get<RulesH>("/admin/service-rules/history"));
  const pend = useQuery("param-changes", () => api.get<Change[]>("/admin/param-changes"));
  const [f, setF] = useState<{ b1: string; b2: string; mid: FacilityRoute[]; caps: Record<string, { free: string; max: string }>; months: string; note: string } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => {
    const r = q.data?.current;
    if (r) setF({ b1: rialsToBn(r.band1), b2: rialsToBn(r.band2), mid: r.midExcluded, months: String(r.visitReuseMonths ?? 6), note: "",
      caps: Object.fromEntries(Object.entries(r.caps).map(([k, c]) => [k, { free: rialsToBn(c!.free), max: rialsToBn(c!.max) }])) });
  }, [q.data]);
  const save = useAction(async () => {
    const r = await api.put<{ pending?: boolean }>("/admin/service-rules", {
      band1: bnToRials(f!.b1), band2: bnToRials(f!.b2), midExcluded: f!.mid, visitReuseMonths: Number(f!.months) || 0, note: f!.note.trim() || null,
      caps: Object.fromEntries(Object.entries(f!.caps).filter(([, c]) => c.free && c.max).map(([k, c]) => [k, { free: bnToRials(c.free), max: bnToRials(c.max) }])),
    });
    q.reload(); setToast(r.pending ? "پیشنهاد ثبت شد؛ همکار دیگری باید آن را تأیید کند" : "قواعد تازه ثبت شد"); pend.reload();
  });
  if (!f) return <ErrorBanner error={q.error} />;
  const inp = (label: string, v: string, on: (v: string) => void) => <input className="input input-ltr" aria-label={label} value={v} disabled={!can} inputMode="decimal" onChange={(e) => on(e.target.value)} />;
  return (
    <div className="stack">
      <Pending kind="service_rules" list={pend.data} reload={() => { pend.reload(); q.reload(); }} describe={(p: any) => `مرزها ${tomanShort(p.band1)} و ${tomanShort(p.band2)}؛ بدون ${(p.midExcluded ?? []).map((k: FacilityRoute) => SERVICE_FA[k]).join("، ") || "—"} میان دو مرز`} />
      <p className="t-small t-muted">طبق دستورالعمل صندوق نوآوری و شکوفایی. ارقام به میلیارد تومان است. هر تغییر نسخه‌ی تازه‌ای می‌سازد و فوراً در صفحه‌های شرکت و کنترل درخواست‌ها اعمال می‌شود.{can ? "" : " ویرایش با کارشناس ارزیابی یا مدیر اعتبارات است."}</p>
      <Card title={`بر اساس فروش سالانه — نسخه‌ی ${fa(q.data!.current.version)}`}>
        <div className="fieldset-grid">
          <div className="field"><label>مرز اول فروش (همه‌ی خدمات تا این رقم)</label>{inp("مرز اول فروش", f.b1, (v) => setF({ ...f, b1: v }))}</div>
          <div className="field"><label>مرز دوم فروش (بیش از آن هیچ خدمتی)</label>{inp("مرز دوم فروش", f.b2, (v) => setF({ ...f, b2: v }))}</div>
        </div>
        <span className="field-label">خدماتی که میان دو مرز ارائه نمی‌شود</span>
        <div className="pills">{FACILITY_ROUTES.map((k) => <Check key={k} disabled={!can} checked={f.mid.includes(k)} onValue={(v) => setF({ ...f, mid: v ? [...f.mid, k] : f.mid.filter((x) => x !== k) })}>{SERVICE_FA[k]}</Check>)}</div>
      </Card>
      <Card title="سقف مبلغ هر خدمت">
        <table className="table rules-table">
          <thead><tr><th>خدمت</th><th>آزاد تا</th><th>با تأییدیه‌ی صندوق نوآوری تا</th></tr></thead>
          <tbody>{FACILITY_ROUTES.map((k) => {
            const c = f.caps[k] ?? { free: "", max: "" };
            return <tr key={k}><td>{SERVICE_FA[k]}</td><td>{inp(`آزاد — ${SERVICE_FA[k]}`, c.free, (v) => setF({ ...f, caps: { ...f.caps, [k]: { ...c, free: v } } }))}</td><td>{inp(`حداکثر — ${SERVICE_FA[k]}`, c.max, (v) => setF({ ...f, caps: { ...f.caps, [k]: { ...c, max: v } } }))}</td></tr>;
          })}</tbody>
        </table>
        <p className="t-small t-muted">خدمتی که سقف ندارد (لیزینگ، استصناع، ضمانت‌نامه) فقط با حد اعتباری شرکت محدود می‌شود.</p>
      </Card>
      <Card title="بازدید طرح">
        <div className="field" style={{ maxWidth: 320 }}><label>استفاده از بازدید پرونده‌ی اعتباری تا (ماه)</label>{inp("ماه‌های استفاده از بازدید", f.months, (v) => setF({ ...f, months: v }))}</div>
      </Card>
      {can && (
        <Card>
          <TextArea label="یادداشت تغییر" rows={2} value={f.note} onValue={(v) => setF({ ...f, note: v })} />
          <ErrorBanner error={save.error} />
          <Button busy={save.busy} onClick={() => save.run()}>ثبت نسخه‌ی تازه</Button>
        </Card>
      )}
      <History rows={q.data!.history.map((h) => ({ ...h, text: `مرزها ${tomanShort(h.rules.band1)} و ${tomanShort(h.rules.band2)}؛ بدون ${h.rules.midExcluded.map((k) => SERVICE_FA[k]).join("، ") || "—"} میان دو مرز` }))} />
      <Toast message={toast} onDone={() => setToast(null)} />
    </div>
  );
}

function RatesTab() {
  const api = useApi();
  const stepUp = useStepUp();
  const { can: cap } = useStaff();
  const can = cap("param.rates");
  const q = useQuery("service-rates", () => api.get<RatesH>("/admin/service-rates"));
  const pend = useQuery("param-changes", () => api.get<Change[]>("/admin/param-changes"));
  const [f, setF] = useState<Record<string, string> | null>(null);
  const [note, setNote] = useState("");
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => { if (q.data) setF(Object.fromEntries(SERVICES.map((s) => [s, pctOf(q.data!.current.bps[s] ?? 0)]))); }, [q.data]);
  const save = useAction(async () => {
    const body = { bps: Object.fromEntries(SERVICES.map((s) => [s, bpsOf(f![s])])), note: note.trim() || null };
    const r = await stepUp<{ pending?: boolean }>("PUT", "/admin/service-rates", body, { title: "ثبت نرخ‌های تازه" });
    setNote(""); q.reload(); pend.reload(); setToast(r?.pending ? "پیشنهاد ثبت شد؛ همکار دیگری باید آن را تأیید کند" : "نرخ‌های تازه ثبت شد");
  });
  if (!f) return <ErrorBanner error={q.error} />;
  const bad = SERVICES.some((s) => !(bpsOf(f[s]) >= 0 && bpsOf(f[s]) <= 10000));
  return (
    <div className="stack">
      <Pending kind="service_rates" list={pend.data} reload={() => { pend.reload(); q.reload(); }} describe={(p: any) => SERVICES.map((x) => `${SERVICE_FA[x]} ${fa(p.bps[x] / 100)}٪`).join("، ")} />
      <p className="t-small t-muted">فقط مدیرعامل صندوق تعیین می‌کند (با رمز یکبارمصرف). نرخ هر خدمت در صفحه‌ی همان خدمت به شرکت نمایش داده می‌شود. کارمزد ارزیابی پرونده در «تعرفه و روش محاسبه» است.</p>
      <Card title={`نرخ‌ها — نسخه‌ی ${fa(q.data!.current.version)}`}>
        <table className="table rules-table">
          <thead><tr><th>خدمت</th><th>نوع</th><th>درصد</th></tr></thead>
          <tbody>{SERVICES.map((s) => (
            <tr key={s}><td>{SERVICE_FA[s]}</td><td>{KIND_FA[RATE_KIND[s]]}</td>
              <td><input className="input input-ltr" aria-label={`${KIND_FA[RATE_KIND[s]]} — ${SERVICE_FA[s]}`} value={f[s]} disabled={!can} inputMode="decimal" onChange={(e) => setF({ ...f, [s]: e.target.value })} /></td></tr>
          ))}</tbody>
        </table>
        {can && <>
          <TextArea label="یادداشت (مثلاً شماره‌ی مصوبه)" rows={2} value={note} onValue={setNote} />
          {bad && <Banner tone="warning">هر نرخ باید عددی میان ۰ و ۱۰۰ باشد.</Banner>}
          <ErrorBanner error={save.error} />
          <Button busy={save.busy} disabled={bad} onClick={() => save.run()}>ثبت با رمز یکبارمصرف</Button>
        </>}
      </Card>
      <History rows={q.data!.history.map((h) => ({ ...h, text: SERVICES.map((s) => `${SERVICE_FA[s]} ${fa(h.bps[s] / 100)}٪`).join("، ") }))} />
      <Toast message={toast} onDone={() => setToast(null)} />
    </div>
  );
}

function History({ rows }: { rows: { version: number; note: string | null; created_at: string; by: string | null; text: string }[] }) {
  if (!rows.length) return null;
  return (
    <Card title="سابقه‌ی تغییرات">
      <ul className="list">{rows.map((h) => (
        <li key={h.version}><span>نسخه‌ی {fa(h.version)}</span><span className="grow t-small">{h.text}{h.note ? ` — ${h.note}` : ""}</span><span className="t-small t-muted">{h.by ?? ""} {jdatetime(h.created_at)}</span></li>
      ))}</ul>
    </Card>
  );
}

/** A proposed change waiting for a second approver (doc 09 S29, "param2"): another owner approves or rejects it with OTP. */
function Pending({ kind, list, reload, describe }: { kind: Change["kind"]; list: Change[] | undefined; reload: () => void; describe: (p: any) => string }) {
  const stepUp = useStepUp();
  const { me } = useStaff();
  const c = list?.find((x) => x.kind === kind && x.status === "pending");
  const decide = useAction(async (idem, approve: boolean) => { await stepUp("POST", `/admin/param-changes/${c!.id}/decision`, { approve }, { idem, title: approve ? "تأیید تغییر" : "رد تغییر" }); reload(); });
  if (!c) return null;
  const mine = c.proposed_by === me?.id;
  return (
    <Card title="تغییر در انتظار تأیید کارمند دوم" highlight>
      <p>{describe(c.payload)}{c.note ? ` — ${c.note}` : ""}</p>
      <p className="t-small t-muted">پیشنهاد {c.proposed_by_name ?? ""} در {jdatetime(c.proposed_at)}</p>
      <ErrorBanner error={decide.error} />
      {mine ? <p className="t-small t-muted">پیشنهاد شماست؛ همکار دیگری که مالک این پارامتر است باید آن را تأیید کند.</p> : (
        <div className="row"><Button busy={decide.busy} onClick={() => decide.run(true)}>تأیید و اعمال</Button><Button variant="outline" busy={decide.busy} onClick={() => decide.run(false)}>رد</Button></div>
      )}
    </Card>
  );
}
