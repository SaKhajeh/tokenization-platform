"use client";
import Link from "next/link";
import { useState } from "react";
import { useAction, useApi, useQuery, ErrorBanner } from "@tp/client/react";
import { Banner, Button, Card, Chip, KV, Select, TextArea, TextInput, jdate, latin, toman } from "@tp/ui";
import { Shell } from "@/components/Shell";
import { useMe } from "@/lib/me";

interface Inv { id: string; request_no: string; title: string; summary: string; stage: string; amount_rials: string; status: string; company_note: string | null; decision_note: string | null; decided_at: string | null; created_at: string }
const STAGE_FA: [string, string][] = [["idea", "ایده"], ["prototype", "نمونه‌ی اولیه"], ["pilot", "تولید آزمایشی"], ["sales", "فروش"], ["growth", "توسعه و رشد"]];
const ST: Record<string, [string, string]> = {
  submitted: ["در دست بررسی", "warning"], more_docs: ["مدارک بیشتر لازم است", "danger"], scoring: ["اعتبارسنجی", "info"],
  crowdfunding: ["انتخاب برای تأمین مالی جمعی", "success"], rejected: ["پذیرفته نشد", "neutral"], withdrawn: ["پس گرفته شد", "neutral"],
};

/**
 * Investment (doc 09 D7): the company introduces a project. The fund asks for more, sends it to credit scoring,
 * opens crowdfunding (the tokenised application), or declines.
 */
export default function InvestPage() {
  const api = useApi();
  const { org } = useMe();
  const k = org?.id ?? null;
  const list = useQuery(k && `inv:${k}`, () => api.get<Inv[]>("/investment-requests"));
  const [f, setF] = useState({ title: "", summary: "", stage: "", amount: "" });
  const [answer, setAnswer] = useState("");
  const digits = latin(f.amount).replace(/[^\d]/g, "");
  const create = useAction(async (idem) => {
    await api.post("/investment-requests", { title: f.title.trim(), summary: f.summary.trim(), stage: f.stage, amount_rials: (BigInt(digits) * 10n).toString() }, { idem });
    setF({ title: "", summary: "", stage: "", amount: "" }); list.reload();
  });
  const resubmit = useAction(async (idem, id: string) => { await api.post(`/investment-requests/${id}/resubmit`, { note: answer.trim() }, { idem }); setAnswer(""); list.reload(); });
  const withdraw = useAction(async (idem, id: string) => { await api.post(`/investment-requests/${id}/withdraw`, {}, { idem }); list.reload(); });
  const open = list.data?.find((x) => ["submitted", "more_docs", "scoring"].includes(x.status));
  const canAct = ["org_admin", "preparer", "approver"].includes(org?.my_role ?? "");
  const ok = f.title.trim().length >= 3 && f.summary.trim().length >= 30 && f.stage && digits && digits !== "0";
  return (
    <Shell title="جذب سرمایه">
      <div className="stack">
        <ErrorBanner error={list.error ?? create.error ?? resubmit.error ?? withdraw.error} />
        <Banner tone="info">طرح خود را معرفی کنید. صندوق پس از بررسی ممکن است مدارک بیشتر بخواهد، شرکت را به اعتبارسنجی بفرستد، یا طرح را برای تأمین مالی جمعی (انتشار توکن) انتخاب کند. برای سرمایه‌گذاری در طرح‌های دیگران به <Link href="/opportunities">فرصت‌های سرمایه‌گذاری</Link> بروید.</Banner>
        {list.data?.map((x) => (
          <Card key={x.id} title={`${x.request_no} — ${x.title}`} action={<Chip tone={ST[x.status]?.[1] as any}>{ST[x.status]?.[0] ?? x.status}</Chip>}>
            <KV rows={[["مبلغ", toman(x.amount_rials)], ["مرحله", STAGE_FA.find(([s]) => s === x.stage)?.[1] ?? x.stage], ["ثبت", jdate(x.created_at)], ...(x.decision_note ? [["پیام صندوق", x.decision_note] as [string, string]] : [])]} />
            {x.status === "more_docs" && canAct && (
              <div className="stack" style={{ marginTop: 12 }}>
                <TextArea label="پاسخ شما" hint="مدارک را از طریق پشتیبانی بفرستید و این‌جا توضیح دهید." value={answer} onValue={setAnswer} rows={3} />
                <div><Button onClick={() => resubmit.run(x.id)} busy={resubmit.busy} disabled={answer.trim().length < 5}>ارسال دوباره</Button></div>
              </div>
            )}
            {x.status === "scoring" && <Banner tone="info">برای ادامه، <Link href="/case">پرونده‌ی اعتباری</Link> را تکمیل و ارسال کنید.</Banner>}
            {x.status === "crowdfunding" && <Banner tone="success">تأمین مالی جمعی برای شرکت باز شد. <Link href="/applications/new">درخواست تأمین مالی جمعی</Link></Banner>}
            {["submitted", "more_docs"].includes(x.status) && ["org_admin", "approver"].includes(org?.my_role ?? "") && <div style={{ marginTop: 8 }}><Button size="sm" variant="outline" onClick={() => withdraw.run(x.id)} busy={withdraw.busy}>پس گرفتن درخواست</Button></div>}
          </Card>
        ))}
        {!open && canAct && (
          <Card title="معرفی طرح برای سرمایه‌گذاری">
            <div className="stack">
              <TextInput label="نام طرح" value={f.title} onValue={(v) => setF({ ...f, title: v })} />
              <TextArea label="شرح طرح" hint="محصول، بازار، وضعیت فروش و نیاز سرمایه؛ دست‌کم ۳۰ نویسه." value={f.summary} onValue={(v) => setF({ ...f, summary: v })} rows={5} />
              <Select label="مرحله‌ی طرح" value={f.stage} onValue={(v) => setF({ ...f, stage: v })} options={STAGE_FA} placeholder="انتخاب کنید" />
              <TextInput label="سرمایه‌ی مورد نیاز (تومان)" digits value={f.amount} onValue={(v) => setF({ ...f, amount: v })} hint={digits && digits !== "0" ? toman((BigInt(digits) * 10n).toString()) : undefined} />
              <div><Button onClick={() => create.run()} busy={create.busy} disabled={!ok}>ارسال</Button></div>
            </div>
          </Card>
        )}
      </div>
    </Shell>
  );
}
