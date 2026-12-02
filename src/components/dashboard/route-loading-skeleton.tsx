import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

export type RouteLoadingVariant =
  | "overview"
  | "calendar"
  | "table"
  | "grid"
  | "workspace"
  | "settings";

const VARIANT_LABELS: Record<RouteLoadingVariant, string> = {
  overview: "Carregando visão geral e indicadores",
  calendar: "Carregando agenda e calendário do estúdio",
  table: "Carregando listagem do módulo",
  grid: "Carregando galerias de fotos",
  workspace: "Carregando área de trabalho da galeria",
  settings: "Carregando configurações do estúdio",
};

/**
 * Skeleton modular por segmento de rota para exibição imediata em navegações App Router.
 */
export function RouteLoadingSkeleton({
  variant = "overview",
}: {
  variant?: RouteLoadingVariant;
}) {
  return (
    <section
      role="status"
      aria-label={VARIANT_LABELS[variant]}
      className="space-y-6"
    >
      {/* Cabeçalho padrão do módulo */}
      <div className="flex flex-col gap-4 border-b border-border pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-2.5 max-w-xl">
          <Skeleton tone="subtle" className="h-4 w-36" />
          <Skeleton className="h-9 w-64 max-w-full rounded-xl" />
          <Skeleton tone="subtle" className="h-4 w-80 max-w-full" />
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Skeleton className="h-11 w-36 rounded-full" />
          {variant !== "settings" && (
            <Skeleton className="h-11 w-40 rounded-full" />
          )}
        </div>
      </div>

      {variant === "overview" && (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 4 }).map((_, index) => (
              <Card key={index}>
                <CardHeader className="pb-2">
                  <Skeleton tone="subtle" className="h-4 w-28" />
                </CardHeader>
                <CardContent className="space-y-2.5">
                  <Skeleton className="h-8 w-36 rounded-xl" />
                  <Skeleton tone="subtle" className="h-4 w-28" />
                </CardContent>
              </Card>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <Card className="lg:col-span-8">
              <CardHeader className="space-y-2">
                <Skeleton className="h-6 w-48" />
                <Skeleton tone="subtle" className="h-4 w-64 max-w-full" />
              </CardHeader>
              <CardContent>
                <Skeleton tone="subtle" className="h-60 w-full rounded-2xl" />
              </CardContent>
            </Card>

            <Card className="lg:col-span-4">
              <CardHeader className="space-y-2">
                <Skeleton className="h-6 w-40" />
                <Skeleton tone="subtle" className="h-4 w-48 max-w-full" />
              </CardHeader>
              <CardContent className="space-y-3">
                <Skeleton className="h-14 w-full rounded-2xl" />
                <Skeleton className="h-14 w-full rounded-2xl" />
                <Skeleton tone="subtle" className="h-14 w-full rounded-2xl" />
              </CardContent>
            </Card>
          </div>
        </>
      )}

      {variant === "calendar" && (
        <div className="grid gap-6 lg:grid-cols-12 items-start">
          <Card className="lg:col-span-6 xl:col-span-5">
            <CardHeader className="space-y-2">
              <Skeleton className="h-6 w-44" />
              <Skeleton tone="subtle" className="h-4 w-60 max-w-full" />
            </CardHeader>
            <CardContent className="space-y-4">
              <Skeleton tone="subtle" className="h-72 w-full rounded-2xl" />
              <div className="grid grid-cols-2 gap-2">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-4 w-32" />
              </div>
            </CardContent>
          </Card>

          <div className="space-y-6 lg:col-span-6 xl:col-span-7">
            <Card>
              <CardHeader className="space-y-2">
                <Skeleton tone="subtle" className="h-4 w-28" />
                <Skeleton className="h-7 w-64 max-w-full" />
              </CardHeader>
              <CardContent className="space-y-3">
                <Skeleton tone="subtle" className="h-20 w-full rounded-2xl" />
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="space-y-3">
                <Skeleton className="h-6 w-52" />
                <div className="flex flex-wrap gap-2">
                  <Skeleton className="h-8 w-20 rounded-full" />
                  <Skeleton className="h-8 w-24 rounded-full" />
                  <Skeleton className="h-8 w-28 rounded-full" />
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <Skeleton className="h-16 w-full rounded-2xl" />
                <Skeleton className="h-16 w-full rounded-2xl" />
                <Skeleton tone="subtle" className="h-16 w-full rounded-2xl" />
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {variant === "table" && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Skeleton className="h-11 w-72 max-w-full rounded-xl" />
            <div className="flex flex-wrap gap-2">
              <Skeleton className="h-9 w-24 rounded-full" />
              <Skeleton className="h-9 w-28 rounded-full" />
              <Skeleton className="h-9 w-24 rounded-full" />
            </div>
          </div>

          <div className="space-y-3">
            {Array.from({ length: 5 }).map((_, index) => (
              <Card key={index}>
                <CardContent className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="space-y-2 flex-1">
                    <div className="flex items-center gap-2">
                      <Skeleton className="h-5 w-48" />
                      <Skeleton tone="subtle" className="h-5 w-24 rounded-full" />
                    </div>
                    <Skeleton tone="subtle" className="h-4 w-72 max-w-full" />
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Skeleton className="h-9 w-24 rounded-full" />
                    <Skeleton tone="subtle" className="h-9 w-24 rounded-full" />
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </>
      )}

      {variant === "grid" && (
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, index) => (
            <Card key={index} className="overflow-hidden">
              <Skeleton tone="subtle" className="h-44 w-full rounded-none" />
              <CardHeader className="space-y-2">
                <Skeleton className="h-6 w-48" />
                <Skeleton tone="subtle" className="h-4 w-36" />
              </CardHeader>
              <CardContent className="space-y-2">
                <Skeleton tone="subtle" className="h-4 w-full" />
                <Skeleton className="h-10 w-full rounded-full" />
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {variant === "workspace" && (
        <>
          <div className="grid gap-4 md:grid-cols-4">
            {Array.from({ length: 4 }).map((_, index) => (
              <Card key={index}>
                <CardHeader className="pb-2">
                  <Skeleton tone="subtle" className="h-4 w-28" />
                  <Skeleton className="h-7 w-24" />
                </CardHeader>
                <CardContent>
                  <Skeleton tone="subtle" className="h-4 w-36" />
                </CardContent>
              </Card>
            ))}
          </div>

          <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
            {Array.from({ length: 8 }).map((_, index) => (
              <Skeleton
                key={index}
                tone="subtle"
                className="aspect-[4/3] w-full rounded-2xl"
              />
            ))}
          </div>
        </>
      )}

      {variant === "settings" && (
        <div className="grid gap-6 lg:grid-cols-2">
          {Array.from({ length: 4 }).map((_, index) => (
            <Card key={index}>
              <CardHeader className="space-y-2">
                <Skeleton className="h-6 w-52" />
                <Skeleton tone="subtle" className="h-4 w-72 max-w-full" />
              </CardHeader>
              <CardContent className="space-y-3">
                <Skeleton tone="subtle" className="h-11 w-full rounded-xl" />
                <Skeleton tone="subtle" className="h-11 w-full rounded-xl" />
                <Skeleton className="h-11 w-40 rounded-full" />
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </section>
  );
}
