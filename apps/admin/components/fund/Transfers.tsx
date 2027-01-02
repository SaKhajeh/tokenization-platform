"use client";
import { useEffect, useState } from "react";
import { useAction, useApi, useQuery, useStepUp, ErrorBanner } from "@tp/client/react";
import { Banner, Button, Card, Chip, Empty, JalaliDateInput, KV, Select, Tabs, TextArea, TextInput, fa, jdate, jdatetime, toman } from "@tp/ui";
import { FUND_POCKETS, type FundPocket, type FundTransferKind } from "@tp/domain/fundWallet";
import { R } from "@/components/CommitteeContract";
import { StaffUpload } from "@/components/StaffUpload";
import { useStaff } from "@/lib/me";
import { KIND_FA, POCKET_FA, STATUS_FA, type Overview, type Transfer } from "./types";

interface Payee { iban: string; bank: string | null; owners: string[]; own: { id: string; title: string; on_platform: boolean } | null; company: string | null }
const todayIso = () => new Date(Date.now() + 3.5 * 3600_000).toISOString().slice(0, 10);
const blank = { kind: "out" as FundTransferKind, pocket: "wallet" as FundPocket, amount: "", dest: "", iban: "", name: "", from: "", to: "", account: "", on: "", reason: "", reference: "", doc: null as { id: string; name: string } | null };
const HINT: Record<FundTransferKind, string> = {
  out: "برای پرداخت هزینه، مالیات، حقوق یا انتقال به حساب صندوق بیرون از سامانه. پرداخت تسهیلات و جذب سرمایه از صفحه‌ی خودشان انجام می‌شود.",
  internal: "پول از یک حساب صندوق به حساب دیگرش می‌رود؛ موجودی صندوق تغییر نمی‌کند.",
  to_wallet: "درآمد کارمزدها به موجودی قابل خرج صندوق اضافه می‌شود؛ پولی از بانک خارج نمی‌شود.",
  record_in: "پولی که بانک خودش به حساب اضافه کرده، مثل سود سپرده. واریزی را که در «واریزها» آمده دوباره ثبت نکنید.",
  record_out: "پولی که بانک خودش برداشته یا بیرون از سامانه پرداخت شده، مثل کارمزد بانک.",
};

