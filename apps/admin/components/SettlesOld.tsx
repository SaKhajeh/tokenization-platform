"use client";
import { useEffect, useState } from "react";
import { useAction, useApi, ErrorBanner } from "@tp/client/react";
import { Banner, Button, Card, KV, Select, TextInput, toman, tomanWhole } from "@tp/ui";
import { maySettle } from "@tp/domain/services";
import { useStaff } from "@/lib/me";
import Link from "next/link";
import { R } from "./CommitteeContract";

export interface Settles { plan: { request_id: string; request_no: string | null; amount: string; frees: string; crowdfunding: boolean } | null; options: { request_id: string; request_no: string | null; max: string; overdue: string; penalty: string }[] }
const up = (rials: bigint) => ((rials + 9n) / 10n).toString();

/** «برای تسویه‌ی تسهیلات قبلی» (doc 10 C31): the expert marks it until the committee decides, so the old debt is not counted twice. */
export function SettlesOld({ id, status, service, amount, x, onDone }: { id: string; status: string; service: string; amount: string; x: Settles | undefined; onDone: (m: string) => void }) {
  const api = useApi();
  const { can } = useStaff();
  const [old, setOld] = useState("");
  const [part, setPart] = useState("");
  const [open, setOpen] = useState(false);
  const plan = x?.plan ?? null, loan = x?.options.find((l) => l.request_id === old), short = status === "limit_short";
  const suggest = (rid: string) => { const l = x?.options.find((y) => y.request_id === rid); setOld(rid); setPart(l ? up(BigInt(l.max) < BigInt(amount) ? BigInt(l.max) : BigInt(amount)) : ""); };
  useEffect(() => { setOpen(false); }, [plan?.request_id, plan?.amount]);
  const act = useAction(async (idem, clear: boolean) => {
    const r = await api.post<{ fits: boolean | null; capacity: string | null }>(`/admin/service-requests/${id}/settles`, clear ? { request_id: null } : { request_id: old, amount: R(part) }, { idem });
    onDone(clear ? "علامت برداشته شد" : r.fits ? "ثبت شد؛ حد کافی است و درخواست ادامه پیدا کرد" : r.capacity !== null ? `ثبت شد، ولی حد هنوز کافی نیست؛ با این تسویه تا ${tomanWhole(r.capacity)} ممکن است` : "ثبت شد");
  });
  const edit = !!x && can("sr.review") && maySettle({ service, status }) && (x.options.length > 0 || !!plan);
  if (!x || (!plan && !edit)) return null;
  const bad = !!loan && (!R(part) || BigInt(R(part)) > BigInt(loan.max) + 9n || BigInt(R(part)) > BigInt(amount) + 9n);
  return (
    <Card title="تسویه‌ی تسهیلات قبلی" highlight={short && edit && !plan}>
      <div className="stack">
        {plan ? <>
          <KV rows={[["تسهیلات قبلی", <Link key="o" className="ltr" href={plan.crowdfunding ? `/applications/${plan.request_id}` : `/service-requests/${plan.request_id}`}>{plan.request_no}</Link>], ["مبلغی که تسویه می‌کند", toman(plan.amount)], ["آنچه از حد آزاد می‌شود", toman(plan.frees)]]} />
          <p className="t-small t-muted">این بدهی در سنجش حد دو بار حساب نمی‌شود. در عوض، هنگام پرداخت ابتدا همین بدهی تسویه می‌شود و باقی به حساب شرکت می‌رود.</p>
        </> : <p>{short ? "حد شرکت برای این درخواست کافی نیست، ولی شرکت تسهیلات بازی دارد. اگر این درخواست برای تسویه‌ی آن است، اینجا مشخص کنید تا بدهی قبلی دو بار حساب نشود." : "اگر این درخواست برای تسویه‌ی تسهیلات قبلی شرکت است، مشخص کنید تا بدهی قبلی دو بار از حد کم نشود."}</p>}
        <ErrorBanner error={act.error} />
        {edit && !open && <div className="row"><Button variant={plan ? "outline" : short ? "primary" : "secondary"} onClick={() => { setOpen(true); suggest(plan?.request_id ?? (x.options.length === 1 ? x.options[0].request_id : "")); if (plan) setPart(up(BigInt(plan.amount))); }}>{plan ? "تغییر" : "برای تسویه‌ی تسهیلات قبلی است"}</Button>
          {plan && <Button variant="ghost" busy={act.busy} onClick={() => act.run(true)}>برداشتن علامت</Button>}</div>}
        {edit && open && <>
          <div className="fieldset-grid">
            <Select label="کدام تسهیلات؟" value={old} onValue={suggest} options={[["", "انتخاب کنید"], ...x.options.map((l) => [l.request_id, `${l.request_no} — مانده ${toman(l.max)}`] as [string, string])]} />
            <TextInput label="مبلغ تسویه (تومان)" ltr digits value={part} onValue={setPart} error={bad && part ? "حداکثر برابر مانده‌ی بدهی و مبلغ این درخواست" : undefined} />
          </div>
          {loan && BigInt(loan.penalty) > 0n && <Banner tone="warning">این تسهیلات {toman(loan.penalty)} وجه التزام دارد؛ پرداخت، پس از قسط‌های معوق، ابتدا آن را می‌پوشاند و به همان اندازه حد کمتری آزاد می‌شود.</Banner>}
          <div className="row"><Button busy={act.busy} disabled={!loan || bad} onClick={() => act.run(false)}>ثبت</Button><Button variant="ghost" onClick={() => setOpen(false)}>برگشت</Button></div>
        </>}
      </div>
    </Card>
  );
}
