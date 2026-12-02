"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle, RotateCcw } from "lucide-react";

export default function DashboardOverviewError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Erro ao carregar /dashboard:", error);
  }, [error]);

  return (
    <div
      role="alert"
      className="mx-auto my-8 max-w-2xl rounded-[24px] border border-[#DDDDDD] bg-white p-8"
    >
      <div className="flex items-start gap-4">
        <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#111111] text-white">
          <AlertTriangle className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 space-y-2">
          <h1 className="text-[22px] font-bold text-[#111111]">
            Não foi possível carregar a visão geral
          </h1>
          <p className="text-[14px] leading-relaxed text-[#5B5B5B]">
            Ocorreu uma falha temporária ao consultar os indicadores e compromissos do estúdio.
            Seus dados permanecem preservados — tente recarregar esta tela.
          </p>
          {error.digest && (
            <p className="text-[12px] font-semibold text-[#5B5B5B]">
              Código de referência: {error.digest}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3 pt-3">
            <button
              type="button"
              onClick={reset}
              className="inline-flex h-[40px] cursor-pointer items-center gap-2 rounded-full bg-[#111111] px-5 text-[14px] font-semibold text-white transition-colors hover:bg-[#262626] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111]"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>Tentar novamente</span>
            </button>
            <Link
              href="/galleries"
              className="inline-flex h-[40px] items-center rounded-full border border-[#DDDDDD] bg-white px-5 text-[14px] font-semibold text-[#111111] transition-colors hover:bg-[#F5F5F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111]"
            >
              Abrir galerias ↗
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
