"use client";
import { useState } from "react";
import { FUND_SERVICES, fundIncome, type FundService, type OfferingTerms } from "@tp/domain/offerings";
import { Banner, Button, Check, JalaliDateInput, Select, TextArea, TextInput, latin, toman, fa } from "@tp/ui";

/** Offering terms as the API takes them (doc 09 S15); amounts in rials, rates as decimals. */
export interface Terms {
  face_value_per_unit: string; target_amount: string; min_amount: string | null; under_subscription_rule: "all_or_nothing" | "keep_raised";
  investor_rate: string; applicant_rate: string; duration_days: number; subscription_open_on: string; subscription_close_on: string;
  close_on_target: boolean; min_units_per_org: number; max_units_per_org: number | null; fund_services?: FundService[];
}
export interface SeriesBody { title: string; summary: string; terms: Terms }

const toT = (r: string | null | undefined) => (r ? (BigInt(r) / 10n).toString() : "");
const toR = (t: string) => { const d = latin(t).replace(/[^\d]/g, ""); return d && d !== "0" ? (BigInt(d) * 10n).toString() : ""; };
const pctToDec = (p: string) => { const n = Number(latin(p).replace("٫", ".")); return Number.isFinite(n) && n > 0 && n < 100 ? (n / 100).toFixed(6).replace(/0+$/, "").replace(/\.$/, "") : ""; };
const decToPct = (d: string | undefined) => (d ? String(Math.round(Number(d) * 1e6) / 1e4) : "");
const today = () => new Date(Date.now() + 3.5 * 3600_000).toISOString().slice(0, 10);
const plus = (d: string, n: number) => new Date(Date.parse(d) + n * 86400_000).toISOString().slice(0, 10);

/** The officer's form. Problems the server reports (all at once) come back through `error`. */
export function SeriesTermsForm({ initial, requested, busy, submitLabel, onSubmit }: { initial?: SeriesBody; requested: string; busy?: boolean; submitLabel: string; onSubmit: (b: SeriesBody) => void }) {
  const t0 = initial?.terms;
  const [f, setF] = useState({
    title: initial?.title ?? "", summary: initial?.summary ?? "",
    face: toT(t0?.face_value_per_unit ?? "10000000"), target: toT(t0?.target_amount ?? requested), min: toT(t0?.min_amount ?? null),
    rule: t0?.under_subscription_rule ?? "all_or_nothing", inv: decToPct(t0?.investor_rate), app: decToPct(t0?.applicant_rate),
    days: String(t0?.duration_days ?? 365), open: t0?.subscription_open_on ?? today(), close: t0?.subscription_close_on ?? plus(today(), 30),
    cot: t0?.close_on_target ?? true, minU: String(t0?.min_units_per_org ?? 1), maxU: t0?.max_units_per_org === null || t0?.max_units_per_org === undefined ? "" : String(t0.max_units_per_org),
    services: (t0?.fund_services ?? []) as FundService[],
  });
  const set = (k: keyof typeof f) => (v: any) => setF({ ...f, [k]: v });
  const body = (): SeriesBody => ({
    title: f.title.trim(), summary: f.summary.trim(),
    terms: {
      face_value_per_unit: toR(f.face), target_amount: toR(f.target), min_amount: f.rule === "keep_raised" && toR(f.min) ? toR(f.min) : null, under_subscription_rule: f.rule as Terms["under_subscription_rule"],
      investor_rate: pctToDec(f.inv), applicant_rate: pctToDec(f.app), duration_days: Number(latin(f.days)), subscription_open_on: f.open, subscription_close_on: f.close,
      close_on_target: f.cot, min_units_per_org: Number(latin(f.minU)), max_units_per_org: latin(f.maxU).trim() ? Number(latin(f.maxU)) : null, fund_services: f.services,
    },
  });
  const units = toR(f.face) && toR(f.target) ? BigInt(toR(f.target)) / BigInt(toR(f.face)) : null;
  const income = (() => { try { const i = fundIncome(body().terms as OfferingTerms); return i.per_unit > 0n ? i : null; } catch { return null; } })();
  return (
    <div className="stack">
      <TextInput label="عنوان فرصت" value={f.title} onValue={set("title")} />
      <TextArea label="شرح برای سرمایه‌گذاران" hint="دست‌کم ۳۰ نویسه؛ طرح، محل مصرف و منبع بازپرداخت." value={f.summary} onValue={set("summary")} rows={4} />
      <div className="fieldset-grid">
        <TextInput label="مبلغ هدف (تومان)" digits value={f.target} onValue={set("target")} hint={`مصوب: ${toman(requested)}`} />
        <TextInput label="قیمت هر واحد (تومان)" digits value={f.face} onValue={set("face")} hint={units !== null ? `${units.toLocaleString("fa-IR")} واحد` : undefined} />
        <TextInput label="سود سالانه‌ی سرمایه‌گذار (٪)" ltr value={f.inv} onValue={set("inv")} />
        <TextInput label="نرخ سالانه‌ی شرکت (٪)" ltr value={f.app} onValue={set("app")} hint="تفاوت دو نرخ، درآمد صندوق بابت خدمات زیر است." />
        <TextInput label="مدت (روز)" digits value={f.days} onValue={set("days")} />
        <Select label="اگر هدف کامل نشود" value={f.rule} onValue={set("rule")} options={[["all_or_nothing", "همه یا هیچ (لغو و برگشت مبلغ)"], ["keep_raised", "انتشار با مبلغ جمع‌شده"]]} />
        {f.rule === "keep_raised" && <TextInput label="حداقل مبلغ انتشار (تومان، اختیاری)" digits value={f.min} onValue={set("min")} />}
        <JalaliDateInput label="آغاز پذیره‌نویسی" value={f.open} onValue={set("open")} />
        <JalaliDateInput label="پایان پذیره‌نویسی" value={f.close} onValue={set("close")} hint="حداکثر ۹۰ روز" />
        <TextInput label="حداقل خرید هر شرکت (واحد)" digits value={f.minU} onValue={set("minU")} />
        <TextInput label="حداکثر خرید هر شرکت (واحد، اختیاری)" digits value={f.maxU} onValue={set("maxU")} />
      </div>
      <fieldset className="card stack-sm"><legend className="t-h3">خدمات صندوق به شرکت</legend>
        <p className="t-small t-muted">این خدمات و مبلغ درآمد صندوق به سرمایه‌گذاران نشان داده می‌شود. فقط خدماتی را بزنید که واقعاً انجام می‌شود و هزینه‌اش جداگانه از شرکت گرفته نشده است.</p>
        {(Object.keys(FUND_SERVICES) as FundService[]).map((k) => <Check key={k} checked={f.services.includes(k)} onValue={(v) => set("services")(v ? [...f.services, k] : f.services.filter((x) => x !== k))}>{FUND_SERVICES[k]}</Check>)}
        {income && <Banner tone="info">درآمد صندوق با جمع‌شدن کل هدف: {toman(income.total.toString())}، برابر {fa(income.percent).replace(".", "٫")}٪ مبلغ. آن را با سقف کارمزد مجوز تأمین مالی جمعی بسنجید.</Banner>}
      </fieldset>
      <Check checked={f.cot} onValue={set("cot")}>با رسیدن به مبلغ هدف، پذیره‌نویسی بسته شود.</Check>
      <div><Button busy={busy} onClick={() => onSubmit(body())} disabled={f.title.trim().length < 3 || f.summary.trim().length < 30}>{submitLabel}</Button></div>
    </div>
  );
}
