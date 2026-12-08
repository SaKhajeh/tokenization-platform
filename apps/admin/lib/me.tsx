"use client";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { useApi, useSessionState } from "@tp/client/react";

export interface Staff { id: string; mobile: string | null; full_name: string | null; staff_roles: string[] }
/** What the person may do (doc 09 S29): capabilities from the permission matrix, and whom they substitute for today. */
export interface Access { caps: string[]; own_roles: string[]; acting_for: { user_id: string; roles: string[] }[] }
const Ctx = createContext<{ me: Staff | null; access: Access | null; loading: boolean; has: (...roles: string[]) => boolean; can: (...caps: string[]) => boolean }>({ me: null, access: null, loading: true, has: () => false, can: () => false });
export const useStaff = () => useContext(Ctx);

export function StaffProvider({ children }: { children: ReactNode }) {
  const api = useApi();
  const session = useSessionState(api);
  const [me, setMe] = useState<Staff | null>(null);
  const [access, setAccess] = useState<Access | null>(null);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    if (!api.signedIn) { setMe(null); setLoading(false); return; }
    try { const [m, a] = await Promise.all([api.get<Staff>("/me"), api.get<Access>("/me/access")]); setMe(m); setAccess(a); } catch { /* signed out on 401 */ } finally { setLoading(false); }
  }, [api]);
  useEffect(() => { void load(); }, [load, session]);
  const has = (...roles: string[]) => !!me && roles.some((r) => me.staff_roles.includes(r));
  const can = (...caps: string[]) => !!access && caps.some((c) => access.caps.includes(c));
  return <Ctx.Provider value={{ me, access, loading, has, can }}>{children}</Ctx.Provider>;
}
