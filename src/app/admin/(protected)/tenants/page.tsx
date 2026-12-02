import type { Metadata } from "next";
import { requireSuperAdminSession } from "@/lib/auth-session";
import { ensurePlatformDefaults, listAdminTenants } from "@/services/admin.service";
import { AdminTenantsManager } from "@/components/admin/admin-tenants-manager";

export const metadata: Metadata = {
  title: "Estúdios Multi-Tenant • Super Admin",
};

export const dynamic = "force-dynamic";

export default async function AdminTenantsPage() {
  await requireSuperAdminSession();
  const [{ tenants }, defaults] = await Promise.all([
    listAdminTenants(),
    ensurePlatformDefaults(),
  ]);

  return (
    <AdminTenantsManager
      initialTenants={tenants}
      plans={defaults.plans}
      sandboxAllowed={process.env.NODE_ENV !== "production"}
    />
  );
}
