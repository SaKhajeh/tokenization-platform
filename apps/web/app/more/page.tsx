"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useAction, useApi, useQuery, useStepUp, ErrorBanner } from "@tp/client/react";
import { Button, Card, ORG_ROLE_FA, Select, Status, TextInput, jdatetime, latin } from "@tp/ui";
import { useGuide } from "@tp/client/guide";
import { tourKey } from "@tp/domain/guide";
import { companyTour } from "@/guide/tours";
import { Shell } from "@/components/Shell";
import { useMe } from "@/lib/me";

interface Member { id: string; user_id: string; role: string; status: string; full_name: string | null; mobile: string | null; email: string | null }
interface Device { id: string; label: string | null; first_seen_at: string; last_seen_at: string; revoked_at: string | null; current: boolean }

/** «بیشتر»: organisation, members and invitations (FR-ORG-3), settings, sign out. */
export default function MorePage() {
  const api = useApi();
  const stepUp = useStepUp();
  const router = useRouter();
  const { me, org } = useMe();
  const members = useQuery(org ? `members:${org.id}` : null, () => api.get<Member[]>("/orgs/current/members"));
  const devices = useQuery("devices", () => api.get<Device[]>("/me/devices"));
  const change = useAction(async (_k, m: Member, body: { role?: string; status?: string }) => {
    await stepUp("PATCH", `/orgs/current/members/${m.id}`, body, { title: body.status === "removed" ? "حذف عضو" : body.status === "suspended" ? "تعلیق عضو" : body.status === "active" ? "فعال‌سازی عضو" : "تغییر نقش عضو",
      summary: <span>{m.full_name ?? m.mobile ?? m.email}</span> });
    members.reload();
  });
  const signOut = useAction(async (_k, id: string) => { await api.del(`/me/devices/${id}`); devices.reload(); });
  const [dest, setDest] = useState("");
  const [role, setRole] = useState("preparer");
  const [invited, setInvited] = useState<string | null>(null);
  const invite = useAction(async (idem) => {
    const r = await stepUp<{ token?: string }>("POST", "/orgs/current/invitations", { destination: latin(dest.trim()), role }, { idem, title: "دعوت عضو جدید" });
    setInvited(r?.token ?? "");
    setDest("");
    members.reload();
  });
  const isAdmin = org?.my_role === "org_admin";
  const { start } = useGuide();
  return (
    <Shell title="حساب">
      <div className="stack">
        <div className="grid-2">
          <Card title="سازمان">
            <ul className="list">
              <li><Link href="/account">اطلاعات شرکت (فروش، استان، حوزه‌ی فعالیت)</Link></li>
              <li><Link href="/kyb">احراز هویت سازمان</Link>{org && <Status kind="kyb" value={org.kyb_status} />}</li>
              <li><Link href="/bank">حساب‌های بانکی</Link></li>
              <li><Link href="/financing">پرونده‌ی اعتباری و تأمین مالی جمعی</Link></li>
              <li><Link href="/contracts">قراردادها و سقف‌های دفعات</Link></li>
              <li><Link href="/services/faq">پرسش‌های پرتکرار</Link></li>
              <li><Link href="/notifications">اعلان‌ها</Link></li>
              <li data-tour="guide"><button type="button" className="linklike" onClick={() => org && start(companyTour(org.my_role), [tourKey(org.my_role)])}>راهنما: تور نقش شما</button></li>
              <li data-tour="support"><Link href="/tickets">پشتیبانی (تیکت‌ها)</Link></li>
              <li><Link href="/onboarding?new=1">افزودن سازمان دیگر یا ورود با کد دعوت</Link></li>
            </ul>
          </Card>
          <Card title="حساب کاربری">
            <ul className="list">
              <li><span>شماره‌ی همراه</span><span className="ltr">{me?.mobile ?? "—"}</span></li>
              <li><span>کد ملی</span><span className="ltr">{me?.national_code_masked ?? "—"}</span></li>
              <li><span>نقش شما در سازمان</span><span>{org ? ORG_ROLE_FA[org.my_role] : "—"}</span></li>
            </ul>
            <div style={{ marginTop: 12 }}><Button variant="outline" onClick={async () => { await api.logout(); router.replace("/login"); }}>خروج</Button></div>
          </Card>
        </div>
        <Card title="دستگاه‌های وارد شده">
          <ErrorBanner error={devices.error ?? signOut.error} />
          <ul className="list">{devices.data?.filter((d) => !d.revoked_at).map((d) => (
            <li key={d.id}>
              <span><span className="t-small">{d.label ? d.label.slice(0, 60) : "مرورگر"}</span><div className="t-small t-muted">آخرین استفاده {jdatetime(d.last_seen_at)}</div></span>
              {d.current ? <span className="chip chip-info">همین دستگاه</span> : <Button size="sm" variant="ghost" onClick={() => signOut.run(d.id)}>خروج این دستگاه</Button>}
            </li>
          ))}</ul>
          <p className="t-small t-muted">اگر دستگاهی را نمی‌شناسید، از آن خارج شوید؛ ورود دوباره با رمز یکبارمصرف لازم می‌شود.</p>
        </Card>
        <div data-tour="members"><Card title="اعضای سازمان">
          <ErrorBanner error={members.error} />
          <ErrorBanner error={change.error} />
          <ul className="list">{members.data?.filter((m) => m.status !== "removed").map((m) => {
            const self = m.user_id === me?.id;
            return (
              <li key={m.id} style={{ flexWrap: "wrap" }}>
                <span>{m.full_name ?? <span className="ltr">{m.mobile ?? m.email}</span>}{self && <span className="t-small t-muted"> (شما)</span>}</span>
                <span className="row">
                  {isAdmin && !self ? (
                    <select className="select" style={{ minHeight: 34, width: "auto" }} aria-label="نقش" value={m.role} onChange={(e) => change.run(m, { role: e.target.value })}>
                      {Object.entries(ORG_ROLE_FA).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                    </select>
                  ) : <span>{ORG_ROLE_FA[m.role] ?? m.role}</span>}
                  {m.status === "suspended" && <span className="chip chip-warning">معلق</span>}
                  {isAdmin && !self && (m.status === "active"
                    ? <Button size="sm" variant="ghost" onClick={() => change.run(m, { status: "suspended" })}>تعلیق</Button>
                    : <Button size="sm" variant="ghost" onClick={() => change.run(m, { status: "active" })}>فعال‌سازی</Button>)}
                  {isAdmin && !self && <Button size="sm" variant="ghost" onClick={() => change.run(m, { status: "removed" })}>حذف</Button>}
                </span>
              </li>
            );
          })}</ul>
          {isAdmin && (
            <form className="stack" style={{ marginTop: 16 }} onSubmit={(e) => { e.preventDefault(); void invite.run(); }}>
              <div className="fieldset-grid">
                <TextInput label="شماره‌ی همراه یا ایمیل" ltr value={dest} onValue={setDest} />
                <Select label="نقش" value={role} onValue={setRole} options={Object.entries(ORG_ROLE_FA)} />
              </div>
              <p className="t-small t-muted">با دو عضو یا بیشتر، کارها دونفره انجام می‌شود: تهیه‌کننده ثبت می‌کند و تأییدکننده با رمز یکبارمصرف تأیید می‌کند.</p>
              <ErrorBanner error={invite.error} />
              {invited !== null && <span className="chip chip-success">دعوت ارسال شد{invited ? ` — کد آزمایشی: ${invited}` : ""}</span>}
              <Button type="submit" busy={invite.busy} disabled={dest.trim().length < 5}>ارسال دعوت</Button>
            </form>
          )}
        </Card></div>
      </div>
    </Shell>
  );
}
