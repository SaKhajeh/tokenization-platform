"use client";
import { useEffect, useState } from "react";
import { useAction, useApi, useQuery, ErrorBanner } from "@tp/client/react";
import { Button, Card, Empty, JalaliDateInput, KV, Select, TextInput, fa, jdatetime, toman } from "@tp/ui";
import { ENTRY_FA, POCKET_FA, type Overview } from "./types";

interface Row { id: string; type: string; description: string | null; other: string | null; by: string | null; amount: string; balance: string; posted_at: string }
interface Page { count: number; total_in: string; total_out: string; next: string | null; items: Row[] }
const cell = (v: string) => { const s = /^[=+\-@\t\r]/.test(v) && !/^-?[\d.]+$/.test(v) ? `'${v}` : v; return `"${s.replace(/"/g, '""')}"`; };
const tomanPlain = (r: string) => { const n = BigInt(r), a = n < 0n ? -n : n; return `${n < 0n ? "-" : ""}${a / 10n}${a % 10n ? `.${a % 10n}` : ""}`; };

/** Every movement of the wallet, a pocket or a bank account, with the balance after it; downloads as a table for Excel (doc 10 C33). */
export function Entries({ x }: { x: Overview }) {
  const api = useApi();
  const [f, setF] = useState({ of: "wallet", from: "", to: "", type: "", q: "" });
  const [find, setFind] = useState("");
  const [more, setMore] = useState<Row[]>([]);
  const [next, setNext] = useState<string | null>(null);
  useEffect(() => { const t = setTimeout(() => setF((v) => (v.q === find.trim() ? v : { ...v, q: find.trim() })), 400); return () => clearTimeout(t); }, [find]);
  const qs = (extra: Record<string, string> = {}) => new URLSearchParams(Object.entries({ ...f, ...extra }).filter(([, v]) => v)).toString(), key = qs();
  const r = useQuery(`fund-entries:${key}`, () => api.get<Page>(`/admin/fund-wallet/entries?${key}`));
  useEffect(() => { setMore([]); setNext(r.data?.next ?? null); }, [r.data]);
  const older = useAction(async () => { const p = await api.get<Page>(`/admin/fund-wallet/entries?${qs({ before: next! })}`); setMore((m) => [...m, ...p.items]); setNext(p.next); });
  const save = useAction(async () => {
    const rows: Row[] = []; let before = "";
    do { const p = await api.get<Page>(`/admin/fund-wallet/entries?${qs({ limit: "5000", ...(before ? { before } : {}) })}`); rows.push(...p.items); before = p.next ?? ""; } while (before);
    const csv = [["زمان", "نوع", "شرح", "طرف", "ورودی (تومان)", "خروجی (تومان)", "مانده (تومان)", "ثبت‌کننده"], ...rows.map((e) => [jdatetime(e.posted_at), ENTRY_FA[e.type] ?? e.type, e.description ?? "", e.other ?? "", e.amount.startsWith("-") ? "" : tomanPlain(e.amount), e.amount.startsWith("-") ? tomanPlain(e.amount.slice(1)) : "", tomanPlain(e.balance), e.by ?? "سامانه"])].map((l) => l.map(cell).join(",")).join("\r\n");
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" })); a.download = `fund-wallet-${new Date().toISOString().slice(0, 10)}.csv`; a.click(); URL.revokeObjectURL(a.href);
  });
  const items = [...(r.data?.items ?? []), ...more];
  const places: [string, string][] = [["wallet", POCKET_FA.wallet], ["held", "کنار گذاشته برای پرداخت"], ["income", POCKET_FA.income], ["vat", POCKET_FA.vat], ["platform", POCKET_FA.platform], ["transit", "در راه بین حساب‌های صندوق"], ...x.accounts.filter((a) => ["active", "disabled"].includes(a.status) && (a.receives || a.pays || a.books !== "0")).map((a) => [a.id, `حساب بانکی: ${a.title}`] as [string, string])];
  return (
    <div className="stack">
      <Card>
        <div className="fieldset-grid">
          <Select label="گردش کجا؟" value={f.of} onValue={(v) => setF({ ...f, of: v })} options={places} />
          <JalaliDateInput label="از تاریخ" value={f.from} onValue={(v) => setF({ ...f, from: v })} />
          <JalaliDateInput label="تا تاریخ" value={f.to} onValue={(v) => setF({ ...f, to: v })} />
          <Select label="نوع" value={f.type || "all"} onValue={(v) => setF({ ...f, type: v === "all" ? "" : v })} options={[["all", "همه"], ...Object.entries(ENTRY_FA)]} />
          <TextInput label="جست‌وجو" value={find} onValue={setFind} hint="شرح یا نام شرکت" />
        </div>
      </Card>
      <ErrorBanner error={r.error ?? older.error ?? save.error} />
      {r.data && <Card title={`${fa(r.data.count)} ثبت`} action={<Button size="sm" variant="outline" busy={save.busy} disabled={!items.length} onClick={() => save.run()}>دریافت فایل اکسل (CSV)</Button>}>
        <div className="stack">
          <KV rows={[["جمع ورودی", toman(r.data.total_in)], ["جمع خروجی", toman(r.data.total_out)]]} />
          {items.length ? <div className="table-wrap"><table className="table">
            <thead><tr><th>زمان</th><th>شرح</th><th>طرف</th><th>مبلغ</th><th>مانده</th><th>ثبت‌کننده</th></tr></thead>
            <tbody>{items.map((e) => (
              <tr key={e.id}><td>{jdatetime(e.posted_at)}</td><td>{ENTRY_FA[e.type] ?? e.type}{e.description && <div className="t-small t-muted">{e.description}</div>}</td><td>{e.other ?? "—"}</td>
                <td className="num" style={{ color: e.amount.startsWith("-") ? "var(--danger-700)" : "var(--success-700)" }}>{e.amount.startsWith("-") ? "−" : "+"}{toman(e.amount.replace("-", ""))}</td><td className="num">{toman(e.balance)}</td><td>{e.by ?? "سامانه"}</td></tr>))}</tbody>
          </table></div> : <Empty title="در این بازه ثبتی نیست" />}
          {next && <div><Button variant="ghost" busy={older.busy} onClick={() => older.run()}>ثبت‌های قدیمی‌تر</Button></div>}
        </div>
      </Card>}
    </div>
  );
}
