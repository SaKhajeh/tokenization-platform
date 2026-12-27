"use client";
import { useEffect, useState } from "react";
import { useApi, useQuery, ErrorBanner } from "@tp/client/react";
import { Banner, Check, JalaliDateInput, Select, TextInput, fa, jdate, latin, toman } from "@tp/ui";
import { COLLATERAL_KINDS, COLLATERAL_KIND_FA, isMoneyField, type CollateralItem, type CollateralKind } from "@tp/domain/contracts";
import { LOAN_FEE, contractDebt } from "@tp/domain/repayments";
import { PlanEditor, type PlanValue } from "@/components/PlanEditor";
import type { ServiceKind } from "@/lib/services";

interface Tpl { id: string; title: string; status: "active" | "draft"; fields: string[]; own_plan?: boolean; regular?: boolean; printed?: string[] }
const FROM_PLAN = ["تعداد", "تعداد اقساط", "فاصله اقساط (ماه)", "دوره تنفس (ماه)"];
interface Options { default_template: string; templates: Tpl[]; frameworks: { services: Tpl; guarantee: Tpl }; defaults: Record<string, string>; active_services: { id: string; left: string; ceiling: string; valid_to: string } | null; limit: { limit: string; available: string } | null }
export interface CommitteeContractValue { contract?: object; framework?: object; use_framework?: boolean; collateral: string[]; error: string | null }

const digits = (s: string) => latin(s).replace(/\D/g, "");
export const R = (t: string) => (digits(t) && digits(t) !== "0" ? (BigInt(digits(t)) * 10n).toString() : "");
const T = (r: string) => (/^\d+$/.test(r) ? (BigInt(r) / 10n).toString() : r);
const QTY: CollateralKind[] = ["guarantor", "gold"];
const QTY_FA: Record<string, string> = { guarantor: "تعداد (نفر)", gold: "مقدار (گرم)" };
const plain = (l: string) => l.replace(" (عدد)", "");

/** Collateral as items (kind with an amount or a quantity), for the committee and for what was handed over in person. */
export function CollateralInput({ value, onValue, label = "وثایق و تضامین" }: { value: CollateralItem[]; onValue: (v: CollateralItem[]) => void; label?: string }) {
  const get = (k: CollateralKind) => value.find((x) => x.kind === k);
  const upd = (k: CollateralKind, p: Partial<CollateralItem>) => onValue(value.map((x) => (x.kind === k ? { ...x, ...p } : x)));
  return (
    <div>
      <span className="field-label">{label}</span>
      <div className="coll-grid">{COLLATERAL_KINDS.map((k) => {
        const v = get(k);
        return (
          <div key={k} className="coll-row">
            <Check checked={!!v} onValue={(on) => onValue(on ? [...value, { kind: k }] : value.filter((x) => x.kind !== k))}>{COLLATERAL_KIND_FA[k]}</Check>
            {v && (k === "other" ? <TextInput label="شرح" value={v.note ?? ""} onValue={(x) => upd(k, { note: x })} />
              : QTY.includes(k) ? <TextInput label={QTY_FA[k]} ltr digits value={v.qty ?? ""} onValue={(x) => upd(k, { qty: digits(x) })} />
              : <TextInput label="مبلغ (تومان)" ltr digits value={v.amount ? T(v.amount) : ""} onValue={(x) => upd(k, { amount: R(x) || null })} />)}
          </div>
        );
      })}</div>
    </div>
  );
}
export const collateralText = (c: CollateralItem) => `${c.kind === "other" ? c.note || "سایر" : COLLATERAL_KIND_FA[c.kind]}${c.amount ? ` — ${toman(c.amount)}` : c.qty ? ` — ${fa(c.qty)} ${c.kind === "gold" ? "گرم" : "نفر"}` : ""}`;
export const cleanCollateral = (v: CollateralItem[]) => v.map((x) => ({ kind: x.kind, ...(x.amount ? { amount: x.amount } : {}), ...(x.qty ? { qty: x.qty } : {}), ...(x.note?.trim() ? { note: x.note.trim() } : {}) }));

