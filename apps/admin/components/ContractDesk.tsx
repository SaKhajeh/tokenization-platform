"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useAction, useApi, useQuery, useStepUp, ErrorBanner } from "@tp/client/react";
import { Banner, Button, Card, Chip, JalaliDateInput, KV, Select, TextArea, TextInput, fa, jdate, jdatetime, latin, toman, JalaliTextInput } from "@tp/ui";
import { SOURCE_FA, type CollateralItem, type FieldSource } from "@tp/domain/contracts";
import { CollateralInput, R, cleanCollateral, collateralText } from "@/components/CommitteeContract";
import { RepaymentDesk } from "@/components/RepaymentDesk";
import { Changes, TextEditor, type Paragraph, type TextChange, type TextEdit } from "@/components/TextEditor";
import { StageDesk } from "@/components/StageDesk";
import { useStaff } from "@/lib/me";

export interface CField { label: string; source: FieldSource; value: string | string[]; missing: boolean; editable: boolean }
export interface SContract { id: string; contract_no: string; template: string; title: string; role: "main" | "framework"; status: string; version: number; document_id: string | null; collateral: CollateralItem[]; slots: List["slots"]; slot_chosen: number | null; return_note: string | null; prepared_by: string | null; approved_at: string | null; signed_at: string | null; fields: CField[]; versions: { version: number; created_at: string }[]; framework: { id: string; kind: string; ceiling: string; valid_to: string; status: string } | null; text_changes?: TextChange[] | null; text_editors?: string[] }
interface List { status: string; slots: { place: string | null; items: { date: string; from: string; to: string }[] } | null; slot_chosen: number | null; contracts: SContract[] }
export const CONTRACT_FA: Record<string, [string, "neutral" | "warning" | "info" | "success"]> = { draft: ["پیش‌نویس", "neutral"], review: ["در انتظار تأیید", "warning"], published: ["در انتظار تأیید شرکت", "info"], signed: ["با رمز پیامکی تأیید شد", "info"], final: ["نهایی", "success"] };
const ORDER: FieldSource[] = ["party", "manual", "company", "fund", "rows", "request", "calc", "committee", "system"];
const text = (v: string | string[]) => (Array.isArray(v) ? v.join("، ") : v);

/** Downloads a version's Word file; every download is logged. */
export function WordLink({ id, version, children }: { id: string; version?: number; children: React.ReactNode }) {
  const api = useApi();
  const go = useAction(async () => { const r = await api.get<{ url: string }>(`/admin/contracts/${id}/file${version ? `?version=${version}` : ""}`); window.location.href = r.url; });
  return <><button type="button" className="linklike" disabled={go.busy} onClick={() => go.run()}>{children}</button><ErrorBanner error={go.error} /></>;
}

/** This company's text (doc 10 C23): clauses changed or added for one contract, before it is sent for approval. */
function OwnText({ c, onSaved }: { c: SContract; onSaved: () => void }) {
  const api = useApi();
  const q = useQuery(`ctext:${c.id}:${c.version}`, () => api.get<{ revision: number; own: boolean; paragraphs: Paragraph[] }>(`/admin/contracts/${c.id}/text`));
  const act = useAction(async (idem, e: TextEdit | null) => {
    await api.post(`/admin/contracts/${c.id}/text/${e ? "edits" : "reset"}`, { revision: q.data!.revision, ...(e ? { edit: e } : {}) }, { idem });
    q.reload(); onSaved(); return true;
  });
  if (!q.data) return <ErrorBanner error={q.error} />;
  return <section className="stack" aria-label="متن این قرارداد">
    <Banner tone="info">تغییر فقط برای همین شرکت است و تأییدکننده آن را جدا می‌بیند. مبلغ‌ها و تاریخ‌های مصوب قفل است. سامانه برای بازپرداخت طبق قواعد نوع قرارداد عمل می‌کند، نه طبق بندی که اینجا می‌نویسید.</Banner>
    <ErrorBanner error={act.error} />
    <TextEditor paragraphs={q.data.paragraphs} busy={act.busy} onEdit={async (e) => (await act.run(e)) === true} />
    {q.data.own && <div><Button size="sm" variant="ghost" busy={act.busy} onClick={() => act.run(null)}>بازگشت به متن استاندارد</Button></div>}
  </section>;
}

