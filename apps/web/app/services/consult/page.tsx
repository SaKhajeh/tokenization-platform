"use client";
import { useMemo, useState } from "react";
import { useAction, useApi, useQuery, ErrorBanner } from "@tp/client/react";
import { Banner, Button, Card, Chip, KV, Select, TextInput, Toast, fa, jdate } from "@tp/ui";
import { CONSULT_MODES, CONSULT_TOPICS, SLOT_FA, WEEKDAY_FA, persianWeekday, type ConsultSlot } from "@tp/domain/consultation";
import { isoToJalali, jalaliToIso } from "@tp/domain/jalali";
import { Shell } from "@/components/Shell";
import { useMe } from "@/lib/me";

interface Day { date: string; off: "past" | "weekend" | "holiday" | "too_far" | null; slots: { slot: ConsultSlot; free: boolean }[] }
interface Avail { today: string; holidays: { date: string; title: string }[]; days: Day[] }
interface Booking { id: string; consult_no: string; topic: string; mode: string; note: string | null; date: string; slot: ConsultSlot; status: string; staff_note: string | null; cancel_reason: string | null; expert_name: string | null }
const JMONTH = ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور", "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"];
const JWEEK = ["ش", "ی", "د", "س", "چ", "پ", "ج"];
const ST: Record<string, [string, "warning" | "success" | "neutral" | "danger" | "info"]> = { requested: ["در انتظار تأیید صندوق", "warning"], confirmed: ["تأیید شد", "success"], done: ["برگزار شد", "neutral"], no_show: ["برگزار نشد", "danger"], cancelled: ["لغو شد", "neutral"] };
const TOPIC = Object.fromEntries(CONSULT_TOPICS) as Record<string, string>;
const MODE = Object.fromEntries(CONSULT_MODES) as Record<string, string>;
const jlen = (y: number, m: number) => { if (m <= 6) return 31; if (m <= 11) return 30; try { jalaliToIso(`${y}/12/30`); return 30; } catch { return 29; } };
const label = (b: { date: string; slot: ConsultSlot }) => `${WEEKDAY_FA[persianWeekday(b.date)]} ${jdate(b.date)}، ساعت ${SLOT_FA[b.slot]}`;

