/** «الحاقیه» (doc 10 C25): what changes in a signed contract, and the text both sides sign. */
import type { Machine } from "./stateMachines.js";
import { faDigits as digits, jalaliText, numberWords } from "./contracts.js";

const money = (n: bigint) => digits(n.toString().replace(/\B(?=(\d{3})+$)/g, "٬"));

export type AddendumStatus = "draft" | "review" | "published" | "signed" | "slot_pick" | "in_person" | "final" | "declined" | "cancelled";
/** `signed`: the company accepted; without a signing in person it is `final` at once, else a time is agreed first. */
export const ADDENDUM: Machine<AddendumStatus> = {
  draft: ["review", "cancelled"], review: ["draft", "published"], published: ["signed", "declined", "draft", "cancelled"], signed: ["slot_pick", "final", "cancelled"],
  slot_pick: ["in_person", "signed", "cancelled"], in_person: ["final", "cancelled"], final: [], declined: [], cancelled: [],
};
export const ADDENDUM_FA: Record<AddendumStatus, string> = { draft: "پیش‌نویس", review: "منتظر تأیید", published: "منتظر امضای شرکت", signed: "تعیین زمان امضای حضوری", slot_pick: "انتخاب زمان توسط شرکت", in_person: "منتظر امضای حضوری", final: "نافذ", declined: "شرکت نپذیرفت", cancelled: "لغو شد" };
/** `was` is the clause of the contract as it was signed; the text quotes it whole. */
export type AddendumClause = { op: "add"; text: string } | { op: "replace"; i: number; was: string; text: string } | { op: "remove"; i: number; was: string };
export type AddendumBlock = { p: string; bold?: boolean; center?: boolean } | { table: string[][] };

/** The addendum's whole text. The fund's lawyers must approve the fixed sentences here before real use. */
export function addendumText(x: {
  seq: number; date: string; fund: string; company: string; contract: { no: string; title: string; signed_on: string };
  clauses: readonly AddendumClause[]; items?: readonly { due: string; amount: string }[] | null; valid_to?: string | null;
}): AddendumBlock[] {
  const out: AddendumBlock[] = [
    { p: `الحاقیه‌ی شماره‌ی ${digits(x.seq)} قرارداد ${x.contract.title}`, bold: true, center: true },
    { p: `این الحاقیه در تاریخ ${jalaliText(x.date)} میان ${x.fund} («صندوق») و ${x.company} («شرکت») درباره‌ی قرارداد شماره‌ی ${x.contract.no} به تاریخ ${jalaliText(x.contract.signed_on)} تنظیم شد و جزء جدایی‌ناپذیر آن قرارداد است.` },
  ];
  let n = 0;
  const article = (t: string) => out.push({ p: `ماده‌ی ${digits(++n)} — ${t}`, bold: true });
  for (const c of x.clauses) {
    if (c.op === "add") { article("افزودن بند"); out.push({ p: "بند زیر به قرارداد افزوده می‌شود:" }, { p: c.text }); }
    else if (c.op === "remove") { article("حذف بند"); out.push({ p: "بند زیر از قرارداد حذف می‌شود:" }, { p: c.was }); }
    else { article("تغییر بند"); out.push({ p: "بند زیر از قرارداد:" }, { p: c.was }, { p: "با متن زیر جایگزین می‌شود:" }, { p: c.text }); }
  }
  if (x.items?.length) {
    const total = x.items.reduce((a, r) => a + BigInt(r.amount), 0n);
    article("زمان‌بندی تازه‌ی اقساط");
    out.push({ p: `مانده‌ی بدهی شرکت به مبلغ ${money(total)} ریال (${numberWords(total)} ریال) در قسط‌های زیر پرداخت می‌شود. این جدول جایگزین قسط‌های پرداخت‌نشده‌ی قرارداد است. وجه التزام تأخیری که تا روز امضای این الحاقیه پدید آمده، به جای خود باقی است.` },
      { table: [["ردیف", "سررسید", "مبلغ (ریال)", "مبلغ به حروف (ریال)"], ...x.items.map((r, i) => [digits(i + 1), jalaliText(r.due), money(BigInt(r.amount)), numberWords(BigInt(r.amount))])] });
  }
  if (x.valid_to) { article("تمدید مدت"); out.push({ p: `مدت اعتبار قرارداد تا تاریخ ${jalaliText(x.valid_to)} تمدید می‌شود.` }); }
  article("سایر شرایط");
  out.push({ p: "سایر مواد و شرایط قرارداد بدون تغییر به قوت خود باقی است." }, { table: [["صندوق", "شرکت", "ضامنین و وثیقه‌گذاران"], [x.fund, x.company, " "]] });
  return out;
}
