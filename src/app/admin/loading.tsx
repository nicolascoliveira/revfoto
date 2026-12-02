import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

/** Skeleton editorial exibido durante transições entre módulos administrativos. */
export default function AdminLoading() {
  return (
    <div
      className="space-y-6"
      aria-busy="true"
      aria-label="Carregando console administrativo"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-2">
          <Skeleton className="h-8 w-64 rounded-xl" />
          <Skeleton tone="subtle" className="h-4 w-80 max-w-full" />
        </div>
        <div className="flex gap-2">
          <Skeleton className="h-11 w-28 rounded-full" />
          <Skeleton className="h-11 w-28 rounded-full" />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <Card key={index}>
            <CardHeader className="pb-2">
              <Skeleton tone="subtle" className="h-4 w-32" />
            </CardHeader>
            <CardContent className="space-y-2">
              <Skeleton className="h-8 w-28 rounded-xl" />
              <Skeleton tone="subtle" className="h-4 w-36" />
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader className="space-y-2">
          <Skeleton className="h-6 w-52" />
          <Skeleton tone="subtle" className="h-4 w-72 max-w-full" />
        </CardHeader>
        <CardContent className="space-y-3">
          <Skeleton tone="subtle" className="h-12 w-full rounded-xl" />
          <Skeleton tone="subtle" className="h-12 w-full rounded-xl" />
          <Skeleton tone="subtle" className="h-12 w-full rounded-xl" />
          <Skeleton tone="subtle" className="h-12 w-full rounded-xl" />
        </CardContent>
      </Card>
    </div>
  );
}
