import type { Metadata } from "next";
import { requireSuperAdminSession } from "@/lib/auth-session";
import { getAdminAuditAndSecurityData } from "@/services/admin.service";
import { AdminSecurityAuditClient } from "@/components/admin/admin-security-audit-client";

export const metadata: Metadata = {
  title: "Segurança & Auditoria • Super Admin",
};

export const dynamic = "force-dynamic";

export default async function AdminAuditPage() {
  const admin = await requireSuperAdminSession();
  const auditData = await getAdminAuditAndSecurityData(admin.adminId);
  return <AdminSecurityAuditClient initialData={auditData} />;
}

