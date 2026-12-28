"use client";
import { useState } from "react";
import { useAction, useApi, useQuery, useStepUp, ErrorBanner } from "@tp/client/react";
import { Banner, Button, Card, Chip, KV, Progress, TextInput, jdate, latin, toman } from "@tp/ui";
import { useMe } from "@/lib/me";
import { DISB_FA, SERIES_FA, ratePct, type Obligation } from "@/lib/opportunities";

/**
 * The project company's repayments (doc 09 S19): what is due at maturity (principal + return at the company's rate),
 * what is repaid, and paying from the wallet with a one-time code.
 */
export function Obligations() {
  const api = useApi();
  const stepUp = useStepUp();
  const { org } = useMe();
  const k = org?.id ?? null;
  const q = useQuery(k && `obligations:${k}`, () => api.get<Obligation[]>("/obligations"));
  const [amt, setAmt] = useState<Record<string, string>>({});
  const pay = useAction(async (idem, o: Obligation) => {
    const rials = (BigInt(latin(amt[o.series_code] ?? "").replace(/[^\d]/g, "") || "0") * 10n).toString();
    await stepUp("POST", `/obligations/${o.series_code}/repay`, { amount: rials }, { idem, title: "بازپرداخت از کیف پول", summary: <span>{o.title} — {toman(rials)}</span> });
    setAmt({ ...amt, [o.series_code]: "" }); q.reload();
  });
  const canPay = ["org_admin", "approver"].includes(org?.my_role ?? "");
  if (!q.data?.length) return <ErrorBanner error={q.error} />;
  return (
    <>
      {q.data.map((o) => {
        const st = SERIES_FA[o.status] ?? [o.status, "neutral"];
        const left = BigInt(o.remaining);
        return (
          <Card key={o.series_code} title={`بازپرداخت ${o.title}`} action={<Chip tone={st[1] as any}>{st[0]}</Chip>}>
            <KV rows={[
              ["مبلغ تأمین‌شده", toman(o.issued_amount)], ["نرخ سالانه", ratePct(o.applicant_rate)], ...(o.fund_income !== "0" ? [["از این بدهی، بابت خدمات صندوق", toman(o.fund_income)] as [string, string]] : []), ["سررسید", jdate(o.maturity_date)],
              ["بدهی در سررسید (اصل و سود)", toman(o.due)], ["پرداخت‌شده", toman(o.repaid)], ["مانده", toman(o.remaining)],
              ["واریز وجوه به شرکت", o.disbursement ? `${DISB_FA[o.disbursement.status]?.[0] ?? o.disbursement.status} — ${toman(o.disbursement.amount)}` : "پس از تأیید صندوق"],
            ]} />
            <Progress value={Number(BigInt(o.repaid) / 10n)} max={Number(BigInt(o.due) / 10n)} label="پرداخت‌شده" />
            {o.status === "defaulted" && <Banner tone="danger">بدهی در سررسید کامل پرداخت نشد و نکول اعلام شده است. هر پرداخت میان سرمایه‌گذاران تقسیم می‌شود.</Banner>}
            {left > 0n && canPay && (
              <div className="row" style={{ marginTop: 12, alignItems: "end" }}>
                <div className="grow"><TextInput label="مبلغ پرداخت (تومان)" digits value={amt[o.series_code] ?? ""} onValue={(v) => setAmt({ ...amt, [o.series_code]: v })} hint="از موجودی کیف پول کسر می‌شود؛ پیش از سررسید هم می‌توانید پرداخت کنید." /></div>
                <Button variant="outline" onClick={() => setAmt({ ...amt, [o.series_code]: (left / 10n).toString() })}>کل مانده</Button>
                <Button busy={pay.busy} disabled={!latin(amt[o.series_code] ?? "").replace(/[^\d]/g, "")} onClick={() => pay.run(o)}>پرداخت</Button>
              </div>
            )}
            <ErrorBanner error={pay.error} />
          </Card>
        );
      })}
    </>
  );
}
