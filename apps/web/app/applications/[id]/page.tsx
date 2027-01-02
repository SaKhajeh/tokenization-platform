"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { useAction, useApi, useQuery, useStepUp, ErrorBanner } from "@tp/client/react";
import { Banner, Button, Card, Chip, KV, Status, TextArea, TextInput, Tracker, fa, jdate, latin, toman } from "@tp/ui";
import { APPLICATION, canTransition, type ApplicationStatus } from "@tp/domain/stateMachines";
import { FilePick } from "@/components/FilePick";
import { Shell } from "@/components/Shell";
import { ContractRows, Meeting, SlotPick, type Contract } from "@/components/ContractSteps";
import { Repayments } from "@/components/Repayments";
import { useMe } from "@/lib/me";

interface App { id: string; application_no: string | null; status: string; investment_type: string; service_type?: string; collateral?: string; requested_amount: string; proposed_rate: string; proposed_rate_basis: string; proposed_duration_days: number; proposed_rule: string; use_of_funds: string; repayment_source: string; proposed_guarantees: { type: string; description: string }[]; prepared_by: string | null; submitted_at: string | null; created_at: string; assessment_invoice_id: string | null; document_ids?: string[]; screening: { outcome: string; comment: string | null } | null; applicant_tasks: { id: string; title: string; description: string | null; status: string }[] }
const STAGES = ["ارسال", "غربالگری", "پرداخت کارمزد", "بررسی حد اعتباری", "بررسی دقیق و کمیته", "شرایط نهایی و قرارداد", "توکن‌سازی و پذیره‌نویسی"];
const stage = (s: string) => ({ draft: 0, submitted: 1, resubmitted: 1, screening: 1, returned: 1, awaiting_payment: 2, credit_assessment: 3, due_diligence: 4, committee: 4, approved: 5, approved_with_conditions: 5, terms_negotiation: 5, terms_signed: 6, handed_to_tokenisation: 6, offering_failed: 5, closed: 5 } as Record<string, number>)[s] ?? 0;

