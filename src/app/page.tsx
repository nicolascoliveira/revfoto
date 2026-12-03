import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { StudioEntry } from "@/components/public-desktop/studio-entry";
import { parseConfiguredAdminOrigin } from "@/lib/admin-routing";

export default async function RootPage() {
  const session = await auth();

  if (session?.user?.role === "SUPER_ADMIN" && session.user.adminId) {
    const adminOrigin = parseConfiguredAdminOrigin();
    redirect(adminOrigin ?? "/admin");
  }

  if (session?.user?.role === "PHOTOGRAPHER" && session.user.photographerId) {
    redirect("/dashboard");
  }

  return <StudioEntry />;
}
