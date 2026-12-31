"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { useAction, useApi, useQuery, ErrorBanner } from "@tp/client/react";
import { Banner, Button, Card, Check, Chip, JalaliDateInput, KV, Select, TextArea, TextInput, Toast, fa, jdate, jdatetime, latin, toman, tomanWhole, tomanShort } from "@tp/ui";
import { BUYER_FA, DOC_FA, FIELD_FA, PREDEFENSE, type BuyerState, type Worksheet } from "@tp/domain/worksheets";
import { facilityLeft } from "@tp/domain/services";
import { Shell } from "@/components/Shell";
import { WorksheetView } from "@/components/WorksheetView";
import { CommitteeContract, type CommitteeContractValue } from "@/components/CommitteeContract";
import { ContractDesk } from "@/components/ContractDesk";
import { EndRequest } from "@/components/EndRequest";
import { SettlesOld, type Settles } from "@/components/SettlesOld";
import { DebtDesk } from "@/components/DebtDesk";
import { useStaff } from "@/lib/me";
import { REQUEST_FA, SERVICE_FA, STAGE_CAP, type FacilityRoute, type ServiceKind } from "@/lib/services";

interface Detail {
  id: string; request_no: string | null; service: ServiceKind; status: string; worksheet: Worksheet; amount: string; letter_amount: string | null; subject: string | null;
  cap: { free: string; max: string } | null; collateral_offered: string[] | null; legal_name: string; national_id: string; approved_amount: string | null;
  buyer: { state: BuyerState; org_id: string | null; name: string | null; facility_ceiling: string | null; facility_left?: string } | null;
  issues: { key: string | null; msg: string; done: boolean; stage: string }[]; submitted_at: string | null; returned_at: string | null;
  review: Record<string, any> | null; limit_staff: { valid_to: string; ceilings: any; available: string; facility_used?: string; ra?: number; re?: number } | null;
  last_case_visit: { visit_date: string; findings: string | null } | null; visit_reuse_months: number; seller_facility_ceiling: string | null;
  events: { from_status: string | null; to_status: string; at: string }[]; files: Record<string, { filename: string; mime: string }>;
  vp: { letter_no: string; mode: "limit" | "specified" } | null;
  settles?: Settles;
}
const OFFERED_FA: Record<string, string> = { cheque: "چک", promissory: "سفته", property: "ملک", bank_guarantee: "ضمانت‌نامه‌ی بانکی", securities: "اوراق بهادار" };
const TAIL = ["contract_draft", "contract_review", "signing", "slots", "slot_pick", "in_person", "activation", "payout", "stages", "stage_review", "stage_approval", "deposit", "issue", "completed"];
const STAGE_FA: Record<string, string> = { screening: "غربالگری", limitcheck: "بررسی حد طرح", visit: "بازدید", predefense: "پیش‌دفاع", committee: "کمیته", innov: "صندوق نوآوری" };
const OUTCOME_FA: Record<string, string> = { pass: "تأیید", return: "برگشت برای رفع نقص", reject: "رد" };
const today = () => new Date(Date.now() + 3.5 * 3600_000).toISOString().slice(0, 10);
const R = (t: string) => { const d = latin(t).replace(/[^\d]/g, ""); return d && d !== "0" ? (BigInt(d) * 10n).toString() : ""; };
const coef = (s: string) => Number(latin(s).replace("٫", "."));

type Issue = { key: string; msg: string };
/** Items to fix, one per field or document: the company sees each one next to it (S21–S22). */
function Issues({ w, value, onValue }: { w: Worksheet; value: Issue[]; onValue: (v: Issue[]) => void }) {
  const keys: [string, string][] = [["", "کلی"], ...(Object.keys(w).filter((k) => FIELD_FA[k as keyof Worksheet]).map((k) => [k, FIELD_FA[k as keyof Worksheet]!] as [string, string])),
    ...Object.keys(w.docs ?? {}).map((k) => [`doc.${k}`, `مدرک: ${DOC_FA[k as keyof typeof DOC_FA]?.[0] ?? k}`] as [string, string])];
  return (
    <div className="stack">
      {value.map((it, i) => (
        <div className="issue-row" key={i}>
          <Select label={`مورد ${fa(i + 1)}`} value={it.key} options={keys} onValue={(v) => onValue(value.map((x, j) => (j === i ? { ...x, key: v } : x)))} />
          <TextInput label="پیام به شرکت" value={it.msg} onValue={(v) => onValue(value.map((x, j) => (j === i ? { ...x, msg: v } : x)))} placeholder="مثلاً تصویر صفحه‌ی مبلغ قرارداد را جایگزین کنید" />
          <Button size="sm" variant="ghost" onClick={() => onValue(value.filter((_, j) => j !== i))}>حذف</Button>
        </div>
      ))}
      <div><Button size="sm" variant="outline" onClick={() => onValue([...value, { key: "", msg: "" }])}>افزودن مورد</Button></div>
    </div>
  );
}

