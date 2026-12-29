"use client";
/**
 * The guide's tour (doc 11): one card at a time beside a real element of the page, over a dimmed screen. It moves between
 * pages through `go`, waits for the element, and shows the card in the middle when the page has nothing to point at.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { fa } from "./format";
import { Button } from "./index";

export interface TourStep {
  /** the page of the step; missing = wherever the person is */
  path?: string;
  /** a CSS selector, or «button:label» for a button by its words; the first visible match is lit */
  target?: string;
  title: string;
  text: ReactNode;
  /** press the target as the step opens (a tab, so that its content shows behind the card) */
  press?: boolean;
  /** leave the step out when its target is not on the page */
  optional?: boolean;
}

const visible = (sel: string): HTMLElement | null => {
  const label = sel.startsWith("button:") ? sel.slice(7) : null;
  for (const e of document.querySelectorAll<HTMLElement>(label === null ? sel : "main button")) {
    if (label !== null && e.textContent?.trim() !== label) continue;
    const r = e.getBoundingClientRect(); if (r.width > 0 && r.height > 0) return e; }
  return null;
};
/** Waits for the element while the page loads. */
export async function findTarget(sel: string, ms = 5000): Promise<HTMLElement | null> {
  for (const end = Date.now() + ms; ; ) {
    const e = visible(sel);
    if (e || Date.now() > end) return e;
    await new Promise((r) => setTimeout(r, 80));
  }
}
export interface Box { top: number; left: number; width: number; height: number }
/** The element's place on the screen, kept up to date while the page moves or loads. */
export function useBox(el: HTMLElement | null, sel?: string): Box | null {
  const [box, setBox] = useState<Box | null>(null);
  useLayoutEffect(() => {
    if (!el) { setBox(null); return; }
    let raf = 0, last = "";
    const tick = () => {
      const e = el.isConnected ? el : sel ? visible(sel) : null;
      const r = e?.getBoundingClientRect(), k = r ? [r.top, r.left, r.width, r.height].map(Math.round).join() : "";
      if (k !== last) { last = k; setBox(r ? { top: r.top, left: r.left, width: r.width, height: r.height } : null); }
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [el, sel]);
  return box;
}

const PAD = 6, GAP = 14;
/** Below the element, above it, beside it, or at the bottom of the screen when it fills the screen. */
function place(b: Box | null, w: number, h: number): { top: number; left: number } {
  const W = window.innerWidth, H = window.innerHeight, m = 12;
  const clamp = (v: number, max: number) => Math.min(Math.max(m, v), Math.max(m, max));
  if (!b) return { top: clamp((H - h) / 2, H - h - m), left: clamp((W - w) / 2, W - w - m) };
  const top = b.top - PAD, bottom = b.top + b.height + PAD, left = b.left - PAD, right = b.left + b.width + PAD;
  const midX = clamp(b.left + b.width / 2 - w / 2, W - w - m), midY = clamp(b.top + b.height / 2 - h / 2, H - h - m);
  if (b.height < H * 0.6 || W < 720) {
    if (bottom + GAP + h <= H - m) return { top: bottom + GAP, left: midX };
    if (top - GAP - h >= m) return { top: top - GAP - h, left: midX };
  }
  if (left - GAP - w >= m) return { top: midY, left: left - GAP - w };
  if (right + GAP + w <= W - m) return { top: midY, left: right + GAP };
  return { top: H - h - m, left: midX };
}

export function Tour({ steps, path, go, onClose }: { steps: TourStep[]; path: string; go: (path: string) => void; onClose: (finished: boolean) => void }) {
  const [i, setI] = useState(0);
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [ready, setReady] = useState(false);
  const [size, setSize] = useState({ w: 360, h: 220 });
  const card = useRef<HTMLDivElement>(null);
  const dir = useRef(1);
  const s = steps[i];
  const box = useBox(el, s?.target);
  const at = useRef(path); at.current = path;
  const move = useCallback((d: number) => { dir.current = d; setI((x) => { const n = x + d; if (n >= steps.length) { onClose(true); return x; } return Math.max(0, n); }); }, [steps.length, onClose]);

  useEffect(() => {
    let live = true;
    setReady(false); setEl(null);
    (async () => {
      if (s.path && at.current !== s.path) { go(s.path); for (let k = 0; k < 150 && live && at.current !== s.path; k++) await new Promise((r) => setTimeout(r, 80)); }
      const e = s.target ? await findTarget(s.target, s.optional ? 2500 : 6000) : null;
      if (!live) return;
      if (s.optional && !e) { if (i === 0 && dir.current < 0) dir.current = 1; move(dir.current); return; }
      if (e) {
        if (s.press) e.click();
        const r = e.getBoundingClientRect();
        if (r.top < 70 || r.bottom > window.innerHeight - 70) e.scrollIntoView({ block: r.height > window.innerHeight * 0.6 ? "start" : "center", inline: "nearest" });
      } else window.scrollTo({ top: 0 });
      setEl(e); setReady(true);
    })();
    return () => { live = false; };
  }, [i, s, go, move]);

  useLayoutEffect(() => { const r = card.current?.getBoundingClientRect(); if (r && (Math.abs(r.width - size.w) > 1 || Math.abs(r.height - size.h) > 1)) setSize({ w: r.width, h: r.height }); });
  useEffect(() => { if (ready) card.current?.focus(); }, [ready, i]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose(false);
      else if (e.key === "ArrowLeft") move(1); // right to left: forward is to the left
      else if (e.key === "ArrowRight") move(-1);
      else if (e.key === "Tab") { // the page behind waits
        const f = [...(card.current?.querySelectorAll<HTMLElement>("button") ?? [])], n = f.indexOf(document.activeElement as HTMLElement);
        e.preventDefault(); f[(n + (e.shiftKey ? f.length - 1 : 1)) % f.length]?.focus();
      } else return;
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [move, onClose]);

  if (!s) return null;
  const pos = typeof window === "undefined" ? { top: 0, left: 0 } : place(box, size.w, size.h);
  return (
    <div className="tour" data-step={i} data-ready={ready ? (s.target ? (el ? "target" : "missing") : "center") : "wait"}>
      {box ? <div className="tour-hole" style={{ top: box.top - PAD, left: box.left - PAD, width: box.width + 2 * PAD, height: box.height + 2 * PAD }} /> : <div className="tour-dim" />}
      <div ref={card} className="tour-card" role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-text" tabIndex={-1} style={{ ...pos, opacity: ready ? 1 : 0 }}>
        <div className="row-between"><span className="t-small t-muted">{fa(i + 1)} از {fa(steps.length)}</span><button type="button" className="tour-x" onClick={() => onClose(false)}>بستن راهنما</button></div>
        <h2 id="tour-title" className="t-h3">{s.title}</h2>
        <div id="tour-text" className="tour-text">{s.text}</div>
        <div className="tour-bar" aria-hidden><i style={{ width: `${((i + 1) / steps.length) * 100}%` }} /></div>
        <div className="row"><Button size="sm" onClick={() => move(1)}>{i === steps.length - 1 ? "پایان" : "بعدی"}</Button>{i > 0 && <Button size="sm" variant="outline" onClick={() => move(-1)}>قبلی</Button>}</div>
      </div>
    </div>
  );
}
