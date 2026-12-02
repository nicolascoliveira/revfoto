import { RouteLoadingSkeleton } from "@/components/dashboard/route-loading-skeleton";

/** Skeleton editorial exibido durante transições de rotas autenticadas do estúdio. */
export default function DashboardLoading() {
  return <RouteLoadingSkeleton variant="overview" />;
}
