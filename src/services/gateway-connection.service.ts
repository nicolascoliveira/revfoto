import type {
  GatewayConnectionStatus,
  PaymentProvider,
  Prisma,
} from "@prisma/client";
import { revalidatePath } from "next/cache";
import {
  getAsaasAccountStatus,
  isAsaasMasterConfigured,
  isSimulatedAsaasKey,
  mapAsaasKycStatusToConnectionStatus,
  type AsaasKycStatusDetails,
} from "@/lib/asaas";
import { decryptSecret, encryptSecret, maskSensitiveValue } from "@/lib/crypto";
import { withPhotographerDb, withServiceDb } from "@/lib/db";
import { withDistributedResourceLock } from "@/lib/idempotency";
import {
  exchangeMercadoPagoAuthorizationCode,
  getMercadoPagoUserProfile,
  isMercadoPagoConfigured,
  MercadoPagoApiError,
  refreshMercadoPagoAccessToken,
  revokeMercadoPagoAuthorization,
} from "@/lib/mercadopago";
import { PaymentServiceError } from "@/lib/payments/errors";
import { buildGatewayFeeComparison } from "@/lib/payments/fees";
import type { ResolvedGatewayContext } from "@/lib/payments/types";

const MP_REFRESH_BUFFER_MS = 15 * 60 * 1000;

function safeRevalidateGatewayPaths(): void {
  for (const path of ["/finance", "/finance/onboarding", "/settings", "/dashboard"]) {
    try {
      revalidatePath(path);
    } catch {
      // Silencioso em workers e testes sem contexto Next.js
    }
  }
}

export interface SanitizedGatewayConnectionItem {
  id: string;
  provider: PaymentProvider;
  isActive: boolean;
  status: GatewayConnectionStatus;
  externalAccountId: string | null;
  externalWalletId: string | null;
  externalEmail: string | null;
  hasCredential: boolean;
  maskedCredential: string;
  isSimulated: boolean;
  tokenExpiresAt: string | null;
  lastTokenRefreshAt: string | null;
  lastSyncedAt: string | null;
  connectedAt: string | null;
  disconnectedAt: string | null;
  rejectionReason: string | null;
  kycDetails: AsaasKycStatusDetails | null;
  openPendingTransactionsCount: number;
}

export interface PhotographerGatewayOverview {
  photographerId: string;
  activePaymentProvider: PaymentProvider | null;
  platformFeePercent: number;
  asaasMasterConfigured: boolean;
  mercadoPagoAppConfigured: boolean;
  pixKeyType: string | null;
  pixKey: string | null;
  asaas: SanitizedGatewayConnectionItem;
  mercadopago: SanitizedGatewayConnectionItem;
  feeComparison: ReturnType<typeof buildGatewayFeeComparison>;
}

function mapLegacyAsaasStatus(
  onboardingStatus: string | null | undefined
): GatewayConnectionStatus {
  switch ((onboardingStatus ?? "").toUpperCase()) {
    case "APPROVED":
      return "APPROVED";
    case "REJECTED":
      return "REJECTED";
    case "UNDER_REVIEW":
      return "UNDER_REVIEW";
    case "ACTION_REQUIRED":
      return "ACTION_REQUIRED";
    default:
      return "PENDING_KYC";
  }
}

function parseKycDetails(json: Prisma.JsonValue | null | undefined): AsaasKycStatusDetails | null {
  if (!json || typeof json !== "object" || Array.isArray(json)) {
    return null;
  }
  const obj = json as Record<string, unknown>;
  return {
    commercialInfo: String(obj.commercialInfo ?? "PENDING"),
    document: String(obj.document ?? "PENDING"),
    bankAccountInfo: String(obj.bankAccountInfo ?? "PENDING"),
    general: String(obj.general ?? "PENDING"),
  };
}

/**
 * Garante que o `access_token` OAuth2 do Mercado Pago seja renovado automaticamente
 * antes de expirar (buffer de 15 min), usando lock distribuído para evitar race condition
 * com `refresh_token` de uso único.
 */
