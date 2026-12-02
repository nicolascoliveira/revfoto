import type { Metadata } from "next";
import { requireSuperAdminSession } from "@/lib/auth-session";
import { getAdminInfrastructureAndMessagingData } from "@/services/admin.service";
import { AdminInfraManager } from "@/components/admin/admin-infra-manager";

export const metadata: Metadata = {
  title: "R2, Filas & Mensageria • Super Admin",
};

export const dynamic = "force-dynamic";

export default async function AdminInfrastructurePage() {
  await requireSuperAdminSession();
  const infraData = await getAdminInfrastructureAndMessagingData();
  return <AdminInfraManager initialData={infraData} />;
}