/** The contract builder (doc 10 C7): values by source; the expert fills what the system cannot, then saves a Word version. */
export function ContractEditor({ c, others = [], canEdit, onSaved }: { c: SContract; others?: SContract[]; canEdit: boolean; onSaved: () => void }) {
  const api = useApi();
  const [v, setV] = useState<Record<string, string>>({});
  const [open, setOpen] = useState(false);
  const [own, setOwn] = useState(false);
  const { can } = useStaff();
  useEffect(() => setV({}), [c.version, c.status]);
  const edit = canEdit && c.status === "draft";
  const save = useAction(async (idem) => {
    if (Object.keys(v).length) await api.put(`/admin/contracts/${c.id}`, { values: v });
    await api.post(`/admin/contracts/${c.id}/versions`, {}, { idem });
    onSaved();
  });
  const cur = (f: CField) => v[f.label] ?? text(f.value);
  const missing = c.fields.filter((f) => f.missing && !cur(f).trim());
  // the same guarantor or signatory in the request's other contract: written once, copied here
  const same = Object.fromEntries(missing.filter((f) => f.editable && f.label !== "تعداد صفحات").map((f) => [f.label, text(others.flatMap((o) => o.fields).find((x) => x.label === f.label && !x.missing)?.value ?? "")]).filter(([, x]) => x));
  const groups = ORDER.map((s) => [s, c.fields.filter((f) => f.source === s)] as const).filter(([, l]) => l.length);
  return (
    <Card title={<div><h2 className="t-h3">{c.title}{c.role === "framework" ? " — قرارداد دفعات" : ""}</h2><span className="t-small t-muted ltr">{c.contract_no}</span></div>}
      action={<div className="row"><Link className="linklike" href={`/contracts/${c.id}`} target="_blank">متن و چاپ</Link>{c.version > 0 && <WordLink id={c.id}>فایل Word (نسخه‌ی {fa(c.version)})</WordLink>}<Chip tone={CONTRACT_FA[c.status]?.[1]}>{CONTRACT_FA[c.status]?.[0]}</Chip></div>}>
      <div className="stack">
        {c.return_note && c.status === "draft" && <Banner tone="danger"><b>برای اصلاح برگشت:</b> {c.return_note}</Banner>}
        {c.framework && <KV rows={[["سقف قرارداد دفعات", toman(c.framework.ceiling)], ["اعتبار تا", jdate(c.framework.valid_to)]]} />}
        {c.collateral?.length > 0 && <KV rows={[["وثایق مصوب", c.collateral.map(collateralText).join("، ")]]} />}
        {edit && (missing.length ? <Banner tone="warning">{fa(missing.length)} فیلد خالی است. اگر موردی در این قرارداد نیست، خط تیره (—) بگذارید.</Banner> : <Banner tone="success">همه‌ی فیلدها پر است.</Banner>)}
        {edit && Object.keys(same).length > 0 && <div><Button size="sm" variant="outline" onClick={() => setV({ ...v, ...same })}>آوردن {fa(Object.keys(same).length)} فیلد مشترک از قرارداد دیگر این درخواست</Button></div>}
        {!!c.text_changes?.length && <section className="stack-sm" aria-label="تفاوت با متن استاندارد"><Banner tone="warning">متن این قرارداد برای همین شرکت تغییر کرده است. تفاوت با متن استاندارد «{c.title}»:</Banner><Changes list={c.text_changes} /></section>}
        {groups.map(([s, list]) => {
          const mine = edit ? list.filter((f) => f.editable) : [], rest = edit ? list.filter((f) => !f.editable) : list;
          const blank = mine.filter((f) => !cur(f).trim());
          if (!edit && !open) return null;
          return (
            <section key={s} className="ws-section">
              {(mine.length > 0 || (open && rest.length > 0)) && <div className="row-between"><h3>{SOURCE_FA[s]}</h3>{blank.length > 1 && <Button size="sm" variant="ghost" onClick={() => setV({ ...v, ...Object.fromEntries(blank.map((f) => [f.label, "—"])) })}>خالی‌های این بخش: ندارد (—)</Button>}</div>}
              {mine.length > 0 && <div className="fieldset-grid">{mine.map((f) => /^تاریخ/.test(f.label) && f.source !== "rows" ? <JalaliTextInput key={f.label} label={f.label} value={cur(f)} onValue={(x) => setV({ ...v, [f.label]: x })} missing={!cur(f).trim()} /> : <TextInput key={f.label} label={f.label} value={cur(f)} onValue={(x) => setV({ ...v, [f.label]: x })} aria-invalid={!cur(f).trim() || undefined} hint={f.source === "rows" ? "چند مقدار را با ویرگول جدا کنید" : f.label === "تعداد صفحات" ? "نسخه‌ی Word را بسازید، صفحه‌ها را بشمارید و دوباره ذخیره کنید" : undefined} />)}</div>}
              {open && rest.length > 0 && <KV rows={rest.map((f) => [f.label, text(f.value) || "—"])} />}
            </section>
          );
        })}
        <div className="row">
          {edit && <Button busy={save.busy} onClick={() => save.run()}>{c.version ? "ذخیره و ساخت نسخه‌ی تازه" : "ذخیره و ساخت نسخه‌ی Word"}</Button>}
          {edit && can("contract.text") && <Button size="sm" variant="outline" onClick={() => setOwn(!own)}>{own ? "بستن متن" : "تغییر بندهای این قرارداد"}</Button>}
          <Button size="sm" variant="ghost" onClick={() => setOpen(!open)}>{open ? "بستن مقدارهای خودکار و قفل" : "دیدن مقدارهای خودکار و قفل"}</Button>
          {c.versions.length > 1 && <span className="t-small t-muted">نسخه‌ها: {c.versions.map((x, i) => <span key={x.version}>{i ? "، " : ""}<WordLink id={c.id} version={x.version}>{fa(x.version)}</WordLink></span>)}</span>}
        </div>
        <ErrorBanner error={save.error} />
        {edit && own && <OwnText c={c} onSaved={onSaved} />}
      </div>
    </Card>
  );
}

