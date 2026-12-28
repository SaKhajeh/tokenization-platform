"use client";
import { useParams } from "next/navigation";
import { useApi, useQuery, ErrorBanner } from "@tp/client/react";
import { Button, Card, Chip, ContractText, type ContractBlock } from "@tp/ui";
import { Shell } from "@/components/Shell";
import { Addenda } from "@/components/Addenda";
import { CONTRACT_FA, WordLink } from "@/components/ContractDesk";

/** A contract's text, for reading and printing; a draft shows which passages were filled and which are blank. */
export default function ContractPrint() {
  const { id } = useParams<{ id: string }>();
  const api = useApi();
  const q = useQuery(`cp:${id}`, () => api.get<{ contract_no: string; title: string; status: string; document_id: string | null; blocks: ContractBlock[] }>(`/admin/contracts/${id}/preview`));
  const c = q.data;
  return (
    <Shell title={c ? `${c.title}` : "قرارداد"} action={c ? <Chip tone={CONTRACT_FA[c.status]?.[1]}>{CONTRACT_FA[c.status]?.[0]}</Chip> : null}>
      <div className="stack">
        <ErrorBanner error={q.error} />
        {c && <>
          <div className="row"><Button variant="outline" onClick={() => window.print()}>چاپ</Button>{c.document_id && <WordLink id={id}>دریافت فایل Word</WordLink>}<span className="t-small t-muted ltr">{c.contract_no}</span></div>
          {c.status === "final" && <Addenda id={id} />}
          <Card className="print-area"><ContractText title={c.title} number={c.contract_no} blocks={c.blocks} mark={["draft", "review"].includes(c.status)} /></Card>
        </>}
      </div>
    </Shell>
  );
}
