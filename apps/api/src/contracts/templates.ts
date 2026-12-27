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
import { ROW_FIELDS, TEMPLATES, isFieldLabel, type TemplateId } from "@tp/domain";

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
export const xmlEscape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export const FIELD_RE = /«([^«»<>]+)»/g;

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
export function fillTemplate(id: TemplateId | Uint8Array, values: FieldValues, opts: { final?: boolean } = {}): Uint8Array {
  // the header's box is narrow: a hyphen may not break the contract's number over two lines
  const no = values["شماره قرارداد"];
  if (typeof no === "string") values = { ...values, "شماره قرارداد": no.replace(/-/g, "\u2011") };
  const parts = unzipSync(typeof id === "string" ? templateFile(id) : id);
  const seen = new Map<string, number>();
  const names = Object.keys(parts).filter((n) => /^word\/(document|header\d*|footer\d*)\.xml$/.test(n))
    .sort((a, b) => (a === "word/document.xml" ? -1 : b === "word/document.xml" ? 1 : a.localeCompare(b)));
  for (const n of names) {
    // run by run, so that a run whose fields all got a value loses the template's highlight (the draft keeps it on blanks)
    const xml = resizeRows(strFromU8(parts[n]), values).replace(/<w:r\b[^>]*>[\s\S]*?<\/w:r>/g, (run) => {
      if (!run.includes("«")) return run;
      // a final contract leaves the signing date (the only field that may be empty) as a line to write on
      const filled = fillText(run, values, seen, xmlEscape, (l) => (opts.final ? "................" : `«${l}»`));
      const open = [...filled.matchAll(FIELD_RE)].some((m) => isFieldLabel(m[1]));
      return filled !== run && !open ? filled.replace(/<w:highlight\b[^>]*\/>/g, "") : filled;
    });
    parts[n] = strToU8(opts.final ? xml.replace(/<w:highlight\b[^>]*\/>/g, "") : xml);
  }
  return zipSync(parts, { level: 6 });
}

const rowText = (tr: string) => [...tr.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join("");
/**
 * A table whose rows carry row fields (instalment dates, cheques) gets exactly as many rows as there are values: the
 * template's fixed number of rows would otherwise print instalments that do not exist, or drop some.
 */
function resizeRows(xml: string, values: FieldValues): string {
  return xml.replace(/<w:tbl>[\s\S]*?<\/w:tbl>/g, (tbl) => {
    const rows = [...tbl.matchAll(/<w:tr\b[^>]*>[\s\S]*?<\/w:tr>/g)];
    const hit = rows.filter((r) => [...rowText(r[0]).matchAll(FIELD_RE)].some((m) => ROW_FIELDS.has(m[1])));
    if (!hit.length) return tbl;
    const n = Math.max(...[...rowText(hit[0][0]).matchAll(FIELD_RE)].map((m) => { const v = values[m[1]]; return ROW_FIELDS.has(m[1]) && Array.isArray(v) ? v.length : 0; }));
    if (!n) return tbl;
    const first = hit[0], last = hit[hit.length - 1];
    // the row number: the first run that is only a number
    const row = (i: number) => { let done = false; return first[0].replace(/(<w:t(?:\s[^>]*)?>)\s*[1۱]\s*(<\/w:t>)/, (m, a, z) => (done ? m : ((done = true), `${a}${i + 1}${z}`))); };
    return tbl.slice(0, first.index!) + Array.from({ length: n }, (_, i) => row(i)).join("") + tbl.slice(last.index! + last[0].length);
  });
}

/** The filled template as paragraphs and tables, for the browser's print view; each field is marked. */
export interface PreviewSegment { text: string; field?: string; missing?: boolean }
export type PreviewBlock = { p: PreviewSegment[]; center?: boolean; bold?: boolean } | { table: PreviewSegment[][][]; spans: [number, number][][] };
/** Each cell's column and row span; a row span of 0 marks a cell covered by the one above it. */
function cellSpans(cells: string[][]): [number, number][][] {
  const at: { col: number; span: [number, number] }[][] = [];
  for (const row of cells) {
    let col = 0;
    const cur: { col: number; span: [number, number] }[] = [];
    for (const c of row) {
      const w = Number(/<w:gridSpan w:val="(\d+)"/.exec(c)?.[1] ?? 1), merge = /<w:vMerge(?:\s+w:val="(\w+)")?\s*\/>/.exec(c);
      const span: [number, number] = [w, 1];
      if (merge && merge[1] !== "restart") {
        for (let r = at.length - 1; r >= 0; r--) { const up = at[r].find((x) => x.col === col); if (!up) break; if (up.span[1] > 0) { up.span[1]++; span[1] = 0; break; } }
      }
      cur.push({ col, span });
      col += w;
    }
    at.push(cur);
  }
  return at.map((r) => r.map((x) => x.span));
}
export function previewTemplate(id: TemplateId | Uint8Array, values: FieldValues): PreviewBlock[] {
  const xml = resizeRows(strFromU8(unzipSync(typeof id === "string" ? templateFile(id) : id)["word/document.xml"]), values)
    .replace(/<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g, "").replace(/<w:txbxContent>[\s\S]*?<\/w:txbxContent>/g, "");
  const seen = new Map<string, number>();
  const unescape = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
  const segments = (part: string): PreviewSegment[] => {
    const line = unescape(rowText(part)), out: PreviewSegment[] = [];
    let last = 0;
    for (const m of line.matchAll(FIELD_RE)) {
      if (!isFieldLabel(m[1])) continue;
      if (m.index! > last) out.push({ text: line.slice(last, m.index) });
      const k = seen.get(m[1]) ?? 0;
      seen.set(m[1], k + 1);
      const v = values[m[1]], one = Array.isArray(v) ? v[k] : v;
      out.push(one ? { text: one, field: m[1] } : { text: m[1], field: m[1], missing: true });
      last = m.index! + m[0].length;
    }
    if (last < line.length) out.push({ text: line.slice(last) });
    return out;
  };
  const blocks: PreviewBlock[] = [];
  for (const m of xml.matchAll(/<w:tbl>[\s\S]*?<\/w:tbl>|<w:p\b(?:[^>]*\/>|[^>]*>[\s\S]*?<\/w:p>)/g)) {
    if (m[0].startsWith("<w:tbl>")) {
      const cells = [...m[0].matchAll(/<w:tr\b[^>]*>[\s\S]*?<\/w:tr>/g)].map((r) => [...r[0].matchAll(/<w:tc>[\s\S]*?<\/w:tc>/g)].map((c) => c[0]));
      blocks.push({ table: cells.map((r) => r.map(segments)), spans: cellSpans(cells) });
      continue;
    }
    const p = segments(m[0]);
    if (p.some((s) => s.text.trim())) blocks.push({ p, ...(/<w:jc w:val="center"/.test(m[0]) ? { center: true } : {}), ...(p.length === 1 && !p[0].field && p[0].text.length < 80 && /<w:b\/>|<w:bCs\/>/.test(m[0]) ? { bold: true } : {}) });
  }
  return blocks;
}

/** The plain text of a Word file (each paragraph on a line), for tests and checks. */
export function docxText(file: Uint8Array): string {
  const xml = strFromU8(unzipSync(file)["word/document.xml"]);
  return xml.split(/<\/w:p>/).map((p) => [...p.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join(""))
    .map((s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&")).join("\n");
}
