"use client";
import { useState } from "react";
import { useAction, useStepUp, ErrorBanner } from "@tp/client/react";
import { Button, Card, TextArea } from "@tp/ui";
import { COMPANY_MAY_END, type ServiceRequestStatus } from "@tp/domain/services";
import { useMe } from "@/lib/me";

/** The company does not want to go on (doc 10 C27): until it signs the contract, with a reason and a one-time code. */
export function Decline({ id, status, onDone }: { id: string; status: string; onDone: () => void }) {
  const stepUp = useStepUp();
  const { org } = useMe();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const go = useAction(async (idem) => { await stepUp("POST", `/service-requests/${id}/decline`, { reason: reason.trim() }, { idem, title: "انصراف از درخواست" }); onDone(); });
  if (!COMPANY_MAY_END.includes(status as ServiceRequestStatus) || !["org_admin", "approver"].includes(org?.my_role ?? "")) return null;
  if (!open) return <div><Button variant="ghost" onClick={() => setOpen(true)}>انصراف از این درخواست…</Button></div>;
  return (
    <Card title="انصراف از درخواست">
      <div className="stack">
        <p className="t-small t-muted">درخواست و قرارداد امضانشده‌ی آن لغو و حد اعتباری شما آزاد می‌شود. این کار برگشت ندارد؛ بعداً می‌توانید درخواست تازه بدهید.</p>
        <TextArea label="دلیل" rows={2} value={reason} onValue={setReason} />
        <ErrorBanner error={go.error} />
        <div className="row"><Button variant="danger" busy={go.busy} disabled={reason.trim().length < 5} onClick={() => go.run()}>انصراف می‌دهم</Button><Button variant="ghost" onClick={() => setOpen(false)}>برگشت</Button></div>
      </div>
    </Card>
  );
}