function Numbers({ t, v, set }: { t: Tpl; v: Record<string, string>; set: (v: Record<string, string>) => void }) {
  if (!t.fields.length) return null;
  return (
    <div>
      <h3 className="t-h3" style={{ margin: "12px 0 6px" }}>اعداد قرارداد «{t.title}»</h3>
      <div className="fieldset-grid">{t.fields.map((l) => isMoneyField(l)
        ? <TextInput key={l} label={`${plain(l)} (تومان)`} ltr digits value={v[l] ? T(v[l]) : ""} onValue={(x) => set({ ...v, [l]: l.startsWith("مبلغ کارمزد") && digits(x) === "0" ? "0" : R(x) })} hint={v[l] ? toman(v[l]) : l.startsWith("مبلغ کارمزد") ? "کل کارمزد همه‌ی دوره؛ به قسط‌ها اضافه می‌شود. اگر ندارد، ۰" : undefined} />
        : <TextInput key={l} label={plain(l)} value={v[l] ?? ""} onValue={(x) => set({ ...v, [l]: latin(x) })} />)}</div>
    </div>
  );
}

/**
 * The contract part of the committee's decision (doc 10 C5–C6): the template, its numbers (locked in the contract),
 * the collateral, and a multiple-use contract when the committee decides one.
 */
