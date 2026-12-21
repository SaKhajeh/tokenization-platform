/**
 * Doc 10 C1–C3: the fund's own services on the request letter — internal facilities and debt purchase. Neither needs
 * the Ghazal inquiry nor a sales band; both wait for the credit limit; a fitting internal letter opens the general
 * worksheet and a fitting debt letter goes to the fund's scoring.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { makeApp, TestApp, staff, approvedOrg, Session, grantCreditLimit, signedLetter } from "./helpers.js";

let t: TestApp;
let co: Session, cm: Session;
beforeAll(async () => {
  t = await makeApp();
  co = await staff(t, "09357790001", "compliance_officer");
  cm = await staff(t, "09357790002", "credit_manager");
});
afterAll(async () => t.close());
const V = "/api/v1";
const B = (toman: number) => String(BigInt(toman) * 10n * 1_000_000_000n);
const CEIL = { guarantee: { cheque: B(30), mortgage_2: B(45), mortgage_1: B(75) }, facility: { cheque: B(8), mortgage_2: B(12), mortgage_1: B(20) } };
const svc = (cat: any, s: string) => cat.services.find((x: any) => x.service === s);

describe("internal facilities and debt purchase (doc 10 C1–C3)", () => {
  it("are open without the Ghazal inquiry and without a sales band; rates saved before them take the defaults", async () => {
    const a = await approvedOrg(t, 801, { compliance: co });
    await t.http.put(`${V}/org/profile`).set(a.admin.auth).set(a.org).send({ kb_status: "no", activity_field: "خدمات", province: "تهران", sales_last_year: B(5000) }).expect(200);
    await t.db.query(`insert into service_rates (version, bps, note) values (7, $1, 'before doc 10')`, [JSON.stringify({ prototype: 400, preindustrial: 1800, industrial: 1800, growth: 2000, contract: 2000, leasing: 2200, istisna: 2200, guarantee: 200 })]);
    const cat = (await t.http.get(`${V}/services`).set(a.admin.auth).set(a.org).expect(200)).body;
    expect(svc(cat, "contract").status).toBe("not_eligible"); // above the band: no credit line, no guarantee
    expect(svc(cat, "guarantee").status).toBe("not_eligible");
    expect(svc(cat, "internal").status).toBe("open");
    expect(svc(cat, "debt").status).toBe("open");
    expect(cat.rates.version).toBe(7);
    expect(cat.rates.bps.internal).toBe(2000);
    expect(cat.rates.bps.debt).toBe(300);
    expect(cat.rates.bps.contract).toBe(2000);
  });

  it("without a limit the signed letter waits at `limit`; with one, internal opens the general worksheet and debt goes to scoring", async () => {
    const a = await approvedOrg(t, 802, { compliance: co });
    const waiting = await signedLetter(t, a.admin, a.org, "internal", B(2));
    expect(waiting.status).toBe("limit");

    const b = await approvedOrg(t, 803, { compliance: co });
    await grantCreditLimit(t, b.orgId, cm.userId, undefined, undefined, undefined, undefined, CEIL);
    const internal = await signedLetter(t, b.admin, b.org, "internal", B(2));
    expect(internal.status).toBe("worksheet");
    const ws = (await t.http.get(`${V}/service-requests/${internal.id}/worksheet`).set(b.admin.auth).set(b.org).expect(200)).body;
    const keys = (ws.missing ?? []).map((m: any) => m.key);
    expect(keys).toContain("costs");
    expect(keys).not.toContain("ghazal");

    const debt = await signedLetter(t, b.admin, b.org, "debt", B(1), ["cheque"]);
    // debt always draws on the cheque class: property offered does not lift it to the mortgage ceiling
    const c = await approvedOrg(t, 804, { compliance: co });
    await grantCreditLimit(t, c.orgId, cm.userId, undefined, undefined, undefined, undefined, CEIL);
    const big = await signedLetter(t, c.admin, c.org, "debt", B(10), ["property"]);
    expect(big.status).toBe("limit_short");
    expect(debt.status).toBe("debt_scoring");
    const n = (await t.db.query(`select event_key from notifications where org_id = $1 order by created_at`, [b.orgId])).rows.map((r: any) => r.event_key);
    expect(n).toContain("service.debt_scoring");
  });
});
