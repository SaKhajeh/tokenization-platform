"use client";
import { Button, JalaliDateInput, TextInput, fa, toman } from "@tp/ui";
import { R } from "@/components/CommitteeContract";

export interface Inst { due: string; amount: string }
export const toT = (r: string) => (BigInt(r) / 10n).toString();
export const tomorrow = () => new Date(Date.now() + 27.5 * 3600_000).toISOString().slice(0, 10);

/** The typed toman rows as rials that add up exactly: the last instalment carries the few rials that do not show in toman. */
export function exactItems(items: Inst[], remaining: string) {
  const parts = items.map((r) => BigInt(R(r.amount) || "0")), gap = BigInt(remaining) - parts.reduce((a, b) => a + b, 0n), early = tomorrow();
  return {
    gap, exact: items.map((r, i) => ({ due: r.due, amount: (parts[i] + (i === items.length - 1 && gap > 0n && gap < 10n ? gap : 0n)).toString() })),
    ok: gap >= 0n && gap < 10n && items.every((r, i) => r.due && parts[i] > 0n && r.due >= (i ? items[i - 1].due : early)),
  };
}
/** Instalments that replace every unpaid one: they must add up to the unpaid debt. */
export function NewInstalments({ remaining, items, onItems }: { remaining: string; items: Inst[]; onItems: (v: Inst[]) => void }) {
  const { gap } = exactItems(items, remaining), upd = (i: number, p: object) => onItems(items.map((r, j) => (j === i ? { ...r, ...p } : r)));
  return <>
    <p className="t-small t-muted">مانده‌ی بدهی {toman(remaining)} است. قسط‌های تازه جای همه‌ی قسط‌های پرداخت‌نشده را می‌گیرد؛ وجه التزام تا امروز سر جای خود می‌ماند.</p>
    {items.map((r, i) => <div key={i} className="slot-row">
      <JalaliDateInput label={`سررسید تازه‌ی ${fa(i + 1)}`} value={r.due} onValue={(v) => upd(i, { due: v })} />
      <TextInput label="مبلغ (تومان)" ltr digits value={r.amount} onValue={(v) => upd(i, { amount: v })} />
      <span />{items.length > 1 && <Button size="sm" variant="ghost" onClick={() => onItems(items.filter((_, j) => j !== i))}>حذف</Button>}
    </div>)}
    <div className="row"><Button size="sm" variant="outline" onClick={() => onItems([...items, { due: "", amount: gap > 0n ? toT(gap.toString()) : "" }])}>افزودن قسط</Button>
      <span className={gap >= 0n && gap < 10n ? "t-small t-muted" : "field-error"}>{gap >= 10n ? `${toman(gap)} کمتر از مانده‌ی بدهی` : gap < 0n ? `${toman(-gap)} بیشتر از مانده‌ی بدهی` : "برابر مانده‌ی بدهی"}</span></div>
  </>;
}
