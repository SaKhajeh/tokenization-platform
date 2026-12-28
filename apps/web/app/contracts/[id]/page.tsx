"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useApi, useQuery, ErrorBanner } from "@tp/client/react";
import { Button, Card, Chip, ContractText, type ContractBlock } from "@tp/ui";
import { Shell } from "@/components/Shell";
import { Addenda } from "@/components/Addenda";
import { CONTRACT_FA, DocLink } from "@/components/ContractSteps";
import { useMe } from "@/lib/me";

/** One contract to read and print; the Word file is the document itself (doc 10 C7). */
export default function ContractPage() {
  const { id } = useParams<{ id: string }>();
  const api = useApi();
  const { org } = useMe();
  const q = useQuery(org ? `contract:${id}` : null, () => api.get<{ contract_no: string; title: string; status: string; document_id: string | null; blocks: ContractBlock[] }>(`/contracts/${id}/preview`));
  const c = q.data;
  return (
    <Shell title={c?.title ?? "قرارداد"} action={c ? <Chip tone={CONTRACT_FA[c.status]?.[1]}>{CONTRACT_FA[c.status]?.[0] ?? c.status}</Chip> : null}>
      <div className="stack">
        <Link href="/contracts">← همه‌ی قراردادها</Link>
        <ErrorBanner error={q.error} />
        {c && <>
          <div className="row"><Button variant="outline" onClick={() => window.print()}>چاپ</Button>{c.document_id && <DocLink id={c.document_id}>دریافت فایل Word</DocLink>}<span className="t-small t-muted ltr">{c.contract_no}</span></div>
          {c.status === "final" && <Addenda contractId={id} />}
          <Card className="print-area"><ContractText title={c.title} number={c.contract_no} blocks={c.blocks} /></Card>
        </>}
      </div>
    </Shell>
  );
}
