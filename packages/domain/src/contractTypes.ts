/**
 * The contract library (doc 10 C22). A contract type is a Word text with rules of its own; each change is a new version
 * that a second person approves, and a contract stays with the version it was made from. A type belongs to one of the
 * fund's fourteen built-in families (its `base`), which decides where the committee can use it.
 */
import { TEMPLATES, type TemplateId } from "./contracts.js";
import type { Machine } from "./stateMachines.js";

/** equal: as the text says; regular: any amounts, the same spacing; free: any dates and amounts. */
export type InstalmentMode = "equal" | "regular" | "free";
export interface ContractRules {
  instalments: InstalmentMode;
  /** the whole debt may be called when an instalment is more than so many months late; 0 = from the first missed one */
  call_after_months: number;
  /** the guarantors agreed in the contract to any new dates */
  guarantors_consented: boolean;
  /** a late payment: overdue instalments first, or divided between them and the penalty */
  late_payment: "debt_first" | "pro_rata";
}
export const INSTALMENTS_FA: Record<InstalmentMode, string> = { equal: "فقط قسط‌های مساوی", regular: "مبلغ متفاوت، فاصله‌ی یکسان", free: "هر تاریخ و مبلغی" };

const FREE: TemplateId[] = ["ij", "vj", "vjn"], REGULAR: TemplateId[] = ["iq", "vq", "vqn"];
const CALL: Partial<Record<TemplateId, number>> = { ij: 1, vj: 1, vjn: 1, cj: 2, cq: 2 };
const CONSENT: TemplateId[] = ["ij", "vj", "cj", "cq", "vjn", "vqn"];
/** What the fund's own fourteen texts say. */
export function builtinRules(id: string): ContractRules {
  const t = id as TemplateId;
  return { instalments: FREE.includes(t) ? "free" : REGULAR.includes(t) ? "regular" : "equal", call_after_months: CALL[t] ?? 0, guarantors_consented: CONSENT.includes(t), late_payment: t === "ii" ? "pro_rata" : "debt_first" };
}
/** These families are lent and paid back in instalments, so the rules above matter for them. */
export const isLending = (base: string) => !["fs", "gm", "gs", "debt"].includes(base);

/** Where a default type is chosen; `bases` are the families that may stand there. */
export const CONTRACT_SLOTS = [
  { key: "cj", title: "خط اعتباری صندوق نوآوری", bases: ["cj"] },
  { key: "cq", title: "نمونه‌سازی (خط اعتباری)", bases: ["cq"] },
  { key: "internal", title: "تسهیلات داخلی", bases: ["ij", "ip", "ii", "iq"] },
  { key: "vj", title: "معاونت — جعاله با ضامن", bases: ["vj"] },
  { key: "vjn", title: "معاونت — جعاله بدون ضامن", bases: ["vjn"] },
  { key: "vq", title: "معاونت — قرض‌الحسنه با ضامن", bases: ["vq"] },
  { key: "vqn", title: "معاونت — قرض‌الحسنه بدون ضامن", bases: ["vqn"] },
  { key: "gs", title: "ضمانت‌نامه‌ی تکی", bases: ["gs"] },
  { key: "gm", title: "ضمانت‌نامه به دفعات", bases: ["gm"] },
  { key: "fs", title: "قرارداد دفعات خدمات مالی", bases: ["fs"] },
  { key: "debt", title: "خرید دین", bases: ["debt"] },
  { key: "crowd", title: "تأمین مالی جمعی", bases: ["ij"] },
] as const satisfies readonly { key: string; title: string; bases: readonly TemplateId[] }[];
export type SlotKey = (typeof CONTRACT_SLOTS)[number]["key"];
/** The slot of a built-in default (defaultTemplate). */
export const slotFor = (id: TemplateId, crowdfunding = false): SlotKey => (crowdfunding ? "crowd" : id === "ij" ? "internal" : (id as SlotKey));
export const slotBuiltin = (key: SlotKey): TemplateId => (key === "internal" || key === "crowd" ? "ij" : key);
export const slotAccepts = (key: SlotKey, base: string) => (CONTRACT_SLOTS.find((s) => s.key === key)!.bases as readonly string[]).includes(base);
export const baseTitle = (base: string) => TEMPLATES[base as TemplateId]?.title ?? base;

export type TypeVersionStatus = "draft" | "review" | "approved" | "cancelled";
export const TYPE_VERSION: Machine<TypeVersionStatus> = { draft: ["review", "cancelled"], review: ["approved", "draft"], approved: [], cancelled: [] };

export type TextChange = { op: "add"; to: string; /** the paragraph before it */ after: string | null } | { op: "del"; from: string } | { op: "change"; from: string; to: string };
/** What differs between two texts, paragraph by paragraph (longest common subsequence; a removal beside an addition is a change). */
export function textChanges(a: readonly string[], b: readonly string[]): TextChange[] {
  let s = 0, ea = a.length, eb = b.length;
  while (s < ea && s < eb && a[s] === b[s]) s++;
  while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) { ea--; eb--; }
  const n = ea - s, m = eb - s, L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a[s + i] === b[s + j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out: TextChange[] = [];
  let i = 0, j = 0, del: string[] = [], add: string[] = [];
  const flush = () => {
    for (let k = 0; k < Math.max(del.length, add.length); k++) out.push(k < del.length && k < add.length ? { op: "change", from: del[k], to: add[k] } : k < del.length ? { op: "del", from: del[k] } : { op: "add", to: add[k], after: s + j - add.length + k > 0 ? b[s + j - add.length + k - 1] : null });
    del = []; add = [];
  };
  while (i < n || j < m) {
    if (i < n && j < m && a[s + i] === b[s + j]) { flush(); i++; j++; }
    else if (j >= m || (i < n && L[i + 1][j] >= L[i][j + 1])) del.push(a[s + i++]);
    else add.push(b[s + j++]);
  }
  flush();
  return out;
}
