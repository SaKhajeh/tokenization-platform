"use client";
import { Fragment, useState } from "react";
import { useAction, useApi, useQuery, ErrorBanner } from "@tp/client/react";
import { Banner, Button, Card, Check, Chip, JalaliDateInput, Select, Tabs, TextInput, Toast, fa, jdate, latin, STAFF_ROLE_FA, faInput } from "@tp/ui";
import { Shell } from "@/components/Shell";
import { StaffUpload } from "@/components/StaffUpload";

interface Cap { key: string; fa: string; group: string; defaults: string[]; overrides: Record<string, boolean>; effective: string[]; locked: string[] }
interface Overview {
  roles: { key: string; title: string | null; custom: boolean }[]; matrix: Cap[];
  staff: { id: string; full_name: string | null; mobile: string | null; roles: string[]; suspended_at: string | null; suspend_reason: string | null }[];
  substitutions: { id: string; absent: { id: string; name: string | null; mobile: string | null }; substitute: { id: string; name: string | null; mobile: string | null }; from_date: string; to_date: string; note: string | null; letter_name: string | null; ended_at: string | null; active: boolean }[];
  sod: { key: string; fa: string; enabled: boolean; locked?: boolean; built: boolean }[];
  chains: { key: string; chain: string; fa: string; role: string; hours: number; default_role: string; default_hours: number }[];
  issues: Issue[]; suggestions: { role: string; title: string; based_on: string; caps: string[] }[];
  parameters: { fa: string; cap: string; href: string }[];
}
type Issue = { kind: "nobody"; cap: string } | { kind: "pair"; maker: string; checker: string } | { kind: "step"; step: string; role: string; cap: string } | { kind: "empty"; step: string; role: string };
type Tab = "check" | "users" | "perm" | "subs" | "chains" | "params" | "sod";

/** Staff administration (doc 09 S29): staff and roles, the permission matrix, substitutes, chains, parameters, separation of duties. */
export default function AccessPage() {
  const api = useApi();
  const [tab, setTab] = useState<Tab>("users");
  const q = useQuery("access", () => api.get<Overview>("/admin/access"));
  const [toast, setToast] = useState<string | null>(null);
  const d = q.data;
  const rname = (k: string) => STAFF_ROLE_FA[k] ?? d?.roles.find((r) => r.key === k)?.title ?? k;
  const done = (m: string) => { q.reload(); setToast(m); };
  const n = d ? d.issues.length + d.suggestions.length : 0;
  return (
    <Shell title="کاربران، نقش‌ها و زنجیره‌ها">
      <div className="stack">
        <Tabs tabs={[["users", "کاربران"], ["check", `بررسی دسترسی‌ها${n ? ` (${fa(n)})` : ""}`], ["perm", "نقش‌ها و مجوزها"], ["subs", "جانشینی"], ["chains", "زنجیره‌های تأیید"], ["params", "پارامترها"], ["sod", "تفکیک وظایف"]]} value={tab} onChange={setTab} />
        <ErrorBanner error={q.error} />
        {d && tab === "users" && <Users d={d} rname={rname} done={done} />}
        {d && tab === "check" && <Checks d={d} rname={rname} done={done} />}
        {d && tab === "perm" && <Matrix d={d} rname={rname} done={done} />}
        {d && tab === "subs" && <Subs d={d} rname={rname} done={done} />}
        {d && tab === "chains" && <Chains d={d} rname={rname} done={done} />}
        {d && tab === "params" && (
          <Card title="پارامترهای سامانه">
            <table className="table"><thead><tr><th>پارامتر</th><th>مالک (طبق ماتریس مجوزها)</th><th /></tr></thead>
              <tbody>{d.parameters.map((p) => <tr key={p.cap}><td>{p.fa}</td><td>{(d.matrix.find((c) => c.key === p.cap)?.effective ?? []).map((r) => <Chip key={r} tone="info">{rname(r)}</Chip>)}</td><td><a href={p.href}>ویرایش</a></td></tr>)}</tbody></table>
            <p className="t-small t-muted">هر پارامتر نسخه دارد؛ هر تصمیم نسخه‌ی پارامترهای زمان خودش را نگه می‌دارد. مالک هر پارامتر را در «نقش‌ها و مجوزها» تغییر دهید.</p>
          </Card>
        )}
        {d && tab === "sod" && <Sod d={d} done={done} />}
      </div>
      <Toast message={toast} onDone={() => setToast(null)} />
    </Shell>
  );
}

type P = { d: Overview; rname: (k: string) => string; done: (m: string) => void };

