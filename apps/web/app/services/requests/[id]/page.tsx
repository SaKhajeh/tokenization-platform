"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useAction, useApi, useQuery, useStepUp, ErrorBanner } from "@tp/client/react";
import { Banner, Button, Card, Check, Chip, KV, TextInput, fa, jdate, jdatetime, latin, toman, tomanWhole, tomanShort } from "@tp/ui";
import { Decline } from "@/components/Decline";
import { Shell } from "@/components/Shell";
import { useMe } from "@/lib/me";
import { Worksheet, WORKSHEET_STATUSES } from "@/components/Worksheet";
import { ContractSteps } from "@/components/ContractSteps";
import { Repayments } from "@/components/Repayments";
import { PaymentStages } from "@/components/PaymentStages";
import { DebtPurchase } from "@/components/DebtPurchase";
import { COLLATERAL_FA, REQUEST_FA, SERVICE_FA, type Catalog, type ServiceRequest } from "@/lib/services";

const TOMAN = 10n;
const toRials = (t: string) => { const d = latin(t).replace(/[^\d]/g, ""); return d && d !== "0" ? (BigInt(d) * TOMAN).toString() : null; };
const toToman = (r: string | null) => (r ? (BigInt(r) / TOMAN).toString() : "");

/**
 * A service request (doc 09 S6–S8): the letter (amount and the collateral the company can offer, signed by the
 * signatory), then the limit check, and the options when the limit is short.
 */
