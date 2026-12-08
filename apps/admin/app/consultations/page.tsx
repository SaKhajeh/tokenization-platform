"use client";
import { useState } from "react";
import { useAction, useApi, useQuery, ErrorBanner } from "@tp/client/react";
import { Banner, Button, Card, Chip, Empty, JalaliDateInput, Tabs, TextInput, Toast, jdate } from "@tp/ui";
import { CONSULT_MODES, CONSULT_TOPICS, SLOT_FA, WEEKDAY_FA, persianWeekday, type ConsultSlot } from "@tp/domain/consultation";
import { Shell } from "@/components/Shell";
import { useStaff } from "@/lib/me";

interface Row {
  id: string; consult_no: string; topic: string; mode: string; note: string | null; date: string; slot: ConsultSlot; status: string; staff_note: string | null;
  outcome_note: string | null; cancel_reason: string | null; legal_name: string; booked_by_name: string | null; booked_by_mobile: string | null; expert_name: string | null;
}
const ST: Record<string, [string, "warning" | "success" | "neutral" | "danger" | "info"]> = { requested: ["در انتظار تأیید", "warning"], confirmed: ["تأیید شد", "success"], done: ["برگزار شد", "neutral"], no_show: ["برگزار نشد", "danger"], cancelled: ["لغو شد", "neutral"] };
const TOPIC = Object.fromEntries(CONSULT_TOPICS) as Record<string, string>;
const MODE = Object.fromEntries(CONSULT_MODES) as Record<string, string>;
const today = () => new Date(Date.now() + 3.5 * 3600_000).toISOString().slice(0, 10);
const when = (r: { date: string; slot: ConsultSlot }) => `${WEEKDAY_FA[persianWeekday(r.date)]} ${jdate(r.date)}، ${SLOT_FA[r.slot]}`;

/** Consultations (doc 09 S27): confirm a requested slot (you become the consultant), cancel with a reason, record the meeting; the holidays. */
export default function Consultations() {
  const api = useApi();
  const { has, can: cap } = useStaff();
  const view = cap("consult.view");
  // the permissions arrive after the first render: the first tab follows them until the person picks one
  const [picked, setTab] = useState<"requested" | "confirmed" | "past" | "holidays" | null>(null);
  const tab = picked ?? (view ? "requested" : "holidays");
  const q = useQuery(tab === "holidays" || !view ? null : "consultations", () => api.get<Row[]>("/admin/consultations"));
  const [sel, setSel] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [toast, setToast] = useState<string | null>(null);
  const act = useAction(async (idem, id: string, what: "confirm" | "cancel" | "done" | "no_show") => {
    const path = what === "done" || what === "no_show" ? "close" : what;
    const body = what === "confirm" ? { note: text.trim() || null } : what === "cancel" ? { reason: text.trim() } : { outcome: what, note: text.trim() || null };
    await api.post(`/admin/consultations/${id}/${path}`, body, { idem });
    setSel(null); setText(""); q.reload(); setToast("ثبت شد");
  });
  const canAct = cap("consult.act");
  const rows = (q.data ?? []).filter((r) => tab === "past" ? !["requested", "confirmed"].includes(r.status) : r.status === tab);
  return (
    <Shell title="مشاوره و تقویم">
      <div className="stack">
        <Tabs tabs={[...(view ? [["requested", "در انتظار تأیید"], ["confirmed", "قرارهای پیش رو"], ["past", "گذشته و لغوشده"]] as ["requested" | "confirmed" | "past", string][] : []), ["holidays", "تعطیلات"]]} value={tab} onChange={(t) => { setTab(t); setSel(null); }} />
        {tab === "holidays" ? <Holidays /> : <>
          <ErrorBanner error={q.error ?? act.error} />
          {q.data && !rows.length && <Empty title="موردی نیست" />}
          {rows.map((r) => (
            <Card key={r.id} title={`${r.consult_no} — ${r.legal_name}`} action={<Chip tone={ST[r.status][1]}>{ST[r.status][0]}</Chip>}>
              <div className="row-between">
                <div>
                  <div><b>{when(r)}</b> · {MODE[r.mode]} · {TOPIC[r.topic]}</div>
                  <div className="t-small t-muted">{r.booked_by_name ?? ""} <span className="ltr">{r.booked_by_mobile ?? ""}</span>{r.expert_name ? ` · کارشناس: ${r.expert_name}` : ""}</div>
                  {r.note && <div className="t-small">«{r.note}»</div>}
                  {(r.staff_note || r.outcome_note || r.cancel_reason) && <div className="t-small t-muted">{r.cancel_reason ?? r.outcome_note ?? r.staff_note}</div>}
                </div>
                {canAct && ["requested", "confirmed"].includes(r.status) && sel !== r.id && <Button size="sm" variant="outline" onClick={() => { setSel(r.id); setText(""); }}>اقدام</Button>}
              </div>
              {sel === r.id && (
                <div className="stack" style={{ marginTop: 10 }}>
                  <TextInput label={r.status === "requested" ? "پیام به شرکت یا دلیل لغو" : "نتیجه‌ی جلسه یا دلیل لغو"} value={text} onValue={setText} placeholder={r.mode === "online" ? "مثلاً پیوند جلسه پیامک می‌شود" : ""} />
                  <div className="row">
                    {r.status === "requested" && <Button busy={act.busy} onClick={() => act.run(r.id, "confirm")}>تأیید قرار</Button>}
                    {r.status === "confirmed" && r.date <= today() && <>
                      <Button busy={act.busy} onClick={() => act.run(r.id, "done")}>برگزار شد</Button>
                      <Button variant="outline" busy={act.busy} onClick={() => act.run(r.id, "no_show")}>شرکت حاضر نشد</Button>
                    </>}
                    <Button variant="danger" busy={act.busy} disabled={text.trim().length < 5} onClick={() => act.run(r.id, "cancel")}>لغو قرار</Button>
                    <Button variant="ghost" onClick={() => setSel(null)}>انصراف</Button>
                  </div>
                </div>
              )}
            </Card>
          ))}
        </>}
      </div>
      <Toast message={toast} onDone={() => setToast(null)} />
    </Shell>
  );
}