const complete = (cs: SContract[]) => cs.length > 0 && cs.every((c) => c.version > 0 && !c.fields.some((f) => f.missing));
/** The credit manager's decision on the contracts (never the preparer). */
export function ContractDecision({ path, preparedByMe, onDone }: { path: string; preparedByMe: boolean; onDone: (m: string) => void }) {
  const api = useApi();
  const [note, setNote] = useState("");
  const go = useAction(async (idem, decision: "approve" | "return") => { await api.post(path, { decision, ...(decision === "return" ? { note: note.trim() } : {}) }, { idem }); onDone(decision === "approve" ? "قرارداد تأیید و برای شرکت فرستاده شد" : "برای اصلاح برگشت"); });
  return (
    <Card title="تأیید قرارداد" highlight>
      <div className="stack">
        {preparedByMe ? <Banner tone="warning">این قرارداد را خود شما تهیه کرده‌اید؛ تأیید با همکار دیگری است.</Banner> : <>
          <p className="t-small t-muted">متن و فایل Word هر قرارداد را بخوانید. با تأیید، همین نسخه بدون تغییر برای شرکت فرستاده می‌شود تا با رمز پیامکی تأیید کند.</p>
          <TextArea label="برای برگشت: چه چیزی باید اصلاح شود؟" rows={2} value={note} onValue={setNote} />
          <ErrorBanner error={go.error} />
          <div className="row"><Button busy={go.busy} onClick={() => go.run("approve")}>تأیید و ارسال به شرکت</Button><Button variant="outline" busy={go.busy} disabled={note.trim().length < 3} onClick={() => go.run("return")}>برگشت برای اصلاح</Button></div>
        </>}
      </div>
    </Card>
  );
}
export function InPerson({ path, proposed, when, onDone }: { path: string; proposed: CollateralItem[]; when?: string; onDone: (m: string) => void }) {
  const api = useApi();
  const [got, setGot] = useState<CollateralItem[]>(proposed);
  const go = useAction(async (idem) => { await api.post(path, { received: cleanCollateral(got) }, { idem }); onDone("امضای حضوری ثبت شد"); });
  return (
    <Card title="امضای حضوری و تحویل وثایق" highlight>
      <div className="stack">
        {when && <Banner tone="info">قرار: {when}</Banner>}
        <CollateralInput value={got} onValue={setGot} label="آنچه تحویل گرفته شد (در دفتر تضامین ثبت می‌شود)" />
        <ErrorBanner error={go.error} />
        <div><Button busy={go.busy} onClick={() => go.run()}>قرارداد امضا و وثایق تحویل شد</Button></div>
      </div>
    </Card>
  );
}

