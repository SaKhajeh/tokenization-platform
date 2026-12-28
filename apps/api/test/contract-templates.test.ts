/**
 * Doc 10 C7: the fund's Word templates and filling them. Every template's blanks are known to the field resolver, every
 * value lands in the Word file once per occurrence (rows in order), the XML stays well formed and no personal data
 * (comments, their authors, tracked changes) is shipped.
 */
import { describe, expect, it } from "vitest";
import { strFromU8, unzipSync } from "fflate";
import { TEMPLATE_IDS, TEMPLATES, classifyField, committeeFields, isFieldLabel, isMoneyField, resolveFields, type TemplateId } from "@tp/domain";
import { docxText, fillTemplate, previewTemplate, templateFields, templateFile, templateManifest } from "../src/contracts/templates.js";

const values = (id: TemplateId) => {
  const labels = templateFields(id);
  const r = resolveFields({
    labels, system: { no: "CT-1405-00001", date: "2026-12-21" },
    fund: { "نام صندوق": "صندوق پژوهش و فناوری نمونه", "نام مدیرعامل صندوق": "مدیرعامل صندوق" },
    company: { "نام شرکت": "شرکت آزمون & شرکا <فناوری>", "شناسه ملی شرکت": "10100000001" },
    request: { title: "طرح آزمون", amount: 20_000_000_000n },
    committee: { "مبلغ تسهیلات (عدد)": 20_000_000_000n, "مبلغ جعل (عدد)": 24_000_000_000n, "مدت عملیات (ماه)": "6", "دوره تنفس (ماه)": "3", "مدت بازپرداخت (ماه)": "12", "تعداد اقساط": "4", "فاصله اقساط (ماه)": "3" },
    manual: {},
  });
  return Object.fromEntries(r.filter((f) => !f.missing).map((f) => [f.label, f.value]));
};