export async function ensureValidMercadoPagoTokenForConnection(
  connectionId: string
): Promise<string> {
  return withDistributedResourceLock(
    `lock:mp_oauth_refresh:${connectionId}`,
    async () => {
      const conn = await withServiceDb((tx) =>
        tx.gatewayConnection.findUnique({
          where: { id: connectionId },
          select: {
            id: true,
            provider: true,
            status: true,
            accessTokenEncrypted: true,
            refreshTokenEncrypted: true,
            tokenExpiresAt: true,
          },
        })
      );

      if (!conn || conn.provider !== "MERCADOPAGO") {
        throw new PaymentServiceError(
          "Conexão Mercado Pago não encontrada.",
          404
        );
      }

      if (!conn.accessTokenEncrypted) {
        throw new PaymentServiceError(
          "Conta Mercado Pago não autorizada. Conecte novamente em Recebimentos.",
          400
        );
      }

      const currentAccessToken = decryptSecret(conn.accessTokenEncrypted);
      if (currentAccessToken.startsWith("TEST_LOCAL_SIM_")) {
        return currentAccessToken;
      }

      if (!conn.tokenExpiresAt && !conn.refreshTokenEncrypted) {
        return currentAccessToken;
      }

      const expiresAtMs = conn.tokenExpiresAt ? conn.tokenExpiresAt.getTime() : 0;
      const needsRefresh =
        !expiresAtMs || Date.now() >= expiresAtMs - MP_REFRESH_BUFFER_MS;

      if (!needsRefresh) {
        return currentAccessToken;
      }

      if (!conn.refreshTokenEncrypted) {
        await withServiceDb((tx) =>
          tx.gatewayConnection.update({
            where: { id: conn.id },
            data: {
              status: "ACTION_REQUIRED",
              rejectionReason:
                "Token de atualização ausente. Reconecte sua conta Mercado Pago.",
            },
          })
        );
        throw new PaymentServiceError(
          "Autorização do Mercado Pago expirada. Reconecte a conta nas configurações financeiras.",
          401
        );
      }

      const currentRefreshToken = decryptSecret(conn.refreshTokenEncrypted);

      try {
        const refreshed = await refreshMercadoPagoAccessToken(currentRefreshToken);
        const now = new Date();
        const expiresInSec = Math.max(60, Number(refreshed.expires_in ?? 21600));
        const nextExpiresAt = new Date(now.getTime() + expiresInSec * 1000);
        const nextEncryptedAccess = encryptSecret(refreshed.access_token);
        const nextEncryptedRefresh = refreshed.refresh_token
          ? encryptSecret(refreshed.refresh_token)
          : conn.refreshTokenEncrypted;

        await withServiceDb((tx) =>
          tx.gatewayConnection.update({
            where: { id: conn.id },
            data: {
              accessTokenEncrypted: nextEncryptedAccess,
              refreshTokenEncrypted: nextEncryptedRefresh,
              tokenExpiresAt: nextExpiresAt,
              lastTokenRefreshAt: now,
              lastSyncedAt: now,
              status: "APPROVED",
              rejectionReason: null,
              oauthScope: refreshed.scope ?? undefined,
            },
          })
        );

        return refreshed.access_token;
      } catch (error) {
        const isRevoked =
          error instanceof MercadoPagoApiError &&
          (error.status === 400 || error.status === 401);

        if (isRevoked) {
          await withServiceDb((tx) =>
            tx.gatewayConnection.update({
              where: { id: conn.id },
              data: {
                status: "ACTION_REQUIRED",
                rejectionReason:
                  "A autorização OAuth2 foi revogada ou expirou no Mercado Pago. Clique em Conectar novamente.",
              },
            })
          );
          throw new PaymentServiceError(
            "Sua conexão com o Mercado Pago expirou ou foi revogada. Reconecte nas configurações financeiras.",
            401
          );
        }

        throw error;
      }
    }
  );
}

/**
 * Resolve o gateway ATIVO do fotógrafo para emissão de NOVAS cobranças.
 * Se houver `GatewayConnection` ativa, usa-a (renovando OAuth do MP automaticamente se necessário).
 * Mantém compatibilidade automática com fixtures/registros legados direto em `Photographer`.
 */
export async function resolveActiveGatewayContext(
  photographerId: string
): Promise<ResolvedGatewayContext> {
  const [photographer, activeConnection] = await withServiceDb(async (tx) => {
    const ph = await tx.photographer.findUnique({
      where: { id: photographerId },
      select: {
        id: true,
        activePaymentProvider: true,
        asaasAccountId: true,
        asaasWalletId: true,
        asaasApiKeyEncrypted: true,
        asaasOnboardingStatus: true,
        pixKey: true,
        pixKeyType: true,
      },
    });
    const conn = await tx.gatewayConnection.findFirst({
      where: { photographerId, isActive: true },
    });
    return [ph, conn] as const;
  });

  if (!photographer) {
    throw new PaymentServiceError("Fotógrafo não encontrado.", 404);
  }

  if (activeConnection) {
    if (activeConnection.provider === "MERCADOPAGO") {
      if (
        !activeConnection.accessTokenEncrypted ||
        activeConnection.status === "DISCONNECTED" ||
        activeConnection.status === "REJECTED"
      ) {
        return {
          configured: false,
          provider: "MERCADOPAGO",
          connectionId: activeConnection.id,
          status: activeConnection.status,
          credential: null,
          externalAccountId: activeConnection.externalAccountId,
          externalWalletId: null,
          pixKey: photographer.pixKey,
          pixKeyType: photographer.pixKeyType,
          simulated: false,
        };
      }

      const validToken = await ensureValidMercadoPagoTokenForConnection(
        activeConnection.id
      );

      return {
        configured: true,
        provider: "MERCADOPAGO",
        connectionId: activeConnection.id,
        status: "APPROVED",
        credential: validToken,
        externalAccountId: activeConnection.externalAccountId,
        externalWalletId: null,
        pixKey: photographer.pixKey,
        pixKeyType: photographer.pixKeyType,
        simulated: validToken.startsWith("TEST_LOCAL_SIM_"),
      };
    }

    // ASAAS via GatewayConnection
    if (
      !activeConnection.apiKeyEncrypted ||
      activeConnection.status === "DISCONNECTED" ||
      activeConnection.status === "REJECTED"
    ) {
      return {
        configured: false,
        provider: "ASAAS",
        connectionId: activeConnection.id,
        status: activeConnection.status,
        credential: null,
        externalAccountId: activeConnection.externalAccountId,
        externalWalletId: activeConnection.externalWalletId,
        pixKey: photographer.pixKey,
        pixKeyType: photographer.pixKeyType,
        simulated: false,
      };
    }

    const decryptedKey = decryptSecret(activeConnection.apiKeyEncrypted);
    return {
      configured: true,
      provider: "ASAAS",
      connectionId: activeConnection.id,
      status: activeConnection.status,
      credential: decryptedKey,
      externalAccountId: activeConnection.externalAccountId,
      externalWalletId: activeConnection.externalWalletId,
      pixKey: photographer.pixKey,
      pixKeyType: photographer.pixKeyType,
      simulated: isSimulatedAsaasKey(decryptedKey),
    };
  }

  // Fallback legado (ex.: registros ou fixtures de teste criados direto em Photographer)
  if (photographer.asaasApiKeyEncrypted) {
    const decrypted = decryptSecret(photographer.asaasApiKeyEncrypted);
    return {
      configured: true,
      provider: "ASAAS",
      connectionId: null,
      status: mapLegacyAsaasStatus(photographer.asaasOnboardingStatus),
      credential: decrypted,
      externalAccountId: photographer.asaasAccountId,
      externalWalletId: photographer.asaasWalletId,
      pixKey: photographer.pixKey,
      pixKeyType: photographer.pixKeyType,
      simulated: isSimulatedAsaasKey(decrypted),
      legacyFallback: true,
    };
  }

  return {
    configured: false,
    provider: photographer.activePaymentProvider ?? "MERCADOPAGO",
    connectionId: null,
    status: "NOT_CONNECTED",
    credential: null,
    externalAccountId: null,
    externalWalletId: null,
    pixKey: photographer.pixKey,
    pixKeyType: photographer.pixKeyType,
    simulated: true,
  };
}

