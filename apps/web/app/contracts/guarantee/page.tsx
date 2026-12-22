"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useApi, useQuery, ErrorBanner } from "@tp/client/react";
import { Banner, jdate, toman } from "@tp/ui";
import { Shell } from "@/components/Shell";
import type { Framework } from "@/components/ContractSteps";
import { GuaranteeUnder } from "@/components/Worksheet";
import { useMe } from "@/lib/me";

/** A later guarantee under an active multiple-use contract (doc 10 C11): only the guarantee's form, no letter or worksheet review. */
export default function GuaranteeUnderPage() {
  const api = useApi();
  const router = useRouter();
  const { org } = useMe();
  const [fwId, setFw] = useState<string | null>(null);
  useEffect(() => setFw(new URLSearchParams(window.location.search).get("fw")), []);
  const q = useQuery(org ? `frameworks:${org.id}` : null, () => api.get<Framework[]>("/frameworks"));
  const f = q.data?.find((x) => x.id === fwId);
  return (
    <Shell title="ضمانت‌نامه از سقف قرارداد دفعات">
      <div className="stack">
        <ErrorBanner error={q.error} />
        {q.data && fwId && !f && <Banner tone="danger">این قرارداد پیدا نشد.</Banner>}
        {f && <>
          <Banner tone="info">مانده‌ی سقف: {toman(BigInt(f.ceiling) - BigInt(f.used))} تا {jdate(f.valid_to)}. ضامنین و وثایق همان قرارداد است؛ پس از بررسی سقف، ودیعه و کارمزد را می‌پردازید و ضمانت‌نامه صادر می‌شود.</Banner>
          <GuaranteeUnder frameworkId={f.id} left={BigInt(f.ceiling) - BigInt(f.used)} onDone={(id) => router.push(`/services/requests/${id}`)} />
        </>}
      </div>
    </Shell>
  );
}