/** Orders from the fund's wallet: prepared by the finance officer, approved by the finance or fund manager, sent by the officer (doc 10 C33). */
export function Transfers({ x, onDone }: { x: Overview; onDone: (m: string) => void }) {
  const api = useApi();
  const stepUp = useStepUp();
  const { me, can } = useStaff();
  const [view, setView] = useState<"open" | "done">("open");
  const list = useQuery(`fund-transfers:${view}`, () => api.get<Transfer[]>(`/admin/fund-transfers?open=${view === "open" ? 1 : 0}`));
  const [f, setF] = useState<typeof blank | null>(null);
  const payees = useQuery(f?.kind === "out" ? "fund-payees" : null, () => api.get<{ iban: string; name: string | null; bank: string | null }[]>("/admin/fund-payees"));
  const [who, setWho] = useState<Payee | null>(null);
  const [why, setWhy] = useState<{ id: string; text: string } | null>(null);
  useEffect(() => { setWho(null); }, [f?.iban, f?.dest]);
  const check = useAction(async (_i, iban: string) => { const p = await api.post<Payee>("/admin/fund-payees/check", { iban }); setWho(p); setF((v) => v && { ...v, name: v.name || p.owners[0] || "" }); });
  const act = useAction(async (idem, m: string, path: string, body: object, otp?: { title: string; summary: React.ReactNode }) => {
    if (otp) await stepUp("POST", path, body, { idem, ...otp }); else await api.post(path, body, { idem });
    setF(null); setWhy(null); list.reload(); onDone(m);
  });
  const file = useAction(async (_i, id: string) => { const r = await api.get<{ url: string }>(`/admin/fund-transfers/${id}/file`); window.open(r.url, "_blank", "noopener"); });

  const active = x.accounts.filter((a) => a.status === "active"), onP = active.filter((a) => a.receives || a.pays), outside = active.filter((a) => !a.receives && !a.pays);
  const opt = (rows: typeof active, bal = true) => rows.map((a) => [a.id, bal ? `${a.title} — ${toman(a.books)}` : a.title] as [string, string]);
  const left = (p: FundPocket) => (p === "wallet" ? x.fund.available : x.fund[p]);
  const rec = f?.kind === "record_in" || f?.kind === "record_out";
  const amount = f ? R(f.amount) : "", limit = f && f.kind !== "internal" && f.kind !== "record_in" ? left(f.kind === "to_wallet" ? "income" : f.pocket) : null;
  const over = !!amount && limit !== null && BigInt(amount) > BigInt(limit);
  const toOther = f?.kind === "out" && f.dest === "other";
  const ready = !!f && !!amount && !over && f.reason.trim().length >= 5 && (f.kind === "out" ? (toOther ? !!who && !!f.doc && !who.own?.on_platform : !!f.dest) : f.kind === "internal" ? !!f.from && !!f.to && f.from !== f.to : rec ? !!f.account && !!f.on && f.on <= todayIso() && !!f.doc : true);
  const body = () => {
    const v = f!, base = { kind: v.kind, amount, reason: v.reason.trim() }, ref = v.reference.trim() || null;
    if (v.kind === "out") return { ...base, pocket: v.pocket, reference: ref, document_id: v.doc?.id ?? null, ...(toOther ? { payee_iban: who!.iban, payee_name: v.name.trim() } : { to_account_id: v.dest }) };
    if (v.kind === "internal") return { ...base, from_account_id: v.from, to_account_id: v.to };
    if (v.kind === "to_wallet") return base;
    return { ...base, account_id: v.account, happened_on: v.on, reference: ref, document_id: v.doc!.id, ...(v.kind === "record_out" ? { pocket: v.pocket } : {}) };
  };
  return (
    <div className="stack">
      <ErrorBanner error={act.error ?? file.error ?? list.error} />
      {!x.transfers_on && <Banner tone="info">ارسال پول به بانک تا پایان آزمایش اتصال به جیبیت خاموش است؛ ثبت و تأیید کار می‌کند.</Banner>}
      {can("fund.transfer") && !f && <div><Button onClick={() => setF(blank)}>انتقال یا ثبت تازه</Button></div>}
      {f && <Card title="انتقال یا ثبت تازه" highlight>
        <div className="stack">
          <Select label="چه کاری؟" value={f.kind} onValue={(v) => setF({ ...blank, kind: v as FundTransferKind, on: todayIso() })} options={(Object.keys(KIND_FA) as FundTransferKind[]).map((k) => [k, KIND_FA[k]])} hint={HINT[f.kind]} />
          <div className="fieldset-grid">
            {(f.kind === "out" || f.kind === "record_out") && <Select label="از کدام بخش؟" value={f.pocket} onValue={(v) => setF({ ...f, pocket: v as FundPocket })} options={FUND_POCKETS.map((p) => [p, `${POCKET_FA[p]} — ${toman(left(p))}`])} />}
            {f.kind === "out" && <Select label="به کجا؟" value={f.dest} placeholder="انتخاب کنید" onValue={(v) => setF({ ...f, dest: v, iban: "", name: "" })} options={[...opt(outside, false), ["other", "شخص یا شرکت دیگر"]]} />}
            {f.kind === "internal" && <><Select label="از حساب" value={f.from} placeholder="انتخاب کنید" onValue={(v) => setF({ ...f, from: v })} options={opt(onP.filter((a) => a.pays))} /><Select label="به حساب" value={f.to} placeholder="انتخاب کنید" onValue={(v) => setF({ ...f, to: v })} options={opt(onP.filter((a) => a.id !== f.from))} /></>}
            {rec && <><Select label="کدام حساب؟" value={f.account} placeholder="انتخاب کنید" onValue={(v) => setF({ ...f, account: v })} options={opt(onP)} /><JalaliDateInput label="تاریخ در بانک" value={f.on} onValue={(v) => setF({ ...f, on: v })} /></>}
            <TextInput label="مبلغ (تومان)" ltr digits value={f.amount} onValue={(v) => setF({ ...f, amount: v })} error={over ? `موجودی این بخش ${toman(limit)} است` : undefined} />
          </div>
          {toOther && <div className="stack-sm">
            {!!payees.data?.length && <Select label="گیرنده‌های قبلی" value="" placeholder="انتخاب کنید یا شبای تازه بنویسید" onValue={(v) => { const p = payees.data!.find((y) => y.iban === v); setF({ ...f, iban: v, name: p?.name ?? "" }); }} options={payees.data.map((p) => [p.iban, `${p.name ?? "—"} — …${fa(p.iban.slice(-4))}`])} />}
            <div className="row" style={{ alignItems: "flex-end" }}><div style={{ width: 340, maxWidth: "100%" }}><TextInput label="شبای گیرنده" ltr value={f.iban} onValue={(v) => setF({ ...f, iban: v })} /></div><Button variant="outline" busy={check.busy} disabled={f.iban.trim().length < 24} onClick={() => check.run(f.iban)}>پرسیدن نام از بانک</Button></div>
            <ErrorBanner error={check.error} />
            {who && <Banner tone={who.own?.on_platform ? "danger" : who.company ? "warning" : "success"}>{who.own?.on_platform ? "این حساب خود صندوق در سامانه است؛ «انتقال بین حساب‌های صندوق» را انتخاب کنید." : <>به نام {who.owners.join("، ") || "—"}{who.bank ? ` — ${who.bank}` : ""}.{who.company && ` این حساب برای شرکت «${who.company}» ثبت شده است؛ تسهیلات را از صفحه‌ی درخواست آن پرداخت کنید.`}</>}</Banner>}
            {who && <TextInput label="نام گیرنده" value={f.name} onValue={(v) => setF({ ...f, name: v })} />}
          </div>}
          <TextArea label={f.kind === "out" ? "بابت" : "دلیل"} value={f.reason} onValue={(v) => setF({ ...f, reason: v })} />
          {(f.kind === "out" || rec) && <>
            <TextInput label="شماره‌ی سند یا فاکتور (اختیاری)" value={f.reference} onValue={(v) => setF({ ...f, reference: v })} />
            <div className="row"><span className="grow">{f.doc ? f.doc.name : toOther || rec ? "سند (فاکتور، نامه یا صورت‌حساب بانک)" : "سند (اختیاری)"}</span><StaffUpload urlPath="/admin/fund-transfers/upload-url" completePath="/admin/fund-transfers/upload-complete" label={f.doc ? "تعویض سند" : "بارگذاری سند"} onUploaded={(id, file) => setF((v) => v && { ...v, doc: { id, name: file.name } })} /></div>
          </>}
          <div className="row"><Button busy={act.busy} disabled={!ready} onClick={() => act.run("برای تأیید مدیر مالی فرستاده شد", "/admin/fund-transfers", body())}>فرستادن برای تأیید</Button><Button variant="ghost" onClick={() => setF(null)}>انصراف</Button></div>
        </div>
      </Card>}
      <Tabs tabs={[["open", "در جریان"], ["done", "پایان‌یافته"]]} value={view} onChange={setView} />
      {list.data && !list.data.length && <Card><Empty title={view === "open" ? "انتقالی در جریان نیست" : "هنوز انتقالی انجام نشده است"} /></Card>}
      {list.data?.map((t) => {
        const mine = t.prepared_by === me?.id, sum = <span>{KIND_FA[t.kind]} — {toman(t.amount)}{t.payee_name ? ` به ${t.payee_name}` : ""}</span>;
        const short = t.status === "prepared" && t.pocket === "wallet" && (t.kind === "out" || t.kind === "record_out") && BigInt(t.amount) > BigInt(x.investors.free);
        return (
          <Card key={t.id} highlight={(t.status === "prepared" && can("fund.transferApprove") && !mine) || (t.status === "approved" && can("fund.transfer"))} title={<span className="row">{KIND_FA[t.kind]} {fa(t.no)} <Chip tone={STATUS_FA[t.status][1]}>{STATUS_FA[t.status][0]}</Chip>{t.kind === "internal" && t.status === "completed" && !t.arrived_at && <Chip tone="warning">هنوز به حساب مقصد نرسیده</Chip>}</span>} action={<b className="num">{toman(t.amount)}</b>}>
            <div className="stack">
              <KV rows={[...(t.payee_iban ? [["گیرنده", <span key="p">{t.payee_name} <span className="ltr t-small">{t.payee_iban}</span>{t.payee_bank ? ` — ${t.payee_bank}` : ""}</span>]] as [string, React.ReactNode][] : []), ...(t.payee_iban && t.payee_owners.length && t.payee_owners.join("، ") !== t.payee_name ? [["صاحب حساب طبق بانک", t.payee_owners.join("، ")] as [string, string]] : []),
                ...(t.kind === "out" || t.kind === "record_out" ? [["از بخش", POCKET_FA[t.pocket]] as [string, string]] : []), ...(t.from_title ? [["از حساب", t.from_title] as [string, string]] : []), ...(t.kind === "record_in" ? [["به حساب", t.to_title ?? "—"] as [string, string]] : []), ...(t.happened_on ? [["تاریخ در بانک", jdate(t.happened_on)] as [string, string]] : []),
                [t.kind === "out" ? "بابت" : "دلیل", t.reason], ...(t.reference ? [["شماره‌ی سند", t.reference] as [string, string]] : []), ["ثبت", `${t.prepared_name ?? "—"} — ${jdatetime(t.created_at)}`], ...(t.approved_name ? [["تأیید", t.approved_name] as [string, string]] : []), ...(t.bank_reference ? [["کد پیگیری بانک", <span key="b" className="ltr">{t.bank_reference}</span>] as [string, React.ReactNode]] : []),
                ...(t.closed_reason ? [["دلیل پایان", t.fail_reason ?? t.closed_reason] as [string, string]] : [])]} />
              {short && <Banner tone="warning">با این پرداخت، موجودی صندوق از مبلغی که باید برای سرمایه‌گذاران بماند کمتر می‌شود. مبلغ آزاد: {toman(x.investors.free)}</Banner>}
              <div className="row">
                {t.status === "prepared" && can("fund.transferApprove") && !mine && <Button busy={act.busy} onClick={() => act.run("تأیید شد", `/admin/fund-transfers/${t.id}/approve`, {}, { title: "تأیید انتقال", summary: sum })}>تأیید با رمز پیامکی</Button>}
                {t.status === "approved" && can("fund.transfer") && x.transfers_on && <Button busy={act.busy} onClick={() => act.run("به بانک فرستاده شد", `/admin/fund-transfers/${t.id}/send`, {}, { title: "ارسال به بانک", summary: sum })}>ارسال به بانک</Button>}
                {t.has_document && <Button variant="outline" size="sm" busy={file.busy} onClick={() => file.run(t.id)}>دیدن سند</Button>}
                {["prepared", "approved"].includes(t.status) && can("fund.cancel") && why?.id !== t.id && <Button variant="ghost" size="sm" onClick={() => setWhy({ id: t.id, text: "" })}>لغو</Button>}
              </div>
              {t.status === "prepared" && (mine || !can("fund.transferApprove")) && <p className="t-small t-muted">تأیید با مدیر مالی یا مدیر صندوق (نه ثبت‌کننده) است.</p>}
              {why?.id === t.id && <div className="row" style={{ alignItems: "flex-end" }}><div className="grow"><TextInput label="دلیل لغو" value={why.text} onValue={(v) => setWhy({ id: t.id, text: v })} /></div><Button variant="danger" busy={act.busy} disabled={why.text.trim().length < 3} onClick={() => act.run("لغو شد", `/admin/fund-transfers/${t.id}/cancel`, { reason: why.text.trim() })}>لغو انتقال</Button></div>}
            </div>
          </Card>
        );
      })}
    </div>
  );
}
