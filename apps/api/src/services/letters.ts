/**
 * A signed request letter against the credit limit (doc 09 §4). Kept free of Nest services so that the limit release
 * (LimitsService) can call it without a dependency cycle.
 */
import { SERVICE_REQUEST, letterCapacity, transition, type OfferedCollateral, type ServiceKind, type ServiceRequestStatus } from "@tp/domain";
import type { Queryable } from "../db/db.js";
import { uuidv7 } from "../common/ids.js";
import type { NotificationsService } from "../notifications/notifications.service.js";
import { staffTask } from "../common/workflow.js";

export interface LimitReader { limitStatus(q: Queryable, orgId: string, staff: boolean): Promise<{ available: string; facility_used?: string; ceilings: any } | null> }

export async function moveRequest(q: Queryable, r: any, to: ServiceRequestStatus, actorId: string | null, note?: string) {
  transition("service_request", SERVICE_REQUEST, r.status as ServiceRequestStatus, to);
  await q.query(`update service_requests set status = $2, updated_at = now() where id = $1`, [r.id, to]);
  await q.query(`insert into service_request_events (id, request_id, from_status, to_status, actor_id, note) values ($1,$2,$3,$4,$5,$6)`, [uuidv7(), r.id, r.status, to, actorId, note ?? null]);
  r.status = to;
}

/**
 * With a valid limit: the next step if it fits (the worksheet; for a debt purchase the fund's scoring, doc 10 C9),
 * limit_short otherwise. Without one: stays (or goes) to `limit`.
 */
export async function checkLetter(q: Queryable, r: any, limits: LimitReader, notifications: NotificationsService | null, actorId: string | null) {
  const l = await limits.limitStatus(q, r.org_id, false);
  if (!l) { if (r.status === "letter") await moveRequest(q, r, "limit", actorId); return r.status; }
  const cap = letterCapacity(r.service as ServiceKind, r.collateral_offered as OfferedCollateral[], l);
  await q.query(`update service_requests set limit_capacity = $2 where id = $1`, [r.id, cap.toString()]);
  r.limit_capacity = cap.toString();
  const fits = BigInt(r.amount_rials) <= cap;
  const next: ServiceRequestStatus = r.service === "debt" ? "debt_scoring" : "worksheet";
  const to: ServiceRequestStatus = fits ? next : "limit_short";
  if (r.status !== to) await moveRequest(q, r, to, actorId, fits ? "the limit covers the letter" : `limit capacity ${cap}`);
  if (to === "debt_scoring") await staffTask(q, { title: `امتیازدهی خرید دین ${r.request_no ?? ""}`.trim(), linkedType: "service_request", linkedId: r.id, role: "analyst", key: "debt.scoring", dueInHours: 48 });
  if (notifications) await notifications.notify(q, { to: { orgId: r.org_id }, event: !fits ? "service.limit_short" : next === "debt_scoring" ? "service.debt_scoring" : "service.worksheet_open", params: { no: r.request_no, id: r.id } });
  return to;
}

/** A letter the limit was too short for goes on when an earlier facility or guarantee has freed enough (daily job). */
export async function reopenShortLetter(q: Queryable, id: string, limits: LimitReader, notifications: NotificationsService): Promise<boolean> {
  const r = (await q.query(`select * from service_requests where id = $1 and status = 'limit_short' for update`, [id])).rows[0];
  const l = r && await limits.limitStatus(q, r.org_id, false);
  if (!l || BigInt(r.amount_rials) > letterCapacity(r.service as ServiceKind, r.collateral_offered as OfferedCollateral[], l)) return false;
  await checkLetter(q, r, limits, notifications, null);
  return true;
}

/** After a limit is issued or revised: every letter waiting on it is checked. */
export async function checkWaitingLetters(q: Queryable, orgId: string, limits: LimitReader, notifications: NotificationsService | null, actorId: string | null) {
  const rs = (await q.query(`select * from service_requests where org_id = $1 and status in ('limit','limit_short') for update`, [orgId])).rows;
  for (const r of rs) await checkLetter(q, r, limits, notifications, actorId);
  return rs.length;
}
