"use client";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, type ReactNode } from "react";
import { GuideProvider } from "@tp/client/guide";
import { tourKey } from "@tp/domain/guide";
import { useMe } from "@/lib/me";
import { companyTour } from "@/guide/tours";

/** The guide around every page (doc 11): the tour of the person's role in the company, offered on the home page the first time. */
export function GuideHost({ children }: { children: ReactNode }) {
  const path = usePathname(), router = useRouter();
  const { me, org } = useMe();
  const go = useCallback((p: string) => router.push(p), [router]);
  return (
    <GuideProvider who={me?.id ?? null} path={path} go={go} offer={(items) => {
      const key = org ? tourKey(org.my_role) : null;
      if (path !== "/" || !org || !key || items[key]) return null;
      return { keys: [key], steps: () => companyTour(org.my_role), title: "به سامانه خوش آمدید", text: "یک تور کوتاه نشان می‌دهد کارها کجا انجام می‌شود و نقش شما چیست." };
    }}>{children}</GuideProvider>
  );
}