/**
 * Resolve o gateway específico de uma `PaymentTransaction` já existente
 * (mantém liquidação/webhooks de cobranças antigas funcionando mesmo após troca de provedor).
 */
export async function resolveGatewayContextForTransaction(params: {
  photographerId: string;
  gatewayProvider?: PaymentProvider | null;
  gatewayConnectionId?: string | null;
}): Promise<ResolvedGatewayContext> {
  const provider: PaymentProvider = params.gatewayProvider ?? "ASAAS";

  const [photographer, connection] = await withServiceDb(async (tx) => {
    const ph = await tx.photographer.findUnique({
      where: { id: params.photographerId },
      select: {
        asaasAccountId: true,
        asaasWalletId: true,
        asaasApiKeyEncrypted: true,
        asaasOnboardingStatus: true,
        pixKey: true,
        pixKeyType: true,
      },
    });
    const conn = params.gatewayConnectionId
      ? await tx.gatewayConnection.findUnique({
          where: { id: params.gatewayConnectionId },
        })
      : await tx.gatewayConnection.findUnique({
          where: {
            photographerId_provider: {
              photographerId: params.photographerId,
              provider,
            },
          },
        });
    return [ph, conn] as const;
  });

  if (!photographer) {
    throw new PaymentServiceError("Fotógrafo não encontrado.", 404);
  }

  if (provider === "MERCADOPAGO") {
    if (!connection || !connection.accessTokenEncrypted) {
      return {
        configured: false,
        provider: "MERCADOPAGO",
        connectionId: connection?.id ?? null,
        status: connection?.status ?? "DISCONNECTED",
        credential: null,
        externalAccountId: connection?.externalAccountId ?? null,
        externalWalletId: null,
        pixKey: photographer.pixKey,
        pixKeyType: photographer.pixKeyType,
        simulated: false,
      };
    }

    const token = await ensureValidMercadoPagoTokenForConnection(connection.id);
    return {
      configured: true,
      provider: "MERCADOPAGO",
      connectionId: connection.id,
      status: connection.status,
      credential: token,
      externalAccountId: connection.externalAccountId,
      externalWalletId: null,
      pixKey: photographer.pixKey,
      pixKeyType: photographer.pixKeyType,
      simulated: token.startsWith("TEST_LOCAL_SIM_"),
    };
  }

  // ASAAS
  const apiKeyEnc =
    connection?.apiKeyEncrypted ?? photographer.asaasApiKeyEncrypted;
  if (!apiKeyEnc) {
    return {
      configured: false,
      provider: "ASAAS",
      connectionId: connection?.id ?? null,
      status: connection?.status ?? "NOT_CONNECTED",
      credential: null,
      externalAccountId:
        connection?.externalAccountId ?? photographer.asaasAccountId,
      externalWalletId:
        connection?.externalWalletId ?? photographer.asaasWalletId,
      pixKey: photographer.pixKey,
      pixKeyType: photographer.pixKeyType,
      simulated: false,
    };
  }

  const decrypted = decryptSecret(apiKeyEnc);
  return {
    configured: true,
    provider: "ASAAS",
    connectionId: connection?.id ?? null,
    status:
      connection?.status ??
      mapLegacyAsaasStatus(photographer.asaasOnboardingStatus),
    credential: decrypted,
    externalAccountId:
      connection?.externalAccountId ?? photographer.asaasAccountId,
    externalWalletId:
      connection?.externalWalletId ?? photographer.asaasWalletId,
    pixKey: photographer.pixKey,
    pixKeyType: photographer.pixKeyType,
    simulated: isSimulatedAsaasKey(decrypted),
    legacyFallback: !connection,
  };
}

/**
 * Retorna visão sanitizada das conexões de pagamento do fotógrafo autenticado.
 * Utiliza `withPhotographerDb` para reforçar isolamento multi-tenant via RLS e NUNCA seleciona tokens/chaves em DTO público.
 */
