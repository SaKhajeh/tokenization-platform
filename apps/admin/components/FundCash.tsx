"use client";
import { Banner, Card, KV, jdate, toman } from "@tp/ui";
import Link from "next/link";

export interface Cash {
  wallet: string; keep: string; free: string; short: string; owed: string; expected: string;
  items: { id: string; series_code: string; title: string; legal_name: string; status: string; maturity_date: string; owed: string; expected: string }[];
}
/** How much of the fund's wallet must stay for the investors (doc 10 C26): across all offerings, since the wallet is one. */
export function FundCash({ cash, list = false }: { cash: Cash; list?: boolean }) {
  return (
    <Card title="پول لازم برای سرمایه‌گذاران" highlight={cash.short !== "0"}>
      <div className="stack">
        <p className="t-small t-muted">پولی که شرکت‌ها زودتر می‌پردازند از آن صندوق است، ولی بخشی از آن باید تا سررسید سرمایه‌گذاران بماند. این حساب برای همه‌ی فرصت‌های جاری است.</p>
        <KV rows={[["موجودی کیف پول صندوق", toman(cash.wallet)], ["باید در کیف پول بماند", <b key="k">{toman(cash.keep)}</b>], ["قابل استفاده", toman(cash.free)], ["بدهی صندوق به سرمایه‌گذاران", toman(cash.owed)], ["اقساط آینده‌ی شرکت‌ها (بدون معوق)", toman(cash.expected)]]} />
        {cash.short !== "0" && <Banner tone="danger">{toman(cash.short)} کم است. پیش از سررسید، کیف پول صندوق را شارژ کنید.</Banner>}
        {list && cash.items.length > 0 && <div className="table-wrap"><table className="table"><thead><tr><th>فرصت</th><th>شرکت</th><th>سررسید</th><th>بدهی به سرمایه‌گذاران</th><th>اقساط مانده‌ی شرکت تا آن روز</th></tr></thead>
          <tbody>{cash.items.map((x) => <tr key={x.id}><td className="ltr"><Link href={`/series/${x.id}`}>{x.series_code}</Link></td><td>{x.legal_name}</td><td>{jdate(x.maturity_date)}</td><td className="num">{toman(x.owed)}</td><td className="num">{toman(x.expected)}</td></tr>)}</tbody></table></div>}
      </div>
    </Card>
  );
}
