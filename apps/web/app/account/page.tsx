"use client";
import { Banner, Card } from "@tp/ui";
import { Shell } from "@/components/Shell";
import { ProfileForm } from "@/components/ProfileForm";
import { useMe } from "@/lib/me";

/** Company facts used by the service rules (doc 09 S1). Only the organisation's admin can change them. */
export default function AccountPage() {
  const { org } = useMe();
  return (
    <Shell title="اطلاعات شرکت">
      <Card title={org?.legal_name}>
        {org?.my_role === "org_admin" ? <ProfileForm /> : <Banner tone="info">این اطلاعات را مدیر سازمان ویرایش می‌کند.</Banner>}
      </Card>
    </Shell>
  );
}