export async function getPhotographerGatewayOverview(
  photographerId: string
): Promise<PhotographerGatewayOverview> {
  // Consulta isolada por RLS de tenant + flags/máscaras em SERVICE em paralelo
  const [rlsSnapshot, secretFlags] = await Promise.all([
    withPhotographerDb(photographerId, async (tx) => {
      const [photographer, connections, pendingByProvider] = await Promise.all([
        tx.photographer.findUnique({
          where: { id: photographerId },
          select: {
            id: true,
            email: true,
            platformFeePercent: true,
            activePaymentProvider: true,
            asaasAccountId: true,
            asaasWalletId: true,
            asaasOnboardingStatus: true,
            pixKeyType: true,
            pixKey: true,
          },
        }),
        tx.gatewayConnection.findMany({
          where: { photographerId },
          select: {
            id: true,
            provider: true,
            isActive: true,
            status: true,
            externalAccountId: true,
            externalWalletId: true,
            externalEmail: true,
            tokenExpiresAt: true,
            lastTokenRefreshAt: true,
            lastSyncedAt: true,
            connectedAt: true,
            disconnectedAt: true,
            rejectionReason: true,
            kycStatusDetailsJson: true,
          },
        }),
        tx.paymentTransaction.groupBy({
          by: ["gatewayProvider"],
          where: {
            photographerId,
            status: { in: ["PENDING", "OVERDUE"] },
          },
          _count: { _all: true },
        }),
      ]);

      return { photographer, connections, pendingByProvider };
    }),
    // Lê apenas flags/máscaras em contexto SERVICE para não retornar ciphertext bruto ao front
    withServiceDb(async (tx) => {
      const [phSecret, connSecrets] = await Promise.all([
        tx.photographer.findUnique({
          where: { id: photographerId },
          select: { asaasApiKeyEncrypted: true },
        }),
        tx.gatewayConnection.findMany({
          where: { photographerId },
          select: {
            provider: true,
            apiKeyEncrypted: true,
            accessTokenEncrypted: true,
          },
        }),
      ]);
      return { phSecret, connSecrets };
    }),
  ]);

  if (!rlsSnapshot.photographer) {
    throw new PaymentServiceError("Fotógrafo não encontrado.", 404);
  }

  const pendingCounts = new Map<PaymentProvider, number>();
  for (const row of rlsSnapshot.pendingByProvider) {
    if (row.gatewayProvider) {
      pendingCounts.set(row.gatewayProvider, row._count._all);
    }
  }

  const asaasConn = rlsSnapshot.connections.find((c) => c.provider === "ASAAS");
  const mpConn = rlsSnapshot.connections.find((c) => c.provider === "MERCADOPAGO");

  const asaasSecretEnc =
    secretFlags.connSecrets.find((c) => c.provider === "ASAAS")?.apiKeyEncrypted ??
    secretFlags.phSecret?.asaasApiKeyEncrypted ??
    null;
  const mpSecretEnc =
    secretFlags.connSecrets.find((c) => c.provider === "MERCADOPAGO")
      ?.accessTokenEncrypted ?? null;

  let asaasMasked = "Não configurada";
  let asaasSimulated = false;
  if (asaasSecretEnc) {
    try {
      const plain = decryptSecret(asaasSecretEnc);
      asaasMasked = maskSensitiveValue(plain);
      asaasSimulated = isSimulatedAsaasKey(plain);
    } catch {
      asaasMasked = "Chave configurada";
    }
  }

  let mpMasked = "Não conectado";
  let mpSimulated = false;
  if (mpSecretEnc) {
    try {
      const plain = decryptSecret(mpSecretEnc);
      mpMasked = maskSensitiveValue(plain);
      mpSimulated = plain.startsWith("TEST_LOCAL_SIM_");
    } catch {
      mpMasked = "Token OAuth2 ativo";
    }
  }

  const legacyAsaasActive =
    !asaasConn && !mpConn && Boolean(secretFlags.phSecret?.asaasApiKeyEncrypted);

  const effectiveActiveProvider: PaymentProvider | null =
    rlsSnapshot.connections.find((c) => c.isActive)?.provider ??
    rlsSnapshot.photographer.activePaymentProvider ??
    (legacyAsaasActive ? "ASAAS" : null);

  const asaasItem: SanitizedGatewayConnectionItem = {
    id: asaasConn?.id ?? `legacy_asaas_${photographerId}`,
    provider: "ASAAS",
    isActive: asaasConn ? asaasConn.isActive : legacyAsaasActive,
    status: asaasConn
      ? asaasConn.status
      : rlsSnapshot.photographer.asaasAccountId || asaasSecretEnc
        ? mapLegacyAsaasStatus(rlsSnapshot.photographer.asaasOnboardingStatus)
        : "NOT_CONNECTED",
    externalAccountId:
      asaasConn?.externalAccountId ?? rlsSnapshot.photographer.asaasAccountId,
    externalWalletId:
      asaasConn?.externalWalletId ?? rlsSnapshot.photographer.asaasWalletId,
    externalEmail: asaasConn?.externalEmail ?? rlsSnapshot.photographer.email,
    hasCredential: Boolean(asaasSecretEnc),
    maskedCredential: asaasMasked,
    isSimulated: asaasSimulated,
    tokenExpiresAt: null,
    lastTokenRefreshAt: null,
    lastSyncedAt: asaasConn?.lastSyncedAt
      ? asaasConn.lastSyncedAt.toISOString()
      : null,
    connectedAt: asaasConn?.connectedAt
      ? asaasConn.connectedAt.toISOString()
      : null,
    disconnectedAt: asaasConn?.disconnectedAt
      ? asaasConn.disconnectedAt.toISOString()
      : null,
    rejectionReason: asaasConn?.rejectionReason ?? null,
    kycDetails: parseKycDetails(asaasConn?.kycStatusDetailsJson),
    openPendingTransactionsCount: pendingCounts.get("ASAAS") ?? 0,
  };

  const mpItem: SanitizedGatewayConnectionItem = {
    id: mpConn?.id ?? `pending_mp_${photographerId}`,
    provider: "MERCADOPAGO",
    isActive: Boolean(mpConn?.isActive),
    status: mpConn?.status ?? "NOT_CONNECTED",
    externalAccountId: mpConn?.externalAccountId ?? null,
    externalWalletId: null,
    externalEmail: mpConn?.externalEmail ?? null,
    hasCredential: Boolean(mpSecretEnc),
    maskedCredential: mpMasked,
    isSimulated: mpSimulated,
    tokenExpiresAt: mpConn?.tokenExpiresAt
      ? mpConn.tokenExpiresAt.toISOString()
      : null,
    lastTokenRefreshAt: mpConn?.lastTokenRefreshAt
      ? mpConn.lastTokenRefreshAt.toISOString()
      : null,
    lastSyncedAt: mpConn?.lastSyncedAt ? mpConn.lastSyncedAt.toISOString() : null,
    connectedAt: mpConn?.connectedAt ? mpConn.connectedAt.toISOString() : null,
    disconnectedAt: mpConn?.disconnectedAt
      ? mpConn.disconnectedAt.toISOString()
      : null,
    rejectionReason: mpConn?.rejectionReason ?? null,
    kycDetails: null,
    openPendingTransactionsCount: pendingCounts.get("MERCADOPAGO") ?? 0,
  };

  const feePct = Number(rlsSnapshot.photographer.platformFeePercent);

  return {
    photographerId,
    activePaymentProvider: effectiveActiveProvider,
    platformFeePercent: feePct,
    asaasMasterConfigured: isAsaasMasterConfigured(),
    mercadoPagoAppConfigured: isMercadoPagoConfigured(),
    pixKeyType: rlsSnapshot.photographer.pixKeyType,
    pixKey: rlsSnapshot.photographer.pixKey,
    asaas: asaasItem,
    mercadopago: mpItem,
    feeComparison: buildGatewayFeeComparison(500, feePct),
  };
}

