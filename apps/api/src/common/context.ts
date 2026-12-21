import type { Request } from "express";

export type OrgRole = "org_admin" | "preparer" | "approver" | "viewer";
export type StaffRole =
  | "super_admin"
  | "credit_manager"
  | "compliance_officer"
  | "finance_officer"
  | "tokenisation_officer"
  | "analyst"
  | "external_expert"
  | "technical_expert"
  | "committee_member"
  | "fund_manager"
  | "finance_manager" // doc 10 C10: approves payouts
  | "auditor";

export interface AuthUser {
  id: string;
  sessionId: string;
  deviceId: string;
  mobile: string | null;
  email: string | null;
  shahkarStatus: "pending" | "verified" | "failed";
  /** Effective staff roles: the person's own (unless suspended) and those of anyone they substitute for today. */
  staffRoles: StaffRole[];
  ownStaffRoles?: StaffRole[];
  actingFor?: { user_id: string; roles: StaffRole[] }[];
  /** Set by the guard when only a substitution gave access to this route: the absent person acted for. */
  onBehalfOf?: string | null;
}

export interface OrgContext {
  id: string;
  status: "active" | "frozen" | "closed";
  singleUserMode: boolean;
  memberId: string;
  role: OrgRole;
}

export interface AppRequest extends Request {
  id: string;
  user?: AuthUser;
  org?: OrgContext;
}

/** Common audit fields from a request. */
export const actor = (req: AppRequest) => ({
  actorUserId: req.user?.id ?? null,
  actorType: (req.user?.staffRoles.length ? "staff" : "user") as "user" | "staff",
  ip: req.ip ?? null,
  deviceId: req.user?.deviceId ?? null,
  onBehalfOf: req.user?.onBehalfOf ?? null,
});
