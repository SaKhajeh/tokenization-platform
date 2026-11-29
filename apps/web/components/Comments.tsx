"use client";
import { useState } from "react";
import { useAction, useApi, ErrorBanner } from "@tp/client/react";
import { Button, jdatetime } from "@tp/ui";

export interface CommentRow { id: string; type: string; body: string; author_name?: string | null; created_at: string }

/**
 * The conversation on one item or form section (doc 07 §6c): the fund's messages and the company's replies.
 * The fund's internal notes never reach this app.
 */
export function Comments({ comments, targetType, targetId, canReply, onDone }: { comments: CommentRow[]; targetType: "item" | "section" | "case"; targetId: string; canReply: boolean; onDone: () => void }) {
  const api = useApi();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const send = useAction(async () => { await api.post("/case/comments", { target_type: targetType, target_id: targetId, body: text.trim() }); setText(""); setOpen(false); onDone(); });
  const visible = comments.filter((c) => c.type === "to_applicant" || c.type === "applicant_reply");
  if (!visible.length && !canReply) return null;
  return (
    <div className="thread">
      {visible.map((c) => (
        <div key={c.id} className={`msg ${c.type === "applicant_reply" ? "mine" : "fund"}`}>
          <div className="t-small t-muted">{c.type === "applicant_reply" ? "پاسخ شما" : "صندوق"} — {jdatetime(c.created_at)}</div>
          <div>{c.body}</div>
        </div>
      ))}
      {canReply && (open ? (
        <div className="stack-sm">
          <textarea className="textarea" aria-label="پاسخ به صندوق" value={text} onChange={(e) => setText(e.target.value)} rows={2} />
          <ErrorBanner error={send.error} />
          <div className="row"><Button size="sm" busy={send.busy} disabled={!text.trim()} onClick={() => send.run()}>ارسال پاسخ</Button><Button size="sm" variant="ghost" onClick={() => setOpen(false)}>انصراف</Button></div>
        </div>
      ) : visible.some((c) => c.type === "to_applicant") ? <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>پاسخ به صندوق</Button> : null)}
    </div>
  );
}
