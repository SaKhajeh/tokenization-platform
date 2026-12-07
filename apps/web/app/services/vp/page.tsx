"use client";
import Link from "next/link";
import { Banner, Card } from "@tp/ui";
import { Shell } from "@/components/Shell";

/** VP letter route (doc 09 S11): the company asks through «سامانه‌ی خدمت»; the fund follows up (fund panel, phase 4). */
export default function VpPage() {
  return (
    <Shell title="معرفی‌نامه‌ی معاونت علمی">
      <div className="stack">
        <Card title="معرفی از معاونت علمی و فناوری">
          <p>اگر شرکت از طرف معاونت علمی و فناوری ریاست جمهوری برای دریافت خدمت به صندوق معرفی شده است، معرفی‌نامه در سامانه‌ی خدمت ثبت می‌شود و کارشناس صندوق آن را با درخواست شما مرتبط می‌کند.</p>
          <ol>
            <li>درخواست معرفی‌نامه را در سامانه‌ی خدمت ثبت کنید.</li>
            <li>پس از صدور، شماره‌ی معرفی‌نامه را در یک درخواست پشتیبانی برای صندوق بفرستید.</li>
            <li>مسیر خدمت در همین سامانه، از درخواست بررسی یا نامه‌ی درخواست، ادامه پیدا می‌کند.</li>
          </ol>
        </Card>
        <Banner tone="info">پیگیری معرفی‌نامه از طرف صندوق در مرحله‌ی بعدی توسعه به سامانه اضافه می‌شود. تا آن زمان <Link href="/tickets">درخواست پشتیبانی</Link> ثبت کنید.</Banner>
      </div>
    </Shell>
  );
}
