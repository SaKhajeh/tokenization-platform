"use client";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { GuideProvider } from "@tp/client/guide";
import { useApi } from "@tp/client/react";
import { tourKey, tourRoles } from "@tp/domain/guide";
import { useStaff } from "@/lib/me";
import { staffTour } from "@/guide/tours";
import { PracticeCoach, PracticeStrip } from "./PracticeCoach";

/** The guide around every page (doc 11): the role's tour offered on the dashboard until it is seen or put off, and the practice. */
export function GuideHost({ children }: { children: ReactNode }) {
  const api = useApi();
  const path = usePathname(), router = useRouter();
  const { me, access, can } = useStaff();
  const go = useCallback((p: string) => router.push(p), [router]);
  // the practice shows only after the first render: the server does not know of it
  const [practising, setPractising] = useState(false);
  useEffect(() => setPractising(!!api.practice), [api]);
  const roles = tourRoles(access?.own_roles ?? []);
  return (
    <GuideProvider who={me && !api.practice ? me.id : null} path={path} go={go} offer={(items) => {
      const keys = [...new Set(roles.map(tourKey))].filter((k) => !items[k]);
      if (path !== "/" || !keys.length) return null;
      const fresh = roles.filter((r) => keys.includes(tourKey(r))), first = fresh.length === roles.length;
      return { keys, steps: () => staffTour(fresh, can), title: first ? "به پنل صندوق خوش آمدید" : "نقش تازه‌ای گرفته‌اید",
        text: first ? "یک تور دو دقیقه‌ای، صفحه‌هایی را که هر روز لازم دارید روی خود پنل نشان می‌دهد." : "صفحه‌های نقش تازه را در یک تور کوتاه ببینید." };
    }}>
      {practising && <PracticeStrip />}
      <div className={practising ? "practising" : undefined}>{children}</div>
      {practising && <PracticeCoach />}
    </GuideProvider>
  );
}
