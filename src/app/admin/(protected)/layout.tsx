import { requireSuperAdminSession } from "@/lib/auth-session";
import { ensurePlatformDefaults } from "@/services/admin.service";
import { AdminShell } from "@/components/admin/admin-shell";

export const dynamic = "force-dynamic";

export default async function ProtectedAdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [admin, defaults] = await Promise.all([
    requireSuperAdminSession(),
    ensurePlatformDefaults(),
  ]);

  return (
    <AdminShell
      admin={{
        adminId: admin.adminId,
        name: admin.name,
        email: admin.email,
        twoFactorEnabled: admin.twoFactorEnabled,
      }}
      platformStatus={{
        platformName: defaults.config.platformName,
        maintenanceMode: defaults.config.maintenanceMode,
        allowPublicSignups: defaults.config.allowPublicSignups,
      }}
    >
      {children}
    </AdminShell>
  );
}

