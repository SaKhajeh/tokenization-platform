"use client";
import { useState } from "react";
import { useAction, useApi, useQuery, ErrorBanner } from "@tp/client/react";
import { Banner, Button, Card, Chip, TextArea, jdate } from "@tp/ui";
import { useStaff } from "@/lib/me";

interface Ending { id: string; reason: string; status: "proposed" | "approved" | "rejected" | "cancelled"; proposed_by: string; proposer: string | null; proposed_at: string; decider: string | null; decided_at: string | null; note: string | null }
const ST: Record<Ending["status"], [string, "warning" | "success" | "danger" | "neutral"]> = { proposed: ["منتظر تصمیم", "warning"], approved: ["پایان یافت", "success"], rejected: ["پذیرفته نشد", "danger"], cancelled: ["بی‌اثر شد", "neutral"] };

/** Ending a request before the first payment (doc 10 C27): one person proposes, another approves. */
export function EndRequest({ id, status, onDone }: { id: string; status: string; onDone: (m: string) => void }) {
  const api = useApi();
  const { me, can } = useStaff();
  const see = can("request.end", "request.endApprove");
  const q = useQuery(see ? `ending:${id}:${status}` : null, () => api.get<{ can: boolean; items: Ending[] }>(`/admin/service-requests/${id}/endings`));
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const act = useAction(async (idem, path: string, body: object, done: string) => { await api.post(path, body, { idem }); setOpen(false); setReason(""); setNote(""); q.reload(); onDone(done); });
  const x = q.data;
  if (!x || (!x.can && !x.items.length)) return null;
  const cur = x.items.find((e) => e.status === "proposed"), past = x.items.filter((e) => e !== cur);
  if (!cur && !past.length && !can("request.end")) return null;
  return (
    <Card title="پایان دادن پیش از پرداخت" highlight={!!cur && can("request.endApprove") && cur.proposed_by !== me?.id}>
      <div className="stack">
        <ErrorBanner error={act.error} />
        {cur ? <>
          <p>{cur.proposer ?? "کارشناس"} پایان این درخواست را پیشنهاد داده است: «{cur.reason}» <span className="t-small t-muted">({jdate(cur.proposed_at)})</span></p>
          <p className="t-small t-muted">با تأیید، قرارداد لغو، حد اعتباری آزاد، ودیعه و کارمزد ضمانت‌نامه برگردانده و کار بازگرداندن وثایق ثبت می‌شود. این کار برگشت ندارد.</p>
          {can("request.endApprove") && cur.proposed_by !== me?.id ? <>
            <TextArea label="یادداشت (برای رد الزامی است)" rows={2} value={note} onValue={setNote} />
            <div className="row"><Button variant="danger" busy={act.busy} onClick={() => act.run(`/admin/request-endings/${cur.id}/decision`, { decision: "approve", note: note.trim() || null }, "درخواست پایان یافت")}>تأیید پایان درخواست</Button>
              <Button variant="outline" busy={act.busy} disabled={note.trim().length < 3} onClick={() => act.run(`/admin/request-endings/${cur.id}/decision`, { decision: "reject", note: note.trim() }, "پیشنهاد رد شد")}>رد پیشنهاد</Button></div>
          </> : <Banner tone="info">منتظر تصمیم فرد دیگری است.</Banner>}
        </> : x.can && can("request.end") && (open ? <>
          <TextArea label="دلیل (شرکت می‌بیند)" rows={2} value={reason} onValue={setReason} />
          <div className="row"><Button variant="danger" busy={act.busy} disabled={reason.trim().length < 5} onClick={() => act.run(`/admin/service-requests/${id}/endings`, { reason: reason.trim() }, "برای تأیید فرستاده شد")}>ارسال برای تأیید</Button><Button variant="ghost" onClick={() => setOpen(false)}>برگشت</Button></div>
        </> : <div><Button variant="ghost" onClick={() => setOpen(true)}>پیشنهاد پایان این درخواست…</Button></div>)}
        {past.length > 0 && <ul className="list">{past.map((e) => <li key={e.id}><span className="grow">{e.reason}{e.note && <span className="v2-item-s">{e.decider}: {e.note}</span>}</span><Chip tone={ST[e.status][1]}>{ST[e.status][0]}</Chip></li>)}</ul>}
      </div>
    </Card>
  );
}
