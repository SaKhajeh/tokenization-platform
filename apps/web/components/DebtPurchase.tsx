"use client";
import { useState } from "react";
import { useAction, useApi, useQuery, useStepUp, ErrorBanner } from "@tp/client/react";
import { Banner, Button, Card, Chip, JalaliDateInput, KV, TextInput, Tracker, fa, jdate, latin, toman } from "@tp/ui";
import { FilePick } from "@/components/FilePick";
import { DocLink } from "@/components/ContractSteps";
import { useMe } from "@/lib/me";
import type { ServiceRequest } from "@/lib/services";

interface Cheque { id: string; issuer: string; issuer_id: string | null; bank: string; sayad: string; due_on: string; amount: string; image_ids: string[]; status: "draft" | "sent" | "ok" | "fix" | "out" | "collected" | "bounced"; reason: string | null; days: number; price: string | null }
interface Debt { status: string; terms: { ceiling: string; max_months: number; valid_to: string; rate_bps: number | null } | null; approved_amount: string | null; approved_face: string; approved_price: string; contract: { face: string; price: string } | null; cheques: Cheque[] }
export const CHEQUE_FA: Record<string, [string, "neutral" | "info" | "success" | "danger"]> = { draft: ["ثبت شد", "neutral"], sent: ["در بررسی", "info"], ok: ["تأیید شد", "success"], fix: ["نیاز به اصلاح", "danger"], out: ["پذیرفته نشد", "danger"], collected: ["وصول شد", "success"], bounced: ["برگشت خورد", "danger"] };
const EMPTY = { issuer: "", issuer_id: "", bank: "", sayad: "", due_on: "", amount: "", images: [] as string[] };
const digits = (s: string) => latin(s).replace(/\D/g, "");

