"use client";
import { useState } from "react";
import { useAction, useApi, useQuery, useStepUp, ErrorBanner } from "@tp/client/react";
import { Banner, Button, Card, Chip, ContractText, TextInput, fa, jdate, type ContractBlock } from "@tp/ui";
import { DocLink, Meeting, SlotPick, type SlotList } from "@/components/ContractSteps";
import { useMe } from "@/lib/me";

interface A { id: string; seq: number; title: string; status: "published" | "signed" | "slot_pick" | "in_person" | "final" | "declined"; in_person: boolean; slots: SlotList | null; slot_chosen: number | null; document_id: string | null; final_on: string | null; company_note: string | null }
const ST: Record<A["status"], [string, "warning" | "info" | "success" | "neutral"]> = { published: ["آماده‌ی تأیید شما", "warning"], signed: ["تعیین زمان امضای حضوری", "info"], slot_pick: ["زمان را انتخاب کنید", "warning"], in_person: ["در انتظار امضای حضوری", "info"], final: ["نافذ", "success"], declined: ["نپذیرفتید", "neutral"] };

function One({ a, onDone }: { a: A; onDone: () => void }) {
  const api = useApi();
  const stepUp = useStepUp();
  const { org } = useMe();
  const [no, setNo] = useState<string | null>(null);
  const [read, setRead] = useState(a.status === "published");
  const q = useQuery(org && read ? `addendum:${a.id}` : null, () => api.get<{ blocks: ContractBlock[] }>(`/addenda/${a.id}/preview`));
  const act = useAction(async (idem, accept: boolean) => {
    await stepUp("POST", `/addenda/${a.id}/answer`, { accept, ...(accept ? {} : { note: no!.trim() }) }, { idem, title: accept ? "تأیید الحاقیه" : "نپذیرفتن الحاقیه" });
    onDone();
  });
  const pick = useAction(async (idem, body: object) => { await api.post(`/addenda/${a.id}/slot`, body, { idem }); onDone(); });
  return (
    <div className="stack" aria-label={`الحاقیه‌ی ${fa(a.seq)}`}>
      <div className="row-between"><h3 className="t-h3">{a.status === "declined" ? "الحاقیه" : `الحاقیه‌ی شماره‌ی ${fa(a.seq)}`}: {a.title}</h3><Chip tone={ST[a.status][1]}>{ST[a.status][0]}</Chip></div>
      {a.status === "signed" && <Banner tone="info">تأیید شما ثبت شد. کارشناس صندوق چند زمان برای امضای حضوری پیشنهاد می‌دهد؛ الحاقیه پس از آن امضا نافذ می‌شود.</Banner>}
      {a.status === "slot_pick" && a.slots && <><b>زمان امضای حضوری را انتخاب کنید</b><SlotPick slots={a.slots} busy={pick.busy} onPick={(b) => pick.run(b)} /></>}
      {a.status === "in_person" && a.slots && a.slot_chosen !== null && <><b>قرار امضای حضوری</b><Meeting slots={a.slots} chosen={a.slot_chosen} bring="مهر شرکت و کارت ملی صاحبان امضا را همراه بیاورید. ضامنین هم برای امضا حاضر شوند، مگر کارشناس صندوق گفته باشد لازم نیست." /></>}
      {a.status === "final" && a.final_on && <p className="t-small t-muted">نافذ از {jdate(a.final_on)}</p>}
      {a.status === "declined" && <p className="t-small t-muted">دلیل شما: {a.company_note}</p>}
      <ErrorBanner error={q.error ?? act.error ?? pick.error} />
      {q.data && <ContractText blocks={q.data.blocks} />}
      <div className="row">{!read && <Button size="sm" variant="outline" onClick={() => setRead(true)}>خواندن متن</Button>}{a.document_id && <DocLink id={a.document_id}>دریافت فایل Word</DocLink>}</div>
      {a.status === "published" && (no === null
        ? <div className="row"><Button busy={act.busy} disabled={!q.data} onClick={() => act.run(true)}>تأیید با رمز پیامکی</Button><Button variant="outline" onClick={() => setNo("")}>نمی‌پذیرم</Button></div>
        : <div className="stack-sm"><TextInput label="دلیل نپذیرفتن" value={no} onValue={setNo} /><div className="row"><Button variant="danger" busy={act.busy} disabled={no.trim().length < 3} onClick={() => act.run(false)}>ثبت نپذیرفتن</Button><Button variant="ghost" onClick={() => setNo(null)}>انصراف</Button></div></div>)}
    </div>
  );
}

/** Changes of a signed contract (doc 10 C25); nothing is shown when there is none. */
export function Addenda({ contractId }: { contractId: string }) {
  const api = useApi();
  const { org } = useMe();
  const q = useQuery(org ? `addenda:${contractId}` : null, () => api.get<A[]>(`/contracts/${contractId}/addenda`));
  if (!q.data?.length) return <ErrorBanner error={q.error} />;
  return <Card title="الحاقیه‌ها" className="no-print"><div className="stack">{q.data.map((a) => <One key={`${a.id}:${a.status}`} a={a} onDone={q.reload} />)}</div></Card>;
}