/** One service request through the fund's review (doc 09 S21–S24): the worksheet, the limit, and the stage's action for its role. */
export default function ServiceRequest() {
  const api = useApi();
  const { id } = useParams<{ id: string }>();
  const { can } = useStaff();
  const q = useQuery(`sr:${id}`, () => api.get<Detail>(`/admin/service-requests/${id}`));
  const [toast, setToast] = useState<string | null>(null);
  const [f, setF] = useState({ outcome: "pass", note: "", ra: "", re: "", reason: "", reuse: true, visit_date: today(), findings: "", meeting_on: today(), decision: "approve", approved: "", commitments: "", conditions: "", innovOk: "yes", letter_no: "", rejectReason: "" });
  const [issues, setIssues] = useState<Issue[]>([]);
  const [cc, setCc] = useState<CommitteeContractValue>({ collateral: [], error: null });
  const [fit, setFit] = useState<{ fits: boolean; project_ceiling: string } | null>(null);
  const set = (p: Partial<typeof f>) => setF({ ...f, ...p });
  const post = useAction(async (idem, what: string, body: object, done: string) => {
    const r = await api.post<any>(`/admin/service-requests/${id}/${what}`, body, { idem });
    if (what === "limit-check") setFit({ fits: r.fits, project_ceiling: r.project_ceiling });
    setIssues([]); q.reload(); setToast(done);
  });
  const d = q.data;
  if (!d) return <Shell title="درخواست خدمت"><ErrorBanner error={q.error} /></Shell>;
  const st = d.status === "submitted" ? "screening" : d.status;
  const mine = !!STAGE_CAP[d.status] && can(STAGE_CAP[d.status]);
  const pre = d.service !== "guarantee" && PREDEFENSE[d.service as FacilityRoute];
  const lim = d.limit_staff;
  const rv = d.review ?? {};
  const goodIssues = issues.filter((x) => x.msg.trim().length >= 3).map((x) => ({ key: x.key || null, msg: x.msg.trim() }));
  const reuseOk = !!d.last_case_visit && d.last_case_visit.visit_date >= new Date(Date.parse(`${today()}T00:00:00Z`) - d.visit_reuse_months * 30.44 * 86400_000).toISOString().slice(0, 10);

  const action = (() => {
    if (!mine) return null;
    if (st === "screening" || st === "predefense") return (
      <Card title={st === "screening" ? "غربالگری" : "پیش‌دفاع"} highlight>
        <div className="stack">
          {st === "predefense" && <JalaliDateInput label="تاریخ جلسه‌ی پیش‌دفاع" value={f.meeting_on} onValue={(v) => set({ meeting_on: v })} />}
          <Select label="نتیجه" value={f.outcome} onValue={(v) => set({ outcome: v })} options={[["pass", st === "screening" ? "تأیید و ادامه" : "تأیید و ارسال به کمیته"], ["return", "برگشت برای رفع نقص"], ["reject", "رد درخواست"]]} />
          {f.outcome === "return" && <Issues w={d.worksheet} value={issues} onValue={setIssues} />}
          <TextArea label={f.outcome === "reject" ? "دلیل رد (برای شرکت)" : "یادداشت"} rows={2} value={f.note} onValue={(v) => set({ note: v })} />
          <ErrorBanner error={post.error} />
          <Button busy={post.busy} variant={f.outcome === "reject" ? "danger" : "primary"}
            disabled={(f.outcome === "return" && !goodIssues.length) || (f.outcome === "reject" && f.note.trim().length < 5)}
            onClick={() => post.run(st === "screening" ? "screening" : "predefense", { outcome: f.outcome, note: f.note.trim() || null, ...(f.outcome === "return" ? { issues: goodIssues } : {}), ...(st === "predefense" ? { meeting_on: f.meeting_on } : {}) }, "نتیجه ثبت شد")}>
            {f.outcome === "return" ? `بازگرداندن به شرکت (${fa(goodIssues.length)} مورد)` : "ثبت نتیجه"}
          </Button>
        </div>
      </Card>
    );
    if (st === "limitcheck") return (
      <Card title="بررسی حد طرح" highlight>
        <div className="stack">
          <p className="t-small t-muted">ضریب‌های طرح (Ra و Re، بین ۰ و ۱) روی حد {d.buyer ? "خریدار" : "شرکت"} اعمال می‌شود؛ شرکت ضریب‌ها را نمی‌بیند.</p>
          <div className="fieldset-grid">
            <TextInput label="Ra طرح" ltr value={f.ra} onValue={(v) => set({ ra: v })} placeholder="0.8" />
            <TextInput label="Re طرح" ltr value={f.re} onValue={(v) => set({ re: v })} placeholder="0.7" />
          </div>
          <TextArea label="دلیل ضریب‌ها" rows={2} value={f.reason} onValue={(v) => set({ reason: v })} />
          {fit && !fit.fits && <Banner tone="warning">سقف طرح با این ضریب‌ها {tomanWhole(fit.project_ceiling)} است و از مبلغ درخواست کمتر است. ضریب‌ها را بازبینی کنید یا درخواست را با دلیل رد کنید.</Banner>}
          <ErrorBanner error={post.error} />
          <div className="row">
            <Button busy={post.busy} disabled={!(coef(f.ra) > 0 && coef(f.ra) <= 1 && coef(f.re) > 0 && coef(f.re) <= 1 && f.reason.trim().length >= 5)}
              onClick={() => post.run("limit-check", { ra: coef(f.ra), re: coef(f.re), reason: f.reason.trim() }, "بررسی حد ثبت شد")}>سنجش با حد</Button>
          </div>
          <RejectBox f={f} set={set} run={(r) => post.run("reject", { reason: r }, "درخواست رد شد")} busy={post.busy} />
        </div>
      </Card>
    );
    if (st === "visit") return (
      <Card title="بازدید طرح" highlight>
        <div className="stack">
          {d.last_case_visit && <Check checked={f.reuse && reuseOk} disabled={!reuseOk} onValue={(v) => set({ reuse: v })}>استفاده از بازدید پرونده‌ی اعتباری ({jdate(d.last_case_visit.visit_date)}){reuseOk ? "" : ` — قدیمی‌تر از ${fa(d.visit_reuse_months)} ماه`}</Check>}
          {!(f.reuse && reuseOk) && <>
            <JalaliDateInput label="تاریخ بازدید" value={f.visit_date} onValue={(v) => set({ visit_date: v })} />
            <TextArea label="نتیجه‌ی بازدید" rows={3} value={f.findings} onValue={(v) => set({ findings: v })} />
          </>}
          <ErrorBanner error={post.error} />
          <Button busy={post.busy} disabled={!(f.reuse && reuseOk) && f.findings.trim().length < 5}
            onClick={() => post.run("visit", f.reuse && reuseOk ? { reuse: true } : { visit_date: f.visit_date, findings: f.findings.trim() }, "بازدید ثبت شد")}>
            ثبت بازدید و ارسال به {pre ? "پیش‌دفاع" : "کمیته"}
          </Button>
          <RejectBox f={f} set={set} run={(r) => post.run("reject", { reason: r }, "درخواست رد شد")} busy={post.busy} />
        </div>
      </Card>
    );
    if (st === "committee") {
      const amt = R(f.approved);
      const max = d.service === "debt" ? d.letter_amount ?? "0" : d.amount;
      const over = amt && BigInt(amt) > BigInt(max);
      return (
        <Card title="مصوبه‌ی کمیته" highlight>
          <div className="stack">
            <JalaliDateInput label="تاریخ جلسه" value={f.meeting_on} onValue={(v) => set({ meeting_on: v })} />
            <Select label="تصمیم" value={f.decision} onValue={(v) => set({ decision: v })} options={[["approve", "تصویب"], ["reject", "رد"]]} />
            {f.decision === "approve" ? <>
              <TextInput label="مبلغ مصوب (تومان)" digits ltr value={f.approved} onValue={(v) => set({ approved: v })} hint={`حداکثر ${toman(max)}؛ از حد ${d.buyer ? "خریدار" : "شرکت"} کسر می‌شود.`} error={over ? "بیش از مبلغ درخواست است." : undefined} />
              <CommitteeContract id={d.id} service={d.service} amount={amt} onValue={setCc} />
              <TextArea label="تعهدات و مدارک قرارداد (هر مورد در یک سطر)" rows={4} value={f.commitments} onValue={(v) => set({ commitments: v })} />
              <TextArea label="شرایط (اختیاری)" rows={2} value={f.conditions} onValue={(v) => set({ conditions: v })} />
              {d.cap && amt && BigInt(amt) > BigInt(d.cap.free) && <Banner tone="info">مبلغ از سقف آزاد ({tomanShort(d.cap.free)}) بیشتر است؛ پس از تصویب، تأییدیه‌ی صندوق نوآوری لازم است.</Banner>}
            </> : <TextArea label="دلیل رد (برای شرکت)" rows={2} value={f.note} onValue={(v) => set({ note: v })} />}
            <ErrorBanner error={post.error} />
            {f.decision === "approve" && amt && cc.error && <Banner tone="warning">{cc.error}</Banner>}
            <Button busy={post.busy} variant={f.decision === "reject" ? "danger" : "primary"}
              disabled={f.decision === "approve" ? !amt || !!over || !!cc.error : f.note.trim().length < 5}
              onClick={() => post.run("committee", f.decision === "approve"
                ? { decision: "approve", meeting_on: f.meeting_on, approved_amount: amt, collateral: cc.collateral.slice(0, 10), contract: cc.contract, framework: cc.framework, use_framework: cc.use_framework, commitments: f.commitments.split("\n").map((x) => x.trim()).filter((x) => x.length >= 3), conditions: f.conditions.trim() || null }
                : { decision: "reject", meeting_on: f.meeting_on, note: f.note.trim() }, "مصوبه ثبت شد")}>ثبت مصوبه</Button>
          </div>
        </Card>
      );
    }
    if (st === "innov") return (
      <Card title="تأییدیه‌ی صندوق نوآوری و شکوفایی" highlight>
        <div className="stack">
          <Select label="نتیجه" value={f.innovOk} onValue={(v) => set({ innovOk: v })} options={[["yes", "تأیید شد"], ["no", "تأیید نشد"]]} />
          <TextInput label="شماره‌ی نامه" value={f.letter_no} onValue={(v) => set({ letter_no: v })} />
          <TextArea label="یادداشت" rows={2} value={f.note} onValue={(v) => set({ note: v })} />
          <ErrorBanner error={post.error} />
          <Button busy={post.busy} disabled={!f.letter_no.trim() || (f.innovOk === "no" && f.note.trim().length < 5)}
            onClick={() => post.run("innov", { approved: f.innovOk === "yes", letter_no: f.letter_no.trim(), note: f.note.trim() || null }, "نتیجه ثبت شد")}>ثبت</Button>
        </div>
      </Card>
    );
    if (st === "debt_scoring" || st === "fw_check") return (
      <Card title={st === "fw_check" ? "ضمانت‌نامه ذیل قرارداد دفعات" : "رد درخواست"} highlight={st === "fw_check"}>
        {st === "fw_check" && <>
          <p className="t-small t-muted">مبلغ با مانده‌ی سقف قرارداد دفعات و حد اعتباری شرکت سنجیده و از هر دو کم می‌شود؛ سپس شرکت ودیعه و کارمزد را می‌پردازد.</p>
          <ErrorBanner error={post.error} />
          <div style={{ margin: "10px 0" }}><Button busy={post.busy} onClick={() => post.run("fw-check", {}, "تأیید شد؛ منتظر ودیعه و کارمزد")}>سنجش و تأیید</Button></div>
        </>}
        <RejectBox f={f} set={set} run={(r) => post.run("reject", { reason: r }, "درخواست رد شد")} busy={post.busy} />
      </Card>
    );
    if (st === "contract") return (
      <Card title="قرارداد — پیگیری حضوری" highlight>
        <p className="t-small t-muted">شرکت تعهدات را امضا کرده است. پس از امضای قرارداد و تحویل وثایق{d.service === "guarantee" ? " و صدور ضمانت‌نامه" : ""}، درخواست را ببندید.</p>
        <ErrorBanner error={post.error} />
        <Button busy={post.busy} onClick={() => post.run("complete", {}, "درخواست بسته شد")}>قرارداد انجام شد</Button>
      </Card>
    );
    return null;
  })();

  return (
    <Shell title={<div><Link href="/service-requests" className="t-small">درخواست‌های خدمات</Link><h1 className="t-h1">{SERVICE_FA[d.service]} — {d.legal_name}</h1></div>}
      action={<Chip tone={REQUEST_FA[d.status]?.[1]}>{REQUEST_FA[d.status]?.[0] ?? d.status}</Chip>}>
      <div className="stack">
        <div className="grid-2" style={{ alignItems: "start" }}>
          <Card title={`درخواست ${d.request_no ?? ""}`}>
            <KV rows={[["شناسه‌ی ملی", <span className="ltr" key="n">{d.national_id}</span>], ["موضوع نامه", d.subject ?? "—"], ["مبلغ نامه", d.letter_amount ? toman(d.letter_amount) : "—"],
              ...(d.service === "debt" ? [] : [["مبلغ کاربرگ", toman(d.amount)] as [string, string]]), ["وثایق پیشنهادی", (d.collateral_offered ?? []).map((c) => OFFERED_FA[c] ?? c).join("، ") || "—"],
              ...(d.cap ? [["سقف خدمت", `آزاد ${tomanShort(d.cap.free)} — با تأییدیه ${tomanShort(d.cap.max)}`] as [string, string]] : []),
              ...(d.vp ? [["معرفی‌نامه‌ی معاونت", `${d.vp.letter_no} — ${d.vp.mode === "specified" ? "تضامین مشخص (بدون بررسی و کسر حد)" : "با حد اعتباری"}`] as [string, string]] : []),
              ["ارسال", jdatetime(d.submitted_at)], ...(d.approved_amount ? [["مبلغ مصوب", toman(d.approved_amount)] as [string, string]] : [])]} />
          </Card>
          <Card title={d.buyer ? "حد اعتباری خریدار" : "حد اعتباری شرکت"}>
            {d.buyer && <KV rows={[["خریدار", d.buyer.name ?? "—"], ["وضعیت خریدار", BUYER_FA[d.buyer.state]?.[0] ?? d.buyer.state], ["سقف تسهیلات خریدار", d.buyer.facility_ceiling ? tomanWhole(d.buyer.facility_ceiling) : "—"], ["مانده‌ی سقف تسهیلات خریدار", d.buyer.facility_left ? tomanWhole(d.buyer.facility_left) : "—"], ["سقف تسهیلات فروشنده", d.seller_facility_ceiling ? tomanWhole(d.seller_facility_ceiling) : "—"]]} />}
            {!d.buyer && (lim ? <KV rows={[["اعتبار تا", jdate(lim.valid_to)], ["باقی‌مانده", tomanWhole(lim.available)], ["سقف تسهیلات (چک)", tomanWhole(lim.ceilings?.facility?.cheque ?? "0")], ["تسهیلات جاری", tomanWhole(lim.facility_used ?? "0")], ["مانده‌ی سقف تسهیلات (چک)", tomanWhole(facilityLeft(lim, "cheque").toString())], ["سقف ضمانت‌نامه (چک)", tomanWhole(lim.ceilings?.guarantee?.cheque ?? "0")], ...(lim.ra ? [["Ra × Re حد", `${fa(lim.ra)} × ${fa(lim.re ?? 1)}`] as [string, string]] : [])]} /> : <Banner tone="warning">حد معتبری ثبت نشده است.</Banner>)}
            {d.last_case_visit && <p className="t-small t-muted" style={{ marginTop: 8 }}>آخرین بازدید پرونده: {jdate(d.last_case_visit.visit_date)}</p>}
          </Card>
        </div>
        {d.service === "debt" && <DebtDesk id={d.id} status={d.status} onDone={(m) => { q.reload(); setToast(m); }} />}
        <SettlesOld id={d.id} status={d.status} service={d.service} amount={d.amount !== "0" ? d.amount : d.letter_amount ?? "0"} x={d.settles} onDone={(m) => { q.reload(); setToast(m); }} />
        {action}
        {TAIL.includes(d.status) && !(d.status === "completed" && !rv.committee) && <ContractDesk id={d.id} status={d.status} service={d.service} onDone={(m) => { q.reload(); setToast(m); }} />}
        <EndRequest id={d.id} status={d.status} onDone={(m) => { q.reload(); setToast(m); }} />
        {d.issues.length > 0 && (
          <Card title="موارد رفع نقص">
            <ul className="list">{d.issues.map((x, i) => <li key={i}><span className="grow">{x.key ? `${FIELD_FA[x.key as keyof Worksheet] ?? x.key.replace(/^doc\./, "مدرک: ")} — ` : ""}{x.msg}</span><Chip tone={x.done ? "success" : "warning"}>{x.done ? "رفع شد" : STAGE_FA[x.stage] ?? x.stage}</Chip></li>)}</ul>
          </Card>
        )}
        {d.service !== "debt" && <Card title="کاربرگ"><WorksheetView id={d.id} service={d.service} w={d.worksheet} files={d.files} /></Card>}
        <div className="grid-2" style={{ alignItems: "start" }}>
          <Card title="نتیجه‌ی مراحل">
            {Object.keys(STAGE_FA).filter((k) => rv[k]).length ? <ul className="list">{Object.keys(STAGE_FA).filter((k) => rv[k]).map((k) => {
              const x = rv[k];
              const text = k === "limitcheck" ? (x.outcome === "reject" ? `رد: ${x.note}` : `Ra ${fa(x.ra)} × Re ${fa(x.re)} — سقف طرح ${tomanWhole(x.project_ceiling)} — ${x.fits ? "می‌خواند" : "نمی‌خواند"}`)
                : k === "visit" ? (x.outcome === "reject" ? `رد: ${x.note}` : x.reused ? `بازدید پرونده (${jdate(x.date)})` : `${jdate(x.date)} — ${x.findings}`)
                : k === "committee" ? (x.decision === "approve" ? `تصویب ${toman(x.approved_amount)}${x.collateral?.length ? ` — وثایق: ${x.collateral.join("، ")}` : ""}` : `رد: ${x.note ?? ""}`)
                : k === "innov" ? `${x.approved ? "تأیید" : "عدم تأیید"} — نامه‌ی ${x.letter_no}`
                : `${OUTCOME_FA[x.outcome] ?? x.outcome}${x.meeting_on ? ` (${jdate(x.meeting_on)})` : ""}${x.note ? ` — ${x.note}` : ""}`;
              return <li key={k}><span>{STAGE_FA[k]}</span><span className="grow t-small">{text}</span></li>;
            })}</ul> : <p className="t-muted">هنوز مرحله‌ای ثبت نشده است.</p>}
          </Card>
          <Card title="سابقه">
            <ul className="list">{[...d.events].reverse().map((e, i) => <li key={i}><span>{REQUEST_FA[e.to_status]?.[0] ?? e.to_status}</span><span className="t-small t-muted">{jdatetime(e.at)}</span></li>)}</ul>
          </Card>
        </div>
      </div>
      <Toast message={toast} onDone={() => setToast(null)} />
    </Shell>
  );
}

function RejectBox({ f, set, run, busy }: { f: { rejectReason: string }; set: (p: { rejectReason: string }) => void; run: (reason: string) => void; busy: boolean }) {
  const [open, setOpen] = useState(false);
  if (!open) return <div><Button size="sm" variant="ghost" onClick={() => setOpen(true)}>رد درخواست با دلیل…</Button></div>;
  return (
    <div className="stack">
      <TextArea label="دلیل رد (برای شرکت)" rows={2} value={f.rejectReason} onValue={(v) => set({ rejectReason: v })} />
      <div className="row"><Button variant="danger" busy={busy} disabled={f.rejectReason.trim().length < 5} onClick={() => run(f.rejectReason.trim())}>رد درخواست</Button><Button variant="ghost" onClick={() => setOpen(false)}>انصراف</Button></div>
    </div>
  );
}
