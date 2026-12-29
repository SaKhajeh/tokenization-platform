"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useAction, useApi, useQuery, ErrorBanner } from "@tp/client/react";
import { Banner, Button, Card, Check, JalaliDateInput, KV, Select, Status, TextArea, TextInput, dec, fa, jdate, jdatetime, latin, toman, tomanWhole } from "@tp/ui";
import { Shell } from "@/components/Shell";
import { useStaff } from "@/lib/me";
import { SeriesTermsForm, type SeriesBody } from "@/components/SeriesTermsForm";
import { AppContract } from "@/components/AppContract";
import { RepaymentDesk } from "@/components/RepaymentDesk";
import { useRouter } from "next/navigation";

interface AppDetail {
  id: string; application_no: string; status: string; requested_amount: string; service_type?: string; collateral?: string; investment_type: string; proposed_rate: string; proposed_rate_basis: string; proposed_duration_days: number;
  use_of_funds: string; repayment_source: string; proposed_guarantees: { type: string; description: string }[]; submitted_at: string | null;
  applicant: { id: string; legal_name: string; national_id: string }; initiative: { title: string; description: string; sector: string; location: string; started_on: string; progress_summary: string };
  events: { from_status: string | null; to_status: string; reason: string | null; at: string }[]; applicant_tasks: { id: string; title: string; status: string }[];
  screening?: { outcome: string; comment: string | null; at: string } | null;
}
interface StaffLimit { facility_used?: string; limit: string; available: string; used: string; remaining_norm: string; norm_ceiling: string; ra: number; re: number; valid_to: string; ceilings?: { guarantee?: Record<string, string>; facility?: Record<string, string> } }
const COLL: Record<string, string> = { cheque: "چک و سفته", mortgage_2: "وثیقه‌ی ملکی درجه ۲", mortgage_1: "وثیقه‌ی ملکی درجه ۱" };
const CHECKLIST = ["طرح آغاز شده و شواهد پیشرفت دارد", "مبلغ در محدوده‌ی مجاز صندوق است", "متقاضی مسدود یا دارای منع نیست", "حوزه‌ی فعالیت مجاز است", "منبع بازپرداخت روشن است"];
const three = (x: string) => /^(0\.\d{1,3}|1(\.0{1,3})?)$/.test(latin(x)) && Number(latin(x)) > 0;