/**
 * Conclui o callback OAuth2 do Mercado Pago: troca `code` por tokens, busca dados públicos do vendedor,
 * armazena credenciais criptografadas e ativa Mercado Pago como provedor único ativo sem quebrar cobranças antigas.
 */
export async function connectMercadoPagoAccountFromOAuth(params: {
  photographerId: string;
  code: string;
  redirectUri: string;
}): Promise<SanitizedGatewayConnectionItem> {
  const tokenRes = await exchangeMercadoPagoAuthorizationCode({
    code: params.code,
    redirectUri: params.redirectUri,
  });

  let userEmail: string | null = null;
  let externalUserId =
    tokenRes.user_id !== undefined ? String(tokenRes.user_id) : null;

  try {
    const profile = await getMercadoPagoUserProfile(tokenRes.access_token);
    if (profile.id) externalUserId = profile.id;
    userEmail = profile.email ?? null;
  } catch {
    // Segue mesmo se /users/me oscilar, usando user_id do próprio token OAuth2
  }

  const now = new Date();
  const expiresInSec = Math.max(60, Number(tokenRes.expires_in ?? 21600));
  const tokenExpiresAt = new Date(now.getTime() + expiresInSec * 1000);
  const refreshExpiresAt = new Date(now.getTime() + 180 * 24 * 60 * 60 * 1000);

  const encryptedAccess = encryptSecret(tokenRes.access_token);
  const encryptedRefresh = encryptSecret(tokenRes.refresh_token);

  const saved = await withServiceDb(async (tx) => {
    await tx.$executeRaw`SELECT id FROM "Photographer" WHERE id = ${params.photographerId} FOR UPDATE`;

    // Desativa Asaas para novas cobranças mantendo credenciais retidas para conciliar cobranças já emitidas
    await tx.gatewayConnection.updateMany({
      where: {
        photographerId: params.photographerId,
        provider: { not: "MERCADOPAGO" },
        isActive: true,
      },
      data: { isActive: false },
    });

    const conn = await tx.gatewayConnection.upsert({
      where: {
        photographerId_provider: {
          photographerId: params.photographerId,
          provider: "MERCADOPAGO",
        },
      },
      create: {
        photographerId: params.photographerId,
        provider: "MERCADOPAGO",
        isActive: true,
        status: "APPROVED",
        externalAccountId: externalUserId,
        externalEmail: userEmail,
        externalPublicKey: tokenRes.public_key ?? null,
        accessTokenEncrypted: encryptedAccess,
        refreshTokenEncrypted: encryptedRefresh,
        tokenExpiresAt,
        refreshTokenExpiresAt: refreshExpiresAt,
        lastTokenRefreshAt: now,
        oauthScope: tokenRes.scope ?? null,
        rejectionReason: null,
        connectedAt: now,
        disconnectedAt: null,
        lastSyncedAt: now,
      },
      update: {
        isActive: true,
        status: "APPROVED",
        externalAccountId: externalUserId,
        externalEmail: userEmail ?? undefined,
        externalPublicKey: tokenRes.public_key ?? undefined,
        accessTokenEncrypted: encryptedAccess,
        refreshTokenEncrypted: encryptedRefresh,
        tokenExpiresAt,
        refreshTokenExpiresAt: refreshExpiresAt,
        lastTokenRefreshAt: now,
        oauthScope: tokenRes.scope ?? undefined,
        rejectionReason: null,
        connectedAt: now,
        disconnectedAt: null,
        lastSyncedAt: now,
      },
    });

    await tx.photographer.update({
      where: { id: params.photographerId },
      data: { activePaymentProvider: "MERCADOPAGO" },
    });

    return conn;
  });

  safeRevalidateGatewayPaths();

  return {
    id: saved.id,
    provider: "MERCADOPAGO",
    isActive: true,
    status: "APPROVED",
    externalAccountId: saved.externalAccountId,
    externalWalletId: null,
    externalEmail: saved.externalEmail,
    hasCredential: true,
    maskedCredential: maskSensitiveValue(tokenRes.access_token),
    isSimulated: tokenRes.access_token.startsWith("TEST_LOCAL_SIM_"),
    tokenExpiresAt: saved.tokenExpiresAt?.toISOString() ?? null,
    lastTokenRefreshAt: saved.lastTokenRefreshAt?.toISOString() ?? null,
    lastSyncedAt: saved.lastSyncedAt?.toISOString() ?? null,
    connectedAt: saved.connectedAt?.toISOString() ?? null,
    disconnectedAt: null,
    rejectionReason: null,
    kycDetails: null,
    openPendingTransactionsCount: 0,
  };
}

/**
 * Conecta a conta Mercado Pago diretamente via Access Token (produção/teste) ou modo Sandbox Local,
 * validando na API `/users/me` quando real e salvando token cifrado no banco.
 */
