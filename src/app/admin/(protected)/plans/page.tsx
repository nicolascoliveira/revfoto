import type { Metadata } from "next";
import { requireSuperAdminSession } from "@/lib/auth-session";
import { ensurePlatformDefaults } from "@/services/admin.service";
import { AdminPlansManager } from "@/components/admin/admin-plans-manager";

export const metadata: Metadata = {
  title: "Planos & Governança • Super Admin",
};

export const dynamic = "force-dynamic";

export default async function AdminPlansPage() {
  await requireSuperAdminSession();
  const { plans, config } = await ensurePlatformDefaults();

  return <AdminPlansManager initialPlans={plans} initialConfig={config} />;
}

