"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { useAction, useApi, useQuery, ErrorBanner } from "@tp/client/react";
import { Banner, Button, Status, Tabs } from "@tp/ui";
import { Shell } from "@/components/Shell";
import { useStaff } from "@/lib/me";
import type { StaffCase } from "@/lib/case";
import { Summary } from "@/components/case/Summary";
import { Documents } from "@/components/case/Documents";
import { Sections } from "@/components/case/Sections";
import { Financials } from "@/components/case/Financials";
import { VisitPanel } from "@/components/case/Visit";
import { Scoring } from "@/components/case/Scoring";
import { Exemptions } from "@/components/case/Exemptions";
import { Inquiries } from "@/components/case/Inquiries";
import { Usages } from "@/components/case/Usages";
import { Select } from "@tp/ui";

type Tab = "summary" | "documents" | "form" | "financials" | "inquiries" | "visit" | "scoring";

/** The credit-case workspace (S-16 … S-19). */
export default function CaseWorkspace() {
  const api = useApi();
  const { me, has, can } = useStaff();
  const { id } = useParams<{ id: string }>();
  const q = useQuery(`case:${id}`, () => api.get<StaffCase>(`/admin/cases/${id}`));
  const [tab, setTab] = useState<Tab>("summary");
  const act = useAction(async (_k, path: string) => { await api.post(`/admin/cases/${id}/${path}`); q.reload(); });
  const analysts = useQuery(can("cases.assign") ? "staff:analyst" : null, () => api.get<{ id: string; full_name: string | null; mobile: string | null; roles: string[] }[]>("/admin/staff?role=analyst"));
  const assign = useAction(async (_k, analystId: string) => { await api.post(`/admin/cases/${id}/assign`, { analyst_id: analystId }); q.reload(); });
  const c = q.data;
  const analyst = can("cases.docs");
  const open = c ? c.items.filter((i) => i.state === "in_review").length + c.sections.filter((s) => s.state === "in_review").length : 0;
  const toFix = c ? c.items.filter((i) => ["needs_fix", "rejected", "requested"].includes(i.state)).length + c.sections.filter((s) => ["needs_fix", "rejected"].includes(s.state)).length : 0;

  return (
    <Shell title={c ? <h1 className="t-h1">پرونده‌ی <span className="ltr">{c.case_no}</span></h1> : "پرونده"} action={c ? <Status kind="case" value={c.state} /> : null}>
      <div className="stack">
        <Link href="/cases">← بازگشت به صف</Link>
        <ErrorBanner error={q.error ?? act.error} />
        {c && (<>
          {analyst && ["submitted", "resubmitted"].includes(c.state) && (
            <Banner tone="info"><div className="row-between"><span>پرونده آماده‌ی بررسی است.</span><Button size="sm" busy={act.busy} onClick={() => act.run("start-review")}>شروع بررسی (به نام من)</Button></div></Banner>
          )}
          {analyst && c.state === "document_review" && (
            <div className="row">
              {open > 0 && <span className="t-muted">{open.toLocaleString("fa-IR")} مورد در انتظار بررسی</span>}
              <Button variant="outline" busy={act.busy} disabled={open > 0 || toFix === 0} onClick={() => act.run("return")}>بازگرداندن به متقاضی ({toFix.toLocaleString("fa-IR")})</Button>
              <Button busy={act.busy} disabled={open > 0 || toFix > 0} onClick={() => act.run("documents-complete")}>مدارک کامل است</Button>
            </div>
          )}
          {can("cases.assign") && (
            <div className="row" style={{ alignItems: "flex-end" }}>
              <div style={{ minWidth: 280 }}>
                <Select label="کارشناس مسئول پرونده" value={c.assigned_analyst ?? ""} onValue={(v) => assign.run(v)} placeholder="واگذار نشده"
                  options={(analysts.data ?? []).map((s) => [s.id, s.full_name ?? s.mobile ?? s.id])} />
              </div>
              <ErrorBanner error={assign.error} />
            </div>
          )}
          <Tabs<Tab> tabs={[["summary", "خلاصه"], ["documents", "مدارک"], ["form", "فرم اطلاعات"], ["financials", "ارقام مالی"], ["inquiries", "استعلام‌ها"], ["visit", "بازدید"], ["scoring", "محاسبه و تأیید حد"]]} value={tab} onChange={setTab} />
          {tab === "summary" && <div className="stack"><Summary c={c} /><Exemptions orgId={c.org_id} canEdit={can("cases.adjust")} />
            {c.state === "limit_issued" && <Usages orgId={c.org_id} canWrite={can("cases.score")} canRelease={can("cases.score")} />}</div>}
          {tab === "documents" && <Documents c={c} reload={q.reload} canReview={analyst && c.state === "document_review"} canOriginal={can("cases.docs", "cases.visitReport") || has("technical_expert", "analyst")} />}
          {tab === "form" && <Sections c={c} reload={q.reload} canReview={analyst && c.state === "document_review"} />}
          {tab === "financials" && <Financials c={c} reload={q.reload} canEdit={analyst} />}
          {tab === "inquiries" && <Inquiries c={c} canWrite={analyst} />}
          {tab === "visit" && <VisitPanel c={c} reload={q.reload} canPropose={analyst && ["documents_complete", "document_review", "scoring"].includes(c.state)} canReport={has("technical_expert", "analyst")} />}
          {tab === "scoring" && me && <Scoring c={c} reload={q.reload} meId={me.id} isAnalyst={can("cases.score")} isFundManager={can("cases.decide") || has("credit_manager")} canAdjust={has("fund_manager")} isCompliance={has("compliance_officer")} isCeo={has("fund_manager")} />}
        </>)}
      </div>
    </Shell>
  );
}
