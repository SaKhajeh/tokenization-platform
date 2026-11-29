"use client";
import { useEffect, useState } from "react";
import { useAction, useApi, useStepUp, ErrorBanner } from "@tp/client/react";
import { Button, Card, Select, TextArea, TextInput, latin } from "@tp/ui";

export interface Policy { rate_basis?: string; default_applicant_rate?: string; default_investor_rate?: string; min_spread?: string | null; waterfall_order?: string; vat_bps?: number; version?: number }
const pctToDec = (p: string) => { const n = Number(latin(p)); return isFinite(n) ? (n / 100).toFixed(6).replace(/0+$/, "").replace(/\.$/, "") : ""; };
const decToPct = (d?: string | null) => (d ? String(Math.round(Number(d) * 1e6) / 1e4) : "");

/** D26–D27: the fund manager's rate policy (defaults for each series), a new version with OTP. */
export function PolicyEditor({ policy, onSaved }: { policy: Policy | null; onSaved: () => void }) {
  const api = useApi();
  const stepUp = useStepUp();
  const [f, setF] = useState({ basis: "monthly", app: "", inv: "", spread: "", order: "fund_first", vat: "0", note: "" });
  useEffect(() => { if (policy?.rate_basis) setF({ basis: policy.rate_basis, app: decToPct(policy.default_applicant_rate), inv: decToPct(policy.default_investor_rate), spread: decToPct(policy.min_spread), order: policy.waterfall_order ?? "fund_first", vat: String((policy.vat_bps ?? 0) / 100), note: "" }); }, [policy]);
  const save = useAction(async () => {
    const body = { rate_basis: f.basis, default_applicant_rate: pctToDec(f.app), default_investor_rate: pctToDec(f.inv), ...(f.spread ? { min_spread: pctToDec(f.spread) } : {}),
      waterfall_order: f.order, vat_bps: Math.round(Number(latin(f.vat)) * 100), note: f.note.trim() || null };
    await stepUp("PUT", "/admin/pricing/policy", body, { title: "انتشار نسخه‌ی جدید سیاست نرخ" });
    onSaved();
  });
  const unit = f.basis === "monthly" ? "ماهانه" : "سالانه";
  const spreadNow = Number(latin(f.app)) - Number(latin(f.inv));
  return (
    <Card title="ویرایش سیاست نرخ">
      <div className="stack">
        <div className="fieldset-grid">
          <Select label="مبنای نرخ" value={f.basis} onValue={(v) => setF({ ...f, basis: v })} options={[["monthly", "ماهانه"], ["annual", "سالانه"]]} />
          <TextInput label={`نرخ متقاضی (٪ ${unit})`} ltr value={f.app} onValue={(v) => setF({ ...f, app: v })} />
          <TextInput label={`نرخ سرمایه‌گذار (٪ ${unit})`} ltr value={f.inv} onValue={(v) => setF({ ...f, inv: v })} />
          <TextInput label={`حداقل فاصله‌ی نرخ (٪ ${unit}، اختیاری)`} ltr value={f.spread} onValue={(v) => setF({ ...f, spread: v })} />
          <Select label="ترتیب بازپرداخت" value={f.order} onValue={(v) => setF({ ...f, order: v })} options={[["fund_first", "ابتدا سهم صندوق"], ["investors_first", "ابتدا سرمایه‌گذاران"], ["pro_rata", "نسبی"]]} />
          <TextInput label="مالیات بر ارزش افزوده (٪)" ltr value={f.vat} onValue={(v) => setF({ ...f, vat: v })} />
        </div>
        {isFinite(spreadNow) && f.app && f.inv && <p className="t-small t-muted">فاصله‌ی نرخ (درآمد صندوق): {spreadNow.toFixed(2)}٪ {unit}</p>}
        <TextArea label="یادداشت (اختیاری)" value={f.note} onValue={(v) => setF({ ...f, note: v })} rows={2} />
        <ErrorBanner error={save.error} />
        <div><Button busy={save.busy} disabled={!f.app || !f.inv} onClick={() => save.run()}>ثبت با رمز یکبارمصرف</Button></div>
        <p className="t-small t-muted">نسخه‌های قبلی حفظ می‌شوند؛ هر سری می‌تواند هنگام تعیین شرایط، پیش‌فرض‌ها را تغییر دهد.</p>
      </div>
    </Card>
  );
}
