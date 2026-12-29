"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useAction, useApi, useQuery, ErrorBanner } from "@tp/client/react";
import { useGuide } from "@tp/client/guide";
import { Banner, Button, Card, Chip, Progress, STAFF_ROLE_FA, fa } from "@tp/ui";
import { GUIDE_LESSONS, GUIDE_PRACTICES, lessonsFor, practicesFor, tourKey, tourRoles } from "@tp/domain/guide";
import { Shell } from "@/components/Shell";
import { accessSample, loadRecording, savePractice, takeFinished } from "@/guide/practice";
import { staffTour } from "@/guide/tours";
import { useStaff } from "@/lib/me";

interface Person { id: string; full_name: string | null; mobile: string | null; roles: string[]; items: { key: string; done: boolean }[] }
const GROUP: [string, string, string][] = [["base", "برای همه", ""], ["work", "کار روزانه", ""], ["admin", "مدیریت سامانه", "کاربران، مجوزها، قراردادها و نرخ‌ها"]];

/** «راهنما» (doc 11): the role's tour, the lessons with what is learned, the practices, and the colleagues' progress. */
export default function GuidePage() {
  const api = useApi();
  const { me, access, can } = useStaff();
  const g = useGuide();
  const roles = tourRoles(access?.own_roles ?? me?.staff_roles ?? []), tours = [...new Set(roles.map(tourKey))];
  const lessons = lessonsFor(access?.caps ?? []), practices = practicesFor(access?.caps ?? []);
  const done = (k: string) => g.items[k] === "done";
  const learned = lessons.filter((l) => done(l.key)).length;
  const [just, setJust] = useState<string | null>(null);
  useEffect(() => { if (g.ready) { const k = takeFinished(); if (k) { void g.mark([k], "done"); setJust(k); } } }, [g]);
  // the platform's own roles and defaults, then nothing more from the server until the practice ends
  const begin = useAction(async (_k, key: string) => {
    if (key === "practice:access") { const data = accessSample(await api.get("/admin/access")); savePractice({ key, data, base: data, did: {} }); window.location.assign("/access"); }
    else { const { id } = await loadRecording(); savePractice({ key: "practice:request", at: 0, id }); window.location.assign("/"); }
  });
  return (
    <Shell title="راهنما و آموزش">
      <div className="stack">
        {just && <Banner tone="success">تمرین «{GUIDE_PRACTICES.find((p) => p.key === just)?.fa}» را تمام کردید. آفرین!</Banner>}
        <Card highlight>
          <div className="guide-hero">
            <div className="grow stack-sm">
              <h2 className="t-h2">تور صفحه‌های شما</h2>
              <p className="t-muted">{roles.map((r) => STAFF_ROLE_FA[r]).filter(Boolean).join("، ")} — در دو دقیقه، روی خود صفحه‌ها.</p>
            </div>
            {tours.length > 0 && tours.every(done) && <Chip tone="success">دیده‌اید</Chip>}
            <Button onClick={() => g.start(staffTour(roles, can), tours)}>{tours.some(done) ? "دیدن دوباره" : "شروع تور"}</Button>
          </div>
        </Card>

        <div className="row-between"><h2 className="t-h2">درس‌ها</h2><span className="t-small t-muted">{fa(learned)} از {fa(lessons.length)} یاد گرفته‌اید</span></div>
        <Progress value={learned} max={lessons.length || 1} label="پیشرفت درس‌ها" />
        {GROUP.map(([k, t, sub]) => { const xs = lessons.filter((l) => l.group === k); return xs.length ? (
          <section key={k} className="stack-sm">
            <h3 className="t-h3">{t}{sub && <span className="t-small t-muted"> — {sub}</span>}</h3>
            <div className="guide-grid">{xs.map((l) => (
              <Link key={l.key} className="card guide-lesson" href={`/guide/${l.key.slice(7)}`}>
                <span className="row-between"><strong>{l.fa}</strong>{done(l.key) ? <Chip tone="success">یاد گرفتم</Chip> : <span className="t-small t-muted">{fa(l.minutes)} دقیقه</span>}</span>
                <span className="t-small t-muted">{l.about}</span>
              </Link>
            ))}</div>
          </section>
        ) : null; })}

        <h2 className="t-h2">تمرین</h2>
        <p className="t-muted">روی همین صفحه‌ها، با شرکت و کارمندان نمونه. هیچ چیز ثبت یا برای کسی فرستاده نمی‌شود و هر وقت خواستید خارج می‌شوید.</p>
        <ErrorBanner error={begin.error} />
        <div className="guide-grid">{practices.map((p) => (
          <Card key={p.key} title={p.fa} action={done(p.key) ? <Chip tone="success">انجام دادید</Chip> : <span className="t-small t-muted">{fa(p.minutes)} دقیقه</span>}>
            <div className="stack"><p className="t-small">{p.about}</p><div><Button variant="secondary" busy={begin.busy} onClick={() => begin.run(p.key)}>شروع تمرین</Button></div></div>
          </Card>
        ))}</div>

        {can("admin.users") && <Colleagues />}
      </div>
    </Shell>
  );
}

function Colleagues() {
  const api = useApi();
  const q = useQuery("guide-progress", () => api.get<Person[]>("/admin/guide/progress"));
  const title = (k: string) => GUIDE_LESSONS.find((l) => l.key === k)?.fa ?? GUIDE_PRACTICES.find((p) => p.key === k)?.fa ?? k;
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Card title="پیشرفت همکاران">
      <ErrorBanner error={q.error} />
      <div className="table-wrap"><table className="table">
        <thead><tr><th>نام</th><th>نقش</th><th>تور</th><th>درس‌ها</th><th>تمرین</th></tr></thead>
        <tbody>{q.data?.map((u) => {
          const of = (p: string) => u.items.filter((i) => i.key.startsWith(p)), n = (p: string) => `${fa(of(p).filter((i) => i.done).length)} از ${fa(of(p).length)}`, left = of("lesson:").filter((i) => !i.done);
          return (
            <tr key={u.id}><td>{u.full_name ?? <span className="ltr">{u.mobile}</span>}</td><td>{u.roles.map((r) => STAFF_ROLE_FA[r] ?? "نقش سفارشی").join("، ")}</td>
              <td>{of("tour:").every((i) => i.done) ? <Chip tone="success">دیده است</Chip> : <Chip>ندیده است</Chip>}</td>
              <td>{n("lesson:")}{left.length > 0 && <Button size="sm" variant="ghost" aria-expanded={open === u.id} onClick={() => setOpen(open === u.id ? null : u.id)}>مانده‌ها</Button>}
                {open === u.id && <ul className="t-small">{left.map((i) => <li key={i.key}>{title(i.key)}</li>)}</ul>}</td>
              <td>{n("practice:")}</td></tr>
          );
        })}</tbody>
      </table></div>
    </Card>
  );
}
