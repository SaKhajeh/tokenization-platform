"use client";
import { useEffect, useState } from "react";
import { useAction, useApi, useQuery, useStepUp, ErrorBanner } from "@tp/client/react";
import { Banner, Button, Card, TextInput, Toast, fa, latin } from "@tp/ui";
import { FUND_FIELDS } from "@tp/domain/contracts";
import { Shell } from "@/components/Shell";
import { useStaff } from "@/lib/me";

interface S { version: number; data: { fund: Record<string, string>; defaults?: Record<string, string>; deposit_pct?: number; alt_deposit_pct?: number } }
const DEFAULTS = ["نرخ وجه التزام روزانه", "نرخ خسارت تأخیر سالانه", "درصد وجه التزام"];

/** What every contract takes from the fund: its identity, its signatories, the arbitrator, and the usual rates (doc 10 C7). */
export default function ContractSettings() {
  const api = useApi();
  const stepUp = useStepUp();
  const { can } = useStaff();
  const edit = can("contract.settings");
  const q = useQuery("cset", () => api.get<S>("/admin/contract-settings"));
  const [fund, setFund] = useState<Record<string, string>>({});
  const [def, setDef] = useState<Record<string, string>>({});
  const [dep, setDep] = useState({ a: "10", b: "20" });
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => { if (q.data) { setFund(q.data.data.fund ?? {}); setDef(q.data.data.defaults ?? {}); setDep({ a: String(q.data.data.deposit_pct ?? 10), b: String(q.data.data.alt_deposit_pct ?? 20) }); } }, [q.data]);
  const clean = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v));
  const save = useAction(async (idem) => {
    await stepUp("PUT", "/admin/contract-settings", { fund: clean(fund), defaults: clean(def), deposit_pct: Number(latin(dep.a)), alt_deposit_pct: Number(latin(dep.b)) }, { idem, title: "مشخصات قرارداد" });
    q.reload(); setToast("ثبت شد");
  });
  const blank = FUND_FIELDS.filter((f) => !fund[f]?.trim());
  return (
    <Shell title="مشخصات صندوق در قراردادها">
      <div className="stack">
        <ErrorBanner error={q.error} />
        {q.data && <>
          {blank.length > 0 && <Banner tone="warning">{fa(blank.length)} مشخصه خالی است؛ تا پر نشود، کارشناس باید آن را در هر قرارداد دستی بنویسد.</Banner>}
          <Card title={`صندوق، صاحبان امضا و داور${q.data.version ? ` — نسخه‌ی ${fa(q.data.version)}` : ""}`}><div className="fieldset-grid">{FUND_FIELDS.map((f) => <TextInput key={f} label={f} value={fund[f] ?? ""} onValue={(v) => setFund({ ...fund, [f]: v })} disabled={!edit} />)}</div></Card>
          <Card title="پیش‌فرض‌های کمیته"><p className="t-small t-muted">در فرم کمیته از پیش نوشته می‌شود و قابل تغییر است.</p><div className="fieldset-grid">
            {DEFAULTS.map((f) => <TextInput key={f} label={f} value={def[f] ?? ""} onValue={(v) => setDef({ ...def, [f]: latin(v) })} disabled={!edit} />)}
            <TextInput label="ودیعه‌ی ضمانت‌نامه (٪)" ltr value={dep.a} onValue={(v) => setDep({ ...dep, a: v })} disabled={!edit} />
            <TextInput label="ودیعه به‌جای کارمزد (٪)" ltr value={dep.b} onValue={(v) => setDep({ ...dep, b: v })} disabled={!edit} />
          </div></Card>
          <ErrorBanner error={save.error} />
          {edit && <div><Button busy={save.busy} onClick={() => save.run()}>ثبت با رمز یکبارمصرف</Button></div>}
        </>}
      </div>
      <Toast message={toast} onDone={() => setToast(null)} />
    </Shell>
  );
}
