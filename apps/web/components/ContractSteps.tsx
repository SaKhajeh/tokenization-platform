"use client";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { useAction, useApi, useQuery, useStepUp, ErrorBanner } from "@tp/client/react";
import { Banner, Button, Card, Chip, KV, Tracker, fa, jdate, toman } from "@tp/ui";
import { useMe } from "@/lib/me";
import type { ServiceRequest } from "@/lib/services";

export interface Contract { id: string; contract_no: string; title: string; role: "main" | "framework"; status: "published" | "signed" | "final"; document_id: string | null; signed_at: string | null; request_id: string | null; application_id: string | null; request_no: string | null; service: string; slots: SlotList | null; slot_chosen: number | null }
export interface Framework { id: string; kind: "services" | "guarantee"; ceiling: string; used: string; valid_to: string; status: "pending" | "signed" | "active" | "closed" }
export const FRAMEWORK_FA = { services: "خدمات مالی به دفعات", guarantee: "ضمانت‌نامه به دفعات" } as const;
export const CONTRACT_FA: Record<string, [string, "warning" | "info" | "success"]> = { published: ["آماده‌ی تأیید شما", "warning"], signed: ["با رمز پیامکی تأیید شد", "info"], final: ["نهایی", "success"] };
const WD = ["یکشنبه", "دوشنبه", "سه‌شنبه", "چهارشنبه", "پنجشنبه", "جمعه", "شنبه"];
const weekday = (d: string) => WD[new Date(`${d}T00:00:00Z`).getUTCDay()];
export const TAIL = ["contract_draft", "contract_review", "signing", "slots", "slot_pick", "in_person", "activation", "payout", "stages", "stage_review", "stage_approval", "deposit", "issue"];

/** Opens a document of the company through a short-lived link. */
export function DocLink({ id, children }: { id: string; children: ReactNode }) {
  const api = useApi();
  const go = useAction(async () => { const r = await api.get<{ url: string }>(`/documents/${id}/download`); window.location.href = r.url; });
  return <><button type="button" className="linklike" disabled={go.busy} onClick={() => go.run()}>{children}</button>{go.error && <span className="field-error">{go.error.messageFa}</span>}</>;
}

export function ContractRows({ contracts }: { contracts: Contract[] }) {
  return (
    <ul className="list">{contracts.map((c) => (
      <li key={c.id}>
        <span className="grow"><Link href={`/contracts/${c.id}`}>{c.title}</Link><span className="v2-item-s"><span className="ltr">{c.contract_no}</span>{c.role === "framework" ? " · قرارداد دفعات" : ""}</span></span>
        {c.document_id && <DocLink id={c.document_id}>فایل Word</DocLink>}
        <Chip tone={CONTRACT_FA[c.status]?.[1]}>{CONTRACT_FA[c.status]?.[0] ?? c.status}</Chip>
      </li>
    ))}</ul>
  );
}

export interface SlotList { place: string | null; items: { date: string; from: string; to: string }[] }
/** The company picks one of the times proposed for a signing in person (a contract's or an addendum's), or asks for others. */
export function SlotPick({ slots, busy, onPick }: { slots: SlotList; busy: boolean; onPick: (body: object) => void }) {
  const [slot, setSlot] = useState<number | null>(null);
  return (
    <div className="stack">
      {slots.place && <p className="t-small t-muted">محل: {slots.place}</p>}
      <div className="slot-list" role="radiogroup" aria-label="زمان‌های پیشنهادی">{slots.items.map((s, i) => (
        <label key={i} className={`slot-opt${slot === i ? " on" : ""}`}><input type="radio" name="slot" checked={slot === i} onChange={() => setSlot(i)} />
          <span><b>{weekday(s.date)} {jdate(s.date)}</b><span className="v2-item-s">ساعت {fa(s.from)} تا {fa(s.to)}</span></span></label>
      ))}</div>
      <div className="row">
        <Button busy={busy} disabled={slot === null} onClick={() => onPick({ index: slot })}>ثبت این زمان</Button>
        <Button variant="ghost" busy={busy} onClick={() => onPick({ none: true })}>هیچ‌کدام مناسب نیست</Button>
      </div>
    </div>
  );
}
export function Meeting({ slots, chosen, bring = "مهر شرکت، کارت ملی صاحبان امضا و ضامنین و اصل وثایق نوشته‌شده در قرارداد را همراه بیاورید." }: { slots: SlotList; chosen: number; bring?: string }) {
  const s = slots.items[chosen];
  return <>
    <KV rows={[["زمان", `${weekday(s.date)} ${jdate(s.date)}، ساعت ${fa(s.from)} تا ${fa(s.to)}`], ...(slots.place ? [["محل", slots.place] as [string, string]] : [])]} />
    <p className="t-small t-muted">{bring}</p>
  </>;
}

