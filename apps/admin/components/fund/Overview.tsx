"use client";
import { Banner, Button, Card, KV, toman } from "@tp/ui";
import type { Overview as O } from "./types";

/** What belongs to the fund, what it keeps for others, and where the money is (doc 10 C33). */
export function Overview({ x, go }: { x: O; go: (tab: string) => void }) {
  const sum = (o: Record<string, string>) => Object.values(o).reduce((a, v) => a + BigInt(v), 0n);
  const gaps = x.accounts.filter((a) => a.gap && a.gap !== "0");
  return (
    <div className="stack">
      {x.investors.short !== "0" && <Banner tone="danger">برای پرداخت به سرمایه‌گذاران {toman(x.investors.short)} کم است.</Banner>}
      {gaps.map((a) => <Banner key={a.id} tone="warning">موجودی «{a.title}» در بانک {toman(a.gap!.replace("-", ""))} {a.gap!.startsWith("-") ? "کمتر" : "بیشتر"} از دفتر است. کارمزد بانک، سود سپرده یا واریزی که هنوز ثبت نشده را بررسی کنید.</Banner>)}
      {x.kept.unknown !== "0" && <Banner tone="info">{toman(x.kept.unknown)} واریز هنوز تعیین تکلیف نشده است؛ صفحه‌ی «واریزهای در انتظار» را ببینید.</Banner>}
      <Card dark>
        <div className="row-between">
          <div className="stack-sm"><span className="t-small t-muted">موجودی صندوق (قابل خرج)</span><span className="t-display">{toman(x.fund.available)}</span></div>
          <KV rows={[["کنار گذاشته برای پرداخت", toman(x.fund.held)], ["باید برای سرمایه‌گذاران بماند", toman(x.investors.keep)], ["آزاد", toman(x.investors.free)]]} />
        </div>
      </Card>
      <div className="grid-2" style={{ alignItems: "start" }}>
        <Card title="درآمدها و مالیات">
          <div className="stack">
            <KV rows={[["درآمد کارمزدها", toman(x.fund.income)], ["مالیات ارزش افزوده (باید پرداخت شود)", toman(x.fund.vat)], ["سهم سامانه از کارمزدها", toman(x.fund.platform)]]} />
            <p className="t-small t-muted">درآمد تا وقتی به موجودی منتقل نشود، برای تسهیلات خرج نمی‌شود.</p>
          </div>
        </Card>
        <Card title="پول دیگران نزد صندوق">
          <KV rows={[["کیف پول شرکت‌ها", toman(x.kept.companies)], ["برداشت‌های در جریان شرکت‌ها", toman(x.kept.withdrawing)], ["رزرو سرمایه‌گذاری", toman(x.kept.subscriptions)], ["جمع‌شده برای طرح‌ها، پرداخت‌نشده", toman(x.kept.raised)], ["ودیعه‌ی ضمانت‌نامه‌ها", toman(x.kept.guarantees)], ["واریز نامشخص", toman(x.kept.unknown)], [<b key="s">جمع</b>, <b key="v">{toman(sum(x.kept))}</b>]]} />
        </Card>
      </div>
      <Card title="پول در بانک‌ها" action={<Button size="sm" variant="ghost" onClick={() => go("accounts")}>حساب‌ها</Button>}>
        <KV rows={[...x.accounts.filter((a) => a.status === "active" && (a.receives || a.pays)).map((a) => [a.title, toman(a.books)] as [string, string]), ...(x.transit !== "0" ? [["در راه بین حساب‌های صندوق", toman(x.transit)] as [string, string]] : []), [<b key="t">جمع</b>, <b key="b">{toman(BigInt(x.bank) + BigInt(x.transit))}</b>]]} />
      </Card>
    </div>
  );
}