const HOURS = Array.from({ length: 8 }, (_, i) => `${String(8 + i).padStart(2, "0")}:00`);
/** Two to four times for a signing in person: of a request's contracts, or of an addendum. */
export function Slots({ path, onDone }: { path: string; onDone: (m: string) => void }) {
  const api = useApi();
  const [place, setPlace] = useState("دفتر صندوق");
  const [s, setS] = useState([{ date: "", from: "10:00", to: "11:00" }, { date: "", from: "10:00", to: "11:00" }]);
  const go = useAction(async (idem) => { await api.post(path, { slots: s, place: place.trim() || null }, { idem }); onDone("زمان‌ها برای شرکت فرستاده شد"); });
  const upd = (i: number, p: Partial<(typeof s)[0]>) => setS(s.map((x, j) => (j === i ? { ...x, ...p } : x)));
  return (
    <Card title="پیشنهاد زمان امضای حضوری" highlight>
      <div className="stack">
        <p className="t-small t-muted">۲ تا ۴ زمان در روزهای کاری آینده (نه پنجشنبه، جمعه و تعطیلات صندوق)؛ شرکت یکی را انتخاب می‌کند.</p>
        <TextInput label="محل" value={place} onValue={setPlace} />
        {s.map((x, i) => (
          <div key={i} className="slot-row">
            <JalaliDateInput label={`تاریخ ${fa(i + 1)}`} value={x.date} onValue={(v) => upd(i, { date: v })} />
            <Select label="از" value={x.from} options={HOURS.slice(0, -1).map((h) => [h, fa(h)])} onValue={(v) => upd(i, { from: v, to: x.to > v ? x.to : HOURS[HOURS.indexOf(v) + 1] })} />
            <Select label="تا" value={x.to} options={HOURS.filter((h) => h > x.from).map((h) => [h, fa(h)])} onValue={(v) => upd(i, { to: v })} />
            {s.length > 2 && <Button size="sm" variant="ghost" onClick={() => setS(s.filter((_, j) => j !== i))}>حذف</Button>}
          </div>
        ))}
        {s.length < 4 && <div><Button size="sm" variant="outline" onClick={() => setS([...s, { date: "", from: "10:00", to: "11:00" }])}>افزودن زمان</Button></div>}
        <ErrorBanner error={go.error} />
        <div><Button busy={go.busy} disabled={s.some((x) => !x.date)} onClick={() => go.run()}>ارسال زمان‌ها به شرکت</Button></div>
      </div>
    </Card>
  );
}

