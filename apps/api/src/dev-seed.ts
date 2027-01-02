/**
 * Local development only (APP_ENV=development): DEV_STAFF="09350000001:analyst,fund_manager;09350000002:compliance_officer"
 * creates these users if needed and grants the staff roles at startup, so the staff app can be used on an in-memory
 * database (PGlite) without running the seed CLI in a second process.
 */
import type { Db, Queryable } from "./db/db.js";
import { uuidv7 } from "./common/ids.js";
import { LedgerService } from "./ledger/ledger.service.js";

export async function devSeedStaff(db: Db, spec: string | undefined): Promise<string[]> {
  if (!spec?.trim()) return [];
  const done: string[] = [];
  for (const part of spec.split(";").map((x) => x.trim()).filter(Boolean)) {
    const [mobile, roles = ""] = part.split(":");
    if (!/^09\d{9}$/.test(mobile)) throw new Error(`DEV_STAFF: bad mobile ${mobile}`);
    const u =
      (await db.query(`select id from users where mobile = $1`, [mobile])).rows[0] ??
      (await db.query(`insert into users (id, mobile) values ($1, $2) returning id`, [uuidv7(), mobile])).rows[0];
    for (const r of roles.split(",").map((x) => x.trim()).filter(Boolean)) {
      await db.query(
        `insert into staff_roles (user_id, role) values ($1,$2) on conflict (user_id, role) do update set revoked_at = null`,
        [u.id, r],
      );
    }
    done.push(`${mobile} (${roles})`);
  }
  return done;
}

/**
 * Local development only: DEV_FUND_BALANCE (rials) creates the fund's organisation, if there is none, with that much in
 * its wallet, so payouts after a contract (doc 10 C10) can be tried. A real fund is set with the fund:seed command.
 */
export async function devSeedFund(db: Db, balance: string | undefined, bank: (q: Queryable) => Promise<string>): Promise<boolean> {
  if (!balance || !/^\d+$/.test(balance) || BigInt(balance) <= 0n) return false;
  if ((await db.query(`select 1 from orgs where org_kind = 'fund'`)).rows[0]) return false;
  const by = (await db.query(`select user_id from staff_roles order by user_id limit 1`)).rows[0]?.user_id;
  if (!by) return false;
  const id = uuidv7();
  await db.query(`insert into orgs (id, legal_name, national_id, org_kind, is_issuer, is_applicant, created_by) values ($1,'صندوق پژوهش و فناوری نمونه','14000000000','fund',true,false,$2)`, [id, by]);
  const ledger = new LedgerService(db);
  await db.tx(async (q) => {
    await ledger.post(q, {
      entryType: "deposit", refType: "dev_seed", refId: id, postedBy: by, idempotencyKey: `dev_seed:${id}`, description: "موجودی آزمایشی صندوق",
      lines: [{ account: await bank(q), amount: BigInt(balance) }, { account: await ledger.account(q, "org_available", id), amount: -BigInt(balance) }],
    });
  });
  return true;
}
