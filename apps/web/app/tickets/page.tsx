"use client";
import Link from "next/link";
import { useState } from "react";
import { useAction, useApi, useQuery, ErrorBanner } from "@tp/client/react";
import { Button, Card, Chip, Empty, Select, Status, TextArea, TextInput, jdatetime } from "@tp/ui";
import { Shell } from "@/components/Shell";
import { FilePick } from "@/components/FilePick";
import { useMe } from "@/lib/me";

interface Ticket { id: string; ticket_no: string; category: string; subject: string; status: string; created_at: string; updated_at: string }
import { CATEGORY_FA } from "@/lib/tickets";

/** Support tickets (doc 07 §6c): the fund answers within one business day; overdue tickets go to the fund manager. */
export default function Tickets() {
  const api = useApi();
  const { org } = useMe();
  const q = useQuery(org ? `tickets:${org.id}` : null, () => api.get<{ waiting_you: number; items: Ticket[] }>("/tickets"));
  const [f, setF] = useState({ category: "credit_case", subject: "", body: "" });
  const [show, setShow] = useState(false);
  const [files, setFiles] = useState<{ id: string; name: string }[]>([]);
  const open = useAction(async (idem) => { await api.post("/tickets", { category: f.category, subject: f.subject.trim(), body: f.body.trim(), attachment_doc_ids: files.map((x) => x.id) }, { idem }); setFiles([]); setF({ category: "credit_case", subject: "", body: "" }); setShow(false); q.reload(); });
  return (
    <Shell title="پشتیبانی" action={<Button size="sm" onClick={() => setShow(!show)}>{show ? "بستن" : "تیکت جدید"}</Button>}>
      <div className="stack">
        {show && (
          <Card title="تیکت جدید">
            <div className="stack">
              <Select label="موضوع" value={f.category} onValue={(v) => setF({ ...f, category: v })} options={Object.entries(CATEGORY_FA)} />
              <TextInput label="عنوان" value={f.subject} onValue={(v) => setF({ ...f, subject: v })} />
              <TextArea label="پیام" value={f.body} onValue={(v) => setF({ ...f, body: v })} />
              <div className="row">{files.map((x) => <Chip key={x.id}>{x.name}</Chip>)}{files.length < 10 && <FilePick size="sm" label="پیوست فایل" category="ticket" onUploaded={(id, x) => setFiles((o) => [...o, { id, name: x.name }])} />}</div>
              <ErrorBanner error={open.error} />
              <Button busy={open.busy} disabled={f.subject.trim().length < 3 || !f.body.trim()} onClick={() => open.run()}>ارسال</Button>
              <p className="t-small t-muted">صندوق حداکثر تا یک روز کاری پاسخ می‌دهد.</p>
            </div>
          </Card>
        )}
        <ErrorBanner error={q.error} />
        <Card>
          {q.data?.items.length ? (
            <ul className="list">{q.data.items.map((x) => (
              <li key={x.id}>
                <Link href={`/tickets/${x.id}`}><div><div>{x.subject}</div><div className="t-small t-muted"><span className="ltr">{x.ticket_no}</span> — {CATEGORY_FA[x.category]} — {jdatetime(x.updated_at)}</div></div></Link>
                <Status kind="ticket" value={x.status} />
              </li>
            ))}</ul>
          ) : q.data ? <Empty title="تیکتی ندارید">برای هر پرسش درباره‌ی پرونده، تأمین مالی یا پرداخت، تیکت ثبت کنید.</Empty> : null}
        </Card>
      </div>
    </Shell>
  );
}
