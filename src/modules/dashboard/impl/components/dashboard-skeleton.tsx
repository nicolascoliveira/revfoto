import { Skeleton } from "@/components/ui/skeleton";

export function DashboardProductionSkeleton() {
  return (
    <div
      role="status"
      aria-label="Carregando visão geral do estúdio"
      className="space-y-6"
    >
      {/* Cabeçalho */}
      <div className="flex items-end justify-between gap-4">
        <div className="space-y-2">
          <Skeleton className="h-4 w-56 rounded-full bg-[#E2E2E2]" />
          <Skeleton className="h-9 w-48 rounded-xl bg-[#DCDCDC]" />
        </div>
        <Skeleton className="h-[42px] w-[153px] rounded-full bg-[#DCDCDC]" />
      </div>

      {/* Faixa semanal + controle Dia/Semana */}
      <div className="flex flex-wrap items-center gap-[14px]">
        <div className="flex h-[53px] w-full max-w-[500px] items-center justify-between rounded-full border border-[#DDDDDD] bg-white px-3">
          <Skeleton className="h-8 w-8 rounded-full bg-[#EAEAEA]" />
          <Skeleton className="h-8 w-16 rounded-full bg-[#EAEAEA]" />
          <Skeleton className="h-8 w-16 rounded-full bg-[#EAEAEA]" />
          <Skeleton className="h-8 w-16 rounded-full bg-[#D8D8D8]" />
          <Skeleton className="h-8 w-16 rounded-full bg-[#EAEAEA]" />
          <Skeleton className="h-8 w-16 rounded-full bg-[#EAEAEA]" />
          <Skeleton className="h-8 w-8 rounded-full bg-[#EAEAEA]" />
        </div>
        <Skeleton className="h-[34px] w-[144px] rounded-[10px] bg-[#E2E2E2]" />
      </div>

      {/* Grid principal: Agenda + Coluna 300px */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-h-[415px] rounded-[24px] border border-[#DDDDDD] bg-white p-[19px] space-y-5">
          <div className="flex items-start justify-between">
            <div className="space-y-2">
              <Skeleton className="h-6 w-40 bg-[#E2E2E2]" />
              <Skeleton className="h-4 w-44 bg-[#EAEAEA]" />
            </div>
            <Skeleton className="h-9 w-[140px] rounded-full bg-[#EAEAEA]" />
          </div>
          <div className="h-px bg-[#DDDDDD]" />
          <div className="space-y-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="flex items-center justify-between gap-4 py-2">
                <Skeleton className="h-5 w-14 bg-[#E2E2E2]" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-4 w-56 bg-[#E2E2E2]" />
                  <Skeleton className="h-3.5 w-40 bg-[#EEEEEE]" />
                </div>
                <Skeleton className="h-[34px] w-[108px] rounded-full bg-[#EAEAEA]" />
              </div>
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-4">
          <div className="h-[144px] rounded-[24px] bg-[#111111] p-[18px] space-y-3">
            <Skeleton className="h-3.5 w-24 bg-[#2C2C2C]" />
            <Skeleton className="h-6 w-40 bg-[#333333]" />
            <Skeleton className="h-4 w-28 bg-[#2C2C2C]" />
          </div>
          <div className="min-h-[255px] flex-1 rounded-[24px] border border-[#DDDDDD] bg-white p-[17px] space-y-4">
            <Skeleton className="h-6 w-36 bg-[#E2E2E2]" />
            <div className="space-y-4 pt-2 border-t border-[#DDDDDD]">
              <Skeleton className="h-10 w-full bg-[#EEEEEE]" />
              <Skeleton className="h-10 w-full bg-[#EEEEEE]" />
              <Skeleton className="h-10 w-full bg-[#EEEEEE]" />
            </div>
          </div>
        </div>
      </div>

      {/* Indicadores do mês */}
      <div className="space-y-3.5 pt-1">
        <Skeleton className="h-6 w-44 bg-[#E2E2E2]" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className={
                i === 3
                  ? "h-[124px] rounded-[24px] bg-[#111111] p-4 flex flex-col justify-between"
                  : "h-[124px] rounded-[24px] border border-[#DDDDDD] bg-white p-4 flex flex-col justify-between"
              }
            >
              <Skeleton
                className={
                  i === 3 ? "h-3.5 w-32 bg-[#2C2C2C]" : "h-3.5 w-32 bg-[#EAEAEA]"
                }
              />
              <Skeleton
                className={
                  i === 3 ? "h-7 w-28 bg-[#333333]" : "h-7 w-28 bg-[#E2E2E2]"
                }
              />
              <Skeleton
                className={
                  i === 3 ? "h-3 w-36 bg-[#2C2C2C]" : "h-3 w-36 bg-[#EEEEEE]"
                }
              />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
