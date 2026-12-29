"use client";
/**
 * The guide's state (doc 11), shared by both apps: what the person has finished (kept on the server, so a second device
 * does not ask again), the tour that is running, and the offer of the role's tour at the first sign-in.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { Button, Tour, type TourStep } from "@tp/ui";
import { useApi } from "./react";

type State = "done" | "skipped";
interface Guide {
  ready: boolean; items: Record<string, State>;
  mark: (keys: string[], state: State) => Promise<void>;
  /** runs a tour; `keys` are marked when it ends */
  start: (steps: TourStep[], keys?: string[]) => void;
}
const Ctx = createContext<Guide>({ ready: false, items: {}, mark: async () => {}, start: () => {} });
export const useGuide = () => useContext(Ctx);

/** `who`: the signed-in person (null = nobody). `offer`: the tour to offer now, or null; its keys not finished before. */
export function GuideProvider({ who, path, go, offer, children }: {
  who: string | null; path: string; go: (path: string) => void;
  offer: (items: Record<string, State>) => { keys: string[]; steps: () => TourStep[]; title: string; text: string } | null; children: ReactNode;
}) {
  const api = useApi();
  const [items, setItems] = useState<Record<string, State>>({});
  const [ready, setReady] = useState(false);
  const [run, setRun] = useState<{ steps: TourStep[]; keys: string[] } | null>(null);
  useEffect(() => {
    setReady(false); setItems({}); setRun(null);
    if (!who) return;
    let live = true;
    // without the progress there is no offer: better none than one at every sign-in
    api.get<{ items: { key: string; state: State }[] }>("/me/guide").then((r) => { if (live) { setItems(Object.fromEntries(r.items.map((x) => [x.key, x.state]))); setReady(true); } }, () => {});
    return () => { live = false; };
  }, [api, who]);
  const mark = useCallback(async (keys: string[], state: State) => {
    setItems((x) => ({ ...x, ...Object.fromEntries(keys.filter((k) => x[k] !== "done").map((k) => [k, state])) }));
    await Promise.all(keys.map((k) => api.put(`/me/guide/${k}`, { state }).catch(() => {})));
  }, [api]);
  const start = useCallback((steps: TourStep[], keys: string[] = []) => { if (steps.length) setRun({ steps, keys }); }, []);
  const close = useCallback((finished: boolean) => { setRun((r) => { if (r?.keys.length) void mark(r.keys, finished ? "done" : "skipped"); return null; }); }, [mark]);
  const o = ready && !run ? offer(items) : null;
  const value = useMemo(() => ({ ready, items, mark, start }), [ready, items, mark, start]);
  return (
    <Ctx.Provider value={value}>
      {children}
      {run && <Tour steps={run.steps} path={path} go={go} onClose={close} />}
      {o && (
        <div className="scrim guide-offer">
          <div className="sheet stack" role="dialog" aria-modal="true" aria-label={o.title}>
            <h2 className="t-h2">{o.title}</h2>
            <p>{o.text}</p>
            <div className="row"><Button autoFocus onClick={() => start(o.steps(), o.keys)}>شروع</Button><Button variant="outline" onClick={() => void mark(o.keys, "skipped")}>بعداً</Button></div>
            <p className="t-small t-muted">هر وقت خواستید از «راهنما» دوباره ببینید.</p>
          </div>
        </div>
      )}
    </Ctx.Provider>
  );
}
