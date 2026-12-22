"use client";
import Link from "next/link";
import { useState } from "react";
import { useAction, useApi, useQuery, ErrorBanner } from "@tp/client/react";
import { Button, Card, Chip, Empty, Tabs, fa, jdatetime } from "@tp/ui";
import { Shell } from "@/components/Shell";
import { useMe } from "@/lib/me";

interface Note { id: string; event_key: string; title: string; body: string; link: string | null; read_at: string | null; created_at: string; action_key: string | null; done_at: string | null }

/** The notification centre (doc 10 C12): everything, what waits for the company (ticked once done), and support messages. */
export default function NotificationsPage() {
  const api = useApi();
  const { org } = useMe();
  const [tab, setTab] = useState<"all" | "action" | "messages">("all");
  const q = useQuery(`notes-all:${org?.id}`, () => api.get<{ unread: number; items: Note[] }>("/notifications"));
  const readAll = useAction(async () => { await api.post("/notifications/read-all"); q.reload(); });
  // the API's links point at app routes by name; map the ones that moved
  const href = (l: string) => (l === "/case/limit" ? "/limit" : l);
  const all = q.data?.items ?? [];
  const waiting = all.filter((n) => n.action_key && !n.done_at);
  const items = tab === "all" ? all : tab === "action" ? [...waiting, ...all.filter((n) => n.action_key && n.done_at)] : all.filter((n) => n.event_key.startsWith("ticket."));
  return (
    <Shell title="اعلان‌ها" action={q.data?.unread ? <Button size="sm" variant="outline" busy={readAll.busy} onClick={() => readAll.run()}>همه خوانده شد</Button> : null}>
      <div className="stack">
        <Tabs tabs={[["all", "همه"], ["action", waiting.length ? `نیاز به اقدام (${fa(waiting.length)})` : "نیاز به اقدام"], ["messages", "پیام‌ها"]]} value={tab} onChange={setTab} />
        <Card>
          <ErrorBanner error={q.error} />
          {items.length ? (
            <ul className="list">{items.map((n) => (
              <li key={n.id} style={{ alignItems: "flex-start" }}>
                <div className="stack-sm">
                  <strong style={{ fontWeight: n.read_at ? 500 : 700 }}>{n.title}</strong>
                  <span className="t-small">{n.body}</span>
                  {n.link && (n.action_key && !n.done_at ? <span><Link className="btn btn-primary btn-sm" href={href(n.link)}>انجام</Link></span> : <Link className="t-small" href={href(n.link)}>مشاهده</Link>)}
                </div>
                <span className="stack-sm" style={{ alignItems: "flex-end", whiteSpace: "nowrap" }}>
                  <span className="t-small t-muted">{jdatetime(n.created_at)}</span>
                  {n.action_key && (n.done_at ? <Chip tone="success">✓ انجام شد</Chip> : <Chip tone="warning">نیاز به اقدام</Chip>)}
                </span>
              </li>
            ))}</ul>
          ) : q.data ? <Empty title={tab === "action" ? "کاری در انتظار شما نیست" : tab === "messages" ? "پیامی ندارید" : "اعلانی ندارید"} /> : null}
        </Card>
      </div>
    </Shell>
  );
}
