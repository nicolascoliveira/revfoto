import { redirect } from "next/navigation";
import { auth } from "@/auth";

export default async function RootPage() {
  const session = await auth();

  if (session?.user?.role === "SUPER_ADMIN" && session.user.adminId) {
    redirect("/admin");
  }

  if (session?.user?.role === "PHOTOGRAPHER" && session.user.photographerId) {
    redirect("/dashboard");
  }

  redirect("/login");
}
