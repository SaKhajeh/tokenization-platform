"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { useGuide } from "@tp/client/guide";
import { Banner, Button, Card, Chip, Empty, fa } from "@tp/ui";
import { lessonsFor } from "@tp/domain/guide";
import { Shell } from "@/components/Shell";
import { LESSONS } from "@/guide/lessons";
import { useStaff } from "@/lib/me";

/** One lesson (doc 11): a few short parts, «نشانم بده» on the real page, and questions; all answered right = learned. */
export default function LessonPage() {
  const { lesson } = useParams<{ lesson: string }>();
  const { access, can } = useStaff();
  const g = useGuide();
  const mine = lessonsFor(access?.caps ?? []), i = mine.findIndex((l) => l.key === `lesson:${lesson}`), meta = mine[i], next = mine.slice(i + 1).find((l) => g.items[l.key] !== "done");
  const x = LESSONS[`lesson:${lesson}`];
  const [pick, setPick] = useState<Record<number, number>>({});
  if (!meta || !x) return <Shell title="راهنما">{access && <Empty title="این درس برای نقش شما نیست"><Link href="/guide">بازگشت به راهنما</Link></Empty>}</Shell>;
  const right = x.quiz.filter((q, n) => pick[n] === q.right).length, learned = g.items[meta.key] === "done";
  const answer = (n: number, o: number) => {
    const p = { ...pick, [n]: o }; setPick(p);
    if (!learned && x.quiz.every((q, k) => p[k] === q.right)) void g.mark([meta.key], "done");
  };
  const shows = (x.show ?? []).map((s) => ({ ...s, steps: s.steps.filter((t) => !t.caps || can(...t.caps)) })).filter((s) => s.steps.length);
  return (
    <Shell title={meta.fa} action={learned ? <Chip tone="success">یاد گرفتم</Chip> : <span className="t-small t-muted">{fa(meta.minutes)} دقیقه</span>}>
      <div className="stack guide-read">
        <Link href="/guide">← راهنما</Link>
        <Card><div className="stack">{x.parts.map((p, n) => (
          <section key={p.h} className="guide-part"><span className="guide-n">{fa(n + 1)}</span>
            <div className="stack-sm"><h2 className="t-h3">{p.h}</h2>{p.p && <p>{p.p}</p>}{p.list && <ol>{p.list.map((l) => <li key={l}>{l}</li>)}</ol>}{p.note && <Banner tone="warning">{p.note}</Banner>}</div>
          </section>
        ))}
          {shows.length > 0 && <div className="row">{shows.map((s) => <Button key={s.label} variant="secondary" onClick={() => g.start(s.steps)}>{s.label}</Button>)}</div>}
        </div></Card>
        <Card title="ببینید یاد گرفته‌اید؟" action={<span className="t-small t-muted">{fa(right)} از {fa(x.quiz.length)} درست</span>}>
          <div className="stack">{x.quiz.map((q, n) => {
            const a = pick[n];
            return (
              <fieldset key={q.q} className="guide-q"><legend>{fa(n + 1)}. {q.q}</legend>
                {q.options.map((o, k) => (
                  <label key={o} className={`check ${a === k ? (k === q.right ? "good" : "bad") : ""}`}><input type="radio" name={`q${n}`} checked={a === k} onChange={() => answer(n, k)} /><span>{o}</span></label>
                ))}
                {a !== undefined && (a === q.right ? <p className="t-small guide-good" role="status">درست است. {q.why}</p> : <p className="t-small guide-bad" role="status">این نیست؛ دوباره انتخاب کنید.</p>)}
              </fieldset>
            );
          })}</div>
        </Card>
        {learned && <Banner tone="success">این درس را یاد گرفته‌اید. {next ? <Link href={`/guide/${next.key.slice(7)}`}>درس بعدی: {next.fa}</Link> : <Link href="/guide">همه‌ی درس‌های خود را تمام کرده‌اید؛ بازگشت به راهنما</Link>}</Banner>}
      </div>
    </Shell>
  );
}
