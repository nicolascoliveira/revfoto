import type { Metadata } from "next";
import { requireSuperAdminSession } from "@/lib/auth-session";
import { getAdminOverviewData } from "@/services/admin.service";
import { AdminOverviewClient } from "@/components/admin/admin-overview-client";

export const metadata: Metadata = {
  title: "Visão Global • Super Admin",
};

export const dynamic = "force-dynamic";

export default async function AdminOverviewPage() {
  await requireSuperAdminSession();
  const overviewData = await getAdminOverviewData();
  return <AdminOverviewClient initialData={overviewData} />;
}