describe("contract templates (doc 10 C7)", () => {
  it("ships all 14 templates with their fields, and the resolver knows every field's source", () => {
    expect(TEMPLATE_IDS.length).toBe(14);
    for (const id of TEMPLATE_IDS) {
      const f = templateFields(id);
      expect(f.length, id).toBeGreaterThan(15);
      expect(templateManifest(id).title).toBeTruthy();
      for (const l of f) expect(classifyField(l), `${id}: ${l}`).toMatch(/^(system|fund|company|request|committee|calc|rows|party|manual)$/);
      // defined terms and laws in «» are not fields
      expect(f).not.toContain("عامل");
      expect(f.some((l) => /قانون/.test(l))).toBe(false);
    }
  });

  it("carries no comments, authors or tracked changes", () => {
    for (const id of TEMPLATE_IDS) {
      const parts = unzipSync(templateFile(id));
      expect(Object.keys(parts).some((n) => /comments|people\.xml|thumbnail/.test(n)), id).toBe(false);
      for (const n of Object.keys(parts).filter((x) => x.endsWith(".rels"))) expect(strFromU8(parts[n]), `${id} ${n}`).not.toMatch(/TargetMode="External"|mailto:|thumbnail/);
      const xml = Object.entries(parts).filter(([n]) => /\.(xml|rels)$/.test(n)).map(([, v]) => strFromU8(v)).join("");
      expect(xml).not.toMatch(/w:author="[^"]+"/);
      expect(xml).not.toMatch(/<w:(ins|del) /);
      expect(xml).not.toMatch(/<Company>[^<]+</);
    }
  });

  it("fills every template: values replace their fields, text is escaped, rows take their values in order", () => {
    for (const id of TEMPLATE_IDS) {
      const v = values(id);
      const out = fillTemplate(id, v);
      const xml = strFromU8(unzipSync(out)["word/document.xml"]);
      expect(xml.startsWith("<?xml"), id).toBe(true);
      expect(xml).not.toContain("<فناوری>");
      const text = docxText(out);
      if (v["نام شرکت"]) expect(text, id).toContain("شرکت آزمون & شرکا <فناوری>");
      for (const [label, value] of Object.entries(v)) if (typeof value === "string" && value) expect(text, `${id}: ${label}`).not.toContain(`«${label}»`);
      // what has no value stays visible for the expert
      const left = templateFields(id).filter((l) => !(l in v) && docxText(templateFile(id)).includes(`«${l}»`)); // (some stand only in the page's footer)
      if (left.length) expect(text).toContain(`«${left[0]}»`);
    }
    const fin = strFromU8(unzipSync(fillTemplate("cj", values("cj"), { final: true }))["word/document.xml"]);
    expect(fin).not.toContain("<w:highlight");
    expect(strFromU8(unzipSync(fillTemplate("cj", {}))["word/document.xml"])).toContain("<w:highlight");
    const rows = fillTemplate("debt", { "صادرکننده چک": ["الف", "ب"], "شماره چک": ["1111", "2222"] });
    const t = docxText(rows);
    expect(t.indexOf("الف")).toBeGreaterThan(-1);
    expect(t.indexOf("الف")).toBeLessThan(t.indexOf("ب\n") === -1 ? t.lastIndexOf("ب") : t.indexOf("ب\n"));
    expect(t.indexOf("1111")).toBeLessThan(t.indexOf("2222"));
    expect(t).not.toContain("«شماره چک»");
  });

  it("gives the print view the same text with each field marked", () => {
    const p = previewTemplate("cj", { "عنوان طرح": "طرح آزمون" });
    const segs = p.flatMap((b) => ("p" in b ? b.p : b.table.flat(2)));
    expect(segs.some((s) => s.field === "عنوان طرح" && s.text === "طرح آزمون" && !s.missing)).toBe(true);
    expect(segs.some((s) => s.field === "نام شرکت" && s.missing)).toBe(true);
    expect(TEMPLATES.cj.title).toContain("جعاله");
  });

  it("leaves no blank outside a field, and every field can be given by someone (committee, expert or system)", () => {
    for (const id of TEMPLATE_IDS) {
      const text = docxText(templateFile(id)).split("\n").map((l) => l.replace(/«[^»]*»/g, "").trim());
      const rest = text.filter((l) => !/^[.…\s]+$/.test(l) && /[.…]{6,}|-{3,}|(\.\.|--)\/|0{9,}|مرحله دوم/.test(l));
      expect(rest, id).toEqual([]);
      const labels = templateFields(id);
      const committee = Object.fromEntries(committeeFields(labels).map((l) => [l, isMoneyField(l) ? 1_200_000_000n : "4"]));
      const base = { labels, system: { no: "CT-1405-00009", date: "2026-12-22" }, fund: {}, company: {}, request: {}, committee, manual: {} };
      const open = resolveFields(base).filter((f) => f.missing);
      expect(open.filter((f) => !f.editable).map((f) => f.label), id).toEqual([]);
      const done = resolveFields({ ...base, manual: Object.fromEntries(open.map((f) => [f.label, "—"])) });
      expect(done.filter((f) => f.missing), id).toEqual([]);
      const out = docxText(fillTemplate(id, Object.fromEntries(done.map((f) => [f.label, f.value])), { final: true }));
      expect([...out.matchAll(/«([^»]+)»/g)].map((m) => m[1]).filter(isFieldLabel), id).toEqual([]);
    }
  });

  it("prints exactly the instalments agreed, and the second signatory is not the CEO", () => {
    for (const id of ["ij", "iq", "vj", "vjn", "vq", "vqn"] as TemplateId[]) for (const n of [2, 9]) {
      const labels = templateFields(id);
      const committee = { ...Object.fromEntries(committeeFields(labels).map((l) => [l, isMoneyField(l) ? 9_000_000_000n : "1"])), [labels.includes("تعداد") ? "تعداد" : "تعداد اقساط"]: String(n), "دوره تنفس (ماه)": "3", "فاصله اقساط (ماه)": "2" };
      const r = resolveFields({ labels, system: { no: "x", date: "2026-12-22" }, fund: {}, company: {}, request: {}, committee, manual: {} });
      const values = Object.fromEntries(r.filter((f) => !f.missing).map((f) => [f.label, f.value]));
      expect(values["روز"], id).toHaveLength(n);
      const table = previewTemplate(id, values).find((b) => "table" in b && b.table.some((row) => row.flat().some((c) => c.field === "روز"))) as { table: any[][][] };
      expect((table as any).spans.flat().some((x: number[]) => x[0] > 1 || x[1] !== 1), `${id}: merged header cells`).toBe(true);
      const rows = table.table.filter((row) => row.flat().some((c) => c.field === "روز"));
      expect(rows.length, id).toBe(n);
      expect(rows[n - 1][0].map((c: any) => c.text).join("").trim()).toBe(String(n));
      const word = docxText(fillTemplate(id, values));
      expect(word, id).not.toContain("«روز»");
    }
    expect(templateFields("vj")).toEqual(expect.arrayContaining(["کد ملی مدیرعامل شرکت", "کد ملی رئیس هیئت مدیره شرکت", "کد ملی نایب رئیس هیئت مدیره شرکت"]));
  });
});
