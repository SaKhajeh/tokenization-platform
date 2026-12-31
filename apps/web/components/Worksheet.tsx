"use client";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useAction, useApi, useQuery, useStepUp, ErrorBanner } from "@tp/client/react";
import { Banner, Button, Card, Check, Chip, KV, Select, TextArea, TextInput, Tracker, fa, jdate, latin, toman, tomanWhole, tomanShort } from "@tp/ui";
import {
  BUYER_FA, COST_FA, COST_HINT, DOC_FA, EMPLOYER_KIND, FEE_MODE, GUARANTEE_TYPES, PREDEFENSE, ROUTE_COSTS, TWO_PARTY, preDefenseDraft, worksheetDocs, worksheetMissing, worksheetSteps,
  type BuyerState, type CostCode, type StepKey, type Worksheet as W,
} from "@tp/domain/worksheets";
import { FilePick } from "@/components/FilePick";
import { useMe } from "@/lib/me";
import { SERVICE_FA, type ServiceKind } from "@/lib/services";

interface View {
  id: string; request_no: string | null; service: ServiceKind; status: string; worksheet: W; amount: string; letter_amount: string | null;
  missing: { key: string; fa: string; step: StepKey }[]; cap: { free: string; max: string } | null;
  limit: { valid_to: string; ceilings: any; available: string } | null;
  buyer: { state: BuyerState; org_id: string | null; name: string | null; facility_ceiling: string | null; facility_left?: string } | null;
  issues: { key: string | null; msg: string; done: boolean; stage: string }[]; submitted_at: string | null;
  settles?: { request_no: string | null; amount: string } | null;
  outcome: { visit: { date: string | null; reused: boolean } | null; predefense: { meeting_on: string; outcome: string } | null;
    committee: { decision: string; approved_amount: string | null; collateral: string[]; commitments: string[]; conditions: string | null; meeting_on: string } | null;
    innov: { approved: boolean; letter_no: string } | null; commitments_signed_at: string | null };
}
const STAGE_FA: Record<string, string> = { submitted: "ارسال", screening: "غربالگری", limitcheck: "بررسی حد طرح", visit: "بازدید", predefense: "پیش‌دفاع", committee: "کمیته (تعیین وثایق)", innov: "تأییدیه‌ی صندوق نوآوری", commitments: "امضای تعهدات", contract: "قرارداد — پیگیری حضوری", tail: "قرارداد و پرداخت", tail_g: "قرارداد و صدور ضمانت‌نامه" };
const OLD_TAIL = ["commitments", "contract"];
const R = (t: string) => { const d = latin(t).replace(/[^\d]/g, ""); return d && d !== "0" ? (BigInt(d) * 10n).toString() : ""; };
const T = (r: string | undefined) => (r ? (BigInt(r) / 10n).toString() : "");

/**
 * The worksheet (doc 09 S21–S24): the fund's form for this service, step by step, saved as a draft and sent by an
 * approver with OTP; then the review stages, items to fix, the committee's decision and the commitments to sign.
 */
