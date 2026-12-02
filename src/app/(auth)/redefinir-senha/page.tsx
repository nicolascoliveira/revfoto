import type { Metadata } from "next";
import { db } from "@/lib/db";
import {
  computePasswordFingerprint,
  verifyPasswordResetToken,
} from "@/lib/password-reset";
import { ResetPasswordForm } from "@/components/auth/reset-password-form";

export const metadata: Metadata = {
  title: "Redefinir senha",
};

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const params = await searchParams;
  const token = (params.token ?? "").trim();

  let initialTokenError: string | null = null;
  if (!token) {
    initialTokenError =
      "Link de redefinição ausente ou incompleto. Solicite um novo link abaixo.";
  } else {
    const verified = verifyPasswordResetToken(token);
    if (!verified.valid) {
      initialTokenError =
        verified.reason === "EXPIRED"
          ? "Este link de redefinição expirou (limite de 30 minutos). Solicite um novo link."
          : "Este link de redefinição é inválido. Solicite um novo link.";
    } else {
      const photographer = await db.photographer.findUnique({
        where: { id: verified.photographerId },
        select: { passwordHash: true, accountStatus: true },
      });
      if (!photographer || photographer.accountStatus === "SUSPENDED") {
        initialTokenError = "Este link de redefinição não está mais ativo.";
      } else if (
        computePasswordFingerprint(photographer.passwordHash) !== verified.pwdFp
      ) {
        initialTokenError =
          "Este link já foi utilizado ou substituído. Solicite um novo link caso precise alterar novamente.";
      }
    }
  }

  return (
    <ResetPasswordForm token={token} initialTokenError={initialTokenError} />
  );
}
