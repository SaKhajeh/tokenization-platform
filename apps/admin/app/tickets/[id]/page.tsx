"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { useAction, useApi, useQuery, ErrorBanner } from "@tp/client/react";
import { Button, Card, Chip, KV, STAFF_ROLE_FA, Status, jdatetime } from "@tp/ui";
import { Shell } from "@/components/Shell";
import { StaffUpload } from "@/components/StaffUpload";
import { useStaff } from "@/lib/me";
import { CATEGORY_FA } from "@/lib/tickets";

interface Msg { id: string; side: "applicant" | "fund"; author_name: string | null; body: string; created_at: string; files: { id: string; filename: string }[] }
interface Ticket { id: string; ticket_no: string; org_name: string; category: string; subject: string; status: string; assignee_role: string | null; assignee_id: string | null; due_at: string | null; escalated_at: string | null; link_type: string | null; link_id: string | null; messages: Msg[] }

export default function TicketPage() {
  const api = useApi();
  const { me, can } = useStaff();
  const { id } = useParams<{ id: string }>();
  const q = useQuery(`ticket:${id}`, () => api.get<Ticket>(`/admin/tickets/${id}`));
  const [text, setText] = useState("");
  const [files, setFiles] = useState<{ id: string; name: string }[]>([]);
  const file = useAction(async (_k, doc: string) => { const r = await api.get<{ url: string }>(`/admin/tickets/${id}/files/${doc}`); window.location.href = r.url; });
  const reply = useAction(async (idem) => { await api.post(`/admin/tickets/${id}/messages`, { body: text.trim(), attachment_doc_ids: files.map((f) => f.id) }, { idem }); setText(""); setFiles([]); q.reload(); });
  const take = useAction(async () => { await api.post(`/admin/tickets/${id}/assign`, { user_id: me!.id }); q.reload(); });
  const close = useAction(async () => { await api.post(`/admin/tickets/${id}/close`); q.reload(); });
  const t = q.data;
  return (
    <Shell title={t?.subject ?? "تیکت"} action={t ? <Status kind="ticket" value={t.status} /> : null}>
      <div className="stack">
        <Link href="/tickets">← همه‌ی تیکت‌ها</Link>
        <ErrorBanner error={q.error ?? file.error ?? take.error ?? close.error} />
        {t && (
          <div className="grid-2" style={{ alignItems: "start" }}>
            <Card>
              <div className="thread">{t.messages.map((m) => (
                <div key={m.id} className={`msg ${m.side === "fund" ? "fund" : "mine"}`}>
                  <div className="t-small t-muted">{m.side === "fund" ? `صندوق${m.author_name ? ` — ${m.author_name}` : ""}` : t.org_name} — {jdatetime(m.created_at)}</div>
                  <div style={{ whiteSpace: "pre-wrap" }}>{m.body}</div>
                  {m.files?.map((f) => <div key={f.id}>📎 <button type="button" className="linklike" onClick={() => file.run(f.id)}>{f.filename}</button></div>)}
                </div>
              ))}</div>
              {t.status !== "closed" && can("tickets") && (
                <div className="stack" style={{ marginTop: 12 }}>
                  <textarea className="textarea" aria-label="پاسخ" value={text} onChange={(e) => setText(e.target.value)} />
                  <div className="row">{files.map((f) => <Chip key={f.id}>{f.name}</Chip>)}{files.length < 10 && <StaffUpload label="پیوست فایل برای شرکت" accept=".pdf,.jpg,.jpeg,.png,.docx,.xlsx" urlPath={`/admin/tickets/${id}/upload-url`} completePath={`/admin/tickets/${id}/upload-complete`} onUploaded={(fid, f) => setFiles((o) => [...o, { id: fid, name: f.name }])} />}</div>
                  <ErrorBanner error={reply.error} />
                  <div><Button busy={reply.busy} disabled={!text.trim()} onClick={() => reply.run()}>ارسال پاسخ</Button></div>
                </div>
              )}
            </Card>
            <Card title="مشخصات">
              <KV rows={[["شماره", <span key="n" className="ltr">{t.ticket_no}</span>], ["شرکت", t.org_name], ["موضوع", CATEGORY_FA[t.category] ?? t.category],
                ["مسئول", t.assignee_id ? (t.assignee_id === me?.id ? "شما" : "همکار") : t.assignee_role ? STAFF_ROLE_FA[t.assignee_role] : "—"],
                ["موعد پاسخ", jdatetime(t.due_at)], ["ارجاع به مدیر صندوق", t.escalated_at ? jdatetime(t.escalated_at) : "—"],
                ...(t.link_type === "case" && t.link_id ? [["پرونده", <Link key="c" href={`/cases/${t.link_id}`}>مشاهده</Link>] as [string, React.ReactNode]] : [])]} />
              {t.status !== "closed" && can("tickets") && (
                <div className="row" style={{ marginTop: 12 }}>
                  {t.assignee_id !== me?.id && <Button size="sm" variant="secondary" busy={take.busy} onClick={() => take.run()}>بر عهده‌ی من</Button>}
                  <Button size="sm" variant="outline" busy={close.busy} onClick={() => close.run()}>بستن تیکت</Button>
                </div>
              )}
            </Card>
          </div>
        )}
      </div>
    </Shell>
  );
}