function Holidays() {
  const api = useApi();
  const { can: cap } = useStaff();
  const canEdit = cap("param.calendar");
  const q = useQuery("holidays", () => api.get<{ date: string; title: string }[]>("/admin/holidays"));
  const [f, setF] = useState({ date: "", title: "" });
  const [affected, setAffected] = useState<{ consult_no: string; legal_name: string }[] | null>(null);
  const save = useAction(async () => {
    const r = await api.put<{ affected: { consult_no: string; legal_name: string }[] }>(`/admin/holidays/${f.date}`, { title: f.title.trim() });
    setAffected(r.affected); setF({ date: "", title: "" }); q.reload();
  });
  const del = useAction(async (_k, date: string) => { await api.del(`/admin/holidays/${date}`); q.reload(); });
  return (
    <div className="stack">
      <p className="t-small t-muted">تعطیلات رسمی از کتابخانه‌ی date-holidays (ایران) آمده است. تعطیلات قمری ممکن است طبق تقویم رسمی یک روز جابه‌جا شوند؛ اینجا اصلاح کنید. پنجشنبه و جمعه همیشه بسته است.</p>
      <ErrorBanner error={q.error ?? save.error ?? del.error} />
      {affected && affected.length > 0 && <Banner tone="warning">در این روز قرار مشاوره ثبت شده است: {affected.map((a) => `${a.consult_no} (${a.legal_name})`).join("، ")}. این قرارها را با شرکت جابه‌جا یا لغو کنید.</Banner>}
      <Card title="تعطیلات رسمی">
        <ul className="list">{(q.data ?? []).map((h) => (
          <li key={h.date}><span>{WEEKDAY_FA[persianWeekday(h.date)]} {jdate(h.date)}</span><span className="grow">{h.title}</span>{canEdit && <Button size="sm" variant="ghost" onClick={() => del.run(h.date)}>حذف</Button>}</li>
        ))}</ul>
      </Card>
      {canEdit && (
        <Card title="افزودن یا جابه‌جایی">
          <div className="fieldset-grid">
            <JalaliDateInput label="روز" value={f.date} onValue={(v) => setF({ ...f, date: v })} />
            <TextInput label="مناسبت" value={f.title} onValue={(v) => setF({ ...f, title: v })} placeholder="مثلاً تعطیل به مناسبت ..." />
          </div>
          <Button variant="outline" size="sm" busy={save.busy} disabled={!f.date || f.title.trim().length < 2} onClick={() => save.run()}>افزودن تعطیل</Button>
        </Card>
      )}
    </div>
  );
}