function Users({ d, rname, done }: P) {
  const api = useApi();
  const [f, setF] = useState({ full_name: "", mobile: "", role: "analyst" });
  const [why, setWhy] = useState<Record<string, string>>({});
  const roles = useAction(async (_k, id: string, list: string[]) => { await api.put(`/admin/access/staff/${id}/roles`, { roles: list }); done("نقش‌ها ثبت شد"); });
  const add = useAction(async () => { await api.post("/admin/access/staff", { full_name: f.full_name.trim(), mobile: latin(f.mobile).replace(/\D/g, ""), roles: [f.role] }); setF({ full_name: "", mobile: "", role: "analyst" }); done("کارمند افزوده شد"); });
  const susp = useAction(async (_k, id: string, on: boolean) => { await api.post(`/admin/access/staff/${id}/${on ? "suspend" : "reactivate"}`, on ? { reason: (why[id] ?? "").trim() } : {}); done(on ? "تعلیق شد" : "فعال شد"); });
  return (
    <Card title="کارمندان">
      <ErrorBanner error={roles.error ?? add.error ?? susp.error} />
      <div className="table-wrap"><table className="table">
        <thead><tr><th>نام</th><th>همراه</th><th>نقش‌ها</th><th>وضعیت</th></tr></thead>
        <tbody>{d.staff.map((u) => (
          <tr key={u.id}>
            <td>{u.full_name ?? "—"}</td><td className="ltr">{u.mobile}</td>
            <td><div className="pills">{d.roles.map((r) => <Check key={r.key} checked={u.roles.includes(r.key)} onValue={(v) => roles.run(u.id, v ? [...u.roles, r.key] : u.roles.filter((x) => x !== r.key))}>{rname(r.key)}</Check>)}</div></td>
            <td style={{ minWidth: 190 }}>{u.suspended_at
              ? <div className="stack-sm"><Chip tone="danger">تعلیق — {u.suspend_reason}</Chip><Button size="sm" variant="ghost" onClick={() => susp.run(u.id, false)}>فعال‌سازی</Button></div>
              : <div className="stack-sm"><Chip tone="success">فعال</Chip><input className="input" aria-label={`دلیل تعلیق ${u.full_name ?? u.mobile}`} placeholder="دلیل تعلیق" value={why[u.id] ?? ""} onChange={(e) => setWhy({ ...why, [u.id]: e.target.value })} /><Button size="sm" variant="ghost" disabled={(why[u.id] ?? "").trim().length < 3} onClick={() => susp.run(u.id, true)}>تعلیق</Button></div>}</td>
          </tr>
        ))}</tbody>
      </table></div>
      <div className="fieldset-grid" data-tour="add-staff" style={{ marginTop: 12 }}>
        <TextInput label="نام کارمند تازه" value={f.full_name} onValue={(v) => setF({ ...f, full_name: v })} />
        <TextInput label="همراه کارمند تازه" ltr digits value={f.mobile} onValue={(v) => setF({ ...f, mobile: v })} />
        <Select label="نقش" value={f.role} onValue={(v) => setF({ ...f, role: v })} options={d.roles.map((r) => [r.key, rname(r.key)])} />
      </div>
      <Button variant="outline" size="sm" busy={add.busy} disabled={f.full_name.trim().length < 2 || !/^09\d{9}$/.test(latin(f.mobile).replace(/\D/g, ""))} onClick={() => add.run()}>افزودن کارمند</Button>
      <p className="t-small t-muted">ورود کارمندان با همراه و رمز یکبارمصرف؛ هر کارمند می‌تواند چند نقش داشته باشد. کارمند تعلیق‌شده به پنل صندوق دسترسی ندارد.</p>
    </Card>
  );
}

