/**
 * Reading and changing the text of a contract type's Word file (doc 10 C22). Word splits a blank «…» over several runs
 * as people edit, so an uploaded file is put in the shape the filling engine needs (each blank inside one run, known
 * names spelled one way) and cleaned: no comments, authors, macros or links to outside files reach a company.
 */
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { TEMPLATE_IDS, classifyField, isFieldLabel } from "@tp/domain";
import { FIELD_RE, templateFields, xmlEscape } from "./templates.js";

const MAX_UNPACKED = 40 * 1024 * 1024;
const TEXT_PART = /^word\/(document|header\d*|footer\d*)\.xml$/;
const T_RE = /<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g;
const unescape = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, "&");

export class DocxError extends Error { constructor(readonly fa: string) { super(fa); } }

/** Letters and digits written another way (Arabic ي and ك, Persian digits, half-spaces) name the same blank. */
const shape = (s: string) => s.normalize("NFC").replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/[۰-۹]/g, (c) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(c))).replace(/[\s\u200c\u200e\u200f]+/g, "");
let known: Map<string, string> | null = null;
export const knownFields = () => (known ??= new Map(TEMPLATE_IDS.flatMap((id) => templateFields(id)).map((l) => [shape(l), l])));
const canonical = (label: string) => knownFields().get(shape(label)) ?? label.replace(/\s+/g, " ").trim();

const order = (names: string[]) => names.filter((n) => TEXT_PART.test(n)).sort((a, b) => (a === "word/document.xml" ? -1 : b === "word/document.xml" ? 1 : a.localeCompare(b)));
const open = (file: Uint8Array): Record<string, Uint8Array> => {
  let total = 0;
  try {
    return unzipSync(file, { filter: (f) => { total += f.originalSize; if (total > MAX_UNPACKED) throw new DocxError("فایل Word بیش از اندازه بزرگ است."); return !f.name.endsWith("/"); } });
  } catch (e) { if (e instanceof DocxError) throw e; throw new DocxError("این فایل باز نشد؛ فایل Word با پسوند docx بارگذاری کنید."); }
};

/** Every blank inside one run: a «…» that starts in one text node and ends in another is written whole in the first. */
function joinFields(xml: string): string {
  // a field never crosses a paragraph's edge
  return xml.split(/(?=<w:p[ >])|(?<=<\/w:p>)/).map((part) => {
    if (!part.includes("«")) return part;
    const nodes = [...part.matchAll(T_RE)].map((m) => ({ at: m.index!, len: m[0].length, text: unescape(m[1]) }));
    const line = nodes.map((n) => n.text).join("");
    const out = nodes.map(() => "");
    const owner: number[] = []; nodes.forEach((n, i) => { for (let k = 0; k < n.text.length; k++) owner.push(i); });
    let last = 0;
    const plain = (from: number, to: number) => { for (let k = from; k < to; k++) out[owner[k]] += line[k]; };
    for (const m of line.matchAll(FIELD_RE)) {
      plain(last, m.index!);
      out[owner[m.index!]] += isFieldLabel(m[1]) ? `«${canonical(m[1])}»` : m[0];
      last = m.index! + m[0].length;
    }
    plain(last, line.length);
    let r = "", pos = 0;
    nodes.forEach((n, i) => { r += part.slice(pos, n.at) + `<w:t xml:space="preserve">${xmlEscape(out[i])}</w:t>`; pos = n.at + n.len; });
    return r + part.slice(pos);
  }).join("");
}

