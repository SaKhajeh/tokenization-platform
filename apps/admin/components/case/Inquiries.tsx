"use client";
import { useState } from "react";
import { useAction, useApi, useQuery, ErrorBanner } from "@tp/client/react";
import { Banner, Button, Card, Check, JalaliDateInput, Select, TextArea, TextInput, jdate } from "@tp/ui";
import type { StaffCase } from "@/lib/case";

interface Row { subject_type: "company" | "person"; national_id: string; name: string; inquiry: null | { bureau: string; date: string; result: "pass" | "fail"; sana_registered: boolean; description: string | null } }

/** Credit-bureau and Sana inquiries for the company and every director (doc 07 §6.4); the report flags the missing ones. */
export function Inquiries({ c, canWrite }: { c: StaffCase; canWrite: boolean }) {
  const api = useApi();
  const rep = useQuery(`report:${c.id}`, () => api.get<{ inquiries: Row[] }>(`/admin/cases/${c.id}/report`));
  const [edit, setEdit] = useState<Row | null>(null);
  const [f, setF] = useState({ bureau: "", date: "", result: "pass", sana: true, description: "" });
  const save = useAction(async () => {
    await api.post(`/admin/cases/${c.id}/inquiries`, { subject_type: edit!.subject_type, subject_national_id: edit!.national_id, bureau: f.bureau.trim(), inquiry_date: f.date,
      result: f.result, sana_registered: f.sana, description: f.description.trim() || null });
    setEdit(null); rep.reload();
  });
  const rows = rep.data?.inquiries ?? [];
  const missing = rows.filter((r) => !r.inquiry).length;
  return (
    <div className="stack">
      <ErrorBanner error={rep.error} />
      {missing > 0 && <Banner tone="warning">برای {missing.toLocaleString("fa-IR")} نفر استعلام ثبت نشده است.</Banner>}
      <Card>
        <div className="table-wrap"><table className="table">
          <thead><tr><th>شخص</th><th>مرجع</th><th>تاریخ</th><th>نتیجه</th><th>ثنا</th><th>توضیح</th><th /></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.national_id}>
              <td>{r.name}<div className="t-small t-muted">{r.subject_type === "company" ? "شرکت" : "شخص"} — <span className="ltr">{r.national_id}</span></div></td>
              <td>{r.inquiry?.bureau ?? "—"}</td><td>{jdate(r.inquiry?.date)}</td>
              <td>{r.inquiry ? (r.inquiry.result === "pass" ? <span className="chip chip-success">مثبت</span> : <span className="chip chip-danger">منفی</span>) : <span className="chip chip-neutral">ثبت نشده</span>}</td>
              <td>{r.inquiry ? (r.inquiry.sana_registered ? "ثبت‌نام دارد" : "ندارد") : "—"}</td>
              <td className="t-small">{r.inquiry?.description ?? ""}</td>
              <td>{canWrite && <Button size="sm" variant="ghost" onClick={() => { setEdit(r); setF({ bureau: r.inquiry?.bureau ?? "", date: r.inquiry?.date ?? "", result: r.inquiry?.result ?? "pass", sana: r.inquiry?.sana_registered ?? true, description: r.inquiry?.description ?? "" }); }}>{r.inquiry ? "ثبت دوباره" : "ثبت استعلام"}</Button>}</td>
            </tr>
          ))}</tbody>
        </table></div>
      </Card>
      {edit && (
        <Card highlight title={`استعلام ${edit.name}`}>
          <div className="stack">
            <div className="fieldset-grid">
              <TextInput label="مرجع استعلام" value={f.bureau} onValue={(v) => setF({ ...f, bureau: v })} placeholder="مثلاً اعتبارسنجی ایران" />
              <JalaliDateInput label="تاریخ استعلام" value={f.date} onValue={(v) => setF({ ...f, date: v })} />
              <Select label="نتیجه" value={f.result} onValue={(v) => setF({ ...f, result: v })} options={[["pass", "مثبت"], ["fail", "منفی"]]} />
            </div>
            <Check checked={f.sana} onValue={(v) => setF({ ...f, sana: v })}>در سامانه‌ی ثنا ثبت‌نام دارد</Check>
            <TextArea label="توضیح" value={f.description} onValue={(v) => setF({ ...f, description: v })} rows={2} />
            <ErrorBanner error={save.error} />
            <div className="row"><Button busy={save.busy} disabled={f.bureau.trim().length < 2 || !f.date} onClick={() => save.run()}>ثبت</Button><Button variant="outline" onClick={() => setEdit(null)}>انصراف</Button></div>
          </div>
        </Card>
      )}
    </div>
  );
}