/** What in the roles and permissions would stop work, and custom roles that were never asked about later capabilities (doc 10 C24). */
function Checks({ d, rname, done }: P) {
  const cap = (k: string) => `«${d.matrix.find((c) => c.key === k)?.fa ?? k}»`, step = (k: string) => { const s = d.chains.find((x) => x.key === k); return `«${s ? `${s.chain} — ${s.fa}` : k}»`; };
  const none = d.issues.filter((i) => i.kind === "nobody") as { cap: string }[], rest = d.issues.filter((i) => i.kind !== "nobody");
  return (
    <div className="stack">
      {d.suggestions.map((s) => <Review key={s.role} s={s} d={d} rname={rname} done={done} />)}
      <Card title="آنچه کار را متوقف می‌کند">
        {!d.issues.length ? <Banner tone="success">هر مجوز دست‌کم یک کارمند فعال دارد، تهیه و تأیید هر کار با دو نفر ممکن است و کارها به نقش درست می‌رسد.</Banner> : <div className="stack">
          {rest.map((i) => <Banner key={JSON.stringify(i)} tone="danger">{i.kind === "pair" ? <>تهیه و تأیید باید با دو نفر باشد، ولی فقط یک نفر هر دو مجوز {cap(i.maker)} و {cap(i.checker)} را دارد. یکی از این دو را به نقش یا کارمند دیگری هم بدهید.</>
            : i.kind === "step" ? <>کار {step(i.step)} به «{rname(i.role)}» می‌رسد، ولی این نقش مجوز {cap(i.cap)} را ندارد. نقش را در «زنجیره‌های تأیید» یا مجوز را در «نقش‌ها و مجوزها» اصلاح کنید.</>
            : i.kind === "empty" ? <>کار {step(i.step)} به «{rname(i.role)}» می‌رسد، ولی هیچ کارمند فعالی این نقش را ندارد.</> : null}</Banner>)}
          {none.length > 0 && <Banner tone="warning"><p>هیچ کارمند فعالی این مجوزها را ندارد:</p><ul>{none.map((i) => <li key={i.cap}>{d.matrix.find((c) => c.key === i.cap)?.fa} <span className="t-small">({d.matrix.find((c) => c.key === i.cap)?.effective.map(rname).join("، ") || "هیچ نقشی"})</span></li>)}</ul></Banner>}
        </div>}
      </Card>
    </div>
  );
}
function Review({ s, d, rname, done }: P & { s: Overview["suggestions"][number] }) {
  const api = useApi();
  const [on, setOn] = useState<string[]>([]);
  const save = useAction(async () => { await api.post(`/admin/access/roles/${s.role}/review`, { grant: on }); done("مجوزهای نقش ثبت شد"); });
  return (
    <Card title={`نقش «${s.title}»: ${fa(s.caps.length)} امکان بدون تصمیم`} highlight>
      <div className="stack">
        <p>این نقش پیش از این امکانات (یا بدون آن‌ها) از روی «{rname(s.based_on)}» ساخته شده است. آنچه لازم دارد تیک بزنید؛ بقیه داده نمی‌شود و دوباره پرسیده نمی‌شود.</p>
        <div className="coll-grid">{s.caps.map((c) => <Check key={c} checked={on.includes(c)} onValue={(v) => setOn(v ? [...on, c] : on.filter((x) => x !== c))}>{d.matrix.find((x) => x.key === c)?.fa ?? c}</Check>)}</div>
        <ErrorBanner error={save.error} />
        <div className="row"><Button busy={save.busy} onClick={() => save.run()}>ثبت تصمیم ({fa(on.length)} مجوز)</Button><Button variant="ghost" onClick={() => setOn(on.length === s.caps.length ? [] : s.caps)}>{on.length === s.caps.length ? "برداشتن همه" : `همه، مانند «${rname(s.based_on)}»`}</Button></div>
      </div>
    </Card>
  );
}

function Matrix({ d, rname, done }: P) {
  const api = useApi();
  const [nr, setNr] = useState({ title: "", based_on: "analyst" });
  const set = useAction(async (_k, role: string, c: Cap, on: boolean) => {
    const isDefault = c.defaults.includes(role) === on;
    await api.put("/admin/access/permissions", { role, cap: c.key, granted: isDefault ? null : on });
    done("مجوز ثبت شد");
  });
  const addRole = useAction(async () => { await api.post("/admin/access/roles", { title: nr.title.trim(), based_on: nr.based_on }); setNr({ title: "", based_on: "analyst" }); done("نقش تازه ساخته شد"); });
  const groups = [...new Set(d.matrix.map((c) => c.group))];
  return (
    <Card title="ماتریس مجوزها">
      <ErrorBanner error={set.error ?? addRole.error} />
      <div className="table-wrap"><table className="table perm">
        <thead><tr><th>مجوز</th>{d.roles.map((r) => <th key={r.key}>{rname(r.key)}</th>)}</tr></thead>
        <tbody>{groups.map((g) => (
          <Fragment key={g}>
            <tr className="tot"><td colSpan={d.roles.length + 1}><b>{g}</b></td></tr>
            {d.matrix.filter((c) => c.group === g).map((c) => (
              <tr key={c.key}><td>{c.fa}</td>{d.roles.map((r) => {
                const own = c.effective.includes(r.key), changed = r.key in c.overrides;
                // every analyst permission comes with the credit manager's role
                const via = r.key === "credit_manager" && !own && c.effective.includes("analyst"), on = own || via;
                return <td key={r.key} className={changed ? "changed" : ""}><input type="checkbox" checked={on} disabled={via || c.locked.includes(r.key) || set.busy} title={via ? `همراه با «${rname("analyst")}»` : undefined} aria-label={`${c.fa} — ${rname(r.key)}`} onChange={(e) => set.run(r.key, c, e.target.checked)} /></td>;
              })}</tr>
            ))}
          </Fragment>
        ))}</tbody>
      </table></div>
      <p className="t-small t-muted">پیش‌فرض هر مجوز نقش‌هایی است که سامانه برای آن تعریف کرده است؛ خانه‌های رنگی تغییر شما است (برداشتن تیک و گذاشتن دوباره، به پیش‌فرض برمی‌گردد). منو و دکمه‌های پنل از همین جدول ساخته می‌شوند و هر تغییر در ممیزی ثبت می‌شود.</p>
      <div className="row" data-tour="add-role" style={{ marginTop: 12 }}>
        <TextInput label="نام نقش تازه" value={nr.title} onValue={(v) => setNr({ ...nr, title: v })} placeholder="مثلاً کارشناس سرمایه‌گذاری" />
        <Select label="مجوزها از" value={nr.based_on} onValue={(v) => setNr({ ...nr, based_on: v })} options={d.roles.map((r) => [r.key, rname(r.key)])} />
        <Button variant="outline" size="sm" busy={addRole.busy} disabled={nr.title.trim().length < 2} onClick={() => addRole.run()}>ساخت نقش</Button>
      </div>
    </Card>
  );
}

