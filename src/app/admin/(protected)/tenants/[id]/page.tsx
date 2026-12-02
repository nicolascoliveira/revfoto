import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireSuperAdminSession } from "@/lib/auth-session";
import { getAdminTenantDetail } from "@/services/admin.service";
import { AdminTenantDetailClient } from "@/components/admin/admin-tenant-detail-client";

export const metadata: Metadata = {
  title: "Raio-X do Estúdio • Super Admin",
};

export const dynamic = "force-dynamic";

interface AdminTenantDetailPageProps {
  params: Promise<{ id: string }>;
}

export default async function AdminTenantDetailPage({
  params,
}: AdminTenantDetailPageProps) {
  await requireSuperAdminSession();
  const { id } = await params;
  const detail = await getAdminTenantDetail(id);

  if (!detail) {
    notFound();
  }

  return (
    <AdminTenantDetailClient
      initialDetail={detail}
      sandboxAllowed={process.env.NODE_ENV !== "production"}
    />
  );
}

