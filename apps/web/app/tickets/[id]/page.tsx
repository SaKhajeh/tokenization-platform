"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { useAction, useApi, useQuery, ErrorBanner } from "@tp/client/react";
import { Button, Card, Chip, Status, jdatetime } from "@tp/ui";
import { FilePick } from "@/components/FilePick";
import { DocLink } from "@/components/ContractSteps";
import { Shell } from "@/components/Shell";
import { useMe } from "@/lib/me";
import { CATEGORY_FA } from "@/lib/tickets";

interface Msg { id: string; side: "applicant" | "fund"; author_name: string | null; body: string; created_at: string; files: { id: string; filename: string }[] }
interface Ticket { id: string; ticket_no: string; category: string; subject: string; status: string; messages: Msg[] }

export default function TicketPage() {
  const api = useApi();
  const { org } = useMe();
  const { id } = useParams<{ id: string }>();
  const q = useQuery(org ? `ticket:${id}` : null, () => api.get<Ticket>(`/tickets/${id}`));
  const [text, setText] = useState("");
  const [files, setFiles] = useState<{ id: string; name: string }[]>([]);
  const reply = useAction(async (idem) => { await api.post(`/tickets/${id}/messages`, { body: text.trim(), attachment_doc_ids: files.map((f) => f.id) }, { idem }); setText(""); setFiles([]); q.reload(); });
  const close = useAction(async () => { await api.post(`/tickets/${id}/close`); q.reload(); });
  const t = q.data;
  return (
    <Shell title={t?.subject ?? "تیکت"} action={t ? <Status kind="ticket" value={t.status} /> : null}>
      <div className="stack">
        <Link href="/tickets">← همه‌ی تیکت‌ها</Link>
        <ErrorBanner error={q.error} />
        {t && (<>
          <p className="t-small t-muted"><span className="ltr">{t.ticket_no}</span> — {CATEGORY_FA[t.category]}</p>
          <Card>
            <div className="thread">{t.messages.map((m) => (
              <div key={m.id} className={`msg ${m.side === "applicant" ? "mine" : "fund"}`}>
                <div className="t-small t-muted">{m.side === "applicant" ? (m.author_name ?? "شما") : "صندوق"} — {jdatetime(m.created_at)}</div>
                <div style={{ whiteSpace: "pre-wrap" }}>{m.body}</div>
                {m.files?.map((f) => <div key={f.id}>📎 <DocLink id={f.id}>{f.filename}</DocLink></div>)}
              </div>
            ))}</div>
          </Card>
          {t.status !== "closed" && (
            <Card>
              <div className="stack">
                <textarea className="textarea" aria-label="پیام" value={text} onChange={(e) => setText(e.target.value)} />
                <div className="row">{files.map((f) => <Chip key={f.id}>{f.name}</Chip>)}{files.length < 10 && <FilePick size="sm" label="پیوست فایل" category="ticket" onUploaded={(id, f) => setFiles((o) => [...o, { id, name: f.name }])} />}</div>
                <ErrorBanner error={reply.error ?? close.error} />
                <div className="row">
                  <Button busy={reply.busy} disabled={!text.trim()} onClick={() => reply.run()}>ارسال</Button>
                  <Button variant="outline" busy={close.busy} onClick={() => close.run()}>بستن تیکت</Button>
                </div>
              </div>
            </Card>
          )}
        </>)}
      </div>
    </Shell>
  );
}