export function Worksheet({ id }: { id: string }) {
  const api = useApi();
  const stepUp = useStepUp();
  const { org } = useMe();
  const q = useQuery(org ? `ws:${id}` : null, () => api.get<View>(`/service-requests/${id}/worksheet`));
  const [w, setW] = useState<W>({});
  const [step, setStep] = useState(0);
  const [dirty, setDirty] = useState(false);
  const v = q.data;
  useEffect(() => { if (v) { setW(v.worksheet ?? {}); setDirty(false); } }, [v?.id, v?.status]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = useAction(async () => { await api.put(`/service-requests/${id}/worksheet`, { worksheet: w }); setDirty(false); q.reload(); });
  const submit = useAction(async (idem) => {
    if (dirty) await api.put(`/service-requests/${id}/worksheet`, { worksheet: w });
    await stepUp("POST", `/service-requests/${id}/submit`, {}, { idem, title: "ارسال کاربرگ", summary: <span>{SERVICE_FA[v!.service]}</span> });
    setDirty(false); q.reload();
  });
  const sign = useAction(async (idem) => { await stepUp("POST", `/service-requests/${id}/commitments/sign`, {}, { idem, title: "امضای تعهدات", summary: <span>{SERVICE_FA[v!.service]}</span> }); q.reload(); });
  const invite = useAction(async (idem, mobile: string) => { await api.post(`/service-requests/${id}/buyer-invite`, { mobile }, { idem }); q.reload(); });
  const steps = useMemo(() => (v ? worksheetSteps(v.service) : []), [v?.service]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!v) return <ErrorBanner error={q.error} />;

  const role = org?.my_role ?? "";
  const editable = (v.status === "worksheet" || v.status === "returned") && ["org_admin", "preparer", "approver"].includes(role);
  const canSend = ["org_admin", "approver"].includes(role);
  const set = (patch: Partial<W>) => { setW({ ...w, ...patch }); setDirty(true); };
  const ctx: Ctx = { w, set, ro: !editable, service: v.service, orgId: org?.id ?? "" };
  const key = steps[Math.min(step, steps.length - 1)]?.[0];

  // after sending: the review
  if (!["worksheet", "returned"].includes(v.status)) {
    const stages = ["submitted", "screening", "limitcheck", "visit", ...(v.service !== "guarantee" && PREDEFENSE[v.service as keyof typeof PREDEFENSE] ? ["predefense"] : []), "committee", ...(v.status === "innov" || v.outcome.innov ? ["innov"] : []),
      // requests from before doc 10 sign commitments; since then the contract steps have their own card
      ...(OLD_TAIL.includes(v.status) || v.outcome.commitments_signed_at ? OLD_TAIL : [v.service === "guarantee" ? "tail_g" : "tail"])];
    const at = v.status === "completed" ? stages.length : v.status === "rejected" ? -1 : stages.includes(v.status) ? stages.indexOf(v.status) : stages.length - 1;
    const c = v.outcome.committee;
    return (
      <div className="stack">
        {v.settles && <Banner tone="info">این تسهیلات برای تسویه‌ی {v.settles.request_no} در نظر گرفته شده است: هنگام پرداخت، ابتدا {toman(v.settles.amount)} از همان بدهی تسویه می‌شود و باقی به حساب شما می‌رود.</Banner>}
        <Card title="بررسی صندوق" action={v.status === "rejected" ? <Chip tone="danger">پذیرفته نشد</Chip> : v.status === "completed" ? <Chip tone="success">انجام شد</Chip> : undefined}>
          <Tracker steps={stages.map((s) => (s === "contract" && v.service === "guarantee" ? "صدور ضمانت‌نامه — پیگیری حضوری" : STAGE_FA[s]))} current={at} />
          <KV rows={[["مبلغ درخواست", toman(v.amount)], ["ارسال", jdate(v.submitted_at)], ...(v.outcome.visit ? [["بازدید", v.outcome.visit.reused ? `از بازدید پرونده (${jdate(v.outcome.visit.date)})` : jdate(v.outcome.visit.date)] as [string, string]] : [])]} />
        </Card>
        {c?.decision === "approve" && (
          <Card title="مصوبه‌ی کمیته" highlight={v.status === "commitments"}>
            <KV rows={[["مبلغ مصوب", toman(c.approved_amount)], ["تاریخ جلسه", jdate(c.meeting_on)], ["وثایق تعیین‌شده", c.collateral.join("، ") || "—"], ...(c.conditions ? [["شرایط", c.conditions] as [string, string]] : [])]} />
            {c.commitments.length > 0 && <><div className="t-small t-muted" style={{ marginTop: 8 }}>تعهدات و مدارکی که برای قرارداد می‌آورید</div><ul>{c.commitments.map((x) => <li key={x}>{x}</li>)}</ul></>}
            {v.status === "innov" && <Banner tone="info">مبلغ از سقف آزاد این خدمت بیشتر است؛ درخواست برای تأییدیه‌ی صندوق نوآوری و شکوفایی فرستاده شد.</Banner>}
            {v.status === "commitments" && (canSend
              ? <div className="row" style={{ marginTop: 12 }}><Button busy={sign.busy} onClick={() => sign.run()}>امضای تعهدات</Button><span className="t-small t-muted">با رمز یکبارمصرف.</span></div>
              : <p className="t-small t-muted">امضای تعهدات با مدیر یا تأییدکننده‌ی شرکت است.</p>)}
            {v.outcome.commitments_signed_at && <Banner tone="success">تعهدات در {jdate(v.outcome.commitments_signed_at)} امضا شد. کارشناسان صندوق برای قرارداد{v.service === "guarantee" ? " و صدور ضمانت‌نامه" : ""} با شما هماهنگ می‌کنند.</Banner>}
            <ErrorBanner error={sign.error} />
          </Card>
        )}
        {v.status === "rejected" && <Banner tone="danger">درخواست در این مرحله پذیرفته نشد؛ دلیل در اعلان‌ها آمده است.</Banner>}
      </div>
    );
  }

  const openIssues = v.issues.filter((i) => !i.done);
  return (
    <div className="stack">
      {v.settles && <Banner tone="info">این تسهیلات برای تسویه‌ی {v.settles.request_no} در نظر گرفته شده است: هنگام پرداخت، ابتدا {toman(v.settles.amount)} از همان بدهی تسویه می‌شود و باقی به حساب شما می‌رود.</Banner>}
      {v.status === "returned" && openIssues.length > 0 && (
        <Banner tone="danger"><b>موارد رفع نقص ({fa(openIssues.length)})</b><ul>{openIssues.map((i, n) => <li key={n}>{i.msg}</li>)}</ul>پس از اصلاح، دوباره بفرستید.</Banner>
      )}
      <Banner tone="info">نامه‌ی درخواست: {toman(v.letter_amount)}؛ {v.service === "guarantee" ? "مبلغ ضمانت‌نامه" : "جمع «از محل تسهیلات»"} نباید از آن بیشتر شود. پس از ارسال، درخواست بررسی و برای کمیته و قرارداد آماده می‌شود.</Banner>
      <div className="wizard">
        <aside className="wizard-steps"><Card><ol className="tracker steps-nav">{steps.map(([k, l], j) => (
          <li key={k} className={j < step ? "done" : j === step ? "current" : "todo"}><button type="button" onClick={() => setStep(j)}>{l}</button></li>
        ))}</ol></Card></aside>
        <Card title={`مرحله‌ی ${fa(step + 1)} از ${fa(steps.length)}: ${steps[step]?.[1] ?? ""}`}>
          <div className="stack">
            {key === "company" && <CompanyStep {...ctx} />}
            {key === "detail" && <DetailStep {...ctx} buyer={v.buyer} onInvite={(m) => invite.run(m)} inviteBusy={invite.busy} />}
            {key === "costs" && <CostsStep {...ctx} amount={v.amount} />}
            {key === "targets" && <TargetsStep {...ctx} />}
            {key === "docs" && <DocsStep {...ctx} />}
            {key === "pre" && <PreStep {...ctx} />}
            {key === "review" && (
              <div className="stack">
                <KV rows={[["خدمت", SERVICE_FA[v.service]], ["مبلغ درخواستی", toman(v.amount)], ["نامه‌ی درخواست", toman(v.letter_amount)],
                  ...(v.cap ? [["سقف خدمت", `${tomanShort(v.cap.free)} آزاد؛ تا ${tomanShort(v.cap.max)} با تأییدیه‌ی صندوق نوآوری`] as [string, string]] : []),
                  ...(v.buyer ? [["حد اعتباری خریدار", BUYER_FA[v.buyer.state][0]] as [string, string]] : []), ["وثایق", "پس از بررسی، کمیته تعیین و به شما اعلام می‌کند"]]} />
                {dirty && <Banner tone="warning">تغییرهای ذخیره‌نشده دارید؛ «ذخیره» را بزنید تا فهرست زیر به‌روز شود.</Banner>}
                {v.missing.length > 0 ? (
                  <Banner tone="warning"><b>پیش از ارسال:</b><ul>{v.missing.map((m) => <li key={m.key}><button type="button" className="linklike" onClick={() => setStep(Math.max(0, steps.findIndex((s) => s[0] === m.step)))}>{m.fa}</button></li>)}</ul></Banner>
                ) : <Banner tone="success">کاربرگ کامل است.</Banner>}
                {!v.limit && <Banner tone="info">ارسال پس از صدور یا تمدید حد اعتباری ممکن است.</Banner>}
                {canSend ? <div><Button busy={submit.busy} disabled={v.missing.length > 0 || !v.limit || dirty} onClick={() => submit.run()}>{v.status === "returned" ? "ارسال دوباره" : "ارسال کاربرگ"}</Button></div>
                  : <p className="t-small t-muted">ارسال با مدیر یا تأییدکننده‌ی شرکت و رمز یکبارمصرف است.</p>}
                <ErrorBanner error={submit.error} />
              </div>
            )}
            <hr className="divider" />
            <div className="row-between">
              <Button variant="outline" disabled={step === 0} onClick={() => setStep(step - 1)}>قبلی</Button>
              <div className="row">
                {editable && <Button variant="ghost" busy={save.busy} disabled={!dirty} onClick={() => save.run()}>ذخیره</Button>}
                {step < steps.length - 1 && <Button onClick={async () => { if (dirty && editable) await save.run(); setStep(step + 1); }}>بعدی</Button>}
              </div>
            </div>
            <ErrorBanner error={save.error} />
          </div>
        </Card>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ steps
interface Ctx { w: W; set: (p: Partial<W>) => void; ro: boolean; service: ServiceKind; orgId: string }
const Txt = ({ c, k, label, ltr, area, hint }: { c: Ctx; k: keyof W; label: string; ltr?: boolean; area?: boolean; hint?: ReactNode }) =>
  area ? <TextArea label={label} value={String(c.w[k] ?? "")} onValue={(x) => c.set({ [k]: x } as Partial<W>)} rows={3} disabled={c.ro} hint={hint} />
    : <TextInput label={label} ltr={ltr} value={String(c.w[k] ?? "")} onValue={(x) => c.set({ [k]: x } as Partial<W>)} disabled={c.ro} hint={hint} />;
const Money = ({ c, k, label, hint }: { c: Ctx; k: keyof W; label: string; hint?: string }) =>
  <TextInput label={`${label} (تومان)`} digits value={T(c.w[k] as string | undefined)} onValue={(x) => c.set({ [k]: R(x) } as Partial<W>)} disabled={c.ro} hint={hint ?? (c.w[k] ? toman(c.w[k] as string) : undefined)} />;
const Pick = ({ c, k, label, options }: { c: Ctx; k: keyof W; label: string; options: [string, string][] }) =>
  <Select label={label} value={String(c.w[k] ?? "")} onValue={(x) => c.set({ [k]: x } as Partial<W>)} options={options} placeholder="انتخاب کنید" disabled={c.ro} />;
const H = ({ children }: { children: ReactNode }) => <h3 className="t-h3 sec">{children}</h3>;

function CompanyStep(c: Ctx) {
  if (c.service === "guarantee") return (<>
    <H>رابط شرکت</H>
    <div className="fieldset-grid"><Txt c={c} k="contactName" label="نام رابط شرکت" /><Txt c={c} k="contactMobile" label="شماره‌ی همراه رابط" ltr /><Txt c={c} k="companyPhone" label="شماره‌ی تلفن شرکت" ltr /></div>
    <H>نماینده برای دریافت اصل ضمانت‌نامه</H>
    <div className="fieldset-grid"><Txt c={c} k="repName" label="نام و نام خانوادگی" /><Txt c={c} k="repNc" label="کد ملی" ltr /></div>
    <p className="t-small t-muted">نام، شناسه‌ی ملی، نشانی و وضعیت دانش‌بنیان شرکت از ثبت‌نام آورده می‌شود.</p>
  </>);
  const two = TWO_PARTY.includes(c.service as never);
  return (<>
    <p className="t-small t-muted">اطلاعات مالی، بیمه و مدارک ثبتی از پرونده‌ی اعتباری آورده می‌شود و دوباره پرسیده نمی‌شود.</p>
    <H>طرح</H>
    <div className="fieldset-grid">
      <Txt c={c} k="project" label="نام طرح" /><Txt c={c} k="product" label={c.service === "internal" ? "محصول یا خدمت طرح" : "محصول دانش‌بنیان موضوع طرح"} />
      {!two && <><Txt c={c} k="site" label="نشانی محل تولید یا اجرای طرح" /><Pick c={c} k="ownership" label="وضعیت محل" options={[["rent", "استیجاری"], ["own", "تحت مالکیت شرکت"]]} />
        <Txt c={c} k="area" label="متراژ (متر مربع)" ltr /><Txt c={c} k="capacity" label="ظرفیت تولید فعلی" /><Txt c={c} k="lineType" label="نوع خط تولید" /></>}
    </div>
    {c.service !== "internal" && <Check checked={c.w.ghazal === "yes"} onValue={(x) => c.set({ ghazal: x ? "yes" : "" })} disabled={c.ro}>پروفایل شرکت در سامانه‌ی غزال به‌روز است.</Check>}
  </>);
}

function Rows<K extends string>({ c, list, cols, add }: { c: Ctx; list: keyof W; cols: [K, string][]; add: string }) {
  const rows = ((c.w[list] as Record<string, string>[] | undefined) ?? []);
  const upd = (i: number, k: string, x: string) => c.set({ [list]: rows.map((r, j) => (j === i ? { ...r, [k]: x } : r)) } as Partial<W>);
  return (
    <div className="stack-sm">
      {rows.map((r, i) => (
        <div key={i} className="lrow">
          {cols.map(([k, l]) => <TextInput key={k} label={l} value={r[k] ?? ""} onValue={(x) => upd(i, k, x)} disabled={c.ro} />)}
          {!c.ro && <Button size="sm" variant="ghost" onClick={() => c.set({ [list]: rows.filter((_, j) => j !== i) } as Partial<W>)}>حذف</Button>}
        </div>
      ))}
      {!rows.length && <p className="t-small t-muted">موردی ثبت نشده است.</p>}
      {!c.ro && <div><Button size="sm" variant="outline" onClick={() => c.set({ [list]: [...rows, {}] } as Partial<W>)}>{add}</Button></div>}
    </div>
  );
}

function DetailStep(c: Ctx & { buyer: View["buyer"]; onInvite: (mobile: string) => void; inviteBusy: boolean }) {
  const s = c.service;
  if (s === "guarantee") {
    const bid = c.w.gType === "bid";
    return (<>
      <H>ضمانت‌نامه</H>
      <div className="fieldset-grid"><Pick c={c} k="gType" label="نوع ضمانت‌نامه" options={GUARANTEE_TYPES} />{c.w.gType === "other" && <Txt c={c} k="gTypeOther" label="نوع ضمانت‌نامه را بنویسید" />}
        <Money c={c} k="gAmount" label="مبلغ ضمانت‌نامه" /><Txt c={c} k="gMonths" label="مدت ضمانت‌نامه (ماه)" ltr /></div>
      <H>{bid ? "مناقصه" : "قرارداد"}</H>
      <div className="fieldset-grid"><Txt c={c} k="project" label={bid ? "موضوع مناقصه" : "موضوع قرارداد"} /><Txt c={c} k="contractNo" label={bid ? "شماره‌ی مناقصه یا آگهی (اختیاری)" : "شماره‌ی قرارداد"} ltr />
        {!bid && <><Money c={c} k="contractAmount" label="مبلغ قرارداد" /><Txt c={c} k="changePct" label="درصد مجاز تغییرات مبلغ قرارداد" ltr /></>}</div>
      <H>ذی‌نفع (کارفرما)</H>
      <div className="fieldset-grid"><Txt c={c} k="beneficiary" label="نام ذی‌نفع" /><Txt c={c} k="benNid" label="شناسه‌ی ملی کارفرما" ltr /><Pick c={c} k="benKind" label="نوع شخصیت حقوقی کارفرما" options={EMPLOYER_KIND} /><Txt c={c} k="benPhone" label="شماره‌ی تماس رابط کارفرما" ltr /></div>
      <H>کارمزد و ودیعه</H><Pick c={c} k="feeMode" label="نحوه‌ی پرداخت" options={FEE_MODE} />
      <p className="t-small t-muted">وثایق را کمیته پس از بررسی تعیین و به شما اعلام می‌کند.</p>
    </>);
  }
  if (s === "internal") return (<>
    <Txt c={c} k="goal" label="هدف و نیاز به تسهیلات" area />
    <Txt c={c} k="opPlan" label="برنامه‌ی اجرای طرح" area hint="کارهای اصلی، زمان هر یک و نتیجه‌ی مورد انتظار" />
  </>);
  if (s === "prototype") return (<>
    <Pick c={c} k="goal" label="هدف از تسهیلات" options={[["upgrade", "ارتقای مشخصات فنی محصول"], ["limited", "تولید تعداد محدود برای اخذ تأییدیه یا مجوز"]]} />
    {c.w.goal === "upgrade" && <><H>مقایسه‌ی محصول فعلی و هدف (دست‌کم ۳۰٪ تغییر)</H><Rows c={c} list="spec" cols={[["param", "مشخصه‌ی فنی"], ["current", "فعلی"], ["target", "هدف"]]} add="+ افزودن مشخصه" /></>}
    {c.w.goal === "limited" && <div className="fieldset-grid"><Txt c={c} k="sampleCount" label="تعداد نمونه" ltr /><Txt c={c} k="targetLicense" label="مجوز یا تأییدیه‌ی هدف" /><Txt c={c} k="licenseIssuer" label="مرجع صدور" /><Txt c={c} k="opPlan" label="برنامه‌ی عملیاتی (خلاصه)" area /></div>}
  </>);
  if (s === "preindustrial") return (<>
    <Txt c={c} k="sample" label="شرح نمونه‌ی موجود و وضعیت آن" area />
    <Pick c={c} k="goal" label="هدف پایلوت" options={[["line", "تجهیز خط، آزمون، تولید آزمایشی و بازاریابی"], ["pilot", "تجهیزات ضروری تولید پایلوت"], ["upgrade", "ارتقای مشخصات فنی یا توسعه‌ی محصول"]]} />
    <H>تجهیزات لازم</H><Rows c={c} list="equipment" cols={[["name", "تجهیز و مشخصات"], ["qty", "تعداد"], ["origin", "داخلی/خارجی"]]} add="+ افزودن تجهیز" />
    <div className="fieldset-grid"><Txt c={c} k="trialQty" label="مقدار تولید آزمایشی" /><Txt c={c} k="trialMonths" label="مدت تولید آزمایشی (ماه)" ltr /></div>
    <H>آزمون‌های لازم</H><Rows c={c} list="tests" cols={[["name", "آزمون"], ["lab", "آزمایشگاه یا مرجع"]]} add="+ افزودن آزمون" />
  </>);
  if (s === "industrial") return (<>
    <Pick c={c} k="goal" label="هدف توسعه‌ی خط" options={[["capacity", "افزایش ظرفیت"], ["quality", "افزایش کیفیت"], ["cost", "کاهش بهای تمام‌شده"], ["diversify", "تنوع سبد محصول"]]} />
    <div className="fieldset-grid"><Txt c={c} k="capFrom" label="ظرفیت فعلی" /><Txt c={c} k="capTo" label="ظرفیت هدف" /><Txt c={c} k="capUnit" label="واحد ظرفیت" /></div>
    <H>تجهیزات خط</H><Rows c={c} list="equipment" cols={[["name", "تجهیز و مشخصات"], ["qty", "تعداد"], ["origin", "داخلی/خارجی و کشور سازنده"]]} add="+ افزودن تجهیز" />
    <div className="fieldset-grid"><Txt c={c} k="installSite" label="نشانی محل نصب" /><Pick c={c} k="installReady" label="آمادگی محل" options={[["ready", "آماده‌ی نصب"], ["civil", "نیاز به کار عمرانی (پیوست ۸)"]]} /></div>
    <H>شاخص‌های اقتصادی</H><div className="fieldset-grid"><Txt c={c} k="irr" label="IRR (٪)" ltr /><Money c={c} k="npv" label="NPV" /><Txt c={c} k="payback" label="دوره‌ی بازگشت سرمایه (سال)" ltr /></div>
  </>);
  if (s === "growth") return (<div className="fieldset-grid"><Txt c={c} k="prodFrom" label="تولید فعلی" /><Txt c={c} k="prodTo" label="تولید هدف" /><Txt c={c} k="prodUnit" label="واحد" /></div>);
  if (s === "contract") return <Contracts {...c} />;
  // leasing and istisna: the buyer receives the facility and needs a credit limit
  const b = c.buyer;
  return (<>
    <H>{s === "leasing" ? "خریدار (دریافت‌کننده‌ی تسهیلات)" : "سفارش‌دهنده (خریدار)"}</H>
    <div className="fieldset-grid"><Txt c={c} k="buyerName" label="نام خریدار" /><Txt c={c} k="buyerId" label="شناسه‌ی ملی خریدار" ltr /><Txt c={c} k="buyerActivity" label="موضوع فعالیت خریدار" /><Txt c={c} k="buyerAddress" label="نشانی محل فعالیت خریدار" />
      <Txt c={c} k="buyerNeed" label="دلیل نیاز خریدار به محصول" area />
      <Pick c={c} k="endUser" label="خریدار مصرف‌کننده‌ی نهایی است؟" options={[["yes", "بله"], ["no", "خیر، واسطه یا نماینده‌ی فروش است"]]} />
      <Pick c={c} k="overlap" label="همپوشانی مدیران یا سهامداران فروشنده و خریدار" options={[["no", "ندارد"], ["yes", "دارد"]]} /></div>
    {b && <Banner tone={b.state === "valid" ? "success" : "info"}>
      <b>حد اعتباری خریدار: {BUYER_FA[b.state][0]}</b>{b.name ? ` — ${b.name}` : ""}
      {b.state === "valid" && b.facility_ceiling && <div className="t-small">سقف تسهیلات خریدار: {tomanWhole(b.facility_ceiling)} — مانده: {tomanWhole(b.facility_left ?? b.facility_ceiling)}</div>}
      <div className="t-small">ارسال درخواست وقتی ممکن است که حد اعتباری شما و خریدار هر دو معتبر باشند؛ سقف فروشنده در بررسی طرح لحاظ می‌شود.</div>
      {(b.state === "not_registered" || b.state === "invited") && !c.ro && <BuyerInvite onInvite={c.onInvite} busy={c.inviteBusy} again={b.state === "invited"} />}
    </Banner>}
    {s === "leasing" ? (<>
      <H>پیش‌فاکتور و محصول آماده</H>
      <div className="fieldset-grid"><Txt c={c} k="invoiceDate" label="تاریخ پیش‌فاکتور یا قرارداد" /><Money c={c} k="invoiceAmount" label="مبلغ بدون ارزش افزوده" /><Txt c={c} k="serial" label="شماره‌ی سریال محصول" ltr /><Txt c={c} k="infra" label="نیازهای زیرساختی نصب" /></div>
    </>) : (<>
      <H>وضعیت ساخت</H>
      <div className="fieldset-grid"><Txt c={c} k="progress" label="پیشرفت ساخت (٪)" ltr /><Txt c={c} k="buildStatus" label="شرح وضعیت فعلی" area /></div>
      <H>مراحل ساخت و هزینه‌ی هر مرحله</H><Rows c={c} list="stages" cols={[["name", "شرح مرحله"], ["from", "از ماه"], ["to", "تا ماه"], ["cost", "هزینه (ریال)"]]} add="+ افزودن مرحله" />
    </>)}
  </>);
}

function BuyerInvite({ onInvite, busy, again }: { onInvite: (m: string) => void; busy: boolean; again: boolean }) {
  const [m, setM] = useState("");
  const ok = /^09\d{9}$/.test(latin(m));
  return <div className="row" style={{ alignItems: "end", marginTop: 8 }}><TextInput label="همراه مدیر خریدار" ltr value={m} onValue={setM} /><Button size="sm" variant="outline" busy={busy} disabled={!ok} onClick={() => onInvite(latin(m))}>{again ? "ارسال دوباره‌ی پیامک دعوت" : "ارسال پیامک دعوت"}</Button></div>;
}

function Contracts(c: Ctx) {
  const list = c.w.contracts ?? [];
  const upd = (i: number, k: string, x: string) => c.set({ contracts: list.map((r, j) => (j === i ? { ...r, [k]: x } : r)) });
  return (<>
    <p className="t-small t-muted">برای هر قرارداد مبلغ، پیش‌پرداخت، وصولی و هزینه‌ها را وارد کنید؛ جدول قراردادها باید به تأیید کارفرما برسد (در مدارک).</p>
    {list.map((k, i) => (
      <div key={k.id} className="repeat-row stack-sm">
        <div className="row-between"><b>قرارداد {fa(i + 1)}{k.employer ? ` — ${k.employer}` : ""}</b>{!c.ro && <Button size="sm" variant="ghost" onClick={() => c.set({ contracts: list.filter((_, j) => j !== i) })}>حذف</Button>}</div>
        <div className="fieldset-grid">
          {([["employer", "کارفرما"], ["subject", "موضوع"], ["notify", "تاریخ ابلاغ"], ["prepayDate", "تاریخ دریافت پیش‌پرداخت"], ["months", "مدت اجرا (ماه)"]] as const).map(([f, l]) => <TextInput key={f} label={l} value={k[f] ?? ""} onValue={(x) => upd(i, f, x)} disabled={c.ro} />)}
          {([["amount", "مبلغ قرارداد"], ["prepay", "پیش‌پرداخت"], ["received", "دریافتی تاکنون"], ["spent", "هزینه‌ی انجام‌شده"], ["remaining", "هزینه‌ی باقی‌مانده"]] as const).map(([f, l]) => <TextInput key={f} label={`${l} (تومان)`} digits value={T(k[f])} onValue={(x) => upd(i, f, R(x))} disabled={c.ro} />)}
        </div>
      </div>
    ))}
    {!c.ro && <div><Button variant="outline" onClick={() => c.set({ contracts: [...list, { id: crypto.randomUUID() }] })}>+ افزودن قرارداد</Button></div>}
  </>);
}

function CostsStep(c: Ctx & { amount: string }) {
  const cats = ROUTE_COSTS[c.service as keyof typeof ROUTE_COSTS] ?? [];
  const costs = c.w.costs ?? {};
  const setLine = (p: CostCode, k: "total" | "own", x: string) => c.set({ costs: { ...costs, [p]: { ...(costs[p] ?? {}), [k]: R(x) } } });
  const sum = (k: "total" | "own") => cats.reduce((a, p) => a + BigInt(costs[p]?.[k] || "0"), 0n);
  const tot = sum("total"), own = sum("own");
  return (<>
    <p className="t-small t-muted">مبلغ درخواستی = جمع «از محل تسهیلات»؛ مابقی را شرکت از آورده‌ی خود تأمین می‌کند. جدول هر ردیف با پیش‌فاکتورها در مدارک بارگذاری می‌شود.</p>
    <div className="table-wrap"><table className="table">
      <thead><tr><th>مورد هزینه</th><th>جمع (تومان)</th><th>از آورده (تومان)</th><th>از محل تسهیلات</th></tr></thead>
      <tbody>{cats.map((p) => {
        const t = BigInt(costs[p]?.total || "0"), o = BigInt(costs[p]?.own || "0");
        return <tr key={p}><td>{COST_FA[p]}{COST_HINT[p] && <div className="t-small t-muted">{COST_HINT[p]}</div>}</td>
          <td><TextInput label="" digits value={T(costs[p]?.total)} onValue={(x) => setLine(p, "total", x)} disabled={c.ro} /></td>
          <td><TextInput label="" digits value={T(costs[p]?.own)} onValue={(x) => setLine(p, "own", x)} disabled={c.ro} /></td>
          <td className="num">{toman(t > o ? t - o : 0n)}</td></tr>;
      })}
        <tr className="tot"><td>جمع</td><td className="num">{toman(tot)}</td><td className="num">{toman(own)}</td><td className="num"><b>{toman(c.amount)}</b></td></tr>
      </tbody></table></div>
    {tot > 0n && <p>آورده‌ی شرکت {toman(own)} از {toman(tot)} ({fa(Number((own * 100n) / tot))}٪)</p>}
    <p className="t-small t-muted">وثایق را کمیته پس از بررسی تعیین می‌کند. مبلغ پس از ذخیره با نامه‌ی درخواست و سقف خدمت سنجیده می‌شود.</p>
  </>);
}

function TargetsStep(c: Ctx) {
  const t = c.w.targets ?? {};
  const f = (k: keyof NonNullable<W["targets"]>, l: string, money = false) => <TextInput key={k} label={l} digits={money} ltr={!money} value={money ? T(t[k]) : t[k] ?? ""} onValue={(x) => c.set({ targets: { ...t, [k]: money ? R(x) : x } })} disabled={c.ro} />;
  return (<>
    <p className="t-small t-muted">شاخص‌هایی که برای ارزیابی طرح پیش‌بینی می‌کنید (اختیاری، ولی در پیش‌دفاع به کار می‌آید).</p>
    <div className="fieldset-grid">
      {f("qtyFrom", "مقدار محصول — از")}{f("qtyTo", "به")}{f("salesFrom", "فروش دانش‌بنیان (تومان) — از", true)}{f("salesTo", "به (تومان)", true)}
      {f("jobsFrom", "نیروی کار بیمه‌ای — از")}{f("jobsTo", "به")}{f("capitalFrom", "سرمایه‌ی ثبتی (تومان) — از", true)}{f("capitalTo", "به (تومان)", true)}
    </div>
  </>);
}

function DocsStep(c: Ctx) {
  const list = worksheetDocs(c.service, c.w);
  const docs = c.w.docs ?? {};
  return (<div className="stack">
    {list.map(({ key, optional }) => (
      <div key={key} className="slot">
        <div className="row-between"><div><strong>{DOC_FA[key][0]}</strong>{DOC_FA[key][1] && <div className="t-small t-muted">{DOC_FA[key][1]}</div>}</div>
          {docs[key] ? <Chip tone="success">بارگذاری شد</Chip> : optional ? <Chip>در صورت وجود</Chip> : <Chip tone="warning">لازم</Chip>}</div>
        {!c.ro && <FilePick size="sm" label={docs[key] ? "جایگزینی فایل" : "بارگذاری"} onUploaded={(id) => c.set({ docs: { ...docs, [key]: id } })} />}
      </div>
    ))}
    {c.service !== "guarantee" && <p className="t-small t-muted">اساسنامه، تغییرات ثبتی، صورت‌های مالی، لیست بیمه و گردش حساب از پرونده‌ی اعتباری (معتبر) آورده می‌شوند و دوباره بارگذاری نمی‌شوند.</p>}
  </div>);
}

function PreStep(c: Ctx) {
  const p = c.w.pre ?? {};
  const s = (k: keyof NonNullable<W["pre"]>, l: string, rows: number) => <TextArea key={k} label={l} rows={rows} value={p[k] ?? ""} onValue={(x) => c.set({ pre: { ...p, [k]: x } })} disabled={c.ro} />;
  return (<>
    <p className="t-small t-muted">خلاصه‌ی یک‌صفحه‌ای برای جلسه‌ی پیش‌دفاع؛ از داده‌های همین کاربرگ ساخته می‌شود و شما مرور و تکمیل می‌کنید.</p>
    {!c.ro && <div><Button size="sm" variant="outline" onClick={() => c.set({ pre: { ...p, ...preDefenseDraft(c.service, c.w) } })}>ساخت پیش‌نویس از داده‌ها</Button></div>}
    {s("goal", "هدف از اجرای طرح", 3)}{s("need", "ضرورت اجرای طرح (توجیه اقتصادی، اثر بر تولید، فروش و اشتغال)", 4)}{s("out", "خروجی‌های مورد انتظار", 3)}
    {PREDEFENSE[c.service as keyof typeof PREDEFENSE] === "prototype" && <TextInput label="نام و رشته‌ی کارشناس فنی" value={p.expert ?? ""} onValue={(x) => c.set({ pre: { ...p, expert: x } })} disabled={c.ro} />}
  </>);
}

/** The guarantee form alone, for a guarantee under an active multiple-use contract (doc 10 C11). */
export function GuaranteeUnder({ frameworkId, left, onDone }: { frameworkId: string; left: bigint; onDone: (requestId: string) => void }) {
  const api = useApi();
  const stepUp = useStepUp();
  const { org } = useMe();
  const [w, setW] = useState<W>({});
  const send = useAction(async (idem) => {
    const r = await stepUp<{ id: string }>("POST", `/frameworks/${frameworkId}/guarantees`, { worksheet: w }, { idem, title: "درخواست ضمانت‌نامه", summary: <span>{toman(w.gAmount)}</span> });
    onDone(r.id);
  });
  const c: Ctx = { w, set: (p) => setW((o) => ({ ...o, ...p })), ro: false, service: "guarantee", orgId: org?.id ?? "" };
  const missing = worksheetMissing("guarantee", w);
  const over = !!w.gAmount && BigInt(w.gAmount) > left;
  if (!["org_admin", "approver"].includes(org?.my_role ?? "")) return <Banner tone="info">این درخواست را مدیر یا تأییدکننده‌ی شرکت می‌فرستد.</Banner>;
  return (
    <>
      <Card><CompanyStep {...c} /></Card>
      <Card><DetailStep {...c} buyer={null} onInvite={() => {}} inviteBusy={false} /></Card>
      <Card title="مدارک"><DocsStep {...c} /></Card>
      {over && <Banner tone="danger">مبلغ از مانده‌ی سقف قرارداد ({toman(left)}) بیشتر است.</Banner>}
      {missing.length > 0 && <Banner tone="info">مانده تا ارسال: {missing.map((m) => m.fa).join("، ")}</Banner>}
      <ErrorBanner error={send.error} />
      <div><Button busy={send.busy} disabled={missing.length > 0 || over} onClick={() => send.run()}>ارسال درخواست</Button></div>
    </>
  );
}

const DOC10 = ["contract_draft", "contract_review", "signing", "slots", "slot_pick", "in_person", "activation", "payout", "stages", "stage_review", "stage_approval", "deposit", "issue"];
export const WORKSHEET_STATUSES = [...DOC10, "worksheet", "submitted", "screening", "returned", "limitcheck", "visit", "predefense", "committee", "innov", "commitments", "contract", "completed", "rejected"];
