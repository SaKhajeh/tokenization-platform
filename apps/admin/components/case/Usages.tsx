"use client";
import { useState } from "react";
import { useAction, useApi, useQuery, ErrorBanner } from "@tp/client/react";
import { Button, Card, Empty, Select, TextInput, dec, latin, toman } from "@tp/ui";

interface Usage { id: string; source_type: string; description: string; amount: string; held?: string; ra: number; re: number; active: boolean; deduction: string; remaining_after: string }
interface Limit { limit: string; used: string; available: string; remaining_norm: string; ra: number; re: number; usages: Usage[] }
const SRC: Record<string, string> = { existing_guarantee: "ضمانت‌نامه‌ی موجود", existing_facility: "تسهیلات موجود" };
const three = (x: string) => /^(0\.\d{1,3}|1(\.0{1,3})?)$/.test(latin(x)) && Number(latin(x)) > 0;

/**
 * Commitments the company already has with the fund (doc 07 §7.5): each one uses amount ÷ (Ra × Re) of the norm, so
 * the remaining limit shrinks. Ra and Re start from the case's.
 */
export function Usages({ orgId, canWrite, canRelease }: { orgId: string; canWrite: boolean; canRelease: boolean }) {
  const api = useApi();
  const q = useQuery(`limit:${orgId}`, () => api.get<Limit | null>(`/admin/orgs/${orgId}/credit-limit`));
  const [f, setF] = useState({ source_type: "existing_guarantee", description: "", amount: "", ra: "", re: "" });
  const [why, setWhy] = useState<Record<string, string>>({});
  const L = q.data;
  const ra = f.ra || (L ? String(L.ra) : ""), re = f.re || (L ? String(L.re) : "");
  const rials = latin(f.amount).replace(/\D/g, "") ? (BigInt(latin(f.amount).replace(/\D/g, "")) * 10n).toString() : "";
  const add = useAction(async () => { await api.post(`/admin/orgs/${orgId}/limit-usages`, { source_type: f.source_type, description: f.description.trim(), amount: rials, ra: Number(latin(ra)), re: Number(latin(re)) }); setF({ source_type: "existing_guarantee", description: "", amount: "", ra: "", re: "" }); q.reload(); });
  const release = useAction(async (_k, id: string) => { await api.post(`/admin/limit-usages/${id}/release`, { reason: (why[id] ?? "").trim() }); q.reload(); });
  if (!L) return null;
  return (
    <Card title="تعهدات موجود شرکت نزد صندوق">
      <div className="stack">
        <p className="t-small t-muted">حد: {toman(L.limit)} — استفاده‌شده: {toman(L.used)} — قابل استفاده: {toman(L.available)}. هر تعهد به اندازه‌ی مبلغ ÷ (Ra × Re) از نُرم کم می‌کند.</p>
        <ErrorBanner error={q.error ?? release.error} />
        {L.usages.length ? (
          <div className="table-wrap"><table className="table">
            <thead><tr><th>نوع</th><th>شرح</th><th>مبلغ</th><th>Ra/Re</th><th>کسر از نُرم</th><th>وضعیت</th><th /></tr></thead>
            <tbody>{L.usages.map((u) => (
              <tr key={u.id}><td>{SRC[u.source_type] ?? u.source_type}</td><td>{u.description}</td><td className="num">{toman(u.amount)}{u.active && u.held !== undefined && u.held !== u.amount && <div className="t-small t-muted">مانده در حد: {toman(u.held)}</div>}</td><td>{dec(u.ra, 3)} / {dec(u.re, 3)}</td>
                <td className="num">{toman(u.deduction)}</td><td>{u.active ? <span className="chip chip-info">فعال</span> : <span className="chip chip-neutral">آزاد شده</span>}</td>
                <td>{u.active && canRelease && <span className="row"><input className="input" style={{ minHeight: 32, width: 150 }} aria-label="دلیل آزادسازی" placeholder="دلیل آزادسازی" value={why[u.id] ?? ""} onChange={(e) => setWhy({ ...why, [u.id]: e.target.value })} />
                  <Button size="sm" variant="ghost" disabled={(why[u.id] ?? "").trim().length < 3} onClick={() => release.run(u.id)}>آزادسازی</Button></span>}</td></tr>
            ))}</tbody>
          </table></div>
        ) : <Empty title="تعهدی ثبت نشده است" />}
        {canWrite && (
          <div className="stack">
            <div className="fieldset-grid">
              <Select label="نوع تعهد" value={f.source_type} onValue={(v) => setF({ ...f, source_type: v })} options={Object.entries(SRC)} />
              <TextInput label="شرح" value={f.description} onValue={(v) => setF({ ...f, description: v })} placeholder="مثلاً ضمانت‌نامه‌ی حسن انجام کار ۱۴۰۴" />
              <TextInput label="مبلغ (تومان)" ltr value={f.amount} onValue={(v) => setF({ ...f, amount: v })} />
              <TextInput label="Ra" ltr value={ra} onValue={(v) => setF({ ...f, ra: v })} />
              <TextInput label="Re" ltr value={re} onValue={(v) => setF({ ...f, re: v })} />
            </div>
            <ErrorBanner error={add.error} />
            <div><Button size="sm" busy={add.busy} disabled={f.description.trim().length < 3 || !rials || !three(ra) || !three(re)} onClick={() => add.run()}>ثبت تعهد</Button></div>
          </div>
        )}
      </div>
    </Card>
  );
}
