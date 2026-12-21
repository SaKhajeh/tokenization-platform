/**
 * The fund's contract templates as Word files (doc 10 C7). Each blank of a template is a «field» kept inside one run
 * (apps/api/scripts/contracts/build-templates.py), so filling is a text replacement in the XML and the fund's
 * formatting stays as it is. A field with several values (a table row repeated, e.g. instalments or cheques) takes
 * them in order of appearance. A field without a value stays visible as «label» in a draft.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { TEMPLATES, isFieldLabel, type TemplateId } from "@tp/domain";

const DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "assets", "contracts");
export const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export interface TemplateManifest { title: string; version: number | null; fields: string[]; text: string }
let manifest: Record<string, TemplateManifest> | null = null;
const files = new Map<string, Uint8Array>();

export function templateManifest(id: TemplateId): TemplateManifest {
  manifest ??= JSON.parse(readFileSync(join(DIR, "manifest.json"), "utf8"));
  const m = manifest![id];
  if (!m) throw new Error(`no template ${id}`);
  return m;
}
/** The blanks of a template, in order of first appearance (quotations of laws and defined terms excluded). */
export function templateFields(id: TemplateId): string[] {
  return templateManifest(id).fields.filter(isFieldLabel);
}
export function templateFile(id: TemplateId): Uint8Array {
  if (!files.has(id)) files.set(id, new Uint8Array(readFileSync(join(DIR, TEMPLATES[id].file))));
  return files.get(id)!;
}

export type FieldValues = Record<string, string | string[] | null | undefined>;
const xmlEscape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const FIELD_RE = /«([^«»<>]+)»/g;

/** Replaces each «label» in a text (or the XML of a part) with its value; counts the occurrences of each label. */
function fillText(s: string, values: FieldValues, seen: Map<string, number>, escape: (v: string) => string, keep: (label: string) => string) {
  return s.replace(FIELD_RE, (whole, label: string) => {
    if (!isFieldLabel(label)) return whole;
    const k = seen.get(label) ?? 0;
    seen.set(label, k + 1);
    const v = values[label];
    const one = Array.isArray(v) ? v[k] : v;
    return one === undefined || one === null || one === "" ? keep(label) : escape(one);
  });
}

/**
 * The template filled with the values, as a Word file. A draft keeps the template's highlight on blanks; the final
 * version (`final`) carries no highlight at all (the fund marks variable passages in yellow in its templates).
 */
export function fillTemplate(id: TemplateId, values: FieldValues, opts: { final?: boolean } = {}): Uint8Array {
  const parts = unzipSync(templateFile(id));
  const seen = new Map<string, number>();
  const names = Object.keys(parts).filter((n) => /^word\/(document|header\d*|footer\d*)\.xml$/.test(n))
    .sort((a, b) => (a === "word/document.xml" ? -1 : b === "word/document.xml" ? 1 : a.localeCompare(b)));
  for (const n of names) {
    // run by run, so that a run whose fields all got a value loses the template's highlight (the draft keeps it on blanks)
    const xml = strFromU8(parts[n]).replace(/<w:r\b[^>]*>[\s\S]*?<\/w:r>/g, (run) => {
      if (!run.includes("«")) return run;
      const filled = fillText(run, values, seen, xmlEscape, (l) => `«${l}»`);
      const open = [...filled.matchAll(FIELD_RE)].some((m) => isFieldLabel(m[1]));
      return filled !== run && !open ? filled.replace(/<w:highlight\b[^>]*\/>/g, "") : filled;
    });
    parts[n] = strToU8(opts.final ? xml.replace(/<w:highlight\b[^>]*\/>/g, "") : xml);
  }
  return zipSync(parts, { level: 6 });
}

/** The text of the filled template, paragraph by paragraph, for the browser's print view. */
export interface PreviewSegment { text: string; field?: string; missing?: boolean }
export function previewTemplate(id: TemplateId, values: FieldValues): PreviewSegment[][] {
  const seen = new Map<string, number>();
  return templateManifest(id).text.split("\n").filter((l) => l.trim()).map((line) => {
    const out: PreviewSegment[] = [];
    let last = 0;
    for (const m of line.matchAll(FIELD_RE)) {
      const label = m[1];
      if (!isFieldLabel(label)) continue;
      if (m.index! > last) out.push({ text: line.slice(last, m.index) });
      const k = seen.get(label) ?? 0;
      seen.set(label, k + 1);
      const v = values[label];
      const one = Array.isArray(v) ? v[k] : v;
      out.push(one ? { text: one, field: label } : { text: label, field: label, missing: true });
      last = m.index! + m[0].length;
    }
    if (last < line.length) out.push({ text: line.slice(last) });
    return out;
  });
}

/** The plain text of a Word file (each paragraph on a line), for tests and checks. */
export function docxText(file: Uint8Array): string {
  const xml = strFromU8(unzipSync(file)["word/document.xml"]);
  return xml.split(/<\/w:p>/).map((p) => [...p.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join(""))
    .map((s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&")).join("\n");
}
