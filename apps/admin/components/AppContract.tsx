"use client";
import { useState } from "react";
import { useAction, useApi, useQuery, ErrorBanner } from "@tp/client/react";
import { Banner, Button, Card, TextInput, fa, jdate, latin, toman } from "@tp/ui";
import { isMoneyField, type CollateralItem } from "@tp/domain/contracts";
import { CollateralInput, R, cleanCollateral } from "@/components/CommitteeContract";
import { ContractDecision, ContractEditor, InPerson, Slots, type SContract } from "@/components/ContractDesk";
import { useStaff } from "@/lib/me";

/** A crowdfunding application's contract (doc 10 C1: the internal jo'ale): numbers, draft, approval, signature, in person. */
export function AppContract({ id, amount }: { id: string; amount: string }) {
  const api = useApi();
  const { me, can } = useStaff();
  const base = `/admin/applications/${id}/contract`;
  const q = useQuery(`appc:${id}`, () => api.get<{ contract: SContract | null; template?: { title: string; fields: string[] }; defaults?: Record<string, string> }>(base));
  const [v, setV] = useState<Record<string, string>>({});
  const [coll, setColl] = useState<CollateralItem[]>([]);
  const make = useAction(async (idem) => { await api.post(base, { values: val, collateral: cleanCollateral(coll) }, { idem }); q.reload(); });
  const submit = useAction(async (idem) => { await api.post(`${base}/submit`, {}, { idem }); q.reload(); });
  const x = q.data;
  if (!x) return <ErrorBanner error={q.error} />;
  const val = Object.fromEntries((x.template?.fields ?? []).map((l) => [l, v[l] ?? x.defaults?.[l] ?? (/^مبلغ تأمین هزینه‌ها/.test(l) ? amount : "")]));
  const c = x.contract;
  if (!c) return can("contract.activate") ? (
    <Card title="قرارداد با شرکت" highlight>
      <div className="stack">
        <p className="t-small t-muted">قالب «{x.template!.title}». این اعداد در قرارداد قفل می‌شود؛ سپس کارشناس آن را تنظیم می‌کند.</p>
        <div className="fieldset-grid">{x.template!.fields.map((l) => isMoneyField(l)
          ? <TextInput key={l} label={`${l.replace(" (عدد)", "")} (تومان)`} ltr digits value={val[l] ? (BigInt(val[l]) / 10n).toString() : ""} onValue={(t) => setV({ ...v, [l]: R(t) })} hint={val[l] ? toman(val[l]) : undefined} />
          : <TextInput key={l} label={l} value={val[l]} onValue={(t) => setV({ ...v, [l]: latin(t) })} />)}</div>
        <CollateralInput value={coll} onValue={setColl} />
        <ErrorBanner error={make.error} />
        <div><Button busy={make.busy} disabled={Object.values(val).some((t) => !t)} onClick={() => make.run()}>ثبت اعداد و شروع قرارداد</Button></div>
      </div>
    </Card>
  ) : <Card title="قرارداد با شرکت"><p className="t-muted">اعداد قرارداد را مدیر صندوق پس از مصوبه‌ی کمیته ثبت می‌کند.</p></Card>;
  const s = c.slots && c.slot_chosen !== null ? c.slots.items[c.slot_chosen] : null;
  const when = s ? `${jdate(s.date)}، ساعت ${fa(s.from)} تا ${fa(s.to)}${c.slots!.place ? ` — ${c.slots!.place}` : ""}` : undefined;
  const ready = c.version > 0 && !c.fields.some((f) => f.missing);
  return (
    <>
      {c.status === "review" && can("contract.approve") && <ContractDecision path={`${base}/decision`} preparedByMe={c.prepared_by === me?.id || !!c.text_editors?.includes(me?.id ?? "")} onDone={q.reload} />}
      {c.status === "published" && <Banner tone="info">قرارداد منتظر تأیید شرکت با رمز پیامکی است.</Banner>}
      {c.status === "signed" && !c.slots && can("contract.draft") && <Slots path={`${base}/slots`} onDone={q.reload} />}
      {c.status === "signed" && c.slots && !when && <Banner tone="info">منتظر انتخاب زمان توسط شرکت: {c.slots.items.map((x) => `${jdate(x.date)} ساعت ${fa(x.from)}`).join("، ")}</Banner>}
      {c.status === "signed" && when && can("contract.draft") && <InPerson when={when} path={`${base}/in-person`} proposed={c.collateral ?? []} onDone={q.reload} />}
      <ContractEditor c={c} canEdit={can("contract.draft")} onSaved={q.reload} />
      {c.status === "draft" && can("contract.draft") && <div><ErrorBanner error={submit.error} /><Button busy={submit.busy} disabled={!ready} onClick={() => submit.run()}>ارسال قرارداد برای تأیید</Button></div>}
    </>
  );
}
