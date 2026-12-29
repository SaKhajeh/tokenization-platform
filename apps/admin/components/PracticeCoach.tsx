"use client";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Button, STAFF_ROLE_FA, fa, findTarget, useBox } from "@tp/ui";
import { endPractice, onPractice, practice, savePractice, type Practice } from "@/guide/practice";
import { MISSIONS } from "@/guide/practice-access";
import { REQUEST_STEPS, stepAt } from "@/guide/practice-request";

/** On every page of the practice, so that nobody takes it for the real thing. */
export const PracticeStrip = () => (
  <div className="practice-strip" role="status"><span><b>حالت تمرین</b> — اطلاعات نمونه است و چیزی ثبت نمی‌شود.</span><Button size="sm" variant="outline" onClick={() => endPractice(false)}>خروج از تمرین</Button></div>
);

/** The practice's coach (doc 11): what to do now and where it is on the page. */
export function PracticeCoach() {
  const [p, setP] = useState<Practice | null>(null);
  const [small, setSmall] = useState(false);
  const router = useRouter();
  useEffect(() => { const f = () => setP(practice()); f(); return onPractice(f); }, []);
  // the practice belongs to this tab: a link that opens another one would show the real panel there
  useEffect(() => {
    const f = (e: MouseEvent) => {
      const a = (e.target as HTMLElement).closest?.("a");
      if (a?.target === "_blank" && a.origin === location.origin) { e.preventDefault(); e.stopPropagation(); router.push(a.pathname + a.search); }
    };
    document.addEventListener("click", f, true);
    return () => document.removeEventListener("click", f, true);
  }, [router]);
  if (!p) return null;
  return (
      <aside className={`coach ${small ? "small" : ""}`} aria-label="راهنمای تمرین">
        {small ? <Button size="sm" variant="ghost" onClick={() => setSmall(false)}>نمایش کارت تمرین</Button>
          : p.key === "practice:access" ? <AccessCoach p={p} hide={() => setSmall(true)} /> : <RequestCoach p={p} hide={() => setSmall(true)} />}
      </aside>
  );
}

const Head = ({ t, n, of, hide }: { t: string; n: number; of: number; hide: () => void }) => (
  <div className="row-between"><strong>{t}</strong><span className="row"><span className="t-small t-muted">{fa(n)} از {fa(of)}</span><button type="button" className="tour-x" onClick={hide}>کوچک کن</button></span></div>
);

/** A ring around the place to work at; the page stays usable. */
function Ring({ sel }: { sel: string | undefined }) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const path = usePathname();
  useEffect(() => {
    let live = true; setEl(null);
    if (sel) void (async () => { for (;;) { const e = await findTarget(sel, 4000); if (!live) return; if (e) {
      setEl(e);
      // once now and once after the page has settled (a new page starts at its top)
      for (const wait of [0, 700]) { await new Promise((r) => setTimeout(r, wait)); if (!live) return; const r = e.getBoundingClientRect(); if (r.top < 60 || r.top > innerHeight - 120) e.scrollIntoView({ block: r.height > innerHeight * 0.6 ? "start" : "center" }); }
      return;
    } } })();
    return () => { live = false; };
  }, [sel, path]);
  const b = useBox(el, sel);
  return b ? createPortal(<div className="coach-ring" style={{ top: b.top - 4, left: b.left - 4, width: b.width + 8, height: b.height + 8 }} />, document.body) : null;
}

function AccessCoach({ p, hide }: { p: Extract<Practice, { key: "practice:access" }>; hide: () => void }) {
  const ok = MISSIONS.map((m) => m.done(p)), at = ok.indexOf(false), m = MISSIONS[at];
  const path = usePathname(), router = useRouter();
  const [show, setShow] = useState<string | undefined>();
  useEffect(() => setShow(undefined), [at]);
  const open = async () => {
    if (path !== "/access") router.push("/access");
    (await findTarget(`main [data-tab="${m.tab}"]`))?.click();
    setShow(m.target);
  };
  return (
    <>
      <Head t="مدیریت کاربران و دسترسی‌ها" n={ok.filter(Boolean).length} of={MISSIONS.length} hide={hide} />
      <ol>{MISSIONS.map((x, i) => (
        <li key={x.title} className={`step ${ok[i] ? "ok" : ""}`}><span className="dot">{ok[i] ? "✓" : fa(i + 1)}</span>
          <span>{x.title}{i === at && <span className="t-small t-muted" style={{ display: "block" }}>{x.how}</span>}</span></li>
      ))}</ol>
      {m ? <div className="row"><Button size="sm" onClick={open}>کجاست؟ نشانم بده</Button></div>
        : <><p>همه را انجام دادید. می‌توانید باز هم امتحان کنید یا تمرین را تمام کنید.</p><Button size="sm" onClick={() => endPractice(true)}>پایان تمرین</Button></>}
      <Ring sel={show} />
    </>
  );
}

function RequestCoach({ p, hide }: { p: Extract<Practice, { key: "practice:request" }>; hide: () => void }) {
  const path = usePathname(), router = useRouter();
  const { step, index, part, rest, last } = stepAt(p.at);
  const url = `/service-requests/${p.id}`;
  const go = () => { savePractice({ ...p, at: p.at + 1 }); window.location.assign("/"); }; // the next person signs in: everything is asked again
  const here = path === url || path === step.page;
  return (
    <>
      <Head t={`شما: ${STAFF_ROLE_FA[step.role]}`} n={index + 1} of={REQUEST_STEPS.length} hide={hide} />
      <strong className="t-h3">{step.title}</strong>
      {rest ? <>
        <p>{step.after}</p>
        {last ? <Button size="sm" onClick={() => endPractice(true)}>پایان تمرین</Button> : <Button size="sm" onClick={go}>ادامه به جای «{STAFF_ROLE_FA[REQUEST_STEPS[index + 1].role]}»</Button>}
      </> : here ? <>
        <p>{part.text}</p>
        <Ring sel={part.target} />
      </> : <>
        <p>{step.intro}</p>
        <div className="row"><Button size="sm" onClick={() => router.push(step.page ?? url)}>باز کردن درخواست</Button></div>
        {path === "/" && <Ring sel='[data-tour="tasks"] tbody tr' />}
      </>}
    </>
  );
}
