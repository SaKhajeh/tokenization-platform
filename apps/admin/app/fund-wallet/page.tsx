"use client";
import { useEffect, useState } from "react";
import { useApi, useQuery, ErrorBanner } from "@tp/client/react";
import { Tabs, Toast } from "@tp/ui";
import { Shell } from "@/components/Shell";
import { Overview } from "@/components/fund/Overview";
import { Accounts } from "@/components/fund/Accounts";
import { Transfers } from "@/components/fund/Transfers";
import { Entries } from "@/components/fund/Entries";
import type { Overview as O } from "@/components/fund/types";

const TABS = [["overview", "خلاصه"], ["transfers", "انتقال و پرداخت"], ["entries", "گردش"], ["accounts", "حساب‌های بانکی"]] as [string, string][];
/** The fund's wallet and bank accounts (doc 10 C32–C33). */
export default function FundWalletPage() {
  const api = useApi();
  const [tab, setTab] = useState("overview");
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => { const t = new URLSearchParams(window.location.search).get("tab"); if (t && TABS.some(([k]) => k === t)) setTab(t); }, []);
  const q = useQuery("fund-wallet", () => api.get<O>("/admin/fund-wallet"));
  const done = (m: string) => { q.reload(); setToast(m); };
  return (
    <Shell title="کیف پول و حساب‌های صندوق">
      <div className="stack">
        <Tabs tabs={TABS} value={tab} onChange={setTab} />
        <ErrorBanner error={q.error} />
        {q.data && tab === "overview" && <Overview x={q.data} go={setTab} />}
        {q.data && tab === "accounts" && <Accounts rows={q.data.accounts} onDone={done} />}
        {q.data && tab === "transfers" && <Transfers x={q.data} onDone={done} />}
        {q.data && tab === "entries" && <Entries x={q.data} />}
      </div>
      <Toast message={toast} onDone={() => setToast(null)} />
    </Shell>
  );
}
