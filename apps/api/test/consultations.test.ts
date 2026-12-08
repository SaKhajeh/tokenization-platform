import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { makeApp, TestApp, idem, staff, approvedOrg, Session } from "./helpers.js";

let t: TestApp;
let co: Session, an: Session, fm: Session, sa: Session;
beforeAll(async () => {
  t = await makeApp();
  co = await staff(t, "09356660001", "compliance_officer");
  an = await staff(t, "09356660002", "analyst");
  fm = await staff(t, "09356660003", "fund_manager");
  sa = await staff(t, "09356660004", "super_admin");
});
afterAll(async () => t.close());
const V = "/api/v1";

describe("consultation on the fund's calendar (doc 09 S27)", () => {
  it("books an open slot, the expert confirms, a reminder goes out the day before, the meeting is closed", async () => {
    const a = await approvedOrg(t, 701, { compliance: co });
    const b = await approvedOrg(t, 702, { compliance: co });
    const av = (await t.http.get(`${V}/consultations/availability`).set(a.admin.auth).set(a.org).expect(200)).body;
    const open = av.days.filter((d: any) => !d.off);
    expect(av.days.some((d: any) => d.off === "weekend")).toBe(true);
    const day = open[0].date;
    const book = (s: Session, org: any, body: object) => t.http.post(`${V}/consultations`).set(s.auth).set(org).set(idem()).send(body);
    // a closed day and a taken slot are refused; one open booking per company
    const friday = av.days.find((d: any) => d.off === "weekend").date;
    expect((await book(a.admin, a.org, { date: friday, slot: "09", mode: "phone", topic: "services" })).body.error.code).toBe("DAY_CLOSED");
    const c = (await book(a.admin, a.org, { date: day, slot: "10", mode: "online", topic: "case", note: "جداول هزینه‌کرد" }).expect(201)).body;
    expect(c).toMatchObject({ status: "requested", slot: "10", consult_no: expect.stringMatching(/^CN-\d{4}-\d{5}$/) });
    expect((await book(b.admin, b.org, { date: day, slot: "10", mode: "phone", topic: "services" })).body.error.code).toBe("SLOT_TAKEN");
    expect((await book(a.admin, a.org, { date: day, slot: "11", mode: "phone", topic: "services" })).body.error.code).toBe("CONSULTATION_OPEN");
    const av2 = (await t.http.get(`${V}/consultations/availability`).set(b.admin.auth).set(b.org)).body;
    expect(av2.days.find((d: any) => d.date === day).slots.find((s: any) => s.slot === "10").free).toBe(false);
    // isolation: another company does not see it
    expect((await t.http.get(`${V}/consultations`).set(b.admin.auth).set(b.org)).body).toHaveLength(0);
    expect((await t.http.post(`${V}/consultations/${c.id}/cancel`).set(b.admin.auth).set(b.org).set(idem()).send({})).status).toBe(404);
    // the fund: a task, confirm, the company is told
    expect((await t.db.query(`select 1 from tasks where linked_type = 'consultation' and linked_id = $1`, [c.id])).rows).toHaveLength(1);
    expect((await t.http.post(`${V}/admin/consultations/${c.id}/confirm`).set(co.auth).set(idem()).send({})).status).toBe(403);
    await t.http.post(`${V}/admin/consultations/${c.id}/confirm`).set(an.auth).set(idem()).send({ note: "پیوند جلسه پیامک می‌شود." }).expect(200);
    const mine = (await t.http.get(`${V}/consultations`).set(a.admin.auth).set(a.org)).body[0];
    expect(mine).toMatchObject({ status: "confirmed", staff_note: "پیوند جلسه پیامک می‌شود." });
    expect((await t.db.query(`select 1 from notifications where event_key = 'consultation.confirmed'`)).rows.length).toBeGreaterThan(0);
    // not before the day
    expect((await t.http.post(`${V}/admin/consultations/${c.id}/close`).set(an.auth).set(idem()).send({ outcome: "done" })).body.error.code).toBe("NOT_YET");
    // reminder the day before (move the meeting to tomorrow)
    await t.db.query(`update consultations set date = (now() at time zone 'Asia/Tehran')::date + 1 where id = $1`, [c.id]);
    expect((await t.http.post(`${V}/admin/jobs/consultation-reminders/run`).set(sa.auth).expect(200)).body.reminded).toBe(1);
    expect((await t.http.post(`${V}/admin/jobs/consultation-reminders/run`).set(sa.auth).expect(200)).body.reminded).toBe(0);
    await t.db.query(`update consultations set date = (now() at time zone 'Asia/Tehran')::date - 1 where id = $1`, [c.id]);
    await t.http.post(`${V}/admin/consultations/${c.id}/close`).set(an.auth).set(idem()).send({ outcome: "done", note: "مسیر سرمایه در گردش پیشنهاد شد." }).expect(200);
    expect((await t.http.get(`${V}/admin/consultations?status=done`).set(fm.auth)).body[0].outcome_note).toBe("مسیر سرمایه در گردش پیشنهاد شد.");
    // the company may book again; it may cancel its own; the fund cancels with a reason
    const c2 = (await book(a.admin, a.org, { date: day, slot: "14", mode: "office", topic: "investment" }).expect(201)).body;
    await t.http.post(`${V}/consultations/${c2.id}/cancel`).set(a.admin.auth).set(a.org).set(idem()).send({}).expect(200);
    const c3 = (await book(b.admin, b.org, { date: day, slot: "14", mode: "phone", topic: "other" }).expect(201)).body;
    expect((await t.http.post(`${V}/admin/consultations/${c3.id}/cancel`).set(an.auth).set(idem()).send({ reason: "x" })).status).toBe(400);
    await t.http.post(`${V}/admin/consultations/${c3.id}/cancel`).set(an.auth).set(idem()).send({ reason: "کارشناس در مأموریت است." }).expect(200);
  });

  it("holidays close days; the fund's admins correct the list and see bookings on a new holiday", async () => {
    const a = await approvedOrg(t, 703, { compliance: co });
    const hol = (await t.http.get(`${V}/admin/holidays`).set(an.auth).expect(200)).body;
    expect(hol.map((h: any) => h.title)).toContain("عید نوروز");
    const av = (await t.http.get(`${V}/consultations/availability`).set(a.admin.auth).set(a.org)).body;
    const day = av.days.filter((d: any) => !d.off)[1].date;
    const c = (await t.http.post(`${V}/consultations`).set(a.admin.auth).set(a.org).set(idem()).send({ date: day, slot: "09", mode: "phone", topic: "services" }).expect(201)).body;
    expect((await t.http.put(`${V}/admin/holidays/${day}`).set(an.auth).send({ title: "تعطیل" })).status).toBe(403);
    const set = (await t.http.put(`${V}/admin/holidays/${day}`).set(fm.auth).send({ title: "تعطیل به مناسبت آزمون" }).expect(200)).body;
    expect(set.affected.map((x: any) => x.id)).toEqual([c.id]);
    const av2 = (await t.http.get(`${V}/consultations/availability`).set(a.admin.auth).set(a.org)).body;
    expect(av2.days.find((d: any) => d.date === day).off).toBe("holiday");
    expect((await t.http.post(`${V}/consultations`).set(a.admin.auth).set(a.org).set(idem()).send({ date: day, slot: "11", mode: "phone", topic: "services" })).body.error.code).toBe("DAY_CLOSED");
    await t.http.delete(`${V}/admin/holidays/${day}`).set(sa.auth).expect(200);
    expect((await t.http.get(`${V}/consultations/availability`).set(a.admin.auth).set(a.org)).body.days.find((d: any) => d.date === day).off).toBeNull();
  });
});
