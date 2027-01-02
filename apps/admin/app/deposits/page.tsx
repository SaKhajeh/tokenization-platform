"use client";
import { useState } from "react";
import { useAction, useApi, useQuery, ErrorBanner } from "@tp/client/react";
import { Button, Card, Empty, Select, Status, Tabs, TextInput, jdatetime, toman } from "@tp/ui";
import { Shell } from "@/components/Shell";
import { useStaff } from "@/lib/me";

interface Line { id: string; jibit_reference_number: string; amount: string; source_iban: string; source_name: string | null; pay_id: string | null; kyt_status: string | null; decision_reason: string | null; status: string; org_id: string | null; legal_name: string | null; bank_timestamp: string; resolved_at: string | null }
const REASON_FA: Record<string, string> = {
  source_account_not_verified: "از حسابی واریز شده که حساب تأییدشده‌ی این شرکت نیست",
  unknown_source_account: "این حساب برای هیچ شرکتی ثبت و تأیید نشده است؛ شرکت را انتخاب کنید یا مبلغ را برگردانید",
  no_source_account: "بانک شماره‌ی حساب واریزکننده را اعلام نکرده است؛ شرکت را انتخاب کنید یا مبلغ را برگردانید",
  fund_account_no_transfer: "از حساب دیگر صندوق رسیده، ولی انتقالی با این مبلغ در سامانه ثبت نشده است",
  no_fund_org: "سازمان صندوق در سامانه تعریف نشده است",
  kyb_not_valid_or_org_inactive: "احراز هویت شرکت معتبر نیست یا سازمان غیرفعال است",
};

/**
 * Held deposits (FR-DEP-3): the company or something else about the money is not certain. The compliance officer credits the
 * money to the right company (with a reason) or sends it back; both go through Jibit and the ledger.
 */
export default function HeldDeposits() {
  const api = useApi();
  const { has, can } = useStaff();
  const [f, setF] = useState("suspense");
  const q = useQuery(`lines:${f}`, () => api.get<Line[]>(`/admin/deposits/lines?status=${f}`));
  const [why, setWhy] = useState<Record<string, string>>({});
  const [org, setOrg] = useState<Record<string, string>>({});
  const unknown = f === "suspense" && can("money.deposits") && !!q.data?.some((l) => !l.org_id);
  const companies = useQuery(unknown ? "deposit-companies" : null, () => api.get<{ id: string; legal_name: string; national_id: string }[]>("/admin/deposits/companies"));
  const target = (l: Line) => l.org_id ?? (org[l.id] || null);
  const act = (l: Line) => (["fund", "internal"].includes(target(l) ?? "") ? target(l) as "fund" | "internal" : "credit");
  const resolve = useAction(async (_k, l: Line, action: "credit" | "refund" | "fund" | "internal") => {
    await api.post(`/admin/deposits/lines/${l.id}/resolve`, { action, ...(action === "credit" && target(l) ? { org_id: target(l) } : {}), reason: (why[l.id] ?? "").trim() });
    q.reload();
  });
  return (
    <Shell title="واریزها">
      <div className="stack">
        <Tabs tabs={[["suspense", "در انتظار بررسی"], ["credited", "به موجودی اضافه شد"], ["refunded", "برگشت داده شد"]]} value={f} onChange={setF} />
        <ErrorBanner error={q.error ?? companies.error ?? resolve.error} />
        <Card>
          {q.data?.length ? (
            <ul className="list">{q.data.map((l) => (
              <li key={l.id} style={{ alignItems: "flex-start" }}>
                <div className="stack-sm">
                  <strong>{toman(l.amount)} — {l.legal_name ?? "شرکت نامشخص"}</strong>
                  <span className="t-small">از <span className="ltr">{l.source_iban}</span>{l.source_name ? ` (${l.source_name})` : ""} — شناسه‌ی پرداخت <span className="ltr">{l.pay_id ?? "—"}</span></span>
                  <span className="t-small t-muted">پیگیری جیبیت <span className="ltr">{l.jibit_reference_number}</span> — {jdatetime(l.bank_timestamp)}</span>
                  {l.decision_reason && <span className="t-small" style={{ color: "var(--warning-700)" }}>{REASON_FA[l.decision_reason] ?? (l.decision_reason.startsWith("kyt_") ? `استعلام جیبیت هویت واریزکننده را تأیید نکرد (${l.kyt_status})` : l.decision_reason)}</span>}
                </div>
                {l.status === "suspense" && can("money.deposits") ? (
                  <div className="stack-sm" style={{ minWidth: 280 }}>
                    {!l.org_id && <Select label="این پول برای کیست؟" value={org[l.id] ?? ""} onValue={(v) => setOrg({ ...org, [l.id]: v })} placeholder="انتخاب کنید" options={[["fund", "کیف پول صندوق"], ["internal", "انتقال بین حساب‌های صندوق"], ...(companies.data ?? []).map((c) => [c.id, `${c.legal_name} (${c.national_id})`] as [string, string])]} />}
                    <TextInput label="دلیل تصمیم" value={why[l.id] ?? ""} onValue={(v) => setWhy({ ...why, [l.id]: v })} />
                    <div className="row">
                      <Button size="sm" busy={resolve.busy} disabled={(why[l.id] ?? "").trim().length < 3 || !target(l)} onClick={() => resolve.run(l, act(l))}>{act(l) === "fund" ? "واریز به کیف پول صندوق" : act(l) === "internal" ? "ثبت رسیدن انتقال" : `واریز به حساب ${l.legal_name ?? "شرکت"}`}</Button>
                      <Button size="sm" variant="danger" busy={resolve.busy} disabled={(why[l.id] ?? "").trim().length < 3} onClick={() => resolve.run(l, "refund")}>برگشت به واریزکننده</Button>
                    </div>
                  </div>
                ) : <Status kind="deposit" value={l.status} />}
              </li>
            ))}</ul>
          ) : q.data ? <Empty title="واریزی در این وضعیت نیست" /> : null}
        </Card>
      </div>
    </Shell>
  );
}