export default function RequestPage() {
  const { id } = useParams<{ id: string }>();
  const api = useApi();
  const stepUp = useStepUp();
  const { org } = useMe();
  const k = org?.id ?? null;
  const r = useQuery(k && `sreq:${id}`, () => api.get<ServiceRequest>(`/service-requests/${id}`));
  const cat = useQuery(k && `services:${k}`, () => api.get<Catalog>("/services"));
  const [subject, setSubject] = useState("");
  const [amount, setAmount] = useState("");
  const [coll, setColl] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);
  const d = r.data;
  useEffect(() => { if (d) { setSubject(d.subject ?? ""); setAmount(toToman(d.amount_rials)); setColl(d.collateral_offered ?? []); } }, [d?.id, d?.updated_at]);

  const save = useAction(async () => {
    await api.patch(`/service-requests/${id}`, { subject: subject.trim() || undefined, amount_rials: toRials(amount), collateral_offered: coll });
    setSaved(true); r.reload();
  });
  const sign = useAction(async (idem) => {
    await api.patch(`/service-requests/${id}`, { subject: subject.trim() || undefined, amount_rials: toRials(amount), collateral_offered: coll });
    await stepUp("POST", `/service-requests/${id}/sign`, {}, { idem, title: "امضای نامه‌ی درخواست", summary: <span>{SERVICE_FA[d!.service]} — {toman(toRials(amount)!)}</span> });
    r.reload(); cat.reload();
  });
  const resolve = useAction(async (idem, action: "reduce" | "add_property" | "cancel") => {
    await api.post(`/service-requests/${id}/resolve`, { action }, { idem });
    r.reload(); cat.reload();
  });
  const loans = useQuery(d?.status === "limit_short" && !["guarantee", "debt", "leasing", "istisna"].includes(d.service) && k ? `active-loans:${k}` : null, () => api.get<{ status: string }[]>("/repayments"));

  if (!d) return <Shell title="درخواست"><ErrorBanner error={r.error} /></Shell>;
  const row = cat.data?.services.find((x) => x.service === d.service);
  const max = row?.max_rials ?? row?.cap?.max ?? null;
  const rials = toRials(amount);
  const over = !!(rials && max && BigInt(rials) > BigInt(max));
  const canEdit = d.status === "letter" && ["org_admin", "preparer", "approver"].includes(org?.my_role ?? "");
  const canSign = d.status === "letter" && ["org_admin", "approver"].includes(org?.my_role ?? "");
  const hasLoan = !!loans.data?.some((l) => l.status === "active");
  const canResolve = ["org_admin", "approver"].includes(org?.my_role ?? "");
  const ready = !!rials && coll.length > 0 && subject.trim().length >= 3 && !over;
  const st = REQUEST_FA[d.status] ?? [d.status, "neutral"];

  return (
    <Shell title={SERVICE_FA[d.service]}>
      <div className="stack">
        <ErrorBanner error={save.error ?? sign.error ?? resolve.error ?? cat.error} />
        <Card title={d.request_no ?? "نامه‌ی درخواست"} action={<Chip tone={st[1] as any}>{st[0]}</Chip>}>
          {d.status !== "letter" && (
            <KV rows={[
              ["موضوع", d.subject], ["مبلغ درخواست", d.amount_rials ? toman(d.amount_rials) : "—"],
              ["وثایق قابل ارائه", d.collateral_offered.map((c) => COLLATERAL_FA[c] ?? c).join("، ")],
              ...(d.signed_at ? [["امضا", jdatetime(d.signed_at)] as [string, string]] : []),
              ...(d.limit_capacity ? [["ظرفیت حد اعتباری برای این درخواست", tomanWhole(d.limit_capacity)] as [string, string]] : []),
            ]} />
          )}

          {canEdit && (
            <div className="stack">
              <TextInput label="موضوع طرح یا درخواست" value={subject} onValue={setSubject} />
              <TextInput label="مبلغ درخواستی (تومان)" digits value={amount} onValue={setAmount}
                hint={d.service === "debt" ? "جمع مبلغ اسمی چک‌هایی که می‌خواهید بفروشید؛ مشخصات و تصویر هر چک پس از تعیین نرخ گرفته می‌شود." : max ? `سقف برای شما: ${tomanShort(max)}${row?.cap && d.service !== "guarantee" ? ` · بیش از ${tomanShort(row.cap.free)} با مصوبه‌ی کمیته‌ی نوآوری` : ""}` : undefined}
                error={over ? "مبلغ از سقف این خدمت بیشتر است." : undefined} />
              <div>
                <div className="t-small" style={{ marginBottom: 6 }}>وثایقی که می‌توانید ارائه کنید</div>
                <div className="check-grid">
                  {Object.entries(COLLATERAL_FA).map(([c, l]) => <Check key={c} checked={coll.includes(c)} onValue={(v) => setColl(v ? [...coll, c] : coll.filter((x) => x !== c))}>{l}</Check>)}
                </div>
                <p className="t-small t-muted">نوع و میزان وثیقه را کمیته تعیین می‌کند؛ وثیقه‌ی ملکی ظرفیت حد اعتباری را بیشتر می‌کند.</p>
              </div>
              <div className="letter-preview">
                {`ریاست محترم صندوق پژوهش و فناوری\nبا سلام؛ احتراماً شرکت ${org?.legal_name ?? ""} درخواست ${SERVICE_FA[d.service]} به مبلغ ${rials ? toman(rials) : "…"} برای «${subject || "…"}» را دارد و ${coll.length ? coll.map((c) => COLLATERAL_FA[c]).join("، ") : "…"} را به‌عنوان وثیقه پیشنهاد می‌کند.\nصحت اطلاعات ثبت‌شده در سامانه و غزال را تأیید می‌کنیم.`}
              </div>
              <div className="row">
                <Button variant="secondary" onClick={() => save.run()} busy={save.busy}>ذخیره‌ی پیش‌نویس</Button>
                {canSign ? <Button onClick={() => sign.run()} busy={sign.busy} disabled={!ready}>امضا و ارسال</Button> : <span className="t-small t-muted">امضای نامه با صاحب امضای مجاز (مدیر یا تأییدکننده) است.</span>}
                {saved && <span className="t-small t-muted">ذخیره شد</span>}
                {canResolve && <Button variant="outline" onClick={() => resolve.run("cancel")} busy={resolve.busy}>لغو</Button>}
              </div>
            </div>
          )}
        </Card>

        {d.status === "limit" && (
          <Banner tone="info">
            نامه ثبت شد. صندوق برای شرکت یک بار حد اعتباری تعیین می‌کند؛ <Link href="/case">پرونده‌ی اعتباری</Link> را تکمیل و ارسال کنید. پس از صدور حد، این درخواست خودکار ادامه پیدا می‌کند.
            {canResolve && <div style={{ marginTop: 8 }}><Button size="sm" variant="outline" onClick={() => resolve.run("cancel")} busy={resolve.busy}>لغو درخواست</Button></div>}
          </Banner>
        )}
        {d.status === "limit_short" && (
          <Banner tone="danger">
            حد اعتباری شما برای این درخواست {d.limit_capacity ? tomanWhole(d.limit_capacity) : "کافی نیست"}؛ کمتر از مبلغ درخواست ({d.amount_rials ? toman(d.amount_rials) : "—"}). یکی را انتخاب کنید:
            {canResolve ? (
              <div className="fix-options">
                {d.limit_capacity && BigInt(d.limit_capacity) > 0n && <div className="fix-opt"><strong>مبلغ را به {toman(d.limit_capacity)} کاهش دهید</strong><Button size="sm" onClick={() => resolve.run("reduce")} busy={resolve.busy}>کاهش مبلغ و ادامه</Button></div>}
                {!d.collateral_offered.includes("property") && <div className="fix-opt"><strong>وثیقه‌ی ملکی اضافه کنید</strong><span className="t-small">ظرفیت با وثیقه‌ی ملکی دوباره سنجیده می‌شود.</span><Button size="sm" variant="secondary" onClick={() => resolve.run("add_property")} busy={resolve.busy}>افزودن وثیقه‌ی ملکی</Button></div>}
                {hasLoan && <div className="fix-opt"><strong>برای تسویه‌ی تسهیلات قبلی است؟</strong><span className="t-small">کارشناس صندوق این را بررسی می‌کند؛ اگر چنین باشد، بدهی قبلی دو بار حساب نمی‌شود و درخواست خودکار ادامه پیدا می‌کند. می‌توانید در تیکت هم بنویسید.</span></div>}
                <div className="fix-opt"><strong>اصلاح حد اعتباری</strong><span className="t-small">از کارشناس صندوق بخواهید حد را بازبینی کند؛ پس از اصلاح، درخواست خودکار ادامه پیدا می‌کند.</span><Link className="btn btn-outline btn-sm" href="/tickets">ثبت درخواست پشتیبانی</Link></div>
                <div className="fix-opt"><Button size="sm" variant="outline" onClick={() => resolve.run("cancel")} busy={resolve.busy}>لغو درخواست</Button></div>
              </div>
            ) : <div className="t-small">انتخاب با مدیر یا تأییدکننده‌ی شرکت است.</div>}
          </Banner>
        )}
        {!["guarantee", "debt"].includes(d.service) && ["payout", "stages", "stage_review", "stage_approval", "completed"].includes(d.status) && <Repayments requestId={d.id} key={`loan-${d.status}`} />}
        {!["guarantee", "debt"].includes(d.service) && ["payout", "stages", "stage_review", "stage_approval", "completed"].includes(d.status) && <PaymentStages d={d} reload={() => { r.reload(); cat.reload(); }} />}
        <ContractSteps d={d} reload={() => { r.reload(); cat.reload(); }} />
        {d.status === "fw_check" && <Banner tone="info">کارشناس صندوق مبلغ را با مانده‌ی سقف قرارداد دفعات و حد اعتباری شما می‌سنجد؛ سپس ودیعه و کارمزد را می‌پردازید.</Banner>}
        {d.service === "debt" && !["letter", "limit", "limit_short", "cancelled"].includes(d.status) && <DebtPurchase d={d} reload={() => { r.reload(); cat.reload(); }} />}
        {d.service === "debt" && d.status === "rejected" && <Banner tone="danger">درخواست پذیرفته نشد؛ دلیل در اعلان‌ها آمده است.</Banner>}
        {d.service !== "debt" && WORKSHEET_STATUSES.includes(d.status) && <Worksheet key={d.status} id={d.id} />}

        {d.status === "cancelled" && d.end_reason && <Banner tone="neutral">این درخواست پایان یافت: {d.end_reason}</Banner>}
        <Decline id={d.id} status={d.status} onDone={() => { r.reload(); cat.reload(); }} />
        {d.events && d.events.length > 0 && (
          <Card title="سابقه">
            <ul className="list">{d.events.map((e, i) => <li key={i}><span>{REQUEST_FA[e.to_status]?.[0] ?? e.to_status}</span><span className="t-small t-muted">{jdatetime(e.at)}</span></li>)}</ul>
            <p className="t-small t-muted">ایجاد: {jdate(d.created_at)} · {fa(d.events.length)} رویداد</p>
          </Card>
        )}
      </div>
    </Shell>
  );
}
