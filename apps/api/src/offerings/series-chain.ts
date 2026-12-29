/**
 * What a confirmed series transaction changes in the database (doc 09 S17, S20). Called by the chain outbox worker
 * inside the transaction that marks the chain_txs row confirmed.
 *
 *   create_series → the token address is stored
 *   mint_batch    → the mint movements are confirmed, holdings added, the series becomes active, holders told
 *   burn_batch    → the burn movements are confirmed, holdings removed, the series redeemed and closed
 */
import { SERIES, transition, type SeriesStatus } from "@tp/domain";
import type { Queryable } from "../db/db.js";
import type { ChainGateway } from "../chain/gateway.js";
import type { NotificationsService } from "../notifications/notifications.service.js";
import type { AuditService } from "../audit/audit.service.js";
import { uuidv7 } from "../common/ids.js";

async function move(q: Queryable, s: any, to: SeriesStatus, note: string) {
  transition("series", SERIES, s.status as SeriesStatus, to);
  await q.query(`update series set status = $2, updated_at = now() where id = $1`, [s.id, to]);
  await q.query(`insert into series_events (id, series_id, from_status, to_status, actor_id, note) values ($1,$2,$3,$4,null,$5)`, [uuidv7(), s.id, s.status, to, note]);
  s.status = to;
}

export async function applySeriesTx(q: Queryable, t: any, chain: ChainGateway, notifications: NotificationsService, audit: AuditService) {
  const s = (await q.query(`select * from series where id = $1 for update`, [t.ref_id])).rows[0];
  if (!s) return;
  if (t.purpose === "create_series") {
    const token = await chain.seriesToken(s.series_id_hash);
    await q.query(`update series set token_address = $2, updated_at = now() where id = $1`, [s.id, token]);
  } else if (t.purpose === "mint_batch" || t.purpose === "burn_batch") {
    const mvs = (await q.query(`update unit_movements set status = 'confirmed', confirmed_at = now() where chain_tx_id = $1 and status = 'pending' returning *`, [t.id])).rows;
    for (const m of mvs) {
      if (BigInt(m.delta) > 0n) {
        await q.query(
          `insert into holdings (series_id, org_id, units) values ($1,$2,$3) on conflict (series_id, org_id) do update set units = holdings.units + excluded.units`,
          [m.series_id, m.org_id, String(m.delta)],
        );
      } else {
        await q.query(`update holdings set units = units + $3 where series_id = $1 and org_id = $2`, [m.series_id, m.org_id, String(m.delta)]);
      }
    }
    if (t.purpose === "mint_batch") {
      if (s.status === "issued" && !(await q.query(`select 1 from unit_movements where series_id = $1 and kind = 'mint' and status = 'pending'`, [s.id])).rows[0]) {
        await move(q, s, "active", "واحدها روی زنجیره صادر شد");
        for (const m of mvs) {
          await notifications.notify(q, { to: { orgId: m.org_id, orgRoles: ["org_admin", "approver"] }, event: "series.units_issued", params: { code: s.series_code, units: String(m.delta) }, dedupeKey: `units:${s.id}:${m.org_id}` });
        }
      }
    } else if ((s.status === "paid_out" || s.status === "defaulted") && !(await q.query(`select 1 from unit_movements where series_id = $1 and kind = 'burn' and status = 'pending'`, [s.id])).rows[0]) {
      await move(q, s, "redeemed", "units burned on-chain");
      await move(q, s, "closed", "series settled");
    }
  }
  await audit.append(q, { actorType: "system", orgId: s.applicant_org_id, action: `series.${t.purpose}_confirmed`, entityType: "series", entityId: s.id, after: { tx_hash: t.tx_hash } });
}
