"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { useAction, useApi, useQuery, ErrorBanner } from "@tp/client/react";
import { Banner, Button, Card, ContractText, KV, Progress, Status, TextArea, fa, jdate, jdatetime, toman } from "@tp/ui";
import { Shell } from "@/components/Shell";
import { SeriesTermsForm, type SeriesBody, type Terms } from "@/components/SeriesTermsForm";
import { useStaff } from "@/lib/me";
import { IssuancePanel, type Issuance } from "@/components/IssuancePanel";

interface Detail {
  id: string; series_code: string; application_id: string; application_no: string; application_status: string; requested_amount: string; legal_name: string; status: string;
  title: string; summary: string; terms: Terms; terms_hash: string | null; investor_text: { p: string; bold?: boolean; center?: boolean }[] | null; company_debt: { contract_no: string | null; investors: string; company: string | null; income: string | null; rows: { due: string; amount: string }[]; after_maturity: boolean }; prepared_by: string; submitted_by: string | null; published_at: string | null; closed_at: string | null;
  close_result: { action: string; reason?: string; issued_units?: string; fully_funded?: boolean } | null; cancel_reason: string | null; raised_amount: string;
  subscriptions: { id: string; legal_name: string; units: string; amount: string; status: string; reserved_at: string | null }[];
  events: { from_status: string | null; to_status: string; note: string | null; at: string }[];
  issuance: Issuance;
}
const pct = (d: string) => `${fa(Math.round(Number(d) * 1e4) / 100)}٪`;
const REASON_FA: Record<string, string> = { below_target: "کمتر از مبلغ هدف (همه یا هیچ)", below_minimum: "کمتر از حداقل مبلغ انتشار", nothing_raised: "مبلغی جمع نشد" };

