import type { Metadata } from "next";
import { FinanceDashboard } from "@/components/finance/finance-dashboard";
import { requirePhotographerSession } from "@/lib/auth-session";
import { getPhotographerFinanceDashboard } from "@/services/payment.service";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Financeiro",
};

export default async function FinancePage() {
  const { photographerId } = await requirePhotographerSession();
  const snapshot = await getPhotographerFinanceDashboard(photographerId);

  return <FinanceDashboard initialSnapshot={snapshot} />;
}
