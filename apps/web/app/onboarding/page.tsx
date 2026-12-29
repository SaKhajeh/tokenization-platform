"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useAction, useApi, ErrorBanner } from "@tp/client/react";
import { Button, Card, Check, TextInput, Tracker, latin } from "@tp/ui";
import { Shell } from "@/components/Shell";
import { ProfileForm } from "@/components/ProfileForm";
import { ASSESSMENT_DISCLAIMER_FA } from "@tp/domain/caseFile";
import { useMe } from "@/lib/me";

/** A-04 identity (Shahkar) → A-05 create organisation → A-05b purpose. KYB follows on /kyb. */
export default function Onboarding() {
  const api = useApi();
  const router = useRouter();
  const { me, org, reload } = useMe();
  const [nc, setNc] = useState("");
  const [name, setName] = useState("");
  const [nid, setNid] = useState("");
  const [invest, setInvest] = useState(true);
  const [financing, setFinancing] = useState(true);
  const [purposeDone, setPurposeDone] = useState(false);
  // from «حساب»: a person who already has an organisation adds another, or joins one with a code
  const [another, setAnother] = useState(false);
  useEffect(() => setAnother(new URLSearchParams(window.location.search).has("new")), []);
  const [code, setCode] = useState("");
  const join = useAction(async () => {
    const r = await api.post<{ org_id: string }>("/invitations/accept", { token: code.trim() });
    api.setOrg(r.org_id);
    await reload();
    router.replace("/");
  });

  const verifyNc = useAction(async (_k, code: string) => { await api.post("/me/national-code", { national_code: code }); await reload(); });
  const createOrg = useAction(async (k) => {
    const o = await api.post<{ id: string }>("/orgs", { legal_name: name.trim(), national_id: latin(nid.trim()) }, { idem: k });
    api.setOrg(o.id);
    await reload();
    setAnother(false);
  });
  const setPurpose = useAction(async () => {
    await api.put("/org/purposes", { invest, financing });
    setPurposeDone(true);
  });

  const step = !me ? 0 : me.shahkar_status !== "verified" ? 0 : !org || another ? 1 : purposeDone ? 3 : 2;
  return (
    <Shell title="شروع کار" allowNoOrg>
      <div className="grid-2" style={{ alignItems: "start" }}>
        <Card>
          <Tracker steps={["هویت شما (شاهکار)", "ثبت سازمان", "هدف سازمان", "اطلاعات شرکت", "احراز هویت سازمان"]} current={step} />
        </Card>
        {step === 0 && (
          <Card title="کد ملی شما">
            <form className="stack" onSubmit={(e) => { e.preventDefault(); void verifyNc.run(latin(nc.trim())); }}>
              <p className="t-muted">کد ملی با شماره‌ی همراه شما در سامانه‌ی شاهکار تطبیق داده می‌شود. برای اقدام از طرف سازمان لازم است.</p>
              <TextInput label="کد ملی" digits ltr value={nc} onValue={setNc} maxLength={10} inputMode="numeric" />
              {me?.shahkar_status === "failed" && <p className="field-error">کد ملی با شماره‌ی همراه تطبیق نداشت؛ کد ملی صاحب این خط را وارد کنید.</p>}
              <ErrorBanner error={verifyNc.error} />
              <Button type="submit" busy={verifyNc.busy} disabled={nc.length !== 10}>تطبیق کد ملی</Button>
            </form>
          </Card>
        )}
        {step === 1 && (
          <div className="stack">
          <Card title="کد دعوت دارید؟">
            <form className="stack" onSubmit={(e) => { e.preventDefault(); void join.run(); }}>
              <p className="t-muted">اگر همکارتان شما را به شرکت دعوت کرده، کدی را که با پیامک یا ایمیل رسیده وارد کنید. لازم نیست شرکت را دوباره ثبت کنید.</p>
              <TextInput label="کد دعوت" ltr value={code} onValue={setCode} />
              <ErrorBanner error={join.error} />
              <Button type="submit" variant="secondary" busy={join.busy} disabled={code.trim().length < 20}>پیوستن به شرکت</Button>
            </form>
          </Card>
          <Card title={another ? "ثبت سازمان دیگر" : "ثبت شرکت شما"}>
            <form className="stack" onSubmit={(e) => { e.preventDefault(); void createOrg.run(); }}>
              <TextInput label="نام ثبتی شرکت" value={name} onValue={setName} />
              <TextInput label="شناسه‌ی ملی (۱۱ رقم)" digits ltr value={nid} onValue={setNid} maxLength={11} hint="اگر سازمان قبلاً ثبت شده، از مدیر آن بخواهید شما را دعوت کند." />
              <ErrorBanner error={createOrg.error} />
              <Button type="submit" busy={createOrg.busy} disabled={name.trim().length < 3 || nid.length !== 11}>ثبت سازمان</Button>
            </form>
          </Card>
          </div>
        )}
        {step === 2 && (
          <Card title="این سازمان در سامانه چه می‌کند؟">
            <div className="stack">
              <Check checked={invest} onValue={setInvest}>
                <strong>سرمایه‌گذاری</strong>
                <div className="t-small t-muted">پس از احراز هویت سازمان و تأیید حساب بانکی می‌توانید در فرصت‌ها مشارکت کنید.</div>
              </Check>
              <Check checked={financing} onValue={setFinancing}>
                <strong>دریافت تأمین مالی</strong>
                <div className="t-small t-muted">تسهیلات، ضمانت‌نامه یا معرفی طرح برای سرمایه‌گذاری. پرونده‌ی اعتباری پس از امضای نخستین نامه‌ی درخواست باز می‌شود.</div>
                {financing && <div className="t-small" style={{ color: "var(--info-700)", marginTop: 4 }}>{ASSESSMENT_DISCLAIMER_FA}</div>}
              </Check>
              <ErrorBanner error={setPurpose.error} />
              <Button busy={setPurpose.busy} disabled={!invest && !financing} onClick={() => setPurpose.run()}>ادامه: اطلاعات شرکت</Button>
            </div>
          </Card>
        )}
        {step === 3 && (
          <Card title="اطلاعات شرکت">
            <p className="t-small t-muted">شرایط هر خدمت به فروش سال گذشته و وضعیت دانش‌بنیان شرکت بستگی دارد. بعداً هم از «حساب» قابل ویرایش است.</p>
            <ProfileForm submitLabel="ذخیره و ادامه: احراز هویت سازمان" onSaved={() => router.push("/kyb")} />
          </Card>
        )}
      </div>
    </Shell>
  );
}