/** One offering: the officer edits and sends the terms; the fund manager returns, publishes, closes or withdraws it. */
export default function SeriesPage() {
  const api = useApi();
  const { id } = useParams<{ id: string }>();
  const { me, has, can } = useStaff();
  const q = useQuery(`series:${id}`, () => api.get<Detail>(`/admin/series/${id}`));
  const [note, setNote] = useState("");
  const save = useAction(async (_k, b: SeriesBody) => { await api.patch(`/admin/series/${id}`, b); q.reload(); });
  const act = useAction(async (idem, what: "submit" | "publish" | "close" | "return" | "cancel") => {
    await api.post(`/admin/series/${id}/${what}`, what === "return" ? { note: note.trim() } : what === "cancel" ? { reason: note.trim() } : {}, { idem });
    setNote(""); q.reload();
  });
  const s = q.data;
  const officer = can("series.prepare"), fm = can("series.publish");
  const self = s && (s.prepared_by === me?.id || s.submitted_by === me?.id);
  return (
    <Shell title={s ? <h1 className="t-h1">فرصت <span className="ltr">{s.series_code}</span></h1> : "فرصت"} action={s ? <Status kind="series" value={s.status} /> : null}>
      <div className="stack">
        <Link href="/series">← بازگشت</Link>
        <ErrorBanner error={q.error ?? save.error ?? act.error} />
        {s && (
          <div className="grid-2" style={{ alignItems: "start" }}>
            <div className="stack">
              <Card title={`${s.title} — ${s.legal_name}`}>
                <p>{s.summary}</p>
                <KV rows={[
                  ["درخواست", <Link key="a" href={`/applications/${s.application_id}`}>{s.application_no}</Link>], ["مبلغ مصوب", toman(s.requested_amount)],
                  ["مبلغ هدف", toman(s.terms.target_amount)], ["قیمت هر واحد", toman(s.terms.face_value_per_unit)],
                  ["سود سالانه‌ی سرمایه‌گذار", pct(s.terms.investor_rate)], ["مدت", `${fa(s.terms.duration_days)} روز`],
                  ["پذیره‌نویسی", `${jdate(s.terms.subscription_open_on)} تا ${jdate(s.terms.subscription_close_on)}`],
                  ["خرید هر شرکت", `${fa(s.terms.min_units_per_org)} تا ${s.terms.max_units_per_org ? fa(s.terms.max_units_per_org) : "بدون سقف"} واحد`],
                  ["قاعده", s.terms.under_subscription_rule === "all_or_nothing" ? "همه یا هیچ" : `انتشار با مبلغ جمع‌شده${s.terms.min_amount ? ` (حداقل ${toman(s.terms.min_amount)})` : ""}`],
                  ...(s.terms_hash ? [["چکیده‌ی شرایط", <span key="h" className="ltr t-small">{s.terms_hash.slice(0, 18)}…</span>] as [string, any]] : []),
                ]} />
                {s.investor_text && <details className="faq"><summary>شرایط پذیره‌نویسی (متنی که سرمایه‌گذار می‌پذیرد)</summary><ContractText blocks={s.investor_text.map((b) => ({ ...b, p: [{ text: b.p }] }))} /></details>}
              </Card>
              <Card title="بدهی شرکت و درآمد صندوق">
                <p className="t-small t-muted">فقط برای صندوق؛ سرمایه‌گذاران این اعداد را نمی‌بینند.</p>
                {s.company_debt.company === null ? <Banner tone="warning">اعداد قرارداد شرکت هنوز ثبت نشده است.</Banner> : <>
                  <KV rows={[["شرکت به صندوق می‌پردازد", toman(s.company_debt.company)], ["صندوق به سرمایه‌گذاران می‌پردازد", toman(s.company_debt.investors)], ["درآمد صندوق", toman(s.company_debt.income)]]} />
                  {s.company_debt.rows.length > 0 && <details className="faq"><summary>اقساط شرکت{s.issuance.issue_date ? "" : " (تاریخ‌ها پس از انتشار واحدها قطعی می‌شود)"}</summary><table className="table"><tbody>{s.company_debt.rows.map((r, i) => <tr key={i}><td>{fa(i + 1)}</td><td>{jdate(r.due)}</td><td className="num">{toman(r.amount)}</td></tr>)}</tbody></table></details>}
                  {s.company_debt.income!.startsWith("-") && <Banner tone="danger">بدهی شرکت کمتر از پولی است که صندوق به سرمایه‌گذاران بدهکار می‌شود.</Banner>}
                  {s.company_debt.after_maturity && <Banner tone="warning">بخشی از بدهی شرکت پس از سررسید سرمایه‌گذاران پرداخت می‌شود؛ صندوق باید آن روز از موجودی خود بپردازد.</Banner>}
                </>}
              </Card>
              <Card title="پذیره‌نویسی‌ها">
                <Progress value={Number(BigInt(s.raised_amount) / 10n)} max={Number(BigInt(s.terms.target_amount) / 10n)} />
                <p className="t-small">{toman(s.raised_amount)} از {toman(s.terms.target_amount)}</p>
                {s.close_result && (s.close_result.action === "issue"
                  ? <Banner tone="success">پذیره‌نویسی بسته شد؛ {fa(s.close_result.issued_units ?? "0")} واحد آماده‌ی انتشار است (صدور توکن در مرحله‌ی بعد).</Banner>
                  : <Banner tone="warning">لغو شد: {REASON_FA[s.close_result.reason ?? ""] ?? s.close_result.reason}؛ همه‌ی مبالغ به کیف پول شرکت‌ها برگشت.</Banner>)}
                {s.cancel_reason && !s.close_result && <Banner tone="neutral">لغو: {s.cancel_reason}</Banner>}
                <table className="table"><thead><tr><th>شرکت</th><th>واحد</th><th>مبلغ</th><th>وضعیت</th><th>زمان رزرو</th></tr></thead>
                  <tbody>{s.subscriptions.map((x) => <tr key={x.id}><td>{x.legal_name}</td><td>{fa(x.units)}</td><td>{toman(x.amount)}</td><td><Status kind="subscription" value={x.status} /></td><td>{x.reserved_at ? jdatetime(x.reserved_at) : "—"}</td></tr>)}</tbody>
                </table>
              </Card>
              <Card title="تاریخچه"><ul className="list">{[...s.events].reverse().map((e, i) => <li key={i}><span className="row"><Status kind="series" value={e.to_status} />{e.note && <span className="t-small t-muted">{e.note}</span>}</span><span className="t-small t-muted">{jdatetime(e.at)}</span></li>)}</ul></Card>
            </div>
            <div className="stack">
              <IssuancePanel seriesId={s.id} status={s.status} closeResult={s.close_result} iss={s.issuance} reload={q.reload} />
              {officer && s.status === "draft" && (
                <Card highlight title="ویرایش شرایط">
                  <SeriesTermsForm initial={s} requested={s.requested_amount} busy={save.busy} submitLabel="ذخیره" onSubmit={(b) => save.run(b)} />
                  <div style={{ marginTop: 12 }}><Button variant="secondary" busy={act.busy} onClick={() => act.run("submit")}>ارسال برای انتشار</Button></div>
                  <p className="t-small t-muted">ارسال یعنی قرارداد تأمین مالی با شرکت به‌صورت حضوری امضا شده است.</p>
                </Card>
              )}
              {fm && s.status === "terms_signed" && (
                <Card highlight title="انتشار">
                  {self ? <Banner tone="warning">شرایط را خودتان تهیه یا ارسال کرده‌اید؛ انتشار با مدیر صندوق دیگری است.</Banner> : (
                    <div className="stack">
                      <Banner tone="warning">با انتشار، صندوق متعهد می‌شود اصل و سود سرمایه‌گذاران را در سررسید بپردازد، حتی اگر شرکت نپردازد.</Banner>
                      <Button busy={act.busy} onClick={() => act.run("publish")}>انتشار برای پذیره‌نویسی</Button>
                      <TextArea label="یادداشت بازگشت" value={note} onValue={setNote} rows={2} />
                      <Button variant="outline" busy={act.busy} disabled={note.trim().length < 5} onClick={() => act.run("return")}>بازگشت به کارشناس</Button>
                    </div>
                  )}
                </Card>
              )}
              {fm && s.status === "subscription_open" && (
                <Card title="پذیره‌نویسی باز">
                  <div className="stack">
                    <p className="t-small t-muted">در تاریخ پایان خودکار بسته می‌شود. بستن زودتر، قاعده‌ی «اگر هدف کامل نشود» را اجرا می‌کند.</p>
                    <Button variant="secondary" busy={act.busy} onClick={() => act.run("close")}>بستن پذیره‌نویسی</Button>
                  </div>
                </Card>
              )}
              {fm && ["draft", "terms_signed", "subscription_open"].includes(s.status) && (
                <Card title="لغو فرصت">
                  <TextArea label="دلیل" value={note} onValue={setNote} rows={2} />
                  <Button variant="danger" busy={act.busy} disabled={note.trim().length < 5} onClick={() => act.run("cancel")}>لغو و برگشت مبالغ</Button>
                </Card>
              )}
            </div>
          </div>
        )}
      </div>
    </Shell>
  );
}