export async function connectMercadoPagoByAccessToken(params: {
  photographerId: string;
  accessToken: string;
  publicKey?: string | null;
  email?: string | null;
}): Promise<SanitizedGatewayConnectionItem> {
  const accessToken = params.accessToken.trim();
  if (!accessToken || accessToken.length < 16) {
    throw new PaymentServiceError(
      "Informe um Access Token válido do Mercado Pago (APP_USR-... ou TEST-...).",
      400
    );
  }

  if (accessToken.startsWith("TEST_LOCAL_SIM_")) {
    throw new PaymentServiceError(
      "Tokens simulados não são permitidos. Utilize uma credencial real do Mercado Pago (APP_USR-...).",
      400
    );
  }

  if (process.env.NODE_ENV === "production" && accessToken.startsWith("TEST-")) {
    throw new PaymentServiceError(
      "Credenciais de teste (TEST-) do Mercado Pago não são permitidas em produção.",
      400
    );
  }

  let externalUserId: string | null = null;
  let userEmail: string | null = params.email ?? null;

  try {
    const profile = await getMercadoPagoUserProfile(accessToken);
    externalUserId = profile.id || null;
    userEmail = profile.email ?? params.email ?? null;
  } catch (error) {
    if (error instanceof MercadoPagoApiError) {
      throw new PaymentServiceError(
        "Access Token recusado pelo Mercado Pago. Copie o Access Token em Suas Integrações > Credenciais no painel do Mercado Pago.",
        400
      );
    }
    throw error;
  }

  const now = new Date();
  const encryptedAccess = encryptSecret(accessToken);
  const cleanedPublicKey = params.publicKey?.trim() || null;

  const saved = await withServiceDb(async (tx) => {
    await tx.$executeRaw`SELECT id FROM "Photographer" WHERE id = ${params.photographerId} FOR UPDATE`;

    await tx.gatewayConnection.updateMany({
      where: {
        photographerId: params.photographerId,
        provider: { not: "MERCADOPAGO" },
        isActive: true,
      },
      data: { isActive: false },
    });

    const conn = await tx.gatewayConnection.upsert({
      where: {
        photographerId_provider: {
          photographerId: params.photographerId,
          provider: "MERCADOPAGO",
        },
      },
      create: {
        photographerId: params.photographerId,
        provider: "MERCADOPAGO",
        isActive: true,
        status: "APPROVED",
        externalAccountId: externalUserId,
        externalEmail: userEmail,
        externalPublicKey: cleanedPublicKey,
        accessTokenEncrypted: encryptedAccess,
        refreshTokenEncrypted: null,
        tokenExpiresAt: null,
        refreshTokenExpiresAt: null,
        oauthScope: "direct_access_token",
        rejectionReason: null,
        connectedAt: now,
        disconnectedAt: null,
        lastSyncedAt: now,
      },
      update: {
        isActive: true,
        status: "APPROVED",
        externalAccountId: externalUserId,
        externalEmail: userEmail ?? undefined,
        externalPublicKey: cleanedPublicKey ?? undefined,
        accessTokenEncrypted: encryptedAccess,
        refreshTokenEncrypted: null,
        tokenExpiresAt: null,
        refreshTokenExpiresAt: null,
        oauthScope: "direct_access_token",
        rejectionReason: null,
        connectedAt: now,
        disconnectedAt: null,
        lastSyncedAt: now,
      },
    });

    await tx.photographer.update({
      where: { id: params.photographerId },
      data: { activePaymentProvider: "MERCADOPAGO" },
    });

    return conn;
  });

  safeRevalidateGatewayPaths();

  return {
    id: saved.id,
    provider: "MERCADOPAGO",
    isActive: true,
    status: "APPROVED",
    externalAccountId: saved.externalAccountId,
    externalWalletId: null,
    externalEmail: saved.externalEmail,
    hasCredential: true,
    maskedCredential: maskSensitiveValue(accessToken),
    isSimulated: false,
    tokenExpiresAt: null,
    lastTokenRefreshAt: null,
    lastSyncedAt: saved.lastSyncedAt?.toISOString() ?? null,
    connectedAt: saved.connectedAt?.toISOString() ?? null,
    disconnectedAt: null,
    rejectionReason: null,
    kycDetails: null,
    openPendingTransactionsCount: 0,
  };
}

/**
 * Alterna com segurança o provedor de recebimento ativo do estúdio (Asaas <-> Mercado Pago).
 * Garante no banco (índice único parcial `isActive = true`) apenas 1 provedor ativo e mantém
 * credenciais do provedor anterior preservadas para liquidar cobranças já em andamento.
 */