const PAYOUT_FA: Record<string, [string, "warning" | "info" | "success" | "danger" | "neutral"]> = { prepared: ["در انتظار تأیید مالی", "warning"], approved: ["آماده‌ی ارسال", "warning"], sent: ["در راه بانک", "info"], completed: ["پرداخت شد", "success"], failed: ["ناموفق", "danger"], cancelled: ["لغو شد", "neutral"] };
export interface Payout { id: string; request_id: string; request_no?: string; org_name?: string; amount: string; bank_amount: string; settle_amount: string | null; settle_request_id: string | null; settle_no: string | null; iban: string | null; status: string; prepared_by: string; failure: string | null; created_at: string }
/** The payout orders with each person's action: finance manager approves (not the preparer), finance officer sends. */
export function PayoutTable({ rows, reload, link }: { rows: Payout[]; reload: () => void; link?: boolean }) {
  const api = useApi();
  const stepUp = useStepUp();
  const { me, can } = useStaff();
  const act = useAction(async (idem, p: Payout, a: "approve" | "send" | "cancel") => {
    if (a === "cancel") await api.post(`/admin/service-payouts/${p.id}/cancel`, { reason: "لغو توسط واحد مالی" }, { idem });
    else await stepUp("POST", `/admin/service-payouts/${p.id}/${a}`, {}, { idem, title: a === "approve" ? "تأیید دستور پرداخت" : "ارسال به بانک", summary: <span>{p.bank_amount !== "0" && <>{toman(p.bank_amount)} به <span className="ltr">{p.iban}</span></>}{p.settle_amount && <> {toman(p.settle_amount)} بابت تسویه‌ی {p.settle_no}</>}</span> });
    reload();
  });
  return (<>
    <ErrorBanner error={act.error} />
    <div className="table-wrap"><table className="table">
      <thead><tr>{link && <><th>درخواست</th><th>شرکت</th></>}<th>مبلغ</th><th>به حساب</th><th>زمان</th><th>وضعیت</th><th /></tr></thead>
      <tbody>{rows.map((p) => (
        <tr key={p.id}>
          {link && <><td className="ltr"><Link href={`/service-requests/${p.request_id}`}>{p.request_no}</Link></td><td>{p.org_name}</td></>}
          <td className="num">{toman(p.amount)}{p.settle_amount && <div className="t-small">{toman(p.settle_amount)} تسویه‌ی <Link href={`/service-requests/${p.settle_request_id}`} className="ltr">{p.settle_no}</Link></div>}</td><td>{p.iban ? <><span className="ltr">{p.iban}</span>{p.settle_amount && <div className="t-small">{toman(p.bank_amount)}</div>}</> : "بدون واریز بانکی"}</td><td>{jdatetime(p.created_at)}</td>
          <td><Chip tone={PAYOUT_FA[p.status]?.[1]}>{PAYOUT_FA[p.status]?.[0]}</Chip>{p.failure && <div className="t-small field-error">{p.failure}</div>}</td>
          <td><div className="row">
            {p.status === "prepared" && can("srpay.approve") && (p.prepared_by === me?.id ? <span className="t-small t-muted">تأیید با همکار دیگر</span> : <Button size="sm" busy={act.busy} onClick={() => act.run(p, "approve")}>تأیید</Button>)}
            {p.status === "approved" && can("srpay.prepare") && <Button size="sm" busy={act.busy} onClick={() => act.run(p, "send")}>ارسال به بانک</Button>}
            {["prepared", "approved"].includes(p.status) && can("srpay.cancel") && <Button size="sm" variant="ghost" busy={act.busy} onClick={() => act.run(p, "cancel")}>لغو</Button>}
          </div></td>
        </tr>
      ))}</tbody>
    </table></div>
  </>);
}
function Payouts({ id, status, onDone }: { id: string; status: string; onDone: (m: string) => void }) {
  const api = useApi();
  const { can } = useStaff();
  const q = useQuery(`pay:${id}:${status}`, () => api.get<{ due: string; suggested: string; fixed: boolean; purpose: string; stage: number | null; accounts: { id: string; iban: string; bank_name: string | null }[]; loans: { request_id: string; request_no: string; max: string; overdue: string; penalty: string }[]; plan?: { request_id: string; request_no: string | null; amount: string } | null; payouts: Payout[] }>(`/admin/service-requests/${id}/payouts`));
  const [acc, setAcc] = useState("");
  const [amt, setAmt] = useState("");
  const [old, setOld] = useState("");
  const [part, setPart] = useState("");
  const x = q.data;
  useEffect(() => { if (x) { setAcc((a) => a || x.accounts[0]?.id || ""); setAmt((a) => a || (BigInt(x.suggested) / 10n).toString()); if (x.plan) setOld(x.plan.request_id); } }, [x]);
  // approved to settle an older facility: that comes first from every payout (doc 10 C31)
  const plan = x?.plan ?? null;
  const go = useAction(async (idem) => { await api.post(`/admin/service-requests/${id}/payouts`, { bank_account_id: rest > 0n ? acc : null, ...(x!.fixed ? {} : { amount: R(amt) }), ...(loan ? { settle: { request_id: old, amount: cut.toString() } } : {}) }, { idem }); q.reload(); onDone("دستور پرداخت برای تأیید مدیر مالی فرستاده شد"); });
  const gross = BigInt((x?.fixed ? x.due : R(amt)) || "0"), loan = x?.loans.find((l) => l.request_id === old);
  // up to the rial: the few rials that do not show in toman
  const cut = (() => { const v = BigInt(R(part) || "0"); if (!loan) return 0n; for (const m of [BigInt(loan.max), gross]) if (v > m && v - m < 10n) return m; return v; })(), rest = gross - cut;
  const must = plan ? (BigInt(plan.amount) < gross ? BigInt(plan.amount) : gross) : 0n;
  useEffect(() => { if (plan) setPart(((must + 9n) / 10n).toString()); }, [plan?.request_id, must]);
  const badCut = !!loan && (cut <= 0n || cut > BigInt(loan.max) || rest < 0n || cut < must);
  if (!x) return <ErrorBanner error={q.error} />;
  if (status !== "payout" && !x.payouts.length) return null;
  const pick = (rid: string) => { const l = x.loans.find((y) => y.request_id === rid), m = l ? (BigInt(l.max) < gross ? BigInt(l.max) : gross) : 0n; setOld(rid); setPart(l ? ((m + 9n) / 10n).toString() : ""); };
  const open = x.payouts.some((p) => ["prepared", "approved", "sent"].includes(p.status));
  return (
    <Card title={x.purpose === "debt_price" ? "پرداخت بهای خرید دین" : x.stage ? `پرداخت مرحله‌ی ${fa(x.stage)}` : status === "payout" ? "پرداخت مرحله‌ی اول" : "پرداخت‌ها"} highlight={status === "payout"}>
      <div className="stack">
        {x.payouts.length > 0 && <PayoutTable rows={x.payouts} reload={() => { q.reload(); onDone("انجام شد"); }} />}
        {status === "payout" && !open && can("srpay.prepare") && (x.accounts.length || x.loans.length ? <>
          <div className="fieldset-grid">
            <Select label="حساب تأییدشده‌ی شرکت" value={acc} onValue={setAcc} options={x.accounts.map((a) => [a.id, `${a.iban}${a.bank_name ? ` — ${a.bank_name}` : ""}`])} />
            {x.fixed ? <TextInput label={x.stage ? "مبلغ تأییدشده‌ی کارشناس" : "مبلغ طبق قرارداد"} value={toman(x.due)} onValue={() => {}} disabled /> : <TextInput label="مبلغ (تومان)" ltr digits value={amt} onValue={setAmt} hint={`حداکثر ${toman(x.due)} طبق مصوبه و قرارداد`} error={R(amt) && BigInt(R(amt)) > BigInt(x.due) ? "بیش از مبلغ مجاز این مرحله است." : undefined} />}
          </div>
          {plan && <Banner tone="info">این تسهیلات برای تسویه‌ی {plan.request_no} تصویب شده است؛ از این پرداخت دست‌کم {toman(must)} بابت همان بدهی است.</Banner>}
          {x.loans.length > 0 && <>
            <Select label="تسویه‌ی بدهی قبلی شرکت از این پرداخت" value={old} onValue={pick} options={[...(plan ? [] : [["", "نه؛ همه به حساب شرکت"] as [string, string]]), ...x.loans.filter((l) => !plan || l.request_id === plan.request_id).map((l) => [l.request_id, `${l.request_no} — مانده ${toman(l.max)}`] as [string, string])]} />
            {loan && <><TextInput label="مبلغ تسویه (تومان)" ltr digits value={part} onValue={setPart} error={badCut ? must > 0n && cut < must ? `دست‌کم ${toman(must)} طبق مصوبه` : "مبلغ باید حداکثر برابر مانده‌ی بدهی و مبلغ این پرداخت باشد." : undefined} />
              {!badCut && <KV rows={[["بابت بدهی قبلی", toman(cut)], ["واریز به حساب شرکت", toman(rest)]]} />}</>}
          </>}
          <ErrorBanner error={go.error} />
          <div><Button busy={go.busy} disabled={badCut || (rest > 0n && !acc) || (!x.fixed && (!R(amt) || BigInt(R(amt)) > BigInt(x.due)))} onClick={() => go.run()}>ثبت دستور پرداخت</Button></div>
        </> : <Banner tone="warning">شرکت حساب بانکی تأییدشده ندارد؛ پس از تأیید حساب، پرداخت ممکن است.</Banner>)}
        {status === "payout" && !open && !can("srpay.prepare") && <p className="t-muted">دستور پرداخت را کارشناس مالی ثبت می‌کند.</p>}
      </div>
    </Card>
  );
}

