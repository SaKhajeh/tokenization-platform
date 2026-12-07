"use client";
import Link from "next/link";
import { Banner, Card } from "@tp/ui";
import { Shell } from "@/components/Shell";

/** Consultation (doc 09 S11): booking on the fund's Jalali calendar arrives with the fund panel calendar (phase 4). */
export default function ConsultPage() {
  return (
    <Shell title="مشاوره">
      <div className="stack">
        <Card title="مشاوره با کارشناسان صندوق">
          <p>پیش از درخواست خدمت، می‌توانید درباره‌ی انتخاب خدمت مناسب، آماده‌سازی مدارک یا پرونده‌ی اعتباری با کارشناسان صندوق گفتگو کنید.</p>
          <ul>
            <li>جلسه‌ها در روزهای کاری برگزار می‌شود (پنجشنبه، جمعه و تعطیلات رسمی تعطیل است).</li>
            <li>جلسه حضوری یا تلفنی است؛ نوع آن را هنگام رزرو انتخاب می‌کنید.</li>
          </ul>
        </Card>
        <Banner tone="info">رزرو وقت در تقویم صندوق به‌زودی در همین صفحه فعال می‌شود. تا آن زمان <Link href="/tickets">درخواست پشتیبانی</Link> با موضوع «مشاوره» ثبت کنید.</Banner>
      </div>
    </Shell>
  );
}