export async function switchActivePaymentProvider(
  photographerId: string,
  targetProvider: PaymentProvider
): Promise<{
  activePaymentProvider: PaymentProvider;
  retainedOpenChargesOnPreviousProvider: number;
}> {
  const result = await withServiceDb(async (tx) => {
    await tx.$executeRaw`SELECT id FROM "Photographer" WHERE id = ${photographerId} FOR UPDATE`;

    const [photographer, targetConn, otherOpenCount] = await Promise.all([
      tx.photographer.findUnique({
        where: { id: photographerId },
        select: {
          id: true,
          email: true,
          asaasAccountId: true,
          asaasWalletId: true,
          asaasApiKeyEncrypted: true,
          asaasOnboardingStatus: true,
          asaasOnboardingIdempotencyKey: true,
        },
      }),
      tx.gatewayConnection.findUnique({
        where: {
          photographerId_provider: {
            photographerId,
            provider: targetProvider,
          },
        },
      }),
      tx.paymentTransaction.count({
        where: {
          photographerId,
          gatewayProvider: { not: targetProvider },
          status: { in: ["PENDING", "OVERDUE"] },
        },
      }),
    ]);

    if (!photographer) {
      throw new PaymentServiceError("Fotógrafo não encontrado.", 404);
    }

    if (targetProvider === "MERCADOPAGO") {
      if (
        !targetConn ||
        !targetConn.accessTokenEncrypted ||
        targetConn.status === "DISCONNECTED" ||
        targetConn.status === "REJECTED"
      ) {
        throw new PaymentServiceError(
          "Conecte primeiro sua conta do Mercado Pago via OAuth2 antes de ativá-la.",
          400
        );
      }
    } else {
      const hasAsaasCred =
        Boolean(targetConn?.apiKeyEncrypted) ||
        Boolean(photographer.asaasApiKeyEncrypted);
      if (!hasAsaasCred) {
        throw new PaymentServiceError(
          "Conclua primeiro o cadastro da sua subconta Asaas antes de ativá-la.",
          400
        );
      }
      if (
        targetConn?.status === "REJECTED" ||
        photographer.asaasOnboardingStatus === "REJECTED"
      ) {
        throw new PaymentServiceError(
          "Subconta Asaas com cadastro rejeitado. Regularize antes de ativar.",
          400
        );
      }
    }

    await tx.gatewayConnection.updateMany({
      where: {
        photographerId,
        provider: { not: targetProvider },
        isActive: true,
      },
      data: { isActive: false },
    });

    if (targetConn) {
      await tx.gatewayConnection.update({
        where: { id: targetConn.id },
        data: { isActive: true },
      });
    } else if (targetProvider === "ASAAS" && photographer.asaasApiKeyEncrypted) {
      await tx.gatewayConnection.create({
        data: {
          photographerId,
          provider: "ASAAS",
          isActive: true,
          status: mapLegacyAsaasStatus(photographer.asaasOnboardingStatus),
          externalAccountId: photographer.asaasAccountId,
          externalWalletId: photographer.asaasWalletId,
          externalEmail: photographer.email,
          apiKeyEncrypted: photographer.asaasApiKeyEncrypted,
          onboardingIdempotencyKey: photographer.asaasOnboardingIdempotencyKey,
          connectedAt: new Date(),
        },
      });
    }

    await tx.photographer.update({
      where: { id: photographerId },
      data: { activePaymentProvider: targetProvider },
    });

    return {
      activePaymentProvider: targetProvider,
      retainedOpenChargesOnPreviousProvider: otherOpenCount,
    };
  });

  safeRevalidateGatewayPaths();
  return result;
}

/**
 * Desconecta e revoga com segurança a conta Mercado Pago, zerando tokens cifrados do banco.
 * Impede remoção silenciosa caso exista outra configuração — se houver cobranças pendentes,
 * registra o alerta e orienta reativação ou migração para Asaas.
 */
export async function disconnectMercadoPagoAccount(
  photographerId: string
): Promise<{
  disconnected: true;
  openPendingTransactionsCount: number;
  fallbackActivatedProvider: PaymentProvider | null;
}> {
  const conn = await withServiceDb((tx) =>
    tx.gatewayConnection.findUnique({
      where: {
        photographerId_provider: {
          photographerId,
          provider: "MERCADOPAGO",
        },
      },
      select: {
        id: true,
        externalAccountId: true,
        accessTokenEncrypted: true,
        isActive: true,
      },
    })
  );

  if (conn?.accessTokenEncrypted) {
    try {
      const plainToken = decryptSecret(conn.accessTokenEncrypted);
      if (!plainToken.startsWith("TEST_LOCAL_SIM_")) {
        await revokeMercadoPagoAuthorization({
          externalUserId: conn.externalAccountId,
          accessToken: plainToken,
        });
      }
    } catch {
      // Prossegue com limpeza local de tokens mesmo se revogação remota falhar
    }
  }

  const now = new Date();
  const outcome = await withServiceDb(async (tx) => {
    await tx.$executeRaw`SELECT id FROM "Photographer" WHERE id = ${photographerId} FOR UPDATE`;

    const [openPendingCount, photographer, asaasConn] = await Promise.all([
      tx.paymentTransaction.count({
        where: {
          photographerId,
          gatewayProvider: "MERCADOPAGO",
          status: { in: ["PENDING", "OVERDUE"] },
        },
      }),
      tx.photographer.findUnique({
        where: { id: photographerId },
        select: { activePaymentProvider: true, asaasApiKeyEncrypted: true },
      }),
      tx.gatewayConnection.findUnique({
        where: {
          photographerId_provider: {
            photographerId,
            provider: "ASAAS",
          },
        },
      }),
    ]);

    if (conn) {
      await tx.gatewayConnection.update({
        where: { id: conn.id },
        data: {
          isActive: false,
          status: "DISCONNECTED",
          accessTokenEncrypted: null,
          refreshTokenEncrypted: null,
          tokenExpiresAt: null,
          refreshTokenExpiresAt: null,
          disconnectedAt: now,
          lastSyncedAt: now,
        },
      });
    }

    let nextActive: PaymentProvider | null = null;
    if (
      asaasConn &&
      asaasConn.apiKeyEncrypted &&
      asaasConn.status !== "REJECTED" &&
      asaasConn.status !== "DISCONNECTED"
    ) {
      await tx.gatewayConnection.update({
        where: { id: asaasConn.id },
        data: { isActive: true },
      });
      nextActive = "ASAAS";
    } else if (!asaasConn && photographer?.asaasApiKeyEncrypted) {
      nextActive = "ASAAS";
    }

    if (photographer?.activePaymentProvider === "MERCADOPAGO" || conn?.isActive) {
      await tx.photographer.update({
        where: { id: photographerId },
        data: { activePaymentProvider: nextActive },
      });
    }

    return {
      openPendingTransactionsCount: openPendingCount,
      fallbackActivatedProvider: nextActive,
    };
  });

  safeRevalidateGatewayPaths();

  return {
    disconnected: true,
    ...outcome,
  };
}

/**
 * Consulta o status real de aprovação KYC da subconta Asaas (`GET /v3/myAccount/status`)
 * e sincroniza `GatewayConnection` + `Photographer.asaasOnboardingStatus`.
 */