/** Consultation (doc 09 S27): pick a day on the Solar Hijri calendar and an hour; the fund confirms. */
export default function ConsultPage() {
  const api = useApi();
  const { org } = useMe();
  const av = useQuery(org ? "consult-av" : null, () => api.get<Avail>("/consultations/availability"));
  const mine = useQuery(org ? "consult-mine" : null, () => api.get<Booking[]>("/consultations"));
  const [mi, setMi] = useState(0);
  const [day, setDay] = useState<string | null>(null);
  const [slot, setSlot] = useState<ConsultSlot | null>(null);
  const [f, setF] = useState({ topic: "services", mode: "phone", note: "" });
  const [toast, setToast] = useState<string | null>(null);
  const open = mine.data?.find((b) => ["requested", "confirmed"].includes(b.status));
  const book = useAction(async (idem) => {
    await api.post("/consultations", { date: day, slot, mode: f.mode, topic: f.topic, note: f.note.trim() || null }, { idem });
    setDay(null); setSlot(null); mine.reload(); av.reload(); setToast("درخواست وقت ثبت شد");
  });
  const cancel = useAction(async (idem, id: string) => { await api.post(`/consultations/${id}/cancel`, {}, { idem }); mine.reload(); av.reload(); });

  const months = useMemo(() => {
    if (!av.data) return [];
    const first = av.data.days[0]?.date, last = av.data.days[av.data.days.length - 1]?.date;
    if (!first) return [];
    const out: { y: number; m: number }[] = [];
    let [y, m] = isoToJalali(first).split("/").map(Number);
    const [ly, lm] = isoToJalali(last).split("/").map(Number);
    while (y < ly || (y === ly && m <= lm)) { out.push({ y, m }); m++; if (m > 12) { m = 1; y++; } }
    return out;
  }, [av.data]);
  const byDate = useMemo(() => new Map((av.data?.days ?? []).map((d) => [d.date, d])), [av.data]);
  const holByDate = useMemo(() => new Map((av.data?.holidays ?? []).map((h) => [h.date, h.title])), [av.data]);
  const cur = months[Math.min(mi, months.length - 1)];
  const sel = day ? byDate.get(day) : null;

  return (
    <Shell title="مشاوره">
      <div className="stack">
        <Card title="مشاوره با کارشناسان صندوق">
          <p>درباره‌ی انتخاب خدمت مناسب، آماده‌سازی مدارک و پرونده‌ی اعتباری یا سرمایه‌گذاری با کارشناسان صندوق گفت‌وگو کنید. روز و ساعت را از تقویم انتخاب کنید؛ کارشناس صندوق قرار را تأیید می‌کند.</p>
        </Card>
        <ErrorBanner error={av.error ?? mine.error ?? cancel.error} />
        {open && (
          <Card title={`قرار مشاوره‌ی شما — ${open.consult_no}`} highlight action={<Chip tone={ST[open.status][1]}>{ST[open.status][0]}</Chip>}>
            <KV rows={[["زمان", label(open)], ["نوع جلسه", MODE[open.mode]], ["موضوع", TOPIC[open.topic]], ...(open.expert_name ? [["کارشناس", open.expert_name] as [string, string]] : []), ...(open.staff_note ? [["پیام صندوق", open.staff_note] as [string, string]] : [])]} />
            <div style={{ marginTop: 8 }}><Button variant="ghost" size="sm" busy={cancel.busy} onClick={() => cancel.run(open.id)}>لغو قرار</Button></div>
          </Card>
        )}
        {!open && av.data && cur && (
          <>
            <Card title="جلسه">
              <div className="stack">
                <Select label="موضوع" value={f.topic} onValue={(v) => setF({ ...f, topic: v })} options={CONSULT_TOPICS.map(([k, v]) => [k, v])} />
                <div><span className="field-label">نوع جلسه</span><div className="pills">{CONSULT_MODES.map(([k, v]) => (
                  <label key={k} className={`pill-opt ${f.mode === k ? "on" : ""}`}><input type="radio" name="mode" checked={f.mode === k} onChange={() => setF({ ...f, mode: k })} />{v}</label>
                ))}</div></div>
                <TextInput label="موضوع در یک جمله (اختیاری)" value={f.note} onValue={(v) => setF({ ...f, note: v })} placeholder="مثلاً آماده‌کردن جداول هزینه‌کرد طرح" />
              </div>
            </Card>
            <Card title="روز">
              <div className="row-between cal-head">
                <Button variant="ghost" size="sm" disabled={mi <= 0} onClick={() => setMi(mi - 1)}>ماه قبل →</Button>
                <b>{JMONTH[cur.m - 1]} {fa(cur.y)}</b>
                <Button variant="ghost" size="sm" disabled={mi >= months.length - 1} onClick={() => setMi(mi + 1)}>← ماه بعد</Button>
              </div>
              <div className="cal" role="grid" aria-label={`تقویم ${JMONTH[cur.m - 1]}`}>
                {JWEEK.map((w) => <div key={w} className="cal-w">{w}</div>)}
                {Array.from({ length: persianWeekday(jalaliToIso(`${cur.y}/${String(cur.m).padStart(2, "0")}/01`)) }, (_, i) => <div key={`e${i}`} />)}
                {Array.from({ length: jlen(cur.y, cur.m) }, (_, i) => {
                  const iso = jalaliToIso(`${cur.y}/${String(cur.m).padStart(2, "0")}/${String(i + 1).padStart(2, "0")}`);
                  const d = byDate.get(iso), hol = holByDate.get(iso);
                  const full = d && !d.off && d.slots.every((s) => !s.free);
                  const off = !d || !!d.off || full;
                  return <button key={iso} type="button" className={`cal-d ${day === iso ? "on" : ""} ${iso === av.data!.today ? "today" : ""} ${hol ? "hol" : ""}`} disabled={off}
                    title={hol ?? (full ? "ظرفیت تکمیل" : "")} aria-label={`${fa(i + 1)} ${JMONTH[cur.m - 1]}${hol ? ` — ${hol}` : ""}`} onClick={() => { setDay(iso); setSlot(null); }}>{fa(i + 1)}</button>;
                })}
              </div>
              {(() => {
                const hs = (av.data.holidays ?? []).filter((h) => isoToJalali(h.date).startsWith(`${cur.y}/${String(cur.m).padStart(2, "0")}`));
                return hs.length ? <ul className="list t-small" style={{ marginTop: 8 }}>{hs.map((h) => <li key={h.date}><span>{fa(Number(isoToJalali(h.date).slice(8)))} {JMONTH[cur.m - 1]}</span><span className="grow">{h.title}</span><Chip tone="danger">تعطیل رسمی</Chip></li>)}</ul> : null;
              })()}
              <p className="t-small t-muted">پنجشنبه‌ها، جمعه‌ها و تعطیلات رسمی بسته است؛ نزدیک‌ترین وقت از فردا است.</p>
            </Card>
            {sel && (
              <Card title={`ساعت — ${WEEKDAY_FA[persianWeekday(sel.date)]} ${jdate(sel.date)}`}>
                <div className="pills">{sel.slots.map((s) => (
                  <button key={s.slot} type="button" className={`pill-opt ${slot === s.slot ? "on" : ""}`} disabled={!s.free} onClick={() => setSlot(s.slot)}>{SLOT_FA[s.slot]}{s.free ? "" : " (پر)"}</button>
                ))}</div>
              </Card>
            )}
            <ErrorBanner error={book.error} />
            <div className="sticky-cta">
              <Button block busy={book.busy} disabled={!day || !slot} onClick={() => book.run()}>{day && slot ? `ثبت قرار: ${label({ date: day, slot })}` : "روز و ساعت را انتخاب کنید"}</Button>
            </div>
          </>
        )}
        {!!mine.data?.filter((b) => b !== open).length && (
          <Card title="قرارهای پیشین">
            <ul className="list">{mine.data.filter((b) => b !== open).map((b) => (
              <li key={b.id}><span className="grow">{label(b)} — {TOPIC[b.topic]}{b.cancel_reason && b.status === "cancelled" ? <div className="t-small t-muted">{b.cancel_reason}</div> : null}</span><Chip tone={ST[b.status][1]}>{ST[b.status][0]}</Chip></li>
            ))}</ul>
          </Card>
        )}
        {!org && <Banner tone="info">برای رزرو وقت، ابتدا وارد حساب شرکت شوید.</Banner>}
      </div>
      <Toast message={toast} onDone={() => setToast(null)} />
    </Shell>
  );
}
