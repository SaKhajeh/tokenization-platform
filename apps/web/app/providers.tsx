"use client";
import { ApiProvider } from "@tp/client/react";
import type { ReactNode } from "react";
import { api } from "@/lib/api";
import { GuideHost } from "@/components/GuideHost";
import { MeProvider } from "@/lib/me";

export function Providers({ children }: { children: ReactNode }) {
  return (
    <ApiProvider api={api}>
      <MeProvider><GuideHost>{children}</GuideHost></MeProvider>
    </ApiProvider>
  );
}
