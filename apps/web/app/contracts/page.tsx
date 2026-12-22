"use client";
import Link from "next/link";
import { useApi, useQuery, ErrorBanner } from "@tp/client/react";
import { Card, Chip, Empty, Progress, jdate, toman } from "@tp/ui";
import { Shell } from "@/components/Shell";
import { ContractRows, FRAMEWORK_FA, type Contract, type Framework } from "@/components/ContractSteps";
import { useMe } from "@/lib/me";

const ST: Record<string, [string, "warning" | "info" | "success" | "neutral"]> = { pending: ["در دست امضا", "warning"], signed: ["در انتظار فعال‌سازی", "info"], active: ["فعال", "success"], closed: ["بسته شد", "neutral"] };

/** The company's contracts, and its multiple-use contracts with what is left of each (doc 10 C6–C7). */
export default function ContractsPage() {
  const api = useApi();
  const { org } = useMe();
  const cs = useQuery(org ? `contracts:${org.id}` : null, () => api.get<Contract[]>("/contracts"));
  const fw = useQuery(org ? `frameworks:${org.id}` : null, () => api.get<Framework[]>("/frameworks"));
  return (
    <Shell title="قراردادها">
      <div className="stack">
        <ErrorBanner error={cs.error ?? fw.error} />
        {fw.data?.map((f) => {
          const left = BigInt(f.ceiling) - BigInt(f.used);
          return (
            <Card key={f.id} title={`قرارداد دفعات — ${FRAMEWORK_FA[f.kind]}`} action={<Chip tone={ST[f.status][1]}>{ST[f.status][0]}</Chip>}>
              <div className="stack-sm">
                <Progress value={Number(BigInt(f.used) / 1_000_000n)} max={Number(BigInt(f.ceiling) / 1_000_000n)} label="مصرف سقف" />
                <div className="row-between"><span>مانده: <b>{toman(left)}</b></span><span className="t-small t-muted">از {toman(f.ceiling)} تا {jdate(f.valid_to)}</span></div>
                <p className="t-small t-muted">هر برداشت از این سقف و از حد اعتباری شرکت کم می‌شود.</p>
                {f.status === "active" && f.kind === "guarantee" && left > 0n && <div><Link className="btn btn-primary" href={`/contracts/guarantee?fw=${f.id}`}>درخواست ضمانت‌نامه از این سقف</Link></div>}
              </div>
            </Card>
          );
        })}
        {!!cs.data?.length && <Card title="قراردادها"><ContractRows contracts={cs.data} /></Card>}
        {cs.data && !cs.data.length && !fw.data?.length && <Empty title="قراردادی ندارید">قرارداد هر خدمت پس از تأیید صندوق اینجا و در صفحه‌ی همان درخواست دیده می‌شود.</Empty>}
      </div>
    </Shell>
  );
}
