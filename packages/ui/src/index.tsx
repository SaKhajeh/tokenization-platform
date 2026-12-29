"use client";
/**
 * Core components (UX spec §5.4). Plain CSS classes from styles.css; no CSS-in-JS.
 * Everything is RTL-first; numbers and codes that must read left-to-right use the `ltr` class.
 */
import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ChangeEvent, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { statusOf, type Tone } from "./labels";
import { faText, latin, shown, typedText } from "./format";

export * from "./labels";
export * from "./format";
export * from "./tour";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

// ------------------------------------------------------------------ button
type BtnVariant = "primary" | "secondary" | "outline" | "danger" | "ghost";
export function Button({ variant = "primary", size, block, busy, className, children, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; size?: "sm"; block?: boolean; busy?: boolean }) {
  return (
    <button className={cx("btn", `btn-${variant}`, size === "sm" && "btn-sm", block && "btn-block", className)} disabled={p.disabled || busy} aria-busy={busy || undefined} {...p}>
      {busy ? "در حال انجام…" : children}
    </button>
  );
}

// ------------------------------------------------------------------ chips
export const Chip = ({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) => <span className={`chip chip-${tone}`}>{children}</span>;
export function Status({ kind, value }: { kind: string; value: string | null | undefined }) {
  const [label, tone] = statusOf(kind, value);
  return <Chip tone={tone}>{label}</Chip>;
}

// ------------------------------------------------------------------ card
export function Card({ title, action, dark, highlight, children, className }: { title?: ReactNode; action?: ReactNode; dark?: boolean; highlight?: boolean; children?: ReactNode; className?: string }) {
  return (
    <section className={cx("card", dark && "card-dark", highlight && "card-highlight", className)} data-title={typeof title === "string" ? title : undefined}>
      {(title || action) && (
        <div className="card-head">
          {typeof title === "string" ? <h2 className="t-h3">{title}</h2> : title}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

// ------------------------------------------------------------------ fields
const words = (x: ReactNode) => (typeof x === "string" ? faText(x) : x);
/**
 * Value and onChange of a field whose digits are always seen in Persian, whatever keyboard they come from.
 * `code`: numbers, phones, rates, e-mails: the page receives Latin digits. `text`: prose keeps the digits it shows.
 */
export function faInput(value: string | number | null | undefined, onValue: (v: string) => void, kind: "code" | "text" = "code") {
  const now = shown(String(value ?? ""));
  return {
    value: now,
    onChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const el = e.target, raw = el.value, out = kind === "code" ? latin(raw) : typedText(now, raw), next = shown(out);
      // written here, so that the caret stays where the person is typing
      if (next !== raw) { const at = el.selectionStart; el.value = next; try { el.setSelectionRange(at, at); } catch { /* a type without a caret */ } }
      onValue(out);
    },
  };
}
let fieldSeq = 0;
const useId = (id?: string) => {
  const r = useRef(id ?? `f${++fieldSeq}`);
  return r.current;
};

export function Field({ label, hint, error, children, id }: { label: ReactNode; hint?: ReactNode; error?: ReactNode; children: (id: string) => ReactNode; id?: string }) {
  const fid = useId(id);
  return (
    <div className="field">
      <label htmlFor={fid}>{words(label)}</label>
      {children(fid)}
      {error ? <span className="field-error" role="alert">{words(error)}</span> : hint ? <span className="field-hint">{words(hint)}</span> : null}
    </div>
  );
}

export function TextInput({ label, hint, error, ltr, digits, onValue, ...p }: Omit<InputHTMLAttributes<HTMLInputElement>, "onChange"> & { label: ReactNode; hint?: ReactNode; error?: ReactNode; ltr?: boolean; digits?: boolean; onValue: (v: string) => void }) {
  return (
    <Field label={label} hint={hint} error={error}>
      {(id) => (
        <input id={id} className={cx("input", ltr && "input-ltr")} aria-invalid={!!error || undefined} inputMode={digits ? "numeric" : undefined}
          {...p} placeholder={p.placeholder && shown(p.placeholder)} {...faInput(p.value as string, onValue, digits || ltr ? "code" : "text")} />
      )}
    </Field>
  );
}

export function TextArea({ label, hint, error, onValue, ...p }: Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "onChange"> & { label: ReactNode; hint?: ReactNode; error?: ReactNode; onValue: (v: string) => void }) {
  return (
    <Field label={label} hint={hint} error={error}>
      {(id) => <textarea id={id} className="textarea" {...p} {...faInput(p.value as string, onValue, "text")} />}
    </Field>
  );
}

export function Select({ label, hint, error, options, onValue, placeholder, ...p }: Omit<SelectHTMLAttributes<HTMLSelectElement>, "onChange"> & { label: ReactNode; hint?: ReactNode; error?: ReactNode; options: [string, string][]; placeholder?: string; onValue: (v: string) => void }) {
  return (
    <Field label={label} hint={hint} error={error}>
      {(id) => (
        <select id={id} className="select" onChange={(e) => onValue(e.target.value)} {...p} value={p.value ?? ""}>
          <option value="" disabled>{placeholder ?? "انتخاب کنید"}</option>
          {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      )}
    </Field>
  );
}

export function Check({ checked, onValue, children, disabled }: { checked: boolean; onValue: (v: boolean) => void; children: ReactNode; disabled?: boolean }) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onValue(e.target.checked)} />
      <span>{children}</span>
    </label>
  );
}

/** Six boxes, auto-advance, paste-friendly, auto-submit when complete (§6). */
export function OtpInput({ length = 6, onComplete, disabled }: { length?: number; onComplete: (code: string) => void; disabled?: boolean }) {
  const [vals, setVals] = useState<string[]>(Array(length).fill(""));
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  useEffect(() => refs.current[0]?.focus(), []);
  const set = (i: number, raw: string) => {
    const digits = latin(raw).replace(/\D/g, "");
    if (!digits) {
      const next = [...vals];
      next[i] = "";
      setVals(next);
      return;
    }
    const next = [...vals];
    for (let k = 0; k < digits.length && i + k < length; k++) next[i + k] = digits[k];
    setVals(next);
    const focus = Math.min(i + digits.length, length - 1);
    refs.current[focus]?.focus();
    if (next.every((v) => v)) onComplete(next.join(""));
  };
  return (
    <div className="otp" role="group" aria-label="کد یکبارمصرف">
      {vals.map((v, i) => (
        <input key={i} ref={(el) => { refs.current[i] = el; }} value={shown(v)} inputMode="numeric" autoComplete={i === 0 ? "one-time-code" : "off"} disabled={disabled}
          aria-label={faText(`رقم ${i + 1}`)} maxLength={length}
          onChange={(e) => set(i, e.target.value)}
          onKeyDown={(e) => { if (e.key === "Backspace" && !vals[i] && i > 0) refs.current[i - 1]?.focus(); }} />
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ feedback
export function Banner({ tone = "info", children, code }: { tone?: Tone; children: ReactNode; code?: string | null }) {
  return (
    <div className={`banner banner-${tone === "neutral" ? "info" : tone}`} role={tone === "danger" ? "alert" : "status"}>
      <div className="grow">
        {words(children)}
        {code ? <div className="banner-code">کد پیگیری: {code}</div> : null}
      </div>
    </div>
  );
}

export function Empty({ title, children, action }: { title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <div className="t-h3" style={{ color: "var(--neutral-900)" }}>{title}</div>
      {children ? <div>{children}</div> : null}
      {action}
    </div>
  );
}

export function Tracker({ steps, current }: { steps: string[]; current: number }) {
  return (
    <ol className="tracker">
      {steps.map((s, i) => <li key={s} className={i < current ? "done" : i === current ? "current" : "todo"}>{s}</li>)}
    </ol>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: [T, ReactNode][]; value: T; onChange: (t: T) => void }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map(([k, l]) => (
        <button key={k} role="tab" type="button" className="tab" data-tab={k} aria-selected={value === k} onClick={() => onChange(k)}>{l}</button>
      ))}
    </div>
  );
}

export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="scrim" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet stack" role="dialog" aria-modal="true" aria-label={typeof title === "string" ? title : undefined}>
        <div className="row-between">
          <h2 className="t-h2">{title}</h2>
          <Button variant="ghost" onClick={onClose} aria-label="بستن">بستن</Button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function CopyField({ value, label }: { value: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="stack-sm">
      {label ? <span className="field-label">{label}</span> : null}
      <div className="copy">
        <code>{value}</code>
        <Button variant="ghost" size="sm" onClick={async () => { await navigator.clipboard?.writeText(value); setDone(true); setTimeout(() => setDone(false), 1500); }}>
          {done ? "کپی شد" : "کپی"}
        </Button>
      </div>
    </div>
  );
}

export function Progress({ value, max, label }: { value: number; max: number; label?: string }) {
  const p = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return <div className="progress" role="progressbar" aria-valuenow={p} aria-valuemin={0} aria-valuemax={100} aria-label={label}><span style={{ width: `${p}%` }} /></div>;
}

export function Toast({ message, onDone }: { message: string | null; onDone: () => void }) {
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(onDone, 2600);
    return () => clearTimeout(t);
  }, [message, onDone]);
  return message ? <div className="toast" role="status">{message}</div> : null;
}

export function KV({ rows }: { rows: [ReactNode, ReactNode][] }) {
  return (
    <dl className="kv">
      {rows.map(([k, v], i) => (
        <div key={i} style={{ display: "contents" }}>
          <dt>{words(k)}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

// ------------------------------------------------------------------ Jalali date (۱۴۰۵/۱۲/۱۲ in three boxes, stored as ISO)
import { isoToJalali, jalaliToIso } from "@tp/domain/jalali";
const PART = [["سال", 4], ["ماه", 2], ["روز", 2]] as const;
const WHOLE = /^\s*(\d{4})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(\d{1,2})\s*$/;
const pad2 = (x: string) => (x.length === 1 && x !== "0" ? `0${x}` : x);
const partsOf = (t: string): string[] => { const m = WHOLE.exec(latin(t)); return m ? [m[1], pad2(m[2]), pad2(m[3])] : ["", "", ""]; };
const realDate = (p: string[]) => { try { return p[0].length === 4 && jalaliToIso(p.join("/")) ? p.map(pad2).join("/") : null; } catch { return null; } };
/**
 * Year, month and day, each in its own box under its name. The next box takes over when one is full or «/» is typed, and a
 * whole date may be pasted. Gives "1405/12/12", or "" while it is not a date. The field's label belongs to the year.
 */
function DateBoxes({ id, value, onText, onNone, disabled, invalid }: { id: string; value: string; onText: (t: string) => void; /** a dash was typed: there is no such date */ onNone?: () => void; disabled?: boolean; invalid?: boolean }) {
  const [parts, setParts] = useState(partsOf(value));
  const [left, setLeft] = useState(false); // the person went on to another field
  const last = useRef(value), box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (value !== last.current) { last.current = value; setParts(partsOf(value)); setLeft(false); } }, [value]);
  const go = (i: number) => { const el = box.current?.querySelectorAll("input")[i]; el?.focus(); el?.select(); };
  const put = (p: string[]) => { setParts(p); const t = realDate(p) ?? ""; if (t !== last.current) { last.current = t; onText(t); } };
  const type = (i: number, raw: string) => {
    const t = latin(raw), whole = WHOLE.exec(t);
    setLeft(false);
    if (onNone && /^\s*[—–-]\s*$/.test(t)) { onNone(); return; }
    if (whole) { put([whole[1], pad2(whole[2]), pad2(whole[3])]); return; }
    const p = [...parts];
    let rest = t.replace(/\D/g, ""), k = i;
    // what does not fit goes on to the next box, so eight digits in a row are a date too
    do { p[k] = rest.slice(0, PART[k][1]); rest = rest.slice(PART[k][1]); if (rest) k++; } while (rest && k < 3);
    k = Math.min(k, 2);
    const full = p[k].length === PART[k][1] || (k === 1 && /^[2-9]$/.test(p[k])) || (p[k] !== "" && /[/.\-\s]$/.test(t));
    if (full && k > 0) p[k] = pad2(p[k]);
    put(p);
    if (full && k < 2 && t.length >= raw.length) go(k + 1); else if (k !== i) go(k);
  };
  const some = parts.some(Boolean), bad = some && !realDate(parts) && (left || (parts[0].length === 4 && parts[1].length === 2 && parts[2].length === 2));
  return <>
    <div ref={box} className={cx("date-in", (invalid || bad) && "bad", invalid && !some && "blank", disabled && "off")} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) { setLeft(true); const p = [parts[0], pad2(parts[1]), pad2(parts[2])]; if (p.join() !== parts.join()) put(p); } }}>
      {PART.map(([name, size], i) => <span key={name} className="date-part">
        <input id={i ? undefined : id} aria-label={i ? name : undefined} aria-describedby={i ? undefined : `${id}-y`} aria-invalid={invalid || bad || undefined} inputMode="numeric" autoComplete="off" disabled={disabled} size={size}
          placeholder={"-".repeat(size)} value={shown(parts[i])} onFocus={(e) => e.target.select()} onChange={(e) => type(i, e.target.value)}
          onKeyDown={(e) => { if (e.key === "Backspace" && !parts[i] && i) { e.preventDefault(); go(i - 1); } else if (e.key === "ArrowRight" && i < 2 && e.currentTarget.selectionEnd === parts[i].length) { e.preventDefault(); go(i + 1); } else if (e.key === "ArrowLeft" && i && e.currentTarget.selectionStart === 0) { e.preventDefault(); go(i - 1); } }} />
        <small id={i ? undefined : `${id}-y`}>{name}</small>
      </span>)}
    </div>
    {bad && <span className="field-error" role="alert">{left && parts.some((x) => !x) ? "سال، ماه و روز را کامل کنید." : "این تاریخ در تقویم شمسی نیست."}</span>}
  </>;
}
/** Accepts ISO dates and Jalali strings ("1398/01/15", as the registry returns) and always emits ISO (YYYY-MM-DD). */
export function JalaliDateInput({ label, value, onValue, hint, error, disabled }: { label: ReactNode; value: string | null | undefined; onValue: (iso: string) => void; hint?: ReactNode; error?: ReactNode; disabled?: boolean }) {
  const text = !value ? "" : /^\d{4}-\d{2}-\d{2}/.test(value) ? isoToJalali(value.slice(0, 10)) : value;
  return <Field label={label} hint={hint} error={error}>{(id) => <DateBoxes id={id} value={text} onText={(t) => onValue(t ? jalaliToIso(t) : "")} disabled={disabled} invalid={!!error} />}</Field>;
}
/** A date kept as Jalali text (a blank of a contract), or «—» when there is none. */
export function JalaliTextInput({ label, value, onValue, hint, missing, disabled }: { label: ReactNode; value: string; onValue: (jalali: string) => void; hint?: ReactNode; missing?: boolean; disabled?: boolean }) {
  if (value.trim() && !WHOLE.test(latin(value))) return <TextInput label={label} value={value} onValue={onValue} disabled={disabled} hint={value.trim() === "—" ? "ندارد؛ برای نوشتن تاریخ، خط تیره را پاک کنید" : hint} />;
  return <Field label={label} hint={hint}>{(id) => <><DateBoxes id={id} value={partsOf(value).some(Boolean) ? partsOf(value).join("/") : ""} onText={(t) => onValue(shown(t))} onNone={() => onValue("—")} invalid={missing} disabled={disabled} />
    {!value && !disabled && <button type="button" className="linklike t-small" onClick={() => onValue("—")}>ندارد (—)</button>}</>}</Field>;
}

// ------------------------------------------------------------------ a contract's text (doc 10 C7), printable
export interface ContractSegment { text: string; field?: string; missing?: boolean }
export type ContractBlock = { p: ContractSegment[]; center?: boolean; bold?: boolean } | { table: ContractSegment[][][]; spans?: [number, number][][] };
const Seg = ({ s, mark }: { s: ContractSegment; mark?: boolean }) =>
  s.missing ? <span className={mark ? "cf-missing" : "cf-line"}>{mark ? s.text : "................"}</span> : s.field ? <b className={mark ? "cf" : undefined}>{s.text}</b> : <>{s.text}</>;
/** `mark` shows which passages were filled and which are still blank (the fund's draft); without it, the clean text. */
export function ContractText({ blocks, mark, title, number }: { blocks: ContractBlock[]; mark?: boolean; title?: string; number?: string }) {
  return (
    <div className="contract-text">
      {title && <div className="contract-head"><h2>قرارداد {title}</h2>{number && <span>شماره: <span className="ltr">{number}</span></span>}</div>}
      {blocks.map((b, i) => "table" in b
        ? <div key={i} className="contract-table"><table><tbody>{b.table.map((r, j) => <tr key={j}>{r.map((c, k) => b.spans?.[j]?.[k]?.[1] === 0 ? null : <td key={k} colSpan={b.spans?.[j]?.[k]?.[0]} rowSpan={b.spans?.[j]?.[k]?.[1]}>{c.map((s, n) => <Seg key={n} s={s} mark={mark} />)}</td>)}</tr>)}</tbody></table></div>
        : <p key={i} style={{ textAlign: b.center ? "center" : undefined, fontWeight: b.bold ? 700 : undefined }}>{b.p.map((s, n) => <Seg key={n} s={s} mark={mark} />)}</p>)}
    </div>
  );
}