/** A-44: application tracker and the preparer → approver submission (FR-APP-2). */
export default function ApplicationPage() {
  const api = useApi();
  const stepUp = useStepUp();
  const { me, org } = useMe();
  const { id } = useParams<{ id: string }>();
  const q = useQuery(org ? `app:${id}` : null, () => api.get<App>(`/applications/${id}`));
  const cs = useQuery(org ? `contracts:${org.id}` : null, () => api.get<Contract[]>("/contracts"));
  const contract = cs.data?.find((c) => c.application_id === id);
  const pick = useAction(async (idem, body: object) => { await api.post(`/applications/${id}/contract/slot`, body, { idem }); cs.reload(); });
  const sign = useAction(async (idem) => { await stepUp("POST", `/applications/${id}/contract/sign`, {}, { idem, title: "تأیید قرارداد", summary: <span>{contract?.title}</span> }); cs.reload(); });
  const [reason, setReason] = useState("");
  const prepare = useAction(async () => { await api.post(`/applications/${id}/request-approval`); q.reload(); });
  const submit = useAction(async (idem) => { await stepUp("POST", `/applications/${id}/submit`, {}, { idem, title: "ارسال درخواست به صندوق", summary: q.data ? <span>درخواست {toman(q.data.requested_amount)}</span> : undefined }); q.reload(); });
  const pay = useAction(async (idem) => { await stepUp("POST", `/invoices/${q.data!.assessment_invoice_id}/pay`, {}, { idem, title: "پرداخت کارمزد درخواست" }); q.reload(); });
  const withdraw = useAction(async () => { await api.post(`/applications/${id}/withdraw`, { reason: reason.trim() }); q.reload(); });
  const a = q.data;
  const tick = useAction(async (_k, t: string) => { await api.patch(`/tasks/${t}`, { status: "done" }); q.reload(); });
  const [ed, setEd] = useState<{ amount: string; use: string; source: string; docs: [string, string][] } | null>(null);
  const fix = useAction(async () => {
    await api.patch(`/applications/${id}`, { requested_amount: (BigInt(latin(ed!.amount).replace(/\D/g, "")) * 10n).toString(), use_of_funds: ed!.use.trim(), repayment_source: ed!.source.trim(), document_ids: [...(q.data!.document_ids ?? []), ...ed!.docs.map((d) => d[0])] });
    setEd(null); q.reload();
  });
  const role = org?.my_role ?? "";
  const single = org?.single_user_mode && org.active_members === 1;

  return (
    <Shell title={a ? `درخواست ${a.application_no ?? "(پیش‌نویس)"}` : "درخواست تأمین مالی"} action={a ? <Status kind="application" value={a.status} /> : null}>
      <div className="stack">
        <Link href="/financing">← بازگشت</Link>
        <ErrorBanner error={q.error} />
        {a && (
          <div className="grid-2" style={{ alignItems: "start" }}>
            <Card><Tracker steps={a.status === "closed" ? [...STAGES.slice(0, 5), "پایان بدون تأمین مالی"] : STAGES} current={stage(a.status)} /></Card>
            <div className="stack">
              {a.status === "offering_failed" && <Banner tone="warning">فرصت شما بدون تأمین مالی بسته شد. صندوق درباره‌ی فرصت تازه یا پایان درخواست تصمیم می‌گیرد؛ کاری از سوی شما لازم نیست.</Banner>}
              {a.status === "closed" && <Banner tone="neutral">این درخواست بدون تأمین مالی پایان یافت و حد اعتباری شما آزاد شد.</Banner>}
              <Repayments requestId={a.id} />
              <Card title="جزئیات">
                <KV rows={[
                  ["وثیقه‌ی پیشنهادی", `${({ cheque: "چک و سفته", mortgage_2: "وثیقه‌ی ملکی درجه ۲", mortgage_1: "وثیقه‌ی ملکی درجه ۱" } as Record<string, string>)[a.collateral ?? "cheque"]}`],
                  ["مبلغ", toman(a.requested_amount)], ["مدت", `${fa(Math.round(a.proposed_duration_days / 30.4))} ماه`],
                  ["نرخ پیشنهادی", `${fa((Number(a.proposed_rate) * 100).toFixed(2).replace(/\.?0+$/, "").replace(".", "٫"))}٪ ${a.proposed_rate_basis === "monthly" ? "ماهانه" : "سالانه"}`],
                  ["قاعده‌ی عدم تکمیل", a.proposed_rule === "all_or_nothing" ? "همه یا هیچ" : "تأمین به میزان جذب‌شده"],
                  ["محل مصرف", a.use_of_funds], ["منبع بازپرداخت", a.repayment_source],
                  ["تضامین", a.proposed_guarantees.map((g) => `${g.type}: ${g.description}`).join("؛ ")], ["تاریخ ارسال", jdate(a.submitted_at)],
                ]} />
              </Card>
              {contract && (
                <Card title="قرارداد" highlight={contract.status === "published" || (contract.status === "signed" && !!contract.slots)}>
                  <ContractRows contracts={[contract]} />
                  <ErrorBanner error={sign.error} />
                  {contract.status === "published" && (["org_admin", "approver"].includes(role) ? <Button busy={sign.busy} onClick={() => sign.run()}>خواندم؛ تأیید با رمز پیامکی</Button> : <p className="t-small t-muted">تأیید با مدیر یا تأییدکننده‌ی شرکت است.</p>)}
                  {contract.status === "signed" && !contract.slots && <Banner tone="info">تأیید شما ثبت شد. کارشناس صندوق چند زمان برای امضای حضوری و تحویل وثایق پیشنهاد می‌دهد.</Banner>}
                  {contract.status === "signed" && contract.slots && (contract.slot_chosen === null
                    ? <><b>زمان امضای حضوری را انتخاب کنید</b><SlotPick slots={contract.slots} busy={pick.busy} onPick={(b) => pick.run(b)} /></>
                    : <><b>قرار امضای حضوری</b><Meeting slots={contract.slots} chosen={contract.slot_chosen} /></>)}
                  <ErrorBanner error={pick.error} />
                </Card>
              )}
              {a.status === "returned" && (
                <Card title="مواردی که صندوق خواسته است" highlight>
                  <div className="stack">
                    {a.screening?.comment && <Banner tone="info">{a.screening.comment}</Banner>}
                    <ul className="list">{a.applicant_tasks.filter((t) => t.status !== "cancelled").map((t) => (
                      <li key={t.id}><span className="grow">{t.title}{t.description && <span className="v2-item-s">{t.description}</span>}</span>
                        {t.status === "done" ? <Chip tone="success">انجام شد</Chip> : ["org_admin", "preparer"].includes(role) ? <Button size="sm" variant="outline" busy={tick.busy} onClick={() => tick.run(t.id)}>انجام شد</Button> : <Chip tone="warning">باز</Chip>}</li>
                    ))}</ul>
                    {["org_admin", "preparer"].includes(role) && (ed ? <>
                      <TextInput label="مبلغ (تومان)" digits value={ed.amount} onValue={(v) => setEd({ ...ed, amount: v })} />
                      <TextArea label="محل مصرف" rows={3} value={ed.use} onValue={(v) => setEd({ ...ed, use: v })} />
                      <TextArea label="منبع بازپرداخت" rows={3} value={ed.source} onValue={(v) => setEd({ ...ed, source: v })} />
                      <div className="row"><span className="grow t-small">{ed.docs.length ? ed.docs.map((d) => d[1]).join("، ") : "مدرک تازه (اختیاری)"}</span><FilePick label="افزودن مدرک" size="sm" onUploaded={(d, f) => setEd((x) => x && { ...x, docs: [...x.docs, [d, f.name]] })} /></div>
                      <div className="row"><Button busy={fix.busy} disabled={!latin(ed.amount).replace(/\D/g, "") || ed.use.trim().length < 10 || ed.source.trim().length < 10} onClick={() => fix.run()}>ذخیره‌ی اصلاحات</Button><Button variant="ghost" onClick={() => setEd(null)}>انصراف</Button></div>
                    </> : <div><Button variant="outline" size="sm" onClick={() => setEd({ amount: (BigInt(a.requested_amount) / 10n).toString(), use: a.use_of_funds, source: a.repayment_source, docs: [] })}>اصلاح درخواست یا افزودن مدرک</Button></div>)}
                    <ErrorBanner error={tick.error ?? fix.error} />
                    <p className="t-small t-muted">پس از انجام همه‌ی موارد، درخواست را دوباره بفرستید.</p>
                  </div>
                </Card>
              )}
              {a.status === "awaiting_payment" && a.assessment_invoice_id && ["org_admin", "approver"].includes(role) && (
                <Card highlight title="کارمزد درخواست"><ErrorBanner error={pay.error} /><Button busy={pay.busy} onClick={() => pay.run()}>پرداخت از موجودی</Button></Card>
              )}
              {["draft", "returned"].includes(a.status) && (
                <Card title="ارسال">
                  <div className="stack">
                    {!a.prepared_by && ["org_admin", "preparer"].includes(role) && <>
                      <p className="t-muted">ابتدا تهیه‌کننده درخواست را برای تأیید می‌فرستد؛ سپس تأییدکننده با رمز یکبارمصرف ارسال می‌کند.</p>
                      <ErrorBanner error={prepare.error} />
                      <Button busy={prepare.busy} onClick={() => prepare.run()}>ارسال برای تأیید</Button>
                    </>}
                    {a.prepared_by && ["org_admin", "approver"].includes(role) && (a.prepared_by !== me?.id || single) && <>
                      <ErrorBanner error={submit.error} />
                      <Button busy={submit.busy} onClick={() => submit.run()}>تأیید و ارسال به صندوق</Button>
                    </>}
                    {a.prepared_by && a.prepared_by === me?.id && !single && <Banner tone="info">درخواست برای تأیید فرستاده شد؛ تأییدکننده‌ی دیگری باید آن را ارسال کند.</Banner>}
                  </div>
                </Card>
              )}
              {canTransition(APPLICATION, a.status as ApplicationStatus, "withdrawn") && !["signed", "final"].includes(contract?.status ?? "") && ["org_admin", "approver"].includes(role) && (
                <Card title="انصراف">
                  <div className="stack">
                    <TextArea label="دلیل انصراف" value={reason} onValue={setReason} rows={2} />
                    <ErrorBanner error={withdraw.error} />
                    <Button variant="danger" busy={withdraw.busy} disabled={reason.trim().length < 3} onClick={() => withdraw.run()}>انصراف از درخواست</Button>
                  </div>
                </Card>
              )}
            </div>
          </div>
        )}
      </div>
    </Shell>
  );
}
