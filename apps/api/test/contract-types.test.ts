/** Doc 10 C22: the contract library — Word files as people save them, versions, two people, defaults, and contracts that keep their version. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { TEMPLATE_IDS, TEMPLATES, builtinRules, planAllowed, planRegular } from "@tp/domain";
import { cleanDocx, docxFields, docxLines, docxParagraphs, editDocx } from "../src/contracts/docx.js";
import { fillTemplate, templateFields, templateFile, docxText } from "../src/contracts/templates.js";
import { makeApp, TestApp, idem, staff, stepUp, Session, approvedOrg } from "./helpers.js";

const change = (file: Uint8Array, name: string, f: (x: string) => string) => { const p = unzipSync(file); p[name] = strToU8(f(strFromU8(p[name]))); return zipSync(p); };
const doc = (f: (x: string) => string, id: "ij" | "cj" = "ij") => change(templateFile(id), "word/document.xml", f);

describe("a contract type's Word file", () => {
  it("cleaning and re-reading the shipped files loses nothing", () => {
    for (const id of TEMPLATE_IDS) {
      const c = cleanDocx(templateFile(id));
      expect(new Set(docxFields(c).fields), id).toEqual(new Set(templateFields(id)));
      expect(docxLines(c), id).toEqual(docxLines(templateFile(id)));
      expect(docxText(fillTemplate(c, { "نام شرکت": "شرکت الف" })), id).toBe(docxText(fillTemplate(id, { "نام شرکت": "شرکت الف" })));
    }
  });
  it("the rules in the code are what the shipped texts allow", () => {
    for (const id of TEMPLATE_IDS) { const f = templateFields(id); expect(builtinRules(id).instalments, id).toBe(!planAllowed(f) ? "equal" : planRegular(f) ? "regular" : "free"); }
  });
  it("a blank that Word split over runs, or typed with other letters, is the same blank", () => {
    const split = doc((x) => x.replace(/<w:t[^>]*>([^<]*)«نام شرکت»([^<]*)<\/w:t><\/w:r>/, (_m, a, z) => `<w:t xml:space="preserve">${a}«نام </w:t></w:r><w:proofErr w:type="spellStart"/><w:r><w:t>شر</w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>كت»${z}</w:t></w:r>`));
    expect(strFromU8(unzipSync(split)["word/document.xml"])).toContain("كت»");
    const c = cleanDocx(split);
    expect(docxFields(c).fields).toEqual(docxFields(templateFile("ij")).fields);
    expect(docxLines(c)).toEqual(docxLines(templateFile("ij")));
    const n = (f: Uint8Array) => docxText(fillTemplate(f, { "نام شرکت": "شرکت الف" })).split("شرکت الف").length;
    expect(n(c)).toBe(n(templateFile("ij")));
  });
  it("comments and authors are removed; tracked changes, macros and outside links are refused", () => {
    const p = unzipSync(doc((x) => x.replace("<w:p ", '<w:commentRangeStart w:id="1"/><w:p ')));
    p["word/comments.xml"] = strToU8('<w:comments><w:comment w:author="کارشناس"/></w:comments>');
    p["word/_rels/document.xml.rels"] = strToU8(strFromU8(p["word/_rels/document.xml.rels"]).replace("</Relationships>", '<Relationship Id="rC" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="comments.xml"/></Relationships>'));
    p["docProps/core.xml"] = strToU8('<cp:coreProperties><dc:creator>نام کارمند</dc:creator></cp:coreProperties>');
    const c = unzipSync(cleanDocx(zipSync(p))), all = Object.values(c).map((x) => strFromU8(x)).join("");
    expect(c["word/comments.xml"]).toBeUndefined();
    expect(all).not.toMatch(/comments\.xml|commentRangeStart|نام کارمند/);
    expect(() => cleanDocx(doc((x) => x.replace("<w:body>", '<w:body><w:p><w:ins w:id="1" w:author="a"><w:r><w:t>x</w:t></w:r></w:ins></w:p>')))).toThrow(/Track Changes/);
    expect(() => cleanDocx(zipSync({ ...unzipSync(templateFile("ij")), "word/vbaProject.bin": new Uint8Array(3) }))).toThrow(/ماکرو/);
    expect(() => cleanDocx(change(templateFile("ij"), "word/_rels/document.xml.rels", (x) => x.replace("</Relationships>", '<Relationship Id="rX" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/attachedTemplate" Target="http://x/a.dotm" TargetMode="External"/></Relationships>')))).toThrow(/بیرون/);
    expect(() => cleanDocx(strToU8("not a zip"))).toThrow(/docx/);
    expect(() => cleanDocx(zipSync({ "a.txt": strToU8("x") }))).toThrow(/سند Word/);
  });
  it("one paragraph is changed, added or removed and the rest stays", () => {
    const f = templateFile("ij"), ps = docxParagraphs(f), p = ps.find((x) => x.editable && x.text.includes("«") && x.text.length > 80)!;
    expect(ps.filter((x) => x.editable).length).toBeGreaterThan(80);
    const set = docxParagraphs(editDocx(f, { op: "set", i: p.i, text: "بند تازه برای «نام شركت» <و> & دیگران\tستون" }));
    expect(set[p.i].text).toBe("بند تازه برای «نام شرکت» <و> & دیگران\tستون");
    expect(set.filter((x) => x.i !== p.i).map((x) => x.text)).toEqual(ps.filter((x) => x.i !== p.i).map((x) => x.text));
    const add = docxParagraphs(editDocx(f, { op: "add", after: p.i, text: "بند افزوده" }));
    expect([add.length, add[p.i].text, add[p.i + 1].text]).toEqual([ps.length + 1, p.text, "بند افزوده"]);
    expect(docxParagraphs(editDocx(f, { op: "delete", i: p.i })).length).toBe(ps.length - 1);
    const cell = ps.find((x) => x.table)!;
    expect(() => editDocx(f, { op: "set", i: cell.i, text: "x" })).toThrow();
    expect(() => editDocx(f, { op: "set", i: 9999, text: "x" })).toThrow();
  });
});

const V = "/api/v1";
describe("the library: prepare, approve, use", () => {
  let t: TestApp, cm: Session, cm2: Session, fm: Session, an: Session, both: Session;
  beforeAll(async () => {
    t = await makeApp();
    cm = await staff(t, "09358890001", "credit_manager"); cm2 = await staff(t, "09358890002", "credit_manager");
    fm = await staff(t, "09358890003", "fund_manager"); an = await staff(t, "09358890004", "analyst"); both = await staff(t, "09358890005", "credit_manager", "fund_manager");
  });
  afterAll(async () => t.close());
  const T = `${V}/admin/contract-types`;
  const post = (s: Session, path: string, body: object = {}) => t.http.post(`${T}${path}`).set(s.auth).set(idem()).send(body);
  const otp = async (s: Session, path: string, body: object) => t.http.post(`${T}${path}`).set({ ...s.auth, "x-step-up-token": await stepUp(t, s, "POST", `${T}${path}`, body) }).set(idem()).send(body);
  const get = async (id: string) => (await t.http.get(`${T}/${id}`).set(an.auth).expect(200)).body;
  const list = async () => (await t.http.get(T).set(an.auth).expect(200)).body;
  const upload = async (s: Session, id: string, file: Uint8Array) => {
    const u = (await post(s, `/${id}/draft/upload-url`, { size: file.length }).expect(200)).body;
    await t.storage.putObject(`platform/contract-types/${id}/${u.document_id}`, file, "x");
    return post(s, `/${id}/draft/upload-complete`, { document_id: u.document_id });
  };

  it("begins with the fund's fourteen texts; one waits for approval", async () => {
    const l = await list();
    expect(l.types.map((x: any) => x.id).sort()).toEqual([...TEMPLATE_IDS].sort());
    expect(l.types.every((x: any) => x.title === TEMPLATES[x.id as "ij"].title)).toBe(true);
    expect(l.types.filter((x: any) => !x.in_force).map((x: any) => x.id)).toEqual(["iq"]);
    expect(l.slots.find((s: any) => s.key === "crowd")).toMatchObject({ default: "ij", options: [{ id: "ij" }] });
    expect(l.slots.find((s: any) => s.key === "internal").options.map((x: any) => x.id)).toEqual(expect.arrayContaining(["ij", "ip", "ii"]));
    expect((await post(cm, "/iq/draft/discard")).body.error.code).toBe("WRONG_STATE");
    await post(cm, "/iq/draft/submit").expect(200);
    const r = (await get("iq")).open.revision;
    expect((await otp(fm, "/iq/decision", { revision: r, decision: "approve" })).body.in_force).toMatchObject({ version: 1 });
    expect((await list()).slots.find((s: any) => s.key === "internal").options.map((x: any) => x.id)).toContain("iq");
  });

  it("a credit-line type with uneven instalments: copied, edited, approved by another person, made the default", async () => {
    expect((await post(an, "", { copy_of: "ij", base: "cj", title: "خط اعتباری با قسط نامساوی" })).status).toBe(403);
    const made = (await post(cm, "", { copy_of: "ij", base: "cj", title: "خط اعتباری با قسط نامساوی" }).expect(201)).body, id = made.id;
    expect(made).toMatchObject({ base: "cj", in_force: null, open: { version: 1, status: "draft", changes: [], problems: [] } });
    const text = (await t.http.get(`${T}/${id}/versions/1/text`).set(an.auth).expect(200)).body;
    expect(text.revision).toBe(1);
    const p = text.paragraphs.find((x: any) => x.editable && x.text.length > 80 && !x.text.includes("«"));
    const edited = (await post(cm, `/${id}/draft/edits`, { revision: 1, edit: { op: "add", after: p.i, text: "تبصره: این قرارداد تابع «شماره دستورالعمل» صندوق نوآوری است." } }).expect(200)).body.open;
    expect(edited.changes).toEqual([{ op: "add", to: "تبصره: این قرارداد تابع «شماره دستورالعمل» صندوق نوآوری است.", after: p.text.replace(/\s+/g, " ").trim() }]);
    expect(edited.fields_new).toEqual(["شماره دستورالعمل"]);
    expect(edited.warnings.join()).toContain("شماره دستورالعمل");
    expect((await post(cm2, `/${id}/draft/edits`, { revision: 1, edit: { op: "delete", i: p.i } })).body.error.code).toBe("TYPE_CHANGED");
    const rules = { instalments: "free", call_after_months: 3, guarantors_consented: true, late_payment: "debt_first" };
    const put = (revision: number, over: object = {}) => t.http.put(`${T}/${id}/draft`).set(cm.auth).send({ revision, title: "خط اعتباری با قسط نامساوی", rules: { ...rules, ...over }, note: "تغییر قاعده‌ی صندوق نوآوری" });
    expect((await put(2).expect(200)).body.open.rules).toEqual(rules);
    // a text without the table cannot carry uneven instalments
    expect((await upload(cm, id, strToU8("zip?"))).body.error.code).toBe("TYPE_FILE_INVALID");
    expect((await upload(cm, id, templateFile("cj"))).body.open.problems.join()).toContain("جدول اقساط");
    expect((await post(cm, `/${id}/draft/submit`)).body.error).toMatchObject({ code: "TYPE_INCOMPLETE" });
    const good = (await upload(cm2, id, templateFile("ij")).then((r: any) => r.body)).open;
    expect([good.problems, good.changes]).toEqual([[], []]);
    // not yet usable, not yet a default
    expect((await otp(fm, `/${id}/default`, { slot: "cj" })).body.error.code).toBe("SLOT_INVALID");
    await post(cm, `/${id}/draft/submit`).expect(200);
    expect((await put(good.revision)).body.error.code).toBe("WRONG_STATE");
    const decide = (s: Session, body: object) => otp(s, `/${id}/decision`, { revision: good.revision, ...body });
    expect((await post(fm, `/${id}/decision`, { revision: good.revision, decision: "approve" })).status).toBe(403); // no OTP
    expect((await decide(cm, { decision: "approve" })).status).toBe(403);
    expect((await decide(fm, { decision: "return" })).body.error.code).toBe("NOTE_REQUIRED");
    expect((await decide(fm, { decision: "return", note: "عنوان را روشن‌تر بنویسید" })).body.open).toMatchObject({ status: "draft", return_note: "عنوان را روشن‌تر بنویسید" });
    await post(cm, `/${id}/draft/submit`).expect(200);
    expect((await decide(fm, { decision: "approve" })).body).toMatchObject({ open: null, in_force: { version: 1, rules } });
    expect((await t.db.query(`select count(*)::int as n from tasks where linked_type = 'contract_type' and linked_id = $1 and status = 'open'`, [id])).rows[0].n).toBe(0);
    expect((await otp(fm, `/${id}/default`, { slot: "internal" })).body.error.code).toBe("SLOT_INVALID"); // another service
    expect((await otp(fm, `/${id}/default`, { slot: "cj" })).body.slots.find((s: any) => s.key === "cj").default).toBe(id);
    expect((await post(fm, `/${id}/retire`, { retired: true })).body.error.code).toBe("TYPE_IS_DEFAULT");
    expect((await post(fm, `/cj/retire`, { retired: true })).body.error.code).toBe("TYPE_IS_DEFAULT"); // the platform's own stays
    expect((await otp(fm, `/cj/default`, { slot: "cj" })).body.slots.find((s: any) => s.key === "cj").default).toBe("cj");
    expect((await post(fm, `/${id}/retire`, { retired: true }).expect(200)).body.retired).toBe(true);
    expect((await list()).slots.find((s: any) => s.key === "cj").options.map((x: any) => x.id)).toEqual(["cj"]);
    expect((await t.http.get(`${T}/${id}/versions/1/file`).set(an.auth).expect(200)).body.filename).toMatch(/\.docx$/);
  });

  it("someone who changed or sent it never approves it, whatever their roles", async () => {
    const a = (await post(both, "/ii/versions").expect(201)).body;
    expect((await post(cm, "/ii/versions")).body.error.code).toBe("TYPE_DRAFT_OPEN");
    await post(both, "/ii/draft/submit").expect(200);
    expect((await otp(both, "/ii/decision", { revision: a.open.revision, decision: "approve" })).body.error.code).toBe("SELF_APPROVAL");
    const b = (await post(cm, "/ip/versions").expect(201)).body;
    await post(both, "/ip/draft/submit").expect(200);
    expect((await otp(both, "/ip/decision", { revision: b.open.revision, decision: "approve" })).body.error.code).toBe("SELF_APPROVAL");
  });

  it("companies cannot read the library", async () => {
    const co = await staff(t, "09358890009", "compliance_officer");
    const a = await approvedOrg(t, 881, { compliance: co });
    expect((await t.http.get(T).set(a.admin.auth).set(a.org)).status).toBe(403);
  });
});
