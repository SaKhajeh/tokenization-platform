/**
 * Doc 10 C7: the fund's Word templates and filling them. Every template's blanks are known to the field resolver, every
 * value lands in the Word file once per occurrence (rows in order), the XML stays well formed and no personal data
 * (comments, their authors, tracked changes) is shipped.
 */
import { describe, expect, it } from "vitest";
import { strFromU8, unzipSync } from "fflate";
import { TEMPLATE_IDS, TEMPLATES, classifyField, resolveFields, type TemplateId } from "@tp/domain";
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
      expect(Object.keys(parts).some((n) => /comments|people\.xml/.test(n)), id).toBe(false);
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
      const left = templateFields(id).filter((l) => !(l in v));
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
    const segs = p.flat();
    expect(segs.some((s) => s.field === "عنوان طرح" && s.text === "طرح آزمون" && !s.missing)).toBe(true);
    expect(segs.some((s) => s.field === "نام شرکت" && s.missing)).toBe(true);
    expect(TEMPLATES.cj.title).toContain("جعاله");
  });
});