/** From the committee to the money (doc 10 C7–C11): the company sees where it stands and only the step that is its own. */
export function ContractSteps({ d, reload }: { d: ServiceRequest; reload: () => void }) {
  const api = useApi();
  const stepUp = useStepUp();
  const { org } = useMe();
  const cs = useQuery(org ? `contracts:${d.id}:${d.status}` : null, () => api.get<Contract[]>(`/contracts?request_id=${d.id}`));
  const g = useQuery(org && d.service === "guarantee" && ["deposit", "issue", "completed"].includes(d.status) ? `guar:${d.id}:${d.status}` : null,
    () => api.get<{ amount: string; deposit: string; fee: string; due_on: string; guarantee_no: string | null; status: string }>(`/service-requests/${d.id}/guarantee`));
  const pay = useQuery(org && d.service !== "guarantee" && ["payout", "stages", "stage_review", "stage_approval", "completed"].includes(d.status) ? `payouts:${d.id}:${d.status}` : null,
    () => api.get<{ id: string; amount: string; bank_amount: string; settle_amount: string | null; settle_no: string | null; iban: string | null; status: string; updated_at: string }[]>(`/service-requests/${d.id}/payouts`));
  const banks = useQuery(org && d.status === "payout" ? `banks:${org.id}` : null, () => api.get<{ id: string; status: string }[]>("/bank-accounts"));
  const bal = useQuery(org && d.status === "deposit" ? `bal:${org.id}:${d.id}` : null, () => api.get<{ available: string }>("/balances"));
  const canSign = ["org_admin", "approver"].includes(org?.my_role ?? "");
  const list = cs.data ?? [];
  const sign = useAction(async (idem) => {
    await stepUp("POST", `/service-requests/${d.id}/contracts/sign`, {}, { idem, title: list.length > 1 ? `تأیید ${fa(list.length)} قرارداد` : "تأیید قرارداد", summary: <span>{list.map((c) => c.title).join("، ")}</span> });
    reload();
  });
  const pick = useAction(async (idem, body: object) => { await api.post(`/service-requests/${d.id}/slot`, body, { idem }); reload(); });
  const deposit = useAction(async (idem) => {
    await stepUp("POST", `/service-requests/${d.id}/guarantee/pay`, {}, { idem, title: "پرداخت ودیعه و کارمزد", summary: <span>ودیعه {toman(g.data!.deposit)} و کارمزد {toman(g.data!.fee)}</span> });
    reload();
  });

  if (!TAIL.includes(d.status) && !(d.status === "completed" && (list.length || pay.data?.length || g.data))) return null;
  const isG = d.service === "guarantee";
  const fw = list.some((c) => c.role === "framework") || d.status === "activation";
  const steps: [string, string[]][] = [["تهیه و تأیید قرارداد در صندوق", ["contract_draft", "contract_review"]], ["تأیید شما با رمز پیامکی", ["signing"]], ["انتخاب زمان امضای حضوری", ["slots", "slot_pick"]], ["امضای حضوری و تحویل وثایق", ["in_person"]],
    ...(fw ? [["فعال‌سازی قرارداد دفعات", ["activation"]] as [string, string[]]] : []), ...(isG ? [["پرداخت ودیعه و کارمزد", ["deposit"]], ["صدور ضمانت‌نامه", ["issue"]]] as [string, string[]][] : [["پرداخت به حساب شما", ["payout", "stages", "stage_review", "stage_approval"]]] as [string, string[]][])];
  const at = d.status === "completed" ? steps.length : steps.findIndex(([, s]) => s.includes(d.status));
  const need = g.data ? BigInt(g.data.deposit) + BigInt(g.data.fee) : 0n;
  const short = bal.data && g.data && BigInt(bal.data.available) < need;
  const chosen = d.slots && d.slot_chosen !== null && d.slot_chosen !== undefined ? d.slots.items[d.slot_chosen] : null;

  return (
    <>
      <ErrorBanner error={cs.error ?? sign.error ?? pick.error ?? deposit.error} />
      {d.status === "signing" && (
        <Card title={list.length > 1 ? `${fa(list.length)} قرارداد آماده‌ی تأیید شماست` : "قرارداد آماده‌ی تأیید شماست"} highlight>
          <ContractRows contracts={list} />
          <p className="t-small t-muted">متن هر قرارداد را بخوانید. اگر چیزی نادرست است، تأیید نکنید و از <Link href="/tickets">پشتیبانی</Link> بخواهید اصلاح شود.</p>
          {canSign ? <Button busy={sign.busy} disabled={!list.length} onClick={() => sign.run()}>{list.length > 1 ? "همه را خواندم؛ تأیید با رمز پیامکی" : "خواندم؛ تأیید با رمز پیامکی"}</Button> : <p className="t-small t-muted">تأیید با مدیر یا تأییدکننده‌ی شرکت است.</p>}
        </Card>
      )}
      {d.status === "slot_pick" && d.slots && <Card title="زمان امضای حضوری را انتخاب کنید" highlight><SlotPick slots={d.slots} busy={pick.busy} onPick={(b) => pick.run(b)} /></Card>}
      {d.status === "in_person" && chosen && <Card title="قرار امضای حضوری" highlight><Meeting slots={d.slots!} chosen={d.slot_chosen!} /></Card>}
      {d.status === "deposit" && g.data && (
        <Card title="ودیعه و کارمزد ضمانت‌نامه" highlight>
          <KV rows={[["مبلغ ضمانت‌نامه", toman(g.data.amount)], ["ودیعه (با برگشت ضمانت‌نامه آزاد می‌شود)", toman(g.data.deposit)], ["کارمزد", g.data.fee === "0" ? "ندارد" : toman(g.data.fee)], ["جمع پرداخت", <b key="t">{toman(need)}</b>], ["موجودی کیف پول", bal.data ? toman(bal.data.available) : "…"]]} />
          {short && <Banner tone="warning">موجودی کیف پول کافی نیست؛ ابتدا <Link href="/wallet">واریز کنید</Link>.</Banner>}
          {canSign ? <div style={{ marginTop: 12 }}><Button busy={deposit.busy} disabled={!bal.data || !!short} onClick={() => deposit.run()}>پرداخت از کیف پول</Button></div> : <p className="t-small t-muted">پرداخت با مدیر یا تأییدکننده‌ی شرکت است.</p>}
        </Card>
      )}
      <Card title={isG ? "قرارداد و صدور ضمانت‌نامه" : "قرارداد و پرداخت"}>
        <Tracker steps={steps.map(([l]) => l)} current={at} />
        {d.status === "payout" && banks.data && !banks.data.some((b) => b.status === "verified") && <Banner tone="warning">برای دریافت وجه، یک <Link href="/bank">حساب بانکی تأییدشده</Link> به نام شرکت لازم است.</Banner>}
        {!!pay.data?.length && <ul className="list">{pay.data.filter((p) => p.status !== "cancelled").map((p) => (
          <li key={p.id}><span className="grow">{toman(p.amount)}{p.settle_amount && <span className="v2-item-s">{toman(p.settle_amount)} بابت بدهی <span className="ltr" style={{ whiteSpace: "nowrap" }}>{p.settle_no}</span></span>}{p.iban && <span className="v2-item-s">{p.settle_amount && `${toman(p.bank_amount)} `}به حساب <span className="ltr">{p.iban}</span></span>}</span>
            <Chip tone={p.status === "completed" ? "success" : p.status === "failed" ? "danger" : "info"}>{p.status === "completed" ? `${p.iban ? "واریز شد" : "تسویه شد"} — ${jdate(p.updated_at)}` : p.status === "failed" ? "ناموفق — صندوق پیگیری می‌کند" : p.status === "sent" ? "در راه بانک" : "در دست تأیید مالی"}</Chip></li>
        ))}</ul>}
        {g.data?.guarantee_no && <Banner tone="success">ضمانت‌نامه‌ی شماره‌ی {g.data.guarantee_no} صادر شد{g.data.due_on ? ` (سررسید ${jdate(g.data.due_on)})` : ""}. اصل آن را نماینده‌ی معرفی‌شده دریافت می‌کند.</Banner>}
        {list.length > 0 && d.status !== "signing" && <><h3 className="t-h3 sec">قراردادها</h3><ContractRows contracts={list} /></>}
      </Card>
    </>
  );
}