function Subs({ d, done }: P) {
  const api = useApi();
  const today = new Date(Date.now() + 3.5 * 3600_000).toISOString().slice(0, 10);
  const [f, setF] = useState({ absent: "", sub: "", from: today, to: today, doc: "", docName: "", note: "" });
  const staff = d.staff.filter((u) => !u.suspended_at && u.roles.length);
  const add = useAction(async () => { await api.post("/admin/access/substitutions", { absent_user_id: f.absent, substitute_user_id: f.sub, from_date: f.from, to_date: f.to, letter_document_id: f.doc, note: f.note.trim() || null }); setF({ ...f, absent: "", sub: "", doc: "", docName: "", note: "" }); done("جانشینی ثبت شد"); });
  const end = useAction(async (_k, id: string) => { await api.post(`/admin/access/substitutions/${id}/end`, {}); done("جانشینی پایان یافت"); });
  const view = useAction(async (_k, id: string) => { const r = await api.get<{ url: string }>(`/admin/access/substitutions/${id}/letter`); window.open(r.url, "_blank", "noopener"); });
  const who = (u: { name: string | null; mobile: string | null }) => u.name ?? u.mobile ?? "—";
  return (
    <div className="stack">
      <Card title="جانشینی تازه">
        <p className="t-small t-muted">جانشین در این بازه با نقش‌های فرد غایب کار می‌کند و کارهای او را در داشبورد خودش می‌بیند؛ اعتبار جانشینی با حکمی است که اینجا بارگذاری می‌شود و هر اقدامی که فقط با جانشینی ممکن شده، در ممیزی «به جانشینی» فرد غایب ثبت می‌شود.</p>
        <div className="fieldset-grid">
          <Select label="فرد غایب" value={f.absent} onValue={(v) => setF({ ...f, absent: v })} placeholder="انتخاب کنید" options={staff.map((u) => [u.id, u.full_name ?? u.mobile ?? u.id])} />
          <Select label="جانشین" value={f.sub} onValue={(v) => setF({ ...f, sub: v })} placeholder="انتخاب کنید" options={staff.filter((u) => u.id !== f.absent).map((u) => [u.id, u.full_name ?? u.mobile ?? u.id])} />
          <JalaliDateInput label="از" value={f.from} onValue={(v) => setF({ ...f, from: v })} />
          <JalaliDateInput label="تا" value={f.to} onValue={(v) => setF({ ...f, to: v })} />
          <TextInput label="توضیح" value={f.note} onValue={(v) => setF({ ...f, note: v })} placeholder="مثلاً مرخصی سالانه" />
        </div>
        <div className="row" style={{ margin: "8px 0" }}><span>حکم جانشینی</span>{f.doc ? <Chip tone="success">{f.docName}</Chip> : null}
          <StaffUpload urlPath="/admin/access/substitutions/upload-url" completePath="/admin/access/substitutions/upload-complete" label={f.doc ? "جایگزینی" : "انتخاب فایل"} onUploaded={(id, file) => setF({ ...f, doc: id, docName: file.name })} />
        </div>
        <ErrorBanner error={add.error} />
        <Button busy={add.busy} disabled={!f.absent || !f.sub || !f.from || !f.to || !f.doc} onClick={() => add.run()}>ثبت جانشینی</Button>
      </Card>
      <Card title="جانشینی‌ها">
        <ErrorBanner error={end.error ?? view.error} />
        {d.substitutions.length ? <ul className="list">{d.substitutions.map((s) => (
          <li key={s.id}><span className="grow">{who(s.substitute)} به جانشینی {who(s.absent)} — {jdate(s.from_date)} تا {jdate(s.to_date)}{s.note ? ` (${s.note})` : ""}</span>
            <Chip tone={s.ended_at ? "neutral" : s.active ? "success" : "info"}>{s.ended_at ? "پایان یافت" : s.active ? "فعال" : "در انتظار"}</Chip>
            <Button size="sm" variant="ghost" onClick={() => view.run(s.id)}>حکم</Button>
            {!s.ended_at && <Button size="sm" variant="ghost" onClick={() => end.run(s.id)}>پایان</Button>}</li>
        ))}</ul> : <p className="t-muted">جانشینی ثبت نشده است.</p>}
      </Card>
    </div>
  );
}

