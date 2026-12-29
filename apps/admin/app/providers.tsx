"use client";
import { ApiProvider } from "@tp/client/react";
import type { ReactNode } from "react";
import { api } from "@/lib/api";
import { GuideHost } from "@/components/GuideHost";
import { StaffProvider } from "@/lib/me";

export function Providers({ children }: { children: ReactNode }) {
  return <ApiProvider api={api}><StaffProvider><GuideHost>{children}</GuideHost></StaffProvider></ApiProvider>;
}
