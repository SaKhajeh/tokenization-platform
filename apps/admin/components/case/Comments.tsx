"use client";
import { useState } from "react";
import { useAction, useApi, ErrorBanner } from "@tp/client/react";
import { Button, Check, STAFF_ROLE_FA, jdatetime } from "@tp/ui";

export interface StaffComment { id: string; type: "to_applicant" | "internal" | "applicant_reply"; body: string; author_name?: string | null; created_at: string; recipients?: string[] }
const KIND: Record<string, [string, string]> = { to_applicant: ["به شرکت", "fund"], internal: ["یادداشت داخلی", "internal"], applicant_reply: ["پاسخ شرکت", "mine"] };
const ROLES = ["analyst", "technical_expert", "fund_manager", "compliance_officer"] as const;

/**
 * Comments on one item, section or the whole case (doc 07 §6b–c): a message to the company, or an internal note that
 * only staff see — optionally addressed to roles, which then find it under "یادداشت‌های داخلی برای شما".
 */
export function Comments({ caseId, comments, targetType, targetId, canWrite, onDone }: { caseId: string; comments: StaffComment[]; targetType: "item" | "section" | "case"; targetId: string; canWrite: boolean; onDone: () => void }) {
  const api = useApi();
  const [text, setText] = useState("");
  const [type, setType] = useState<"to_applicant" | "internal">("to_applicant");
  const [to, setTo] = useState<string[]>([]);
  const send = useAction(async () => {
    await api.post(`/admin/cases/${caseId}/comments`, { target_type: targetType, target_id: targetId, body: text.trim(), type, ...(type === "internal" && to.length ? { recipients: to.map((role) => ({ role })) } : {}) });
    setText(""); setTo([]); onDone();
  });
  return (
    <div className="stack-sm">
      {comments.length > 0 && <div className="thread">{comments.map((c) => (
        <div key={c.id} className={`msg ${KIND[c.type]?.[1] ?? "fund"}`}>
          <div className="t-small t-muted">{KIND[c.type]?.[0]}{c.recipients?.length ? ` — برای ${c.recipients.map((r) => STAFF_ROLE_FA[r.replace("role:", "")] ?? "همکار").join("، ")}` : ""} — {c.author_name ?? ""} {jdatetime(c.created_at)}</div>
          <div style={{ whiteSpace: "pre-wrap" }}>{c.body}</div>
        </div>
      ))}</div>}
      {canWrite && (
        <div className="stack-sm">
          <div className="row">
            <Button size="sm" variant={type === "to_applicant" ? "primary" : "outline"} onClick={() => setType("to_applicant")}>پیام به شرکت</Button>
            <Button size="sm" variant={type === "internal" ? "primary" : "outline"} onClick={() => setType("internal")}>یادداشت داخلی</Button>
          </div>
          {type === "internal" && <div className="row">{ROLES.map((r) => <Check key={r} checked={to.includes(r)} onValue={(v) => setTo(v ? [...to, r] : to.filter((x) => x !== r))}>{STAFF_ROLE_FA[r]}</Check>)}</div>}
          <textarea className="textarea" aria-label={type === "internal" ? "یادداشت داخلی" : "پیام به شرکت"} rows={2} value={text} onChange={(e) => setText(e.target.value)}
            placeholder={type === "internal" ? "فقط کارکنان صندوق می‌بینند" : "شرکت این پیام را کنار همین مورد می‌بیند"} />
          <ErrorBanner error={send.error} />
          <div><Button size="sm" busy={send.busy} disabled={!text.trim()} onClick={() => send.run()}>ثبت</Button></div>
        </div>
      )}
    </div>
  );
}