/** An uploaded Word file, checked and cleaned; throws DocxError with a message for the staff. */
export function cleanDocx(file: Uint8Array): Uint8Array {
  const parts = open(file);
  if (!parts["word/document.xml"] || !parts["[Content_Types].xml"]) throw new DocxError("این فایل سند Word نیست.");
  if (Object.keys(parts).some((n) => /vbaProject|activeX|word\/embeddings\//i.test(n))) throw new DocxError("فایل ماکرو یا شیء جاسازی‌شده دارد؛ آن را بردارید و دوباره بارگذاری کنید.");
  for (const n of Object.keys(parts)) {
    if (/^word\/(comments\w*|people)\.xml$|^docProps\/(custom|thumbnail)/.test(n)) { delete parts[n]; continue; }
    if (!/\.(xml|rels)$/.test(n)) continue;
    let x = strFromU8(parts[n]);
    if (/<!(DOCTYPE|ENTITY)/i.test(x)) throw new DocxError("ساختار این فایل پذیرفته نمی‌شود.");
    if (n.endsWith(".rels")) {
      x = x.replace(/<Relationship\b[^>]*\/>/g, (r) => {
        if (/relationships\/(comments\w*|people)"|Target="[^"]*(comments\w*|people)\.xml"|custom-properties|thumbnail/.test(r)) return "";
        if (/TargetMode="External"/.test(r) && !/relationships\/hyperlink"/.test(r)) throw new DocxError("فایل به پرونده‌ای بیرون از خود پیوند دارد (تصویر یا الگوی پیوندی)؛ آن را در خود فایل قرار دهید.");
        return r;
      });
    } else if (n === "[Content_Types].xml") x = x.replace(/<Override\b[^>]*PartName="\/(word\/(comments\w*|people)\.xml|docProps\/(custom|thumbnail)[^"]*)"[^>]*\/>/g, "");
    else if (n === "docProps/core.xml") x = x.replace(/(<(?:dc:creator|cp:lastModifiedBy)>)[^<]*/g, "$1");
    else if (n === "docProps/app.xml") x = x.replace(/(<(?:Company|Manager)>)[^<]*/g, "$1");
    if (TEXT_PART.test(n)) {
      if (/<w:(ins|del|moveFrom|moveTo) /.test(x)) throw new DocxError("فایل «تغییرات پیگیری‌شده» (Track Changes) دارد؛ در Word همه را بپذیرید یا رد کنید و دوباره بارگذاری کنید.");
      x = joinFields(x.replace(/<w:comment(RangeStart|RangeEnd|Reference)\b[^>]*\/>/g, "").replace(/<w:proofErr\b[^>]*\/>/g, ""));
    }
    parts[n] = strToU8(x);
  }
  return zipSync(parts, { level: 6 });
}

/** The blanks of a file in order of first appearance, and those that stand outside a table. */
export function docxFields(file: Uint8Array): { fields: string[]; outside: string[] } {
  const parts = open(file), fields = new Set<string>(), outside = new Set<string>();
  const scan = (xml: string, into: Set<string>) => {
    for (const p of xml.split(/<\/w:p>/)) for (const m of [...p.matchAll(T_RE)].map((t) => unescape(t[1])).join("").matchAll(FIELD_RE)) if (isFieldLabel(m[1])) into.add(m[1]);
  };
  for (const n of order(Object.keys(parts))) {
    const xml = strFromU8(parts[n]).replace(/<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g, "");
    scan(xml, fields);
    if (n === "word/document.xml") scan(xml.replace(/<w:tbl>[\s\S]*?<\/w:tbl>/g, ""), outside);
  }
  return { fields: [...fields], outside: [...outside] };
}

/** The standard blanks of a text that the committee, the request or the system fills: they are not typed over in one contract. */
export const lockedFields = (text: string, standard: readonly string[]): string[] => [...text.matchAll(FIELD_RE)].map((m) => canonical(m[1])).filter((l) => standard.includes(l) && isFieldLabel(l) && ["system", "committee", "calc", "rows", "request"].includes(classifyField(l)));

interface Para { from: number; to: number; table: boolean }
/** The body's paragraphs; those inside a text box belong to the paragraph that holds the box. */
function paragraphs(xml: string): Para[] {
  const out: Para[] = [];
  let depth = 0, tables = 0, from = 0;
  for (const m of xml.matchAll(/<w:p(?=[ >\/])[^>]*>|<\/w:p>|<w:tbl>|<\/w:tbl>/g)) {
    if (m[0] === "<w:tbl>") { if (!depth) tables++; }
    else if (m[0] === "</w:tbl>") { if (!depth) tables--; }
    else if (m[0] === "</w:p>") { if (--depth === 0) out.push({ from, to: m.index! + m[0].length, table: tables > 0 }); }
    else if (m[0].endsWith("/>")) { if (!depth) out.push({ from: m.index!, to: m.index! + m[0].length, table: tables > 0 }); }
    else if (depth++ === 0) from = m.index!;
  }
  return out;
}
const paraText = (xml: string) => [...xml.replace(/<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g, "").matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\/>|<w:br\/>/g)].map((m) => (m[0] === "<w:tab/>" ? "\t" : m[0] === "<w:br/>" ? "\n" : unescape(m[1]))).join("");
/** A paragraph that also holds a picture, a text box or a page number is changed in Word, not here. */
const fixed = (xml: string) => /<w:(drawing|pict|object|fldChar|fldSimple|footnoteReference)\b|<w:txbxContent/.test(xml);

export interface DocxParagraph { i: number; text: string; table: boolean; editable: boolean }
export function docxParagraphs(file: Uint8Array): DocxParagraph[] {
  const xml = strFromU8(open(file)["word/document.xml"]);
  return paragraphs(xml).map((p, i) => { const x = xml.slice(p.from, p.to); return { i, text: paraText(x), table: p.table, editable: !p.table && !fixed(x) }; });
}
/**
 * The whole text for comparing two files: the body, then what the headers and footers say. Word keeps several copies of a
 * header (first page, odd, even) and writes the page number into it, so each line counts once and without the numbers.
 */
export function docxLines(file: Uint8Array): string[] {
  const parts = open(file), lines = (n: string) => { const xml = strFromU8(parts[n]); return paragraphs(xml).map((p) => paraText(xml.slice(p.from, p.to)).replace(/\s+/g, " ").trim()); };
  const edges = order(Object.keys(parts)).slice(1).flatMap(lines).map((l) => l.replace(/صفحه\s*[\d۰-۹]*(\s*از\s*(صفحه)?\s*[\d۰-۹]*)?(\s*[\d۰-۹]+(\s*از\s*[\d۰-۹]*)?)?/g, "").replace(/^[\d۰-۹\s]*$/, "").trim());
  return [...lines("word/document.xml").filter(Boolean), ...[...new Set(edges.filter(Boolean))].sort()];
}

export type DocxEdit = { op: "set"; i: number; text: string } | { op: "delete"; i: number } | { op: "add"; after: number; text: string };
/** Changes one paragraph and keeps its look: the paragraph's own format and that of its first text. */
export function editDocx(file: Uint8Array, e: DocxEdit): Uint8Array {
  const parts = open(file), xml = strFromU8(parts["word/document.xml"]), ps = paragraphs(xml);
  const p = ps[e.op === "add" ? e.after : e.i];
  const src = p && xml.slice(p.from, p.to);
  if (!p || p.table || (e.op !== "add" && fixed(src))) throw new DocxError("این بند را در فایل Word تغییر دهید.");
  const head = /^<w:p(?:[ ][^>]*)?>/.exec(src)?.[0].replace(/\/>$/, ">") ?? "<w:p>";
  const pPr = /^<w:p(?:[ ][^>]*)?>\s*(<w:pPr>[\s\S]*?<\/w:pPr>)/.exec(src)?.[1] ?? "";
  const run = [...src.matchAll(/<w:r\b[^>]*>[\s\S]*?<\/w:r>/g)].find((r) => /<w:t[ >]/.test(r[0]))?.[0] ?? "";
  const rPr = (/<w:rPr>[\s\S]*?<\/w:rPr>/.exec(run)?.[0] ?? "").replace(/<w:highlight\b[^>]*\/>/g, "");
  const runs = (text: string) => text.split(/(«[^«»<>]+»|\t|\n)/).filter(Boolean).map((t) => {
    const f = /^«(.+)»$/.exec(t);
    return `<w:r>${rPr}${t === "\t" ? "<w:tab/>" : t === "\n" ? "<w:br/>" : `<w:t xml:space="preserve">${xmlEscape(f && isFieldLabel(f[1]) ? `«${canonical(f[1])}»` : t)}</w:t>`}</w:r>`;
  }).join("");
  let next: string;
  if (e.op === "set") next = `${head}${pPr}${runs(e.text)}</w:p>`;
  // the section's settings live in its last paragraph, and a document needs one paragraph
  else if (e.op === "delete") next = /<w:sectPr/.test(pPr) || ps.length === 1 ? `${head}${pPr}</w:p>` : "";
  else next = `${src}<w:p>${pPr.replace(/<w:sectPr[\s\S]*?<\/w:sectPr>/, "")}${runs(e.text)}</w:p>`;
  parts["word/document.xml"] = strToU8(xml.slice(0, p.from) + next + xml.slice(p.to));
  return zipSync(parts, { level: 6 });
}

/**
 * A Word file with the look of a contract (its page, headers and fonts) and another body: an addendum. The contract's file
 * is already filled, so nothing in the new text is taken for a blank.
 */
export function bodyDocx(like: Uint8Array, blocks: readonly ({ p: string; bold?: boolean; center?: boolean } | { table: string[][] })[]): Uint8Array {
  const parts = open(like), xml = strFromU8(parts["word/document.xml"]);
  const start = xml.indexOf("<w:body>") + 8, sect = [...xml.matchAll(/<w:sectPr\b[\s\S]*?<\/w:sectPr>/g)].at(-1)?.[0] ?? "";
  const font = /<w:rFonts\b[^>]*w:cs="([^"]+)"/.exec(xml)?.[1] ?? "B Nazanin", f = xmlEscape(font);
  const run = (t: string, bold?: boolean) => `<w:r><w:rPr><w:rFonts w:ascii="${f}" w:hAnsi="${f}" w:cs="${f}"/>${bold ? "<w:b/><w:bCs/>" : ""}<w:sz w:val="24"/><w:szCs w:val="24"/><w:rtl/></w:rPr>${t.split("\n").map((x) => `<w:t xml:space="preserve">${xmlEscape(x)}</w:t>`).join("<w:br/>")}</w:r>`;
  const para = (t: string, o: { bold?: boolean; center?: boolean; tight?: boolean } = {}) => `<w:p><w:pPr>${o.bold && !o.tight ? "<w:keepNext/>" : ""}<w:bidi/><w:spacing w:before="${o.bold && !o.tight ? 160 : 0}" w:after="${o.tight ? 0 : 100}" w:line="300" w:lineRule="auto"/><w:jc w:val="${o.center ? "center" : "both"}"/></w:pPr>${run(t, o.bold)}</w:p>`;
  const side = (n: string) => `<w:${n} w:val="single" w:sz="4" w:space="0" w:color="808080"/>`;
  const table = (rows: string[][]) => `<w:tbl><w:tblPr><w:bidiVisual/><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"].map(side).join("")}</w:tblBorders></w:tblPr><w:tblGrid>${rows[0].map(() => `<w:gridCol w:w="${Math.floor(9000 / rows[0].length)}"/>`).join("")}</w:tblGrid>${rows.map((r, i) => `<w:tr><w:trPr><w:cantSplit/></w:trPr>${r.map((c) => `<w:tc><w:tcPr><w:tcW w:w="${Math.floor(5000 / r.length)}" w:type="pct"/></w:tcPr>${para(c, { center: true, bold: i === 0, tight: true })}</w:tc>`).join("")}</w:tr>`).join("")}</w:tbl>${para("")}`;
  parts["word/document.xml"] = strToU8(xml.slice(0, start) + blocks.map((b) => ("table" in b ? table(b.table) : para(b.p, b))).join("") + sect + xml.slice(xml.lastIndexOf("</w:body>")));
  return zipSync(parts, { level: 6 });
}