export function CommitteeContract({ id, service, amount, onValue }: { id: string; service: ServiceKind; amount: string; onValue: (v: CommitteeContractValue) => void }) {
  const api = useApi();
  const q = useQuery(`copt:${id}`, () => api.get<Options>(`/admin/service-requests/${id}/contract-options`));
  const o = q.data;
  const [tpl, setTpl] = useState("");
  const [vals, setVals] = useState<Record<string, Record<string, string>>>({});
  const [coll, setColl] = useState<CollateralItem[]>([]);
  const [fw, setFw] = useState({ on: false, ceiling: "", until: "" });
  const [use, setUse] = useState(false);
  const [own, setOwn] = useState(false);
  const [plan, setPlan] = useState<PlanValue>({ error: null });
  const isG = service === "guarantee", isDebt = service === "debt";
  useEffect(() => { if (o) { setTpl(o.default_template); setUse(!!o.active_services && !isG && !isDebt); } }, [o]); // eslint-disable-line react-hooks/exhaustive-deps
  const base = o?.templates.find((t) => t.id === tpl);
  // with its own table of instalments the committee does not type the count, the grace and the interval
  const planned = !!base?.own_plan && own;
  const main = base && planned ? { ...base, fields: base.fields.filter((l) => l === LOAN_FEE || (base.printed!.includes(l) && !FROM_PLAN.includes(l))) } : base;
  const second = o && fw.on ? (isG ? o.frameworks.guarantee : o.frameworks.services) : null;
  // what the amount or the settings already say; the committee may change it
  const seed = (t: Tpl, a: string) => Object.fromEntries(t.fields.map((l) => [l, vals[t.id]?.[l] ?? o!.defaults[l] ?? (/^مبلغ (تسهیلات|تأمین هزینه‌ها) \(عدد\)$|^آورده صندوق|^سقف /.test(l) ? a : "")]));
  const mainV = main ? seed(main, amount) : {}, secV = second ? seed(second, fw.ceiling) : {};
  const setOf = (t: Tpl) => (v: Record<string, string>) => setVals({ ...vals, [t.id]: v });
  const showMain = main && !(isG && fw.on);

  useEffect(() => {
    if (!o) return;
    const blank = [...(showMain ? main!.fields.filter((l) => !mainV[l]) : []), ...(second ? second.fields.filter((l) => !secV[l]) : [])];
    const c = cleanCollateral(coll);
    const error = !amount ? "مبلغ مصوب را وارد کنید."
      : main?.status === "draft" ? "این قالب هنوز پیش‌نویس است و پس از تأیید حقوقی صندوق قابل استفاده می‌شود."
      : fw.on && (!fw.ceiling || !fw.until) ? "سقف و تاریخ اعتبار قرارداد دفعات را وارد کنید."
      : fw.on && o.limit && BigInt(fw.ceiling) > BigInt(o.limit.limit) ? "سقف قرارداد دفعات نمی‌تواند از حد اعتباری شرکت بیشتر باشد."
      : use && o.active_services && BigInt(amount) > BigInt(o.active_services.left) ? "مبلغ از مانده‌ی قرارداد دفعات بیشتر است."
      : blank.length ? `وارد کنید: ${blank.map(plain).join("، ")}` : planned && plan.error ? plan.error : !isDebt && !use && !c.length ? "دست‌کم یک وثیقه را مشخص کنید." : null;
    onValue({
      contract: isG && fw.on ? { collateral: c } : { template: tpl, values: mainV, collateral: c, ...(planned && plan.rows ? { plan: plan.rows } : {}) },
      ...(fw.on ? { framework: { kind: isG ? "guarantee" : "services", ceiling: fw.ceiling, valid_to: fw.until, values: secV, collateral: c } } : {}),
      ...(use ? { use_framework: true } : {}), collateral: c.map((x) => collateralText(x as CollateralItem)), error,
    });
  }, [o, tpl, vals, coll, fw, use, amount, planned, plan]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!o) return <ErrorBanner error={q.error} />;
  return (
    <div className="stack">
      {isG ? <Select label="قرارداد ضمانت‌نامه" value={fw.on ? "gm" : "gs"} onValue={(v) => { setFw({ ...fw, on: v === "gm" }); setTpl("gs"); }} options={[["gs", "تکی — برای همین ضمانت‌نامه"], ["gm", "به دفعات — یک سقف برای چند ضمانت‌نامه"]]} />
        : !isDebt && <Select label="نوع قرارداد" value={tpl} onValue={setTpl} options={o.templates.map((t) => [t.id, `${t.title}${t.status === "draft" ? " (پیش‌نویس)" : ""}`])} />}
      {o.active_services && !isG && !isDebt && <Check checked={use} onValue={setUse}>برداشت از قرارداد دفعات فعال شرکت (مانده {toman(o.active_services.left)} تا {jdate(o.active_services.valid_to)}) — ضامنین و وثایق همان قرارداد</Check>}
      {!isG && !isDebt && !o.active_services && <Check checked={fw.on} onValue={(v) => setFw({ ...fw, on: v })}>شرکت مورد اعتماد است؛ «قرارداد دفعات» (خدمات مالی به دفعات) هم بسته شود</Check>}
      {fw.on && <div className="fieldset-grid">
        <TextInput label="سقف قرارداد دفعات (تومان)" ltr digits value={fw.ceiling ? T(fw.ceiling) : ""} onValue={(v) => setFw({ ...fw, ceiling: R(v) })} hint={o.limit ? `حد اعتباری شرکت: ${toman(o.limit.limit)}` : undefined} />
        <JalaliDateInput label="اعتبار تا" value={fw.until} onValue={(v) => setFw({ ...fw, until: v })} />
      </div>}
      {showMain && <Numbers t={main!} v={mainV} set={setOf(main!)} />}
      {showMain && base!.own_plan && <PlanEditor key={tpl} principal={BigInt(amount || "0")} debt={contractDebt(mainV)} regular={!!base!.regular} debtLabel={base!.fields.includes("مبلغ جعل (عدد)") ? "مبلغ جعل" : "تسهیلات و کارمزد"} onMode={setOwn} onValue={setPlan} />}
      {second && <Numbers t={second} v={secV} set={setOf(second)} />}
      {!isDebt && <CollateralInput value={coll} onValue={setColl} label={use ? "وثایق تازه (اگر لازم است)" : "وثایق تعیین‌شده"} />}
      <Banner tone="info">این اعداد در قرارداد قفل می‌شود و کارشناس نمی‌تواند آن‌ها را تغییر دهد.</Banner>
    </div>
  );
}
