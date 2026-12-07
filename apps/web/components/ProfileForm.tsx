"use client";
import { useEffect, useState } from "react";
import { useAction, useApi, useQuery, ErrorBanner } from "@tp/client/react";
import { Button, Select, TextInput, latin, toman } from "@tp/ui";
import { HEARD_FA, KB_FA, PROVINCES, type OrgProfile } from "@/lib/services";

/**
 * The registration facts the service rules need (doc 09 S1): sales last year (rials; entered in toman),
 * knowledge-based status, province (the evaluation fee differs for Tehran), field, email, how they heard.
 */
export function ProfileForm({ onSaved, submitLabel = "ذخیره" }: { onSaved?: () => void; submitLabel?: string }) {
  const api = useApi();
  const p = useQuery("org-profile", () => api.get<OrgProfile>("/org/profile"));
  const [f, setF] = useState({ kb_status: "", activity_field: "", province: "", sales: "", contact_email: "", heard_from: "" });
  const [done, setDone] = useState(false);
  useEffect(() => {
    const d = p.data;
    if (d) setF({ kb_status: d.kb_status ?? "", activity_field: d.activity_field ?? "", province: d.province ?? "", sales: d.sales_last_year ? (BigInt(d.sales_last_year) / 10n).toString() : "", contact_email: d.contact_email ?? "", heard_from: d.heard_from ?? "" });
  }, [p.data]);
  const set = (k: keyof typeof f) => (v: string) => { setF({ ...f, [k]: v }); setDone(false); };
  const salesDigits = latin(f.sales).replace(/[^\d]/g, "");
  const save = useAction(async () => {
    await api.put("/org/profile", {
      kb_status: f.kb_status || undefined, activity_field: f.activity_field.trim() || undefined, province: f.province || undefined,
      sales_last_year: salesDigits ? (BigInt(salesDigits) * 10n).toString() : null, contact_email: latin(f.contact_email.trim()) || null, heard_from: f.heard_from || null,
    });
    setDone(true); p.reload(); onSaved?.();
  });
  return (
    <div className="stack">
      <ErrorBanner error={p.error ?? save.error} />
      <TextInput label="فروش سال مالی گذشته (تومان)" digits value={f.sales} onValue={set("sales")} hint={salesDigits ? toman((BigInt(salesDigits) * 10n).toString()) : "طبق اظهارنامه‌ی مالیاتی؛ شرایط خدمات به آن بستگی دارد."} />
      <Select label="وضعیت دانش‌بنیان" value={f.kb_status} onValue={set("kb_status")} options={KB_FA} placeholder="انتخاب کنید" />
      <Select label="استان محل فعالیت" value={f.province} onValue={set("province")} options={PROVINCES.map((x) => [x, x])} placeholder="انتخاب کنید" hint="هزینه‌ی ارزیابی برای تهران و سایر استان‌ها متفاوت است." />
      <TextInput label="حوزه‌ی فعالیت" value={f.activity_field} onValue={set("activity_field")} />
      <TextInput label="ایمیل شرکت" ltr value={f.contact_email} onValue={set("contact_email")} />
      <Select label="آشنایی با صندوق از طریق" value={f.heard_from} onValue={set("heard_from")} options={HEARD_FA} placeholder="انتخاب کنید" />
      <div className="row"><Button onClick={() => save.run()} busy={save.busy}>{submitLabel}</Button>{done && <span className="t-small t-muted">ذخیره شد</span>}</div>
    </div>
  );
}
