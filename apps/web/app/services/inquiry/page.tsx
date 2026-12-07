"use client";
import Link from "next/link";
import { useState } from "react";
import { useAction, useApi, useQuery, ErrorBanner } from "@tp/client/react";
import { Banner, Button, Card, Check, Chip, KV, TextArea, jdate, tomanShort } from "@tp/ui";
import { Shell } from "@/components/Shell";
import { useMe } from "@/lib/me";
import { FACILITIES, INFO, SERVICE_FA, type Inquiry } from "@/lib/services";

const YEAR_MS = 365 * 24 * 3600 * 1000;

/**
 * The Ghazal inquiry (doc 09 S2, D1, D6): the company asks once; an analyst reads Ghazal by hand and opens routes.
 * A new one is possible 12 months after the last decision, or earlier with a note on what changed.
 */
export default function InquiryPage() {
  const api = useApi();
  const { org } = useMe();
  const k = org?.id ?? null;
  const cur = useQuery(k && `inquiry:${k}`, () => api.get<Inquiry | null>("/service-inquiry"));
  const [again, setAgain] = useState(false);
  const [text, setText] = useState("");
  const [interests, setInterests] = useState<string[]>([]);
  const [change, setChange] = useState("");
  const [ghazal, setGhazal] = useState(false);
  const [consent, setConsent] = useState(false);
  const i = cur.data;
  const due = !i?.decided_at || Date.now() - new Date(i.decided_at).getTime() >= YEAR_MS;
  const send = useAction(async (idem) => {
    await api.post("/service-inquiry", { request_text: text.trim(), interests, ghazal_up_to_date: true, consent: true, change_note: i && !due ? change.trim() : null }, { idem });
    setAgain(false); setText(""); setChange(""); cur.reload();
  });
  const canAct = org?.my_role === "org_admin" || org?.my_role === "preparer" || org?.my_role === "approver";
  const showForm = canAct && (!i || (again && i.status !== "submitted"));
  const ok = text.trim().length >= 20 && ghazal && consent && (!i || due || change.trim().length >= 5);

  return (
    <Shell title="بررسی غزال">
      <div className="stack">
        <ErrorBanner error={cur.error ?? send.error} />
        {i && (
          <Card title={i.kind === "again" ? "بررسی دوباره" : "درخواست بررسی"} action={<Chip tone={i.status === "submitted" ? "warning" : i.status === "done" ? "success" : "danger"}>{i.status === "submitted" ? "در دست بررسی" : i.status === "done" ? "بررسی شد" : "رد شد"}</Chip>}>
            <KV rows={[["تاریخ ارسال", jdate(i.created_at)], ...(i.decided_at ? [["تاریخ نتیجه", jdate(i.decided_at)] as [string, string]] : []), ["آنچه نوشتید", i.request_text]]} />
            {i.kind === "again" && i.status === "declined" && <Banner tone="info">نتیجه‌ی بررسی پیشین همچنان معتبر است؛ خدماتی که پیش‌تر باز شده بود باز می‌ماند.</Banner>}
            {i.message && <Banner tone={i.status === "declined" ? "warning" : "info"}>{i.message}</Banner>}
            {i.ghazal && <KV rows={[["دانش‌بنیان", i.ghazal.kb + (i.ghazal.kb_valid_to ? ` (تا ${i.ghazal.kb_valid_to})` : "")], ["محصولات", i.ghazal.products], ["مرحله", i.ghazal.stage]]} />}
            {i.opened && (
              <div className="v2-list" style={{ marginTop: 12 }}>
                {FACILITIES.map((s) => {
                  const o = i.opened![s];
                  return (
                    <Link key={s} className="v2-item" href={`/services/${s}`}>
                      <span className="grow"><span className="v2-item-t">{SERVICE_FA[s]}</span>{o?.note && <span className="v2-item-s">{o.note}</span>}</span>
                      {o?.on ? <Chip tone="success">باز{o.max_rials ? ` · تا ${tomanShort(o.max_rials)}` : ""}</Chip> : <Chip>باز نشد</Chip>}
                    </Link>
                  );
                })}
              </div>
            )}
            {i.status !== "submitted" && canAct && !again && <div className="row" style={{ marginTop: 12 }}><Button variant="outline" onClick={() => setAgain(true)}>درخواست بررسی دوباره</Button></div>}
            {i.status !== "submitted" && !due && <p className="t-small t-muted">بررسی دوباره هر ۱۲ ماه انجام می‌شود؛ زودتر از آن، فقط اگر اطلاعات شرکت در غزال تغییر کرده باشد. اعتبار حد اعتباری هم یک ساله است.</p>}
          </Card>
        )}

        {!i && <Banner tone="info">یک بار بگویید چه نیازی دارید. کارشناس صندوق پروفایل شرکت را در سامانه‌ی غزال بررسی می‌کند و خدماتی را که می‌توانید بگیرید، با سقف هر یک، باز می‌کند. ضمانت‌نامه به این بررسی نیاز ندارد.</Banner>}

        {showForm && (
          <Card title={i ? "بررسی دوباره" : "درخواست بررسی"}>
            <div className="stack">
              <TextArea label="چه می‌خواهید انجام دهید و چه منابعی لازم دارید؟" hint="دست‌کم ۲۰ نویسه؛ محصول، مرحله و نیاز مالی را کوتاه بنویسید." value={text} onValue={setText} rows={4} />
              <div>
                <div className="t-small" style={{ marginBottom: 6 }}>به کدام خدمات علاقه دارید؟ (اختیاری)</div>
                <div className="check-grid">
                  {FACILITIES.map((s) => <Check key={s} checked={interests.includes(s)} onValue={(v) => setInterests(v ? [...interests, s] : interests.filter((x) => x !== s))}>{SERVICE_FA[s]}<span className="t-small t-muted"> — {INFO[s].need}</span></Check>)}
                </div>
              </div>
              {i && !due && <TextArea label="چه چیزی در غزال تغییر کرده است؟" hint="بررسی دوباره پیش از ۱۲ ماه فقط با تغییر اطلاعات شرکت ممکن است." value={change} onValue={setChange} rows={2} />}
              <Check checked={ghazal} onValue={setGhazal}>پروفایل شرکت در سامانه‌ی غزال (اطلاعات مالی، بیمه و محصولات) به‌روز است.</Check>
              <Check checked={consent} onValue={setConsent}>اجازه می‌دهم صندوق اطلاعات شرکت را در سامانه‌ی غزال ببیند.</Check>
              <div className="row">
                <Button onClick={() => send.run()} busy={send.busy} disabled={!ok}>ارسال</Button>
                {i && <Button variant="secondary" onClick={() => setAgain(false)}>انصراف</Button>}
              </div>
            </div>
          </Card>
        )}
      </div>
    </Shell>
  );
}
