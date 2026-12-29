"use client";
import { useRef, useState } from "react";
import { ApiError } from "@tp/client";
import { useApi } from "@tp/client/react";
import { Button } from "@tp/ui";

/** A staff upload through the given endpoints (presigned PUT + SHA-256), returning the document id. */
export function StaffUpload({ urlPath, completePath, label = "انتخاب فایل", accept = ".pdf,.jpg,.jpeg,.png", onUploaded }: { urlPath: string; completePath: string; label?: string; accept?: string; onUploaded: (id: string, f: File) => void }) {
  const api = useApi();
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <span className="row">
      <input ref={ref} type="file" hidden accept={accept} onChange={async (e) => {
        const file = e.target.files?.[0]; e.target.value = "";
        if (!file) return;
        setBusy(true); setErr(null);
        try {
          const up = await api.post<{ document_id: string; upload_url: string; headers: Record<string, string> }>(urlPath, { filename: file.name.slice(0, 200), mime: file.type, size: file.size });
          const put = await api.net(up.upload_url, { method: "PUT", headers: up.headers, body: file });
          if (!put.ok) throw new Error("upload");
          const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
          await api.post(completePath, { document_id: up.document_id, sha256: [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("") });
          onUploaded(up.document_id, file);
        } catch (x) { setErr(x instanceof ApiError ? x.messageFa : "بارگذاری انجام نشد."); } finally { setBusy(false); }
      }} />
      <Button type="button" variant="outline" size="sm" busy={busy} onClick={() => ref.current?.click()}>{label}</Button>
      {err && <span className="field-error">{err}</span>}
    </span>
  );
}
