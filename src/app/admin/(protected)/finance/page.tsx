import type { Metadata } from "next";
import { requireSuperAdminSession } from "@/lib/auth-session";
import { getAdminFinanceData } from "@/services/admin.service";
import { AdminFinanceManager } from "@/components/admin/admin-finance-manager";

export const metadata: Metadata = {
  title: "Financeiro & Split • Super Admin",
};

export const dynamic = "force-dynamic";

export default async function AdminFinancePage() {
  await requireSuperAdminSession();
  const financeData = await getAdminFinanceData();
  return <AdminFinanceManager initialData={financeData} />;
}