function Chains({ d, rname, done }: P) {
  const api = useApi();
  const [e, setE] = useState<Record<string, { role: string; hours: string }>>({});
  const save = useAction(async (_k, key: string, role: string | null, hours: number | null) => { await api.put(`/admin/access/chains/${key}`, { role, hours }); setE({ ...e, [key]: undefined as any }); done("زنجیره ثبت شد"); });
  const chains = [...new Set(d.chains.map((c) => c.chain))];
  return (
    <div className="stack">
      <ErrorBanner error={save.error} />
      {chains.map((ch) => (
        <Card key={ch} title={ch}>
          <ol className="list">{d.chains.filter((s) => s.chain === ch).map((s, i) => {
            const v = e[s.key] ?? { role: s.role, hours: String(s.hours) };
            const changed = v.role !== s.role || v.hours !== String(s.hours), custom = s.role !== s.default_role || s.hours !== s.default_hours;
            return (
              <li key={s.key} className="row">
                <b>{fa(i + 1)}.</b><span className="grow">{s.fa}</span>
                <select className="select" style={{ maxWidth: 220 }} aria-label={`نقش — ${s.fa}`} value={v.role} onChange={(x) => setE({ ...e, [s.key]: { ...v, role: x.target.value } })}>{d.roles.map((r) => <option key={r.key} value={r.key}>{rname(r.key)}</option>)}</select>
                <label className="t-small">مهلت <input className="input input-ltr" style={{ width: 70 }} aria-label={`مهلت (ساعت) — ${s.fa}`} {...faInput(v.hours, (x) => setE({ ...e, [s.key]: { ...v, hours: x } }))} /> ساعت</label>
                {changed && <Button size="sm" busy={save.busy} onClick={() => save.run(s.key, v.role, Number(latin(v.hours)) || null)}>ثبت</Button>}
                {custom && !changed && <Button size="sm" variant="ghost" onClick={() => save.run(s.key, null, null)}>پیش‌فرض ({rname(s.default_role)}، {fa(s.default_hours)} ساعت)</Button>}
              </li>
            );
          })}</ol>
        </Card>
      ))}
      <p className="t-small t-muted">کار هر مرحله به نقش انتخاب‌شده می‌رسد؛ پس از مهلت، در داشبورد مدیر صندوق هم نمایش داده می‌شود. تغییر برای کارهای تازه اعمال می‌شود. چه کسی می‌تواند اقدام کند را ماتریس مجوزها تعیین می‌کند.</p>
    </div>
  );
}

function Sod({ d, done }: Pick<P, "d" | "done">) {
  const api = useApi();
  const set = useAction(async (_k, key: string, enabled: boolean) => { await api.put(`/admin/access/sod/${key}`, { enabled }); done("قاعده ثبت شد"); });
  return (
    <Card title="قواعد تفکیک وظایف">
      <ErrorBanner error={set.error} />
      <div className="stack">{d.sod.map((r) => (
        <div key={r.key} className="row">
          <Check checked={r.enabled} disabled={!!r.locked || !r.built || set.busy} onValue={(v) => set.run(r.key, v)}>{r.fa}</Check>
          {r.locked && <Chip>همیشه فعال</Chip>}{!r.built && <Chip tone="warning">دور بعد</Chip>}
        </div>
      ))}</div>
      <Banner tone="info">قواعد قفل‌شده جزو اصول سامانه است (آماده‌کننده و تأییدکننده دو نفرند؛ تصمیم کمیته با تاریخ جلسه). بقیه تنظیمات صندوق است و هر تغییر در ممیزی ثبت می‌شود.</Banner>
    </Card>
  );
}