export async function syncPhotographerAsaasKycStatus(
  photographerId: string
): Promise<{
  status: GatewayConnectionStatus;
  kycDetails: AsaasKycStatusDetails | null;
}> {
  const ctx = await resolveGatewayContextForTransaction({
    photographerId,
    gatewayProvider: "ASAAS",
  });

  if (!ctx.configured || !ctx.credential) {
    throw new PaymentServiceError(
      "Subconta Asaas ainda não foi criada para este estúdio.",
      400
    );
  }

  const remoteDetails = await getAsaasAccountStatus(ctx.credential);
  if (!remoteDetails) {
    throw new PaymentServiceError(
      "Não foi possível consultar o status KYC no Asaas no momento.",
      502
    );
  }

  const mapped = mapAsaasKycStatusToConnectionStatus(remoteDetails);
  const now = new Date();

  await withServiceDb(async (tx) => {
    await tx.photographer.update({
      where: { id: photographerId },
      data: { asaasOnboardingStatus: mapped.legacyStatus },
    });

    await tx.gatewayConnection.updateMany({
      where: { photographerId, provider: "ASAAS" },
      data: {
        status: mapped.connectionStatus,
        kycStatusDetailsJson: mapped.details as unknown as Prisma.InputJsonValue,
        lastSyncedAt: now,
        rejectionReason:
          mapped.connectionStatus === "REJECTED"
            ? "Cadastro rejeitado pelo compliance do Asaas."
            : mapped.connectionStatus === "ACTION_REQUIRED"
              ? "Documentação ou dados pendentes de regularização no Asaas."
              : null,
      },
    });
  });

  safeRevalidateGatewayPaths();

  return {
    status: mapped.connectionStatus,
    kycDetails: mapped.details,
  };
}

/**
 * Processa eventos de webhook de aprovação/reprovação KYC de subconta Asaas (`ACCOUNT_STATUS_*`).
 */
export async function applyAsaasAccountStatusWebhook(payload: {
  event?: string;
  account?: { id?: string | null };
  accountStatus?: Partial<AsaasKycStatusDetails> & { id?: string | null };
}): Promise<{
  handled: boolean;
  photographerId?: string;
  status?: GatewayConnectionStatus;
}> {
  const eventName = String(payload.event ?? "").trim().toUpperCase();
  if (!eventName.startsWith("ACCOUNT_STATUS")) {
    return { handled: false };
  }

  const accountId = payload.account?.id?.trim() || null;

  const target = await withServiceDb(async (tx) => {
    if (accountId) {
      const byConn = await tx.gatewayConnection.findFirst({
        where: { provider: "ASAAS", externalAccountId: accountId },
        select: { id: true, photographerId: true, apiKeyEncrypted: true, kycStatusDetailsJson: true },
      });
      if (byConn) return byConn;

      const byPh = await tx.photographer.findUnique({
        where: { asaasAccountId: accountId },
        select: { id: true, asaasApiKeyEncrypted: true },
      });
      if (byPh) {
        return {
          id: null,
          photographerId: byPh.id,
          apiKeyEncrypted: byPh.asaasApiKeyEncrypted,
          kycStatusDetailsJson: null,
        };
      }
    }
    return null;
  });

  if (!target) {
    return { handled: false };
  }

  let mergedDetails: Partial<AsaasKycStatusDetails> = {
    ...(parseKycDetails(target.kycStatusDetailsJson) ?? {}),
    ...(payload.accountStatus ?? {}),
  };

  if (eventName === "ACCOUNT_STATUS_GENERAL_APPROVAL_APPROVED") {
    mergedDetails.general = "APPROVED";
  } else if (eventName === "ACCOUNT_STATUS_GENERAL_APPROVAL_REJECTED") {
    mergedDetails.general = "REJECTED";
  } else if (eventName === "ACCOUNT_STATUS_DOCUMENT_APPROVED") {
    mergedDetails.document = "APPROVED";
  } else if (eventName === "ACCOUNT_STATUS_DOCUMENT_REJECTED") {
    mergedDetails.document = "REJECTED";
  } else if (eventName === "ACCOUNT_STATUS_COMMERCIAL_INFO_APPROVED") {
    mergedDetails.commercialInfo = "APPROVED";
  } else if (eventName === "ACCOUNT_STATUS_COMMERCIAL_INFO_REJECTED") {
    mergedDetails.commercialInfo = "REJECTED";
  } else if (eventName === "ACCOUNT_STATUS_BANK_ACCOUNT_INFO_APPROVED") {
    mergedDetails.bankAccountInfo = "APPROVED";
  } else if (eventName === "ACCOUNT_STATUS_BANK_ACCOUNT_INFO_REJECTED") {
    mergedDetails.bankAccountInfo = "REJECTED";
  }

  // Se houver apiKey e não veio objeto completo, consulta API autoritativa do Asaas
  if (!payload.accountStatus && target.apiKeyEncrypted) {
    try {
      const apiKey = decryptSecret(target.apiKeyEncrypted);
      const liveDetails = await getAsaasAccountStatus(apiKey);
      if (liveDetails) {
        mergedDetails = liveDetails;
      }
    } catch {
      // Usa mergedDetails derivado do evento
    }
  }

  const mapped = mapAsaasKycStatusToConnectionStatus(mergedDetails);
  const now = new Date();

  await withServiceDb(async (tx) => {
    await tx.photographer.update({
      where: { id: target.photographerId },
      data: { asaasOnboardingStatus: mapped.legacyStatus },
    });

    if (target.id) {
      await tx.gatewayConnection.update({
        where: { id: target.id },
        data: {
          status: mapped.connectionStatus,
          kycStatusDetailsJson: mapped.details as unknown as Prisma.InputJsonValue,
          lastSyncedAt: now,
          rejectionReason:
            mapped.connectionStatus === "REJECTED"
              ? "Cadastro rejeitado pelo Asaas."
              : mapped.connectionStatus === "ACTION_REQUIRED"
                ? "Ajuste de dados ou documentos solicitado pelo Asaas."
                : null,
        },
      });
    }
  });

  safeRevalidateGatewayPaths();

  return {
    handled: true,
    photographerId: target.photographerId,
    status: mapped.connectionStatus,
  };
}
