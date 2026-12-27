"use client";
import Link from "next/link";
import { useState } from "react";
import { useAction, useApi, useQuery, ErrorBanner } from "@tp/client/react";
import { Button, Card, Chip, Empty, Tabs, fa, jdate, jdatetime, toman, tomanShort } from "@tp/ui";
import { COLLATERAL_KIND_FA } from "@tp/domain/contracts";
import { Shell } from "@/components/Shell";
import { CONTRACT_FA } from "@/components/ContractDesk";
import { CH_FA, ChequeOutcome } from "@/components/RepaymentDesk";
import { useStaff } from "@/lib/me";
import { SERVICE_FA } from "@/lib/services";

type Tab = "contracts" | "frameworks" | "collateral" | "cheques" | "guarantees";
const FW: Record<string, [string, "warning" | "info" | "success" | "neutral"]> = { pending: ["در دست امضا", "warning"], signed: ["منتظر فعال‌سازی", "warning"], active: ["فعال", "success"], closed: ["بسته", "neutral"] };
const G: Record<string, [string, "warning" | "info" | "success" | "neutral"]> = { pending_payment: ["منتظر ودیعه", "warning"], paid: ["آماده‌ی صدور", "warning"], issued: ["صادرشده", "success"], returned: ["برگشت شد", "neutral"] };
const PATH: Record<Tab, string> = { contracts: "/admin/registers?kind=contracts", frameworks: "/admin/frameworks", collateral: "/admin/registers?kind=collateral", cheques: "/admin/registers?kind=cheques", guarantees: "/admin/guarantees" };
const HEAD: Record<Tab, string[]> = {
  contracts: ["شماره", "شرکت", "قرارداد", "درخواست", "نسخه", "وضعیت"], frameworks: ["شرکت", "نوع", "سقف", "مصرف", "مانده", "تا", "وضعیت"],
  collateral: ["شرکت", "درخواست", "وثیقه", "مقدار", "تحویل", "وضعیت", ""], cheques: ["شرکت", "صادرکننده", "بانک و صیاد", "سررسید", "مبلغ", "وضعیت", ""], guarantees: ["شماره", "شرکت", "ذی‌نفع", "مبلغ", "ودیعه", "سررسید", "وضعیت", ""],
};

/** The registers (doc 10 C8): contracts, multiple-use contracts, collateral, purchased cheques and guarantees. */
export default function Registers() {
  const api = useApi();
  const { can } = useStaff();
  const [tab, setTab] = useState<Tab>("contracts");
  const q = useQuery(`reg:${tab}`, async () => ({ tab, rows: await api.get<any[]>(PATH[tab]) }));
  const rows = q.data?.tab === tab ? q.data.rows : null; // the previous tab's rows stay until the new ones arrive
  const back = useAction(async (idem, id: string) => { await api.post(`/admin/guarantees/${id}/return`, {}, { idem }); q.reload(); });
  const give = useAction(async (idem, id: string) => { await api.post(`/admin/collateral/${id}/return`, {}, { idem }); q.reload(); });
  const [sure, setSure] = useState<string | null>(null);
  const row = (x: any) => {
    if (tab === "contracts") return [<Link key="n" className="ltr" href={`/contracts/${x.id}`}>{x.contract_no}</Link>, x.org_name, x.title, x.application_id ? <Link key="r" href={`/applications/${x.application_id}`}>{x.request_no}</Link> : <Link key="r" href={`/service-requests/${x.request_id}`}>{x.request_no} — {SERVICE_FA[x.service as keyof typeof SERVICE_FA]}</Link>, fa(x.version), <Chip key="s" tone={CONTRACT_FA[x.status]?.[1]}>{CONTRACT_FA[x.status]?.[0]}</Chip>];
    if (tab === "frameworks") return [x.org_name, x.kind === "services" ? "خدمات مالی به دفعات" : "ضمانت‌نامه به دفعات", tomanShort(x.ceiling), tomanShort(x.used), tomanShort(BigInt(x.ceiling) - BigInt(x.used)), jdate(x.valid_to), <Chip key="s" tone={FW[x.status][1]}>{FW[x.status][0]}</Chip>];
    if (tab === "collateral") return [x.org_name, x.request_no ?? "—", COLLATERAL_KIND_FA[x.kind as keyof typeof COLLATERAL_KIND_FA] ?? x.kind, x.amount ? toman(x.amount) : x.qty ? fa(x.qty) : x.note ?? "—", jdatetime(x.received_at), x.status === "held" ? "نزد صندوق" : `بازگردانده شد — ${jdatetime(x.returned_at)}`,
      x.status === "held" && can("collateral.return") ? (sure === x.id ? <span key="c" className="row"><Button size="sm" busy={give.busy} onClick={() => { give.run(x.id); setSure(null); }}>تحویل شرکت شد</Button><Button size="sm" variant="ghost" onClick={() => setSure(null)}>انصراف</Button></span> : <Button key="c" size="sm" variant="outline" onClick={() => setSure(x.id)}>بازگرداندن</Button>) : ""];
    if (tab === "cheques") return [x.org_name, x.issuer, <span key="b">{x.bank}<div className="t-small"><span className="ltr">{x.sayad}</span></div></span>, jdate(x.due_on), toman(x.amount), <Chip key="s" tone={CH_FA[x.status][1]}>{CH_FA[x.status][0]}</Chip>, x.payable && ["ok", "bounced"].includes(x.status) && can("repay.collect") ? <ChequeOutcome key="o" path={`/admin/debt-cheques/${x.id}/outcome`} status={x.status} due={x.due_on} onDone={q.reload} /> : ""];
    return [x.guarantee_no ?? "—", x.org_name, x.beneficiary ?? "—", toman(x.amount), toman(x.deposit), jdate(x.due_on), <Chip key="s" tone={G[x.status][1]}>{G[x.status][0]}</Chip>,
      x.status === "issued" && can("guarantee.return") ? (sure === x.id ? <span key="a" className="row"><Button size="sm" variant="danger" busy={back.busy} onClick={() => { back.run(x.id); setSure(null); }}>آزاد شود</Button><Button size="sm" variant="ghost" onClick={() => setSure(null)}>انصراف</Button></span> : <Button key="a" size="sm" variant="outline" onClick={() => setSure(x.id)}>برگشت شد؛ آزادسازی ودیعه</Button>) : ""];
  };
  return (
    <Shell title="قراردادها و دفاتر">
      <div className="stack">
        <Tabs tabs={[["contracts", "قراردادها"], ["frameworks", "قراردادهای دفعات"], ["guarantees", "ضمانت‌نامه‌ها"], ["collateral", "دفتر تضامین"], ["cheques", "چک‌های خریداری‌شده"]]} value={tab} onChange={setTab} />
        <ErrorBanner error={q.error ?? back.error ?? give.error} />
        <Card>{rows?.length ? (
          <div className="table-wrap"><table className="table"><thead><tr>{HEAD[tab].map((h, i) => <th key={i}>{h}</th>)}</tr></thead>
            <tbody>{rows.map((x) => <tr key={x.id}>{row(x).map((c, i) => <td key={i}>{c}</td>)}</tr>)}</tbody></table></div>
        ) : rows ? <Empty title="موردی نیست" /> : null}</Card>
      </div>
    </Shell>
  );
}
