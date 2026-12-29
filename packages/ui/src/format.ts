import { formatMoney, toPersianDigits } from "@tp/domain/money";
import { formatJalali, isoFromUtcDate } from "@tp/domain/jalali";

export const fa = (x: string | number | bigint | null | undefined) => (x === null || x === undefined ? "—" : toPersianDigits(String(x)));

/** Rials (string from the API) → "۱۲٬۵۰۰ تومان". */
export function toman(rials: string | bigint | null | undefined, withUnit = true): string {
  if (rials === null || rials === undefined || rials === "") return "—";
  return formatMoney(BigInt(rials), { unit: "toman", withUnit });
}

/** Large amounts: "۱٫۲ میلیارد تومان" (§6); the exact figure belongs in a title attribute. */
/** A computed ceiling: whole tomans, rounded down (the exact figure can end in single rials). */
export const tomanWhole = (rials: string | bigint | null | undefined): string => (rials === null || rials === undefined || rials === "" ? "—" : toman(((BigInt(rials) / 10n) * 10n).toString()));
export function tomanShort(rials: string | bigint | null | undefined): string {
  if (rials === null || rials === undefined || rials === "") return "—";
  const t = Number(BigInt(rials) / 10n);
  const units: [number, string][] = [[1e12, "هزار میلیارد"], [1e9, "میلیارد"], [1e6, "میلیون"]];
  for (const [v, w] of units) if (Math.abs(t) >= v) return `${toPersianDigits((t / v).toFixed(t / v >= 100 ? 0 : 1).replace(/\.0$/, "").replace(".", "٫"))} ${w} تومان`;
  return toman(rials);
}

/** Million rials (financial statements) → "۳۱۰٬۰۰۰". */
export function millions(x: number | string | null | undefined): string {
  if (x === null || x === undefined || x === "") return "—";
  const n = Math.round(Number(x));
  const s = Math.abs(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, "٬");
  return toPersianDigits(`${n < 0 ? "-" : ""}${s}`);
}

export const pct = (x: number | null | undefined, digits = 1) => (x === null || x === undefined || !Number.isFinite(x) ? "—" : `${toPersianDigits((x * 100).toFixed(digits).replace(".", "٫"))}٪`);
export const dec = (x: number | null | undefined, digits = 2) => (x === null || x === undefined || !Number.isFinite(x) ? "—" : toPersianDigits(x.toFixed(digits).replace(".", "٫")));

/** Calendar date (YYYY-MM-DD) or timestamp → Jalali date, Tehran time zone for timestamps. */
export function jdate(v: string | null | undefined): string {
  if (!v) return "—";
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return formatJalali(v);
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return v;
  return formatJalali(isoFromUtcDate(new Date(d.getTime() + 3.5 * 3600_000)));
}

export function jdatetime(v: string | null | undefined): string {
  if (!v) return "—";
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return v;
  const t = new Date(d.getTime() + 3.5 * 3600_000);
  const hh = String(t.getUTCHours()).padStart(2, "0"), mm = String(t.getUTCMinutes()).padStart(2, "0");
  return `${jdate(v)} ${toPersianDigits(`${hh}:${mm}`)}`;
}

/** Persian/Arabic digits typed by the user → Latin digits for the API. */
export const latin = (s: string) => s.replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))).replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));

/** A text's own numbers in Persian digits; a code with Latin letters (CT-1405-00031, an e-mail) stays as it is. */
export const faText = (s: string) => s.replace(/\S+/g, (t) => (/[A-Za-z@]/.test(t) ? t : toPersianDigits(t)));
/** How a field shows its value: a number, a date or a phone in Persian digits whatever the digits it is stored in. */
export const shown = (v: string) => (/^[\d۰-۹٠-٩\s.,٫٬/:+\-–—()٪%]*$/.test(v) ? toPersianDigits(latin(v)) : v);
/** Prose: only what was just typed or pasted takes Persian digits; the rest of the text is not touched. */
export function typedText(was: string, now: string): string {
  if (!/[\d٠-٩]/.test(now)) return now;
  let a = 0, z = 0;
  while (a < was.length && a < now.length && was[a] === now[a]) a++;
  while (z < was.length - a && z < now.length - a && was[was.length - 1 - z] === now[now.length - 1 - z]) z++;
  const end = now.length - z;
  return now.replace(/\S+/g, (t, at: number) => (/[A-Za-z@]/.test(t) ? t : t.replace(/[\d٠-٩]/g, (d, k: number) => (at + k >= a && at + k < end ? toPersianDigits(latin(d)) : d))));
}
