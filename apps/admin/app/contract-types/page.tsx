"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useAction, useApi, useQuery, useStepUp, ErrorBanner } from "@tp/client/react";
import { Button, Card, Chip, Select, TextInput, Toast, fa } from "@tp/ui";
import { AQD_FA, TEMPLATES, TEMPLATE_IDS, type Aqd, type TemplateId } from "@tp/domain/contracts";
import { Shell } from "@/components/Shell";
import { useStaff } from "@/lib/me";

interface T { id: string; base: TemplateId; base_title: string; aqd: Aqd; builtin: boolean; retired: boolean; title: string; in_force: number | null; open: { version: number; status: string } | null; used: number; default_for: string[] }
interface L { slots: { key: string; title: string; default: string; options: { id: string; title: string }[] }[]; types: T[] }

/** The contract library (doc 10 C22): every type by category, the default of each service, and a new type from a copy. */
export default function ContractTypes() {
  const api = useApi();
  const router = useRouter();
  const stepUp = useStepUp();
  const { can } = useStaff();
  const q = useQuery("ctypes", () => api.get<L>("/admin/contract-types"));
  const [f, setF] = useState<{ copy_of: string; base: string; title: string } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const make = useAction(async (idem) => { const r = await api.post<{ id: string }>("/admin/contract-types", f!, { idem }); router.push(`/contract-types/${r.id}`); });
  const def = useAction(async (idem, slot: string, id: string) => { await stepUp("POST", `/admin/contract-types/${id}/default`, { slot }, { idem, title: "قرارداد پیش‌فرض خدمت" }); q.reload(); setToast("پیش‌فرض عوض شد"); });
  const x = q.data;
  const groups = x ? [...new Set(x.types.map((t) => t.aqd))].map((a) => [a, x.types.filter((t) => t.aqd === a)] as const) : [];
  return (
    <Shell title="انواع قرارداد" action={can("ctype.prepare") && !f ? <Button size="sm" onClick={() => setF({ copy_of: "", base: "", title: "" })}>نوع تازه</Button> : null}>
      <div className="stack">
        <ErrorBanner error={q.error} />
        {f && x && <Card title="نوع قرارداد تازه" highlight><div className="stack">
          <p className="t-small t-muted">از یک نوع موجود رونوشت بگیرید، سپس متن و قواعد آن را تغییر دهید. تا تأیید مدیر صندوق، در هیچ قراردادی به کار نمی‌رود.</p>
          <div className="fieldset-grid">
            <Select label="رونوشت از" value={f.copy_of} placeholder="انتخاب کنید" onValue={(v) => setF({ ...f, copy_of: v, base: x.types.find((t) => t.id === v)!.base })} options={x.types.filter((t) => t.in_force).map((t) => [t.id, t.title])} />
            <Select label="برای کدام خدمت؟" value={f.base} placeholder="انتخاب کنید" onValue={(v) => setF({ ...f, base: v })} options={TEMPLATE_IDS.map((b) => [b, TEMPLATES[b].title])} />
            <TextInput label="عنوان نوع تازه" value={f.title} onValue={(v) => setF({ ...f, title: v })} />
          </div>
          <ErrorBanner error={make.error} />
          <div className="row"><Button busy={make.busy} disabled={!f.copy_of || !f.base || f.title.trim().length < 3} onClick={() => make.run()}>ساخت پیش‌نویس</Button><Button variant="ghost" onClick={() => setF(null)}>انصراف</Button></div>
        </div></Card>}
        {groups.map(([a, list]) => <Card key={a} title={AQD_FA[a]}><ul className="list">{list.map((t) => (
          <li key={t.id}><span className="grow"><Link href={`/contract-types/${t.id}`}>{t.title}</Link><div className="t-small t-muted">{[t.in_force ? `نسخه‌ی ${fa(t.in_force)}` : "هنوز تأیید نشده", !t.builtin && `برای ${t.base_title}`, t.used ? `${fa(t.used)} قرارداد` : "", t.default_for.length ? `پیش‌فرض: ${t.default_for.join("، ")}` : ""].filter(Boolean).join(" · ")}</div></span>
            {t.retired ? <Chip>کنار گذاشته شد</Chip> : t.open ? <Chip tone="warning">{t.open.status === "review" ? "منتظر تأیید" : "در دست تهیه"}</Chip> : null}</li>))}</ul></Card>)}
        {x && <Card title="قرارداد پیش‌فرض هر خدمت"><div className="stack">
          <p className="t-small t-muted">در فرم کمیته از پیش انتخاب می‌شود. کمیته می‌تواند نوع تأییدشده‌ی دیگری از همان خدمت را برگزیند.</p>
          <div className="fieldset-grid">{x.slots.map((s) => <Select key={s.key} label={s.title} value={s.default} disabled={!can("ctype.approve") || def.busy || s.options.length < 2} onValue={(v) => def.run(s.key, v)} options={s.options.map((o) => [o.id, o.title])} />)}</div>
          <ErrorBanner error={def.error} />
        </div></Card>}
      </div>
      <Toast message={toast} onDone={() => setToast(null)} />
    </Shell>
  );
}