/** Everything after the committee for one request, with the current person's step on top (doc 10 C7–C11). */
export function ContractDesk({ id, status, service, onDone }: { id: string; status: string; service: string; onDone: (m: string) => void }) {
  const api = useApi();
  const stepUp = useStepUp();
  const { me, can } = useStaff();
  const q = useQuery(`contracts:${id}:${status}`, () => api.get<List>(`/admin/service-requests/${id}/contracts`));
  const [gno, setGno] = useState("");
  const done = (m: string) => { q.reload(); onDone(m); };
  const submit = useAction(async (idem) => { await api.post(`/admin/service-requests/${id}/contracts/submit`, {}, { idem }); done("برای تأیید مدیر اعتبارات فرستاده شد"); });
  const activate = useAction(async (idem, f: string) => { await stepUp("POST", `/admin/frameworks/${f}/activate`, {}, { idem, title: "فعال‌سازی قرارداد دفعات" }); done("قرارداد دفعات فعال شد"); });
  const issue = useAction(async (idem) => { await api.post(`/admin/service-requests/${id}/guarantee/issue`, { guarantee_no: gno.trim() }, { idem }); done("ضمانت‌نامه صادر شد"); });
  const x = q.data;
  if (!x) return <ErrorBanner error={q.error} />;
  const cs = x.contracts;
  const fw = cs.find((c) => c.framework)?.framework;
  const chosen = x.slots && x.slot_chosen !== null ? x.slots.items[x.slot_chosen] : null;
  const draft = can("contract.draft");
  const WAIT: Record<string, string> = { signing: "منتظر تأیید شرکت با رمز پیامکی", slot_pick: "منتظر انتخاب زمان توسط شرکت", deposit: "منتظر پرداخت ودیعه و کارمزد توسط شرکت" };
  return (
    <>
      {WAIT[status] && <Banner tone="info">{WAIT[status]}{status === "slot_pick" && x.slots ? `: ${x.slots.items.map((s) => `${jdate(s.date)} ساعت ${fa(s.from)}`).join("، ")}` : ""}</Banner>}
      {status === "contract_draft" && draft && (
        <Card title="تنظیم قرارداد" highlight>
          <p className="t-small t-muted">فیلدهای خالی هر قرارداد را پر کنید، نسخه‌ی Word بسازید و برای تأیید مدیر اعتبارات بفرستید.</p>
          <ErrorBanner error={submit.error} />
          <Button busy={submit.busy} disabled={!complete(cs)} onClick={() => submit.run()}>ارسال برای تأیید</Button>
          {!complete(cs) && <p className="t-small t-muted">هر قرارداد باید کامل باشد و دست‌کم یک نسخه داشته باشد.</p>}
        </Card>
      )}
      {status === "contract_review" && can("contract.approve") && <ContractDecision path={`/admin/service-requests/${id}/contracts/decision`} preparedByMe={cs.some((c) => c.prepared_by === me?.id || !!c.text_editors?.includes(me?.id ?? ""))} onDone={done} />}
      {status === "slots" && draft && <Slots path={`/admin/service-requests/${id}/slots`} onDone={done} />}
      {status === "in_person" && draft && <InPerson path={`/admin/service-requests/${id}/in-person`} proposed={cs[0]?.collateral ?? []} when={chosen ? `${jdate(chosen.date)}، ساعت ${fa(chosen.from)} تا ${fa(chosen.to)}${x.slots?.place ? ` — ${x.slots.place}` : ""}` : undefined} onDone={done} />}
      {status === "activation" && fw && (
        <Card title="فعال‌سازی قرارداد دفعات" highlight>
          <KV rows={[["نوع", fw.kind === "services" ? "خدمات مالی به دفعات" : "ضمانت‌نامه به دفعات"], ["سقف", toman(fw.ceiling)], ["اعتبار تا", jdate(fw.valid_to)]]} />
          <ErrorBanner error={activate.error} />
          {can("contract.activate") ? <div style={{ marginTop: 12 }}><Button busy={activate.busy} onClick={() => activate.run(fw.id)}>فعال‌سازی با رمز یکبارمصرف</Button></div> : <p className="t-muted">فعال‌سازی با مدیر صندوق است.</p>}
        </Card>
      )}
      {status === "issue" && draft && (
        <Card title="صدور ضمانت‌نامه" highlight>
          <div className="stack">
            <p className="t-small t-muted">شرکت ودیعه و کارمزد را پرداخته است.</p>
            <TextInput label="شماره‌ی ضمانت‌نامه" ltr value={gno} onValue={setGno} />
            <ErrorBanner error={issue.error} />
            <div><Button busy={issue.busy} disabled={gno.trim().length < 2} onClick={() => issue.run()}>ثبت صدور</Button></div>
          </div>
        </Card>
      )}
      {!["guarantee", "debt"].includes(service) && ["payout", "stages", "stage_review", "stage_approval", "completed"].includes(status) && <RepaymentDesk key={status} id={id} onDone={onDone} />}
      {!["guarantee", "debt"].includes(service) && ["payout", "stages", "stage_review", "stage_approval", "completed"].includes(status) && <StageDesk id={id} status={status} onDone={onDone} />}
      {service !== "guarantee" && ["payout", "stages", "stage_review", "stage_approval", "completed"].includes(status) && <Payouts id={id} status={status} onDone={onDone} />}
      {cs.map((c) => <ContractEditor key={c.id} c={c} others={cs.filter((x) => x.id !== c.id)} canEdit={draft && status === "contract_draft"} onSaved={() => done("نسخه‌ی تازه ساخته شد")} />)}
    </>
  );
}