/** Debt purchase before its contract (doc 10 C9): the terms, the cheques with their price, and what the expert returned. */
export function DebtPurchase({ d, reload }: { d: ServiceRequest; reload: () => void }) {
  const api = useApi();
  const stepUp = useStepUp();
  const { org } = useMe();
  const q = useQuery(org ? `debt:${d.id}:${d.status}` : null, () => api.get<Debt>(`/service-requests/${d.id}/debt`));
  const [f, setF] = useState(EMPTY);
  const [edit, setEdit] = useState<string | null>(null); // null: closed, "": a new cheque, else its id
  const save = useAction(async (idem) => {
    const body = { issuer: f.issuer.trim(), issuer_id: digits(f.issuer_id) || null, bank: f.bank.trim(), sayad: digits(f.sayad), due_on: f.due_on, amount: (BigInt(digits(f.amount) || "0") * 10n).toString(), image_ids: f.images };
    if (edit) await api.put(`/service-requests/${d.id}/cheques/${edit}`, body); else await api.post(`/service-requests/${d.id}/cheques`, body, { idem });
    setEdit(null); setF(EMPTY); q.reload();
  });
  const remove = useAction(async (_k, id: string) => { await api.del(`/service-requests/${d.id}/cheques/${id}`); q.reload(); });
  const send = useAction(async (idem) => { await stepUp("POST", `/service-requests/${d.id}/cheques/send`, {}, { idem, title: "ارسال چک‌ها", summary: <span>{fa(open.length)} چک</span> }); q.reload(); reload(); });
  const x = q.data;
  if (!x) return <ErrorBanner error={q.error} />;
  const role = org?.my_role ?? "";
  const editable = d.status === "cheques" && ["org_admin", "preparer", "approver"].includes(role);
  const canSend = ["org_admin", "approver"].includes(role);
  const open = x.cheques.filter((c) => ["draft", "fix"].includes(c.status));
  const unfixed = x.cheques.some((c) => c.status === "fix" && c.reason);
  const live = x.cheques.filter((c) => c.status !== "out");
  const face = live.reduce((a, c) => a + BigInt(c.amount), 0n), price = live.reduce((a, c) => a + BigInt(c.price ?? "0"), 0n);
  const over = !!x.approved_amount && face > BigInt(x.approved_amount);
  const stages: [string, string[]][] = [["امتیازدهی کارشناس", ["debt_scoring"]], ["کمیته", ["committee"]], ["تعیین نرخ", ["debt_rate"]], ["ثبت چک‌ها", ["cheques"]], ["بررسی چک‌ها", ["cheque_review"]]];
  const i = stages.findIndex(([, s]) => s.includes(d.status));
  const ready = f.issuer.trim().length >= 2 && f.bank.trim().length >= 2 && digits(f.sayad).length === 16 && f.due_on && digits(f.amount) && f.images.length > 0 && [0, 10, 11].includes(digits(f.issuer_id).length);
  return (
    <>
      <Card title="خرید دین">
        {i >= 0 && <Tracker steps={stages.map(([l]) => l)} current={i} />}
        {x.terms && x.approved_amount && <KV rows={[["سقف مصوب (مبلغ اسمی)", toman(x.approved_amount)], ["حداکثر فاصله تا سررسید", `${fa(x.terms.max_months)} ماه`], ["اعتبار شرایط تا", jdate(x.terms.valid_to)], ...(x.terms.rate_bps ? [["نرخ تنزیل", `${fa(String(x.terms.rate_bps / 100).replace(".", "٫"))}٪ ماهانه`] as [string, string]] : [])]} />}
        {x.contract && <Banner tone="success">بهای خرید در قرارداد: {toman(x.contract.price)} برای {toman(x.contract.face)} چک.</Banner>}
      </Card>
      {(x.cheques.length > 0 || editable) && (
        <Card title="چک‌ها" highlight={d.status === "cheques"} action={editable && edit === null ? <Button size="sm" onClick={() => { setF(EMPTY); setEdit(""); }}>افزودن چک</Button> : undefined}>
          <div className="stack">
            {unfixed && <Banner tone="danger">چک‌های برگشتی را اصلاح کنید و دوباره بفرستید.</Banner>}
            {x.cheques.length > 0 && <ul className="list">{x.cheques.map((c) => (
              <li key={c.id} style={{ alignItems: "flex-start" }}>
                <span className="grow">
                  <b>{c.issuer}</b> — {toman(c.amount)}
                  <span className="v2-item-s">{c.bank} · صیاد <span className="ltr">{fa(c.sayad)}</span> · سررسید {jdate(c.due_on)}{c.price && !x.contract ? ` · بهای امروز ${toman(c.price)}` : ""}</span>
                  {c.status === "bounced" && <span className="v2-item-s">کارشناس صندوق برای این چک با شما تماس می‌گیرد.</span>}
                  {c.reason && <span className="field-error">{c.reason}</span>}
                  <span className="row" style={{ gap: 12 }}>{c.image_ids.map((id, n) => <DocLink key={id} id={id}>تصویر{c.image_ids.length > 1 ? ` ${fa(n + 1)}` : ""}</DocLink>)}
                    {editable && ["draft", "fix"].includes(c.status) && <button type="button" className="linklike" onClick={() => { setF({ issuer: c.issuer, issuer_id: c.issuer_id ?? "", bank: c.bank, sayad: c.sayad, due_on: c.due_on, amount: (BigInt(c.amount) / 10n).toString(), images: c.image_ids }); setEdit(c.id); }}>ویرایش</button>}
                    {editable && c.status === "draft" && <button type="button" className="linklike" onClick={() => remove.run(c.id)}>حذف</button>}</span>
                </span>
                <Chip tone={c.status === "fix" && !c.reason ? "neutral" : CHEQUE_FA[c.status][1]}>{c.status === "fix" && !c.reason ? "اصلاح شد" : CHEQUE_FA[c.status][0]}</Chip>
              </li>
            ))}</ul>}
            {!x.cheques.length && edit === null && <p className="t-muted">هر چک را با مشخصات و تصویر روی آن (و پشت، در صورت ظهرنویسی) ثبت کنید.</p>}
            {edit !== null && (
              <div className="repeat-row stack">
                <div className="fieldset-grid">
                  <TextInput label="صادرکننده‌ی چک" value={f.issuer} onValue={(v) => setF({ ...f, issuer: v })} />
                  <TextInput label="شناسه یا کد ملی صادرکننده (اختیاری)" ltr digits value={f.issuer_id} onValue={(v) => setF({ ...f, issuer_id: v })} />
                  <TextInput label="بانک" value={f.bank} onValue={(v) => setF({ ...f, bank: v })} />
                  <TextInput label="شناسه‌ی صیادی (۱۶ رقم)" ltr digits value={f.sayad} onValue={(v) => setF({ ...f, sayad: v })} error={f.sayad && digits(f.sayad).length > 16 ? "بیش از ۱۶ رقم" : undefined} />
                  <JalaliDateInput label="سررسید" value={f.due_on} onValue={(v) => setF({ ...f, due_on: v })} />
                  <TextInput label="مبلغ (تومان)" ltr digits value={f.amount} onValue={(v) => setF({ ...f, amount: v })} hint={digits(f.amount) ? toman((BigInt(digits(f.amount)) * 10n).toString()) : undefined} />
                </div>
                <div className="row"><span>تصویر چک</span>{f.images.length > 0 && <Chip tone="success">{fa(f.images.length)} تصویر</Chip>}{f.images.length < 4 && <FilePick size="sm" label={f.images.length ? "افزودن تصویر" : "بارگذاری تصویر"} onUploaded={(id) => setF((o) => ({ ...o, images: [...o.images, id] }))} />}{f.images.length > 0 && <Button size="sm" variant="ghost" onClick={() => setF({ ...f, images: [] })}>پاک کردن تصویرها</Button>}</div>
                <ErrorBanner error={save.error} />
                <div className="row"><Button busy={save.busy} disabled={!ready} onClick={() => save.run()}>ذخیره‌ی چک</Button><Button variant="ghost" onClick={() => setEdit(null)}>انصراف</Button></div>
              </div>
            )}
            {live.length > 0 && !x.contract && <KV rows={[["جمع مبلغ اسمی", toman(face)], ...(price > 0n ? [["بهای تقریبی امروز", toman(price)] as [string, string]] : [])]} />}
            {over && <Banner tone="danger">جمع چک‌ها از سقف مصوب بیشتر است.</Banner>}
            <ErrorBanner error={remove.error ?? send.error} />
            {editable && open.length > 0 && edit === null && (canSend
              ? <div><Button busy={send.busy} disabled={unfixed || over} onClick={() => send.run()}>ارسال چک‌ها برای بررسی</Button><p className="t-small t-muted">بهای قطعی در قرارداد نوشته می‌شود و به روزهای مانده تا سررسید بستگی دارد.</p></div>
              : <p className="t-small t-muted">ارسال با مدیر یا تأییدکننده‌ی شرکت است.</p>)}
          </div>
        </Card>
      )}
    </>
  );
}
