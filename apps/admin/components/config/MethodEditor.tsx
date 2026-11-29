"use client";
import { useEffect, useState } from "react";
import { useAction, useStepUp, ErrorBanner } from "@tp/client/react";
import { ACTIVITY_FA, Banner, Button, COLLATERAL_FA, Card, Select, TextArea, latin } from "@tp/ui";

export interface Method { version: number; beta: Record<string, { guarantee: number; facility: number }>; matrix: number[][]; growthBands: number[]; marginBands: number[]; c1Bands: number[]; c2Bands: number[]; collateral: Record<string, number>; marginWeights: number[]; crl: { a: number; b: number }; taxRate: number; limitCollateral: string }

const num = (s: string) => Number(latin(s));
function N({ v, on, w = 76 }: { v: number; on: (n: number) => void; w?: number }) {
  const [t, setT] = useState(String(v));
  useEffect(() => setT(String(v)), [v]);
  return <input className="input input-ltr" style={{ width: w, minHeight: 32, padding: "2px 6px" }} value={t} onChange={(e) => { setT(e.target.value); const n = num(e.target.value); if (isFinite(n)) on(n); }} />;
}

/**
 * The fund's credit-limit method (doc 07 §7), versioned: every number of the workbook can be edited by the fund manager
 * and published as a new version with OTP. The server validates it; earlier rounds keep the version they used.
 */
export function MethodEditor({ method, onSaved }: { method: Method; onSaved: () => void }) {
  const stepUp = useStepUp();
  const [m, setM] = useState<Method>(method);
  const [note, setNote] = useState("");
  useEffect(() => setM(method), [method]);
  const set = (patch: Partial<Method>) => setM((x) => ({ ...x, ...patch }));
  const wsum = m.marginWeights.reduce((a, b) => a + b, 0);
  const save = useAction(async () => {
    const { version, ...body } = m; void version;
    await stepUp("PUT", "/admin/scoring-method", { ...body, ...(note.trim() ? { note: note.trim() } : {}) }, { title: `انتشار نسخه‌ی ${method.version + 1} روش محاسبه‌ی حد` });
    setNote(""); onSaved();
  });
  const bandRow = (k: "growthBands" | "marginBands" | "c1Bands" | "c2Bands", label: string) => (
    <tr><td>{label}</td>{m[k].map((v, i) => <td key={i}><N v={v} on={(n) => set({ [k]: m[k].map((x, j) => (j === i ? n : x)) } as any)} /></td>)}</tr>
  );
  return (
    <Card title={`ویرایش روش محاسبه — بر پایه‌ی نسخه‌ی ${method.version}`}>
      <div className="stack">
        <div className="table-wrap"><table className="table">
          <thead><tr><th>نوع فعالیت</th><th>β ضمانت‌نامه</th><th>β تسهیلات</th></tr></thead>
          <tbody>{Object.entries(m.beta).map(([k, v]) => (
            <tr key={k}><td>{ACTIVITY_FA[k] ?? k}</td>
              <td><N v={v.guarantee} on={(n) => set({ beta: { ...m.beta, [k]: { ...v, guarantee: n } } })} /></td>
              <td><N v={v.facility} on={(n) => set({ beta: { ...m.beta, [k]: { ...v, facility: n } } })} /></td></tr>
          ))}</tbody>
        </table></div>
        <div className="grid-2">
          <div className="stack-sm">
            <span className="field-label">وزن حاشیه‌ی سود (جدیدترین دوره اول) — تعداد وزن‌ها، تعداد دوره‌هاست</span>
            <div className="row">{m.marginWeights.map((w, i) => <N key={i} v={w} on={(n) => set({ marginWeights: m.marginWeights.map((x, j) => (j === i ? n : x)) })} w={64} />)}</div>
            {Math.abs(wsum - 1) > 1e-9 && <span className="field-error">جمع وزن‌ها باید ۱ باشد (اکنون {wsum.toFixed(3)})</span>}
          </div>
          <div className="stack-sm">
            <span className="field-label">ضریب وثیقه</span>
            <div className="row">{Object.entries(m.collateral).map(([k, v]) => <label key={k} className="t-small">{COLLATERAL_FA[k]} <N v={v} on={(n) => set({ collateral: { ...m.collateral, [k]: n } })} w={64} /></label>)}</div>
          </div>
          <div className="stack-sm">
            <span className="field-label">Crl = a − b × نسبت بدهی</span>
            <div className="row"><label className="t-small">a <N v={m.crl.a} on={(n) => set({ crl: { ...m.crl, a: n } })} w={64} /></label><label className="t-small">b <N v={m.crl.b} on={(n) => set({ crl: { ...m.crl, b: n } })} w={64} /></label></div>
          </div>
          <div className="stack-sm">
            <span className="field-label">نرخ مالیات و مبنای حد</span>
            <div className="row"><N v={m.taxRate} on={(n) => set({ taxRate: n })} w={64} />
              <Select label="" value={m.limitCollateral} onValue={(v) => set({ limitCollateral: v })} options={Object.entries(COLLATERAL_FA)} /></div>
          </div>
        </div>
        <details><summary className="t-small" style={{ cursor: "pointer", color: "var(--primary-700)" }}>آستانه‌های رشد و حاشیه و ماتریس ۵×۵</summary>
          <div className="table-wrap" style={{ marginTop: 8 }}><table className="table"><tbody>
            {bandRow("growthBands", "آستانه‌های رشد")}{bandRow("marginBands", "آستانه‌های حاشیه")}{bandRow("c1Bands", "آستانه‌های C1")}{bandRow("c2Bands", "آستانه‌های C2")}
          </tbody></table></div>
          <div className="table-wrap"><table className="table"><tbody>{m.matrix.map((row, i) => (
            <tr key={i}>{row.map((v, j) => <td key={j}><N v={v} on={(n) => set({ matrix: m.matrix.map((r, a) => (a === i ? r.map((x, b) => (b === j ? n : x)) : r)) })} w={64} /></td>)}</tr>
          ))}</tbody></table></div>
        </details>
        <TextArea label="دلیل تغییر (برای سابقه)" value={note} onValue={setNote} rows={2} />
        <Banner tone="warning">نسخه‌ی جدید فقط برای دورهای محاسبه‌ی بعدی به کار می‌رود؛ حدهای صادرشده تغییر نمی‌کنند.</Banner>
        <ErrorBanner error={save.error} />
        <div><Button busy={save.busy} disabled={Math.abs(wsum - 1) > 1e-9} onClick={() => save.run()}>انتشار نسخه‌ی {method.version + 1} با رمز یکبارمصرف</Button></div>
      </div>
    </Card>
  );
}