/** S-11: screening (checklist, return items) and the limit check against the company's credit limit (doc 07 §9). */
export default function ApplicationReview() {
  const api = useApi();
  const { has, can } = useStaff();
  const { id } = useParams<{ id: string }>();
  const q = useQuery(`app:${id}`, () => api.get<AppDetail>(`/admin/applications/${id}`));
  const a = q.data;
  const router = useRouter();
  const seeLimit = can("limit.view");
  const series = useQuery(a && ["terms_negotiation", "terms_signed", "handed_to_tokenisation", "offering_failed", "closed", "approved"].includes(a.status) ? `app-series:${id}` : null, () => api.get<{ id: string; series_code: string; application_no: string; status: string }[]>("/admin/series"));
  const mySeries = // one live offering, and those cancelled before it
    series.data?.filter((x) => x.application_no === a?.application_no);
  const [cm, setCm] = useState({ decision: "approved", meeting_on: new Date(Date.now() + 3.5 * 3600_000).toISOString().slice(0, 10), note: "", conditions: "" });
  const committee = useAction(async (idem) => {
    await api.post(`/admin/applications/${id}/committee`, { decision: cm.decision, meeting_on: cm.meeting_on, note: cm.note.trim(), conditions: cm.conditions.trim() || null }, { idem });
    q.reload(); lim.reload();
  });
  const prepare = useAction(async (idem, b: SeriesBody) => {
    const r = await api.post<{ id: string }>(`/admin/applications/${id}/series`, b, { idem });
    router.push(`/series/${r.id}`);
  });
  const [why, setWhy] = useState("");
  const after = useAction(async (idem, action: "again" | "close") => { await api.post(`/admin/applications/${id}/after-offering`, { action, reason: why.trim() }, { idem }); setWhy(""); q.reload(); series.reload(); });
  const lim = useQuery(a && seeLimit ? `lim:${a.applicant.id}` : null, () => api.get<StaffLimit>(`/admin/orgs/${a!.applicant.id}/credit-limit`));
  const [checks, setChecks] = useState<boolean[]>(CHECKLIST.map(() => true));
  const [comment, setComment] = useState("");
  const [returns, setReturns] = useState("");
  const [rr, setRr] = useState({ ra: "", re: "", reason: "" });
  // pre-filled with the Ra and Re the company got in its credit case (the analyst may change them for this project)
  useEffect(() => { if (lim.data && !rr.ra && !rr.re) setRr((x) => ({ ...x, ra: String(lim.data!.ra), re: String(lim.data!.re) })); }, [lim.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const [result, setResult] = useState<any>(null);
  const start = useAction(async () => { await api.post(`/admin/applications/${id}/start-screening`); q.reload(); });
  const screen = useAction(async (_k, outcome: "pass" | "return" | "reject") => {
    await api.post(`/admin/applications/${id}/screening`, {
      checklist: CHECKLIST.map((item, i) => ({ item, ok: checks[i] })), outcome, ...(comment.trim() ? { comment: comment.trim() } : {}),
      ...(outcome === "return" ? { return_items: returns.split("\n").map((x) => x.trim()).filter((x) => x.length >= 3).map((title) => ({ title })) } : {}),
    });
    q.reload();
  });
  const check = useAction(async () => {
    const r = await api.post(`/admin/applications/${id}/limit-check`, { ra: Number(latin(rr.ra)), re: Number(latin(rr.re)), reason: rr.reason.trim() });
    setResult(r); q.reload(); lim.reload();
  });
  const analyst = can("apps.review");
  // project ceiling for the request's service and collateral (as the server computes it, D-C40)
  const preview = (() => {
    if (!lim.data || !a || !three(rr.ra) || !three(rr.re)) return null;
    const ra = BigInt(Math.round(Number(latin(rr.ra)) * 1000)), re = BigInt(Math.round(Number(latin(rr.re)) * 1000));
    // crowdfunding is a facility: what the company already owes comes off (doc 10 C26)
    const f = lim.data.ceilings?.facility?.[a.collateral ?? "cheque"], caseRaRe = BigInt(Math.round(lim.data.ra * 1000)) * BigInt(Math.round(lim.data.re * 1000));
    if (!f || caseRaRe <= 0n) return null;
    const v = (BigInt(f) * ra * re) / caseRaRe - BigInt(lim.data.facility_used ?? "0");
    return v > 0n ? v : 0n;
  })();

  const ending = a && (
                <Card title={a.status === "offering_failed" ? "فرصت لغو شد؛ تصمیم شما" : "پایان درخواست"} highlight={a.status === "offering_failed"}>
                  <div className="stack">
                    <p className="t-small t-muted">{a.status === "offering_failed" ? "«فرصت تازه»: کارشناس توکن‌سازی شرایط تازه تهیه می‌کند و همان قرارداد شرکت می‌ماند. " : ""}«پایان درخواست»: قرارداد لغو، حد اعتباری آزاد و وثایق بازگردانده می‌شود؛ برگشت ندارد.</p>
                    <TextArea label="دلیل" rows={2} value={why} onValue={setWhy} />
                    <ErrorBanner error={after.error} />
                    <div className="row">{a.status === "offering_failed" && <Button busy={after.busy} disabled={why.trim().length < 5} onClick={() => after.run("again")}>فرصت تازه</Button>}<Button variant="danger" busy={after.busy} disabled={why.trim().length < 5} onClick={() => after.run("close")}>پایان درخواست</Button></div>
                  </div>
                </Card>
  );
  return (
    <Shell title={a ? <h1 className="t-h1">درخواست <span className="ltr">{a.application_no}</span></h1> : "درخواست"} action={a ? <Status kind="application" value={a.status} /> : null}>
      <div className="stack">
        <Link href="/applications">← بازگشت</Link>
        <ErrorBanner error={q.error} />
        {a && (
          <div className="grid-2" style={{ alignItems: "start" }}>
            <div className="stack">
              <Card title={`${a.applicant.legal_name} — ${a.initiative.title}`}>
                <KV rows={[
                  ["وثیقه‌ی پیشنهادی", `${COLL[a.collateral ?? "cheque"]}`],
                  ["مبلغ", toman(a.requested_amount)], ["مدت", `${fa(Math.round(a.proposed_duration_days / 30.4))} ماه`],
                  ["نرخ پیشنهادی متقاضی", `${fa((Number(a.proposed_rate) * 100).toFixed(2).replace(/\.?0+$/, "").replace(".", "٫"))}٪ ${a.proposed_rate_basis === "monthly" ? "ماهانه" : "سالانه"}`],
                  ["طرح", a.initiative.description], ["آغاز طرح", jdate(a.initiative.started_on)], ["پیشرفت", a.initiative.progress_summary],
                  ["محل مصرف", a.use_of_funds], ["بازپرداخت", a.repayment_source], ["تضامین", a.proposed_guarantees.map((g) => `${g.type}: ${g.description}`).join("؛ ")],
                ]} />
              </Card>
              <Card title="تاریخچه">
                <ul className="list">{[...a.events].reverse().map((e, i) => (
                  <li key={i}><span className="row"><Status kind="application" value={e.to_status} />{e.reason && <span className="t-small t-muted">{e.reason}</span>}</span><span className="t-small t-muted">{jdatetime(e.at)}</span></li>
                ))}</ul>
              </Card>
            </div>
            <div className="stack">
              {analyst && ["submitted", "resubmitted"].includes(a.status) && <Button busy={start.busy} onClick={() => start.run()}>شروع غربالگری</Button>}
              {analyst && a.status === "screening" && (
                <Card title="غربالگری">
                  <div className="stack">
                    {CHECKLIST.map((c, i) => <Check key={c} checked={checks[i]} onValue={(v) => setChecks(checks.map((x, j) => (j === i ? v : x)))}>{c}</Check>)}
                    <TextArea label="توضیح" value={comment} onValue={setComment} rows={2} />
                    <TextArea label="موارد بازگشت به متقاضی (هر خط یک مورد)" value={returns} onValue={setReturns} rows={3} />
                    <ErrorBanner error={screen.error} />
                    <div className="row">
                      <Button busy={screen.busy} disabled={!checks.every(Boolean)} onClick={() => screen.run("pass")}>قبول</Button>
                      <Button variant="outline" busy={screen.busy} disabled={!returns.trim()} onClick={() => screen.run("return")}>بازگشت به متقاضی</Button>
                      <Button variant="danger" busy={screen.busy} disabled={comment.trim().length < 3} onClick={() => screen.run("reject")}>رد</Button>
                    </div>
                  </div>
                </Card>
              )}
              <Card title="حد اعتباری شرکت">
                <ErrorBanner error={lim.error} />
                {lim.data && <KV rows={[["حد", tomanWhole(lim.data.limit)], ["قابل استفاده", tomanWhole(lim.data.available)], ["نُرم باقی‌مانده", tomanWhole(lim.data.remaining_norm)], ["اعتبار تا", jdate(lim.data.valid_to)],
                  ["Ra / Re پرونده", `${dec(lim.data.ra, 3)} / ${dec(lim.data.re, 3)}`]]} />}
              </Card>
              {analyst && a.status === "credit_assessment" && (
                <Card highlight title="بررسی حد برای این طرح">
                  <div className="stack">
                    <p className="t-small t-muted">سقف طرح = سقف تسهیلات با {COLL[a.collateral ?? "cheque"]}، با Ra × Re طرح به جای ضرایب پرونده، منهای تسهیلات جاری شرکت. ضرایب از پرونده پیش‌پر شده است؛ در صورت نیاز تغییر دهید. چیزی رزرو نمی‌شود.</p>
                    <div className="fieldset-grid">
                      <TextInput label="Ra طرح" ltr value={rr.ra} onValue={(v) => setRr({ ...rr, ra: v })} error={rr.ra && !three(rr.ra) ? "بیشتر از ۰ تا ۱، حداکثر سه رقم اعشار" : undefined} />
                      <TextInput label="Re طرح" ltr value={rr.re} onValue={(v) => setRr({ ...rr, re: v })} error={rr.re && !three(rr.re) ? "بیشتر از ۰ تا ۱، حداکثر سه رقم اعشار" : undefined} />
                    </div>
                    <TextArea label="دلیل" value={rr.reason} onValue={(v) => setRr({ ...rr, reason: v })} rows={2} />
                    {preview !== null && <p>سقف طرح: <strong>{toman(preview)}</strong> — درخواست {BigInt(a.requested_amount) <= preview ? <span className="chip chip-success">در سقف است</span> : <span className="chip chip-danger">بیش از سقف</span>}</p>}
                    <ErrorBanner error={check.error} />
                    <Button busy={check.busy} disabled={!three(rr.ra) || !three(rr.re) || rr.reason.trim().length < 5} onClick={() => check.run()}>ثبت بررسی حد</Button>
                  </div>
                </Card>
              )}
              {result && (result.fits ? <Banner tone="success">در سقف است؛ درخواست به بررسی دقیق رفت.</Banner> : <Banner tone="warning">بیش از سقف طرح ({tomanWhole(result.project_ceiling)}) به اندازه‌ی {tomanWhole(result.shortfall)}. درخواست در همین مرحله می‌ماند.</Banner>)}
              {can("apps.committee") && a.status === "due_diligence" && (
                <Card highlight title="تصمیم کمیته">
                  <div className="stack">
                    <p className="t-small t-muted">تصویب، مبلغ را دوباره با حد اعتباری شرکت می‌سنجد و از حد کسر می‌کند؛ سپس کارشناس توکن‌سازی شرایط انتشار را تهیه می‌کند.</p>
                    <Select label="تصمیم" value={cm.decision} onValue={(v) => setCm({ ...cm, decision: v })} options={[["approved", "تصویب"], ["approved_with_conditions", "تصویب مشروط"], ["rejected", "رد"]]} />
                    <JalaliDateInput label="تاریخ جلسه" value={cm.meeting_on} onValue={(v) => setCm({ ...cm, meeting_on: v })} />
                    <TextArea label="خلاصه‌ی مصوبه" value={cm.note} onValue={(v) => setCm({ ...cm, note: v })} rows={2} />
                    {cm.decision === "approved_with_conditions" && <TextArea label="شرایط" value={cm.conditions} onValue={(v) => setCm({ ...cm, conditions: v })} rows={2} />}
                    <ErrorBanner error={committee.error} />
                    <Button busy={committee.busy} disabled={cm.note.trim().length < 5 || (cm.decision === "approved_with_conditions" && cm.conditions.trim().length < 5)} onClick={() => committee.run()}>ثبت تصمیم کمیته</Button>
                  </div>
                </Card>
              )}
              {can("series.prepare") && ["approved", "approved_with_conditions"].includes(a.status) && (
                <Card highlight title="تهیه‌ی شرایط انتشار">
                  <ErrorBanner error={prepare.error} />
                  <SeriesTermsForm requested={a.requested_amount} initial={{ title: a.initiative.title, summary: a.initiative.description, terms: undefined as any }} busy={prepare.busy} submitLabel="ثبت پیش‌نویس شرایط" onSubmit={(b) => prepare.run(b)} />
                </Card>
              )}
              {can("repay.view") && <RepaymentDesk id={a.id} onDone={() => q.reload()} />}
              {can("apps.committee") && a.status === "offering_failed" && ending}
              {["approved", "approved_with_conditions", "terms_negotiation", "terms_signed", "handed_to_tokenisation", "offering_failed"].includes(a.status) && can("contract.view") && <AppContract id={a.id} existingOnly={a.status === "offering_failed"} amount={a.requested_amount} />}
              {!!mySeries?.length && <Card title={mySeries.length > 1 ? "فرصت‌ها" : "فرصت"}><ul className="list">{mySeries.map((x) => <li key={x.id}><Link href={`/series/${x.id}`}>{x.series_code}</Link><Status kind="series" value={x.status} /></li>)}</ul></Card>}
              {can("apps.committee") && ["approved", "approved_with_conditions"].includes(a.status) && ending}
              {a.applicant_tasks.length > 0 && <Card title="کارهای متقاضی"><ul className="list">{a.applicant_tasks.map((t) => <li key={t.id}>{t.title}<Status kind="task" value={t.status} /></li>)}</ul></Card>}
            </div>
          </div>
        )}
      </div>
    </Shell>
  );
}
