"use client";
import { useState } from "react";
import { Button, Chip, TextArea, TextInput, fa } from "@tp/ui";

export interface Paragraph { i: number; text: string; table: boolean; editable: boolean }
export type TextEdit = { op: "set"; i: number; text: string } | { op: "delete"; i: number } | { op: "add"; after: number; text: string };
export type TextChange = { op: "add"; to: string; after: string | null } | { op: "del"; from: string } | { op: "change"; from: string; to: string };

/** What was added, removed or changed in a text, for the person who approves it. */
export function Changes({ list }: { list: TextChange[] }) {
  if (!list.length) return <p className="t-muted">متن تغییری نکرده است.</p>;
  return <ol className="changes">{list.map((c, k) => <li key={k}>
    <Chip tone={c.op === "add" ? "success" : c.op === "del" ? "danger" : "warning"}>{c.op === "add" ? "افزوده شد" : c.op === "del" ? "حذف شد" : "تغییر کرد"}</Chip>
    {c.op === "add" && c.after && <p className="t-small t-muted">پس از: {c.after.length > 110 ? `${c.after.slice(0, 110)}…` : c.after}</p>}
    {c.op !== "add" && <p className="was">{c.from}</p>}
    {c.op !== "del" && <p className="now">{c.to}</p>}
  </li>)}</ol>;
}

/** The text paragraph by paragraph (doc 10 C22): each may be changed, removed, or followed by a new one; blanks are «…». */
export function TextEditor({ paragraphs, busy, onEdit }: { paragraphs: Paragraph[]; busy: boolean; onEdit: (e: TextEdit) => Promise<boolean> }) {
  const [find, setFind] = useState("");
  const [at, setAt] = useState<{ i: number; add: boolean } | null>(null);
  const [text, setText] = useState("");
  const shown = paragraphs.filter((p) => p.text.trim() && (!find.trim() || p.text.includes(find.trim())));
  const open = (i: number, add: boolean, t = "") => { setAt({ i, add }); setText(t); };
  const send = async (e: TextEdit) => { if (await onEdit(e)) setAt(null); };
  const form = (p: Paragraph) => (
    <div className="stack-sm">
      <TextArea label={at!.add ? "بند تازه" : "متن بند"} rows={5} value={text} onValue={setText} hint="جای خالی را با گیومه بنویسید، مانند «نام شرکت»." />
      <div className="row">
        <Button size="sm" busy={busy} disabled={!text.trim() || (!at!.add && text === p.text)} onClick={() => send(at!.add ? { op: "add", after: p.i, text: text.trim() } : { op: "set", i: p.i, text })}>ذخیره‌ی بند</Button>
        <Button size="sm" variant="ghost" onClick={() => setAt(null)}>انصراف</Button>
        {!at!.add && <Button size="sm" variant="ghost" busy={busy} onClick={() => send({ op: "delete", i: p.i })}>حذف این بند</Button>}
      </div>
    </div>
  );
  return (
    <div className="stack">
      <TextInput label="جست‌وجو در متن" value={find} onValue={setFind} hint={find.trim() ? `${fa(shown.length)} بند` : undefined} />
      <div className="para-list">{shown.map((p) => (
        <div key={p.i} className={`para${p.editable ? "" : " locked"}`}>
          {at?.i === p.i && !at.add ? form(p) : <>
            <p>{p.text}</p>
            <div className="row">{p.editable ? <><button type="button" className="linklike" onClick={() => open(p.i, false, p.text)}>ویرایش</button><button type="button" className="linklike" onClick={() => open(p.i, true)}>افزودن بند پس از این</button></> : <span className="t-small t-muted">{p.table ? "جدول — در فایل Word تغییر دهید" : "در فایل Word تغییر دهید"}</span>}</div>
          </>}
          {at?.i === p.i && at.add && form(p)}
        </div>))}</div>
    </div>
  );
}
