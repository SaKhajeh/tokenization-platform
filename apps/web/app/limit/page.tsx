"use client";
import Link from "next/link";
import { useApi, useQuery, ErrorBanner } from "@tp/client/react";
import { Banner, Button, COLLATERAL_FA, Card, Empty, KV, Progress, jdate, toman, tomanWhole, tomanShort } from "@tp/ui";
import { Shell } from "@/components/Shell";
import { ASSESSMENT_DISCLAIMER_FA } from "@tp/domain/caseFile";
import { useMe } from "@/lib/me";
import type { Limit } from "@/lib/case";

/** A-74: limit, validity, usage and the fund's note — never the scoring coefficients (doc 07 Q6). */
export default function LimitPage() {
  const api = useApi();
  const { org } = useMe();
  const q = useQuery(org ? `limit:${org.id}` : null, () => api.get<Limit>("/case/limit"));
  const l = q.data?.limit;
  return (
    <Shell title="حد اعتباری">
      <div className="stack">
        <ErrorBanner error={q.error} />
        {q.data && !l && <Card><Empty title="هنوز حد اعتباری صادر نشده است" action={<Link href="/case"><Button variant="outline">مشاهده‌ی پرونده</Button></Link>}>پس از بررسی پرونده و تأیید مدیر صندوق، حد اعتباری اینجا نمایش داده می‌شود.</Empty></Card>}
        {l && (
          <>
            <Card dark>
              <div className="stack">
                <span className="t-small t-muted">حد اعتباری با {l.collateral && l.collateral !== "cheque" ? COLLATERAL_FA[l.collateral] : "ضمانت چک و سفته"}{l.adjusted ? " (بازنگری‌شده)" : ""}</span>
                <span className="t-display" title={tomanWhole(l.limit)}>{tomanShort(l.limit)}</span>
                <Progress value={Number(BigInt(l.used) / 10n)} max={Number(BigInt(l.limit) / 10n)} label="استفاده‌شده" />
                <div className="row-between t-small"><span>استفاده‌شده: {tomanWhole(l.used)}</span><span>قابل استفاده: {tomanWhole(l.available)}</span></div>
              </div>
            </Card>
            <div className="grid-2">
              <Card title="اعتبار">
                <KV rows={[["از", jdate(l.valid_from)], ["تا", jdate(l.valid_to)]]} />
              </Card>
              <Card title="سقف‌ها بر حسب نوع خدمت و وثیقه">
                <div className="table-wrap"><table className="table">
                  <thead><tr><th>وثیقه</th><th>ضمانت‌نامه</th><th>تسهیلات</th></tr></thead>
                  <tbody>{(["cheque", "mortgage_2", "mortgage_1"] as const).map((k) => (
                    <tr key={k}><td>{COLLATERAL_FA[k]}</td>
                      <td className="num" title={tomanWhole(l.ceilings.guarantee?.[k])}>{l.ceilings.guarantee?.[k] ? tomanShort(l.ceilings.guarantee[k]) : "—"}</td>
                      <td className="num" title={tomanWhole(l.ceilings.facility?.[k])}>{l.ceilings.facility?.[k] ? tomanShort(l.ceilings.facility[k]) : "—"}</td></tr>
                  ))}</tbody>
                </table></div>
                <p className="t-small t-muted" style={{ marginTop: 8 }}>هر درخواست با سقف نوع خود و وثیقه‌ی انتخابی سنجیده می‌شود. تأمین مالی جمعی از نوع تسهیلات است.{BigInt(l.facility_used ?? "0") > 0n && ` تسهیلات جاری شما (${tomanWhole(l.facility_used!)}) از سقف تسهیلات کم می‌شود و با بازپرداخت اصل بدهی، کم‌کم آزاد می‌شود.`}</p>
              </Card>
            </div>
            {q.data!.note && <Banner tone="info">یادداشت صندوق: {q.data!.note}</Banner>}
            <p className="t-small t-muted">{ASSESSMENT_DISCLAIMER_FA}</p>
            <Link href="/applications/new"><Button>درخواست تأمین مالی</Button></Link>
          </>
        )}
      </div>
    </Shell>
  );
}
