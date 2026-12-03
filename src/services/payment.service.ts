import {
  type PaymentMethod,
  type PaymentOrigin,
  type PaymentProvider,
  type PaymentStatus,
  type PayoutStatus,
  type Prisma,
} from "@prisma/client";
import { revalidatePath } from "next/cache";
import {
  AsaasApiError,
  createAsaasPixTransfer,
  createAsaasSubaccount,
  getAsaasFinanceBalance,
  getAsaasPayment,
  getAsaasTransfer,
  isAsaasMasterConfigured,
  isSimulatedAsaasKey,
} from "@/lib/asaas";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { db, withServiceDb } from "@/lib/db";
import { generateUuidV4, withDistributedResourceLock } from "@/lib/idempotency";
import type { StudioNotificationJobData } from "@/lib/notification-processor";
import { getMercadoPagoPayment } from "@/lib/mercadopago";
import { PaymentServiceError } from "@/lib/payments/errors";
import { getGatewayProvider } from "@/lib/payments/factory";
import { calculateClientPassThroughPricing } from "@/lib/payments/fees";
import type {
  ClientPassThroughPricing,
  ResolvedGatewayContext,
} from "@/lib/payments/types";
import { verifyAndConsumeTotpCode } from "@/lib/totp";
import { formatCurrencyBrl } from "@/lib/utils";
import {
  normalizeDigits,
  normalizePixKeyValue,
  toE164Brazil,
  type AsaasOnboardingInput,
  type PixKeyTypeValue,
  type PixKeyUpdateInput,
  type PayoutRequestInput,
} from "@/lib/validators";
import {
  applyAsaasAccountStatusWebhook,
  ensureValidMercadoPagoTokenForConnection,
  getPhotographerGatewayOverview,
  type PhotographerGatewayOverview,
  resolveActiveGatewayContext,
  resolveGatewayContextForTransaction,
} from "@/services/gateway-connection.service";
import {
  advanceGalleryAfterSelectionOrPayment,
  parseExtraOrderPhotoIds,
  syncDeliveredGalleryUnlockState,
} from "@/services/gallery.service";
import {
  createPhotographerAlert,
  createQueuedNotificationLog,
  dispatchStudioNotifications,
  notifyPayoutStatusChanged,
} from "@/services/notification.service";
import { calculateRemainingSchedule } from "@/services/pricing.service";

export { PaymentServiceError };

function safeRevalidatePath(path: string): void {
  try {
    revalidatePath(path);
  } catch {
    // Em workers BullMQ standalone ou testes sem contexto Next.js, ignoramos com segurança
  }
}

export function calculateFeeBreakdown(
  grossAmount: number,
  platformFeePercent: number
): { platformSplitFee: number; netPhotographerAmount: number } {
  const safeGross = Number(Math.max(0, grossAmount).toFixed(2));
  const safePct = Math.max(0, platformFeePercent);
  const platformSplitFee = Number(((safeGross * safePct) / 100).toFixed(2));
  const netPhotographerAmount = Number(
    Math.max(0, safeGross - platformSplitFee).toFixed(2)
  );
  return { platformSplitFee, netPhotographerAmount };
}

function addDays(base: Date, days: number): Date {
  const next = new Date(base.getTime());
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function normalizeStartOfTodayUtc(now = new Date()): Date {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0)
  );
}

function resolveInstallmentAmounts(
  remainingAmount: number,
  count: number
): number[] {
  const safeCount = Math.max(1, Math.trunc(count));
  const totalCents = Math.round(Math.max(0, remainingAmount) * 100);
  const baseCents = Math.floor(totalCents / safeCount);
  const remainder = totalCents - baseCents * safeCount;
  const result: number[] = [];

  for (let i = 0; i < safeCount; i += 1) {
    const cents = i === safeCount - 1 ? baseCents + remainder : baseCents;
    result.push(Number((cents / 100).toFixed(2)));
  }

  return result;
}

interface GatewayChargeIssueResult {
  provider: PaymentProvider;
  externalPaymentId: string | null;
  externalPreferenceId: string | null;
  checkoutUrl: string | null;
  asaasPaymentId: string | null;
  asaasInvoiceUrl: string | null;
  pixQrCodeBase64: string | null;
  pixCopyPastePayload: string | null;
  simulated: boolean;
}

function resolveNotificationWebhookUrl(provider: PaymentProvider): string | null {
  const base = process.env.NEXTAUTH_URL?.trim() || "";
  if (!base.startsWith("https://")) return null;
  const cleanBase = base.replace(/\/$/, "");
  return provider === "MERCADOPAGO"
    ? `${cleanBase}/api/webhooks/mercadopago`
    : `${cleanBase}/api/webhooks/asaas`;
}

function resolveCheckoutBackUrls(contextPath?: string): {
  success: string;
  failure: string;
  pending: string;
} | undefined {
  const base = process.env.NEXTAUTH_URL?.trim() || "";
  if (!base.startsWith("https://")) return undefined;
  const cleanBase = base.replace(/\/$/, "");
  const suffix = contextPath || "";
  return {
    success: `${cleanBase}${suffix}?payment=success`,
    failure: `${cleanBase}${suffix}?payment=failure`,
    pending: `${cleanBase}${suffix}?payment=pending`,
  };
}

async function ensureClientCustomerKey(client: {
  id: string;
  asaasCustomerId?: string | null;
  asaasCustomerIdempotencyKey?: string | null;
}): Promise<{ idempotencyKey: string; existingAsaasCustomerId: string | null }> {
  if (client.asaasCustomerIdempotencyKey) {
    return {
      idempotencyKey: client.asaasCustomerIdempotencyKey,
      existingAsaasCustomerId: client.asaasCustomerId ?? null,
    };
  }

  const generatedKey = generateUuidV4();
  await db.client.updateMany({
    where: { id: client.id, asaasCustomerIdempotencyKey: null },
    data: { asaasCustomerIdempotencyKey: generatedKey },
  });

  const latest = await db.client.findUnique({
    where: { id: client.id },
    select: { asaasCustomerId: true, asaasCustomerIdempotencyKey: true },
  });

  return {
    idempotencyKey: latest?.asaasCustomerIdempotencyKey || generatedKey,
    existingAsaasCustomerId: latest?.asaasCustomerId ?? client.asaasCustomerId ?? null,
  };
}

async function issueChargeViaStrategy(params: {
  gatewayCtx: ResolvedGatewayContext;
  studioName: string;
  client: {
    id: string;
    name: string;
    email?: string | null;
    cpf?: string | null;
    phone?: string | null;
    asaasCustomerId?: string | null;
    asaasCustomerIdempotencyKey?: string | null;
    mercadoPagoCustomerId?: string | null;
  };
  origin: PaymentOrigin;
  billingType: "PIX" | "CREDIT_CARD" | "BOLETO";
  pricing: ClientPassThroughPricing;
  dueDate: Date;
  description: string;
  externalReference: string;
  transactionId: string;
  idempotencyKey: string;
  installmentCount?: number;
  maxCardInstallments?: number;
  backUrlPath?: string;
}): Promise<GatewayChargeIssueResult> {
  const effectiveProvider: PaymentProvider = params.gatewayCtx.provider ?? "ASAAS";
  const strategy = getGatewayProvider(effectiveProvider);

  const clientIdentity =
    effectiveProvider === "ASAAS" && params.gatewayCtx.configured
      ? await ensureClientCustomerKey(params.client)
      : {
          idempotencyKey: params.client.asaasCustomerIdempotencyKey ?? undefined,
          existingAsaasCustomerId: params.client.asaasCustomerId ?? null,
        };

  const result = await strategy.createCharge(params.gatewayCtx, {
    transactionId: params.transactionId,
    idempotencyKey: params.idempotencyKey,
    origin: params.origin,
    method: params.billingType,
    pricing: params.pricing,
    dueDate: params.dueDate,
    description: params.description,
    externalReference: params.externalReference,
    installmentCount: params.installmentCount,
    maxCardInstallments: params.maxCardInstallments,
    studioName: params.studioName,
    notificationUrl: resolveNotificationWebhookUrl(effectiveProvider),
    backUrls: resolveCheckoutBackUrls(params.backUrlPath),
    customer: {
      id: params.client.id,
      name: params.client.name,
      email: params.client.email,
      cpf: params.client.cpf,
      phone: params.client.phone,
      asaasCustomerId: clientIdentity.existingAsaasCustomerId,
      asaasCustomerIdempotencyKey: clientIdentity.idempotencyKey,
      mercadoPagoCustomerId: params.client.mercadoPagoCustomerId ?? null,
    },
  });

  if (result.updatedAsaasCustomerId) {
    await db.client
      .update({
        where: { id: params.client.id },
        data: { asaasCustomerId: result.updatedAsaasCustomerId },
      })
      .catch(() => {});
  }

  if (result.updatedMercadoPagoCustomerId) {
    await db.client
      .update({
        where: { id: params.client.id },
        data: { mercadoPagoCustomerId: result.updatedMercadoPagoCustomerId },
      })
      .catch(() => {});
  }

  return {
    provider: result.provider,
    externalPaymentId: result.externalPaymentId,
    externalPreferenceId: result.externalPreferenceId,
    checkoutUrl: result.checkoutUrl,
    asaasPaymentId: result.provider === "ASAAS" ? result.externalPaymentId : null,
    asaasInvoiceUrl: result.provider === "ASAAS" ? result.checkoutUrl : null,
    pixQrCodeBase64: result.pixQrCodeBase64,
    pixCopyPastePayload: result.pixCopyPastePayload,
    simulated: result.simulated,
  };
}

/**
 * Executa onboarding KYC no Asaas criando a subconta (POST /v3/accounts) e salvando a chave Pix.
 */
export async function onboardPhotographerAsaas(
  photographerId: string,
  input: AsaasOnboardingInput
) {
  return withDistributedResourceLock(`lock:onboard:${photographerId}`, async () => {
    const photographer = await db.photographer.findUnique({
      where: { id: photographerId },
      select: {
        id: true,
        email: true,
        cpfCnpj: true,
        asaasAccountId: true,
        asaasWalletId: true,
        asaasApiKeyEncrypted: true,
        asaasOnboardingStatus: true,
        asaasOnboardingIdempotencyKey: true,
        pixKeyType: true,
        pixKey: true,
        twoFactorEnabled: true,
        twoFactorSecretEncrypted: true,
      },
    });

    if (!photographer) {
      throw new PaymentServiceError("Perfil do fotógrafo não encontrado.", 404);
    }

    const cpfCnpjDigits = normalizeDigits(input.cpfCnpj);
    const conflictCpf = await db.photographer.findFirst({
      where: {
        cpfCnpj: cpfCnpjDigits,
        id: { not: photographerId },
      },
      select: { id: true },
    });

    if (conflictCpf) {
      throw new PaymentServiceError(
        "Este CPF/CNPJ já está vinculado a outro estúdio cadastrado.",
        409
      );
    }

    const e164Phone = toE164Brazil(input.phone);
    const normalizedPixKey = normalizePixKeyValue(input.pixKeyType, input.pixKey);

    if (photographer.asaasAccountId && photographer.asaasApiKeyEncrypted) {
      const isChangingPixKey =
        photographer.pixKey !== normalizedPixKey ||
        photographer.pixKeyType !== input.pixKeyType;

      if (photographer.twoFactorEnabled && isChangingPixKey) {
        const providedCode = (input.totpCode ?? "").replace(/\D/g, "");
        if (!providedCode || providedCode.length !== 6) {
          throw new PaymentServiceError(
            "2FA ativo: informe o código de 6 dígitos do autenticador para alterar sua chave Pix.",
            403
          );
        }
        if (!photographer.twoFactorSecretEncrypted) {
          throw new PaymentServiceError(
            "Configuração 2FA inconsistente no estúdio. Reconfigure o TOTP em Configurações.",
            403
          );
        }
        const secret = decryptSecret(photographer.twoFactorSecretEncrypted);
        const valid = await verifyAndConsumeTotpCode({
          scope: `photographer:${photographerId}`,
          secret,
          code: providedCode,
        });
        if (!valid) {
          throw new PaymentServiceError(
            "Código 2FA inválido, expirado ou já utilizado para alterar a chave Pix.",
            403
          );
        }
      }

      const updated = await db.photographer.update({
        where: { id: photographerId },
        data: {
          name: input.name.trim(),
          studioName: input.studioName?.trim() || null,
          cpfCnpj: cpfCnpjDigits,
          phone: e164Phone,
          pixKeyType: input.pixKeyType,
          pixKey: normalizedPixKey,
        },
        select: {
          id: true,
          asaasAccountId: true,
          asaasWalletId: true,
          asaasOnboardingStatus: true,
          pixKeyType: true,
          pixKey: true,
        },
      });

      safeRevalidatePath("/finance");
      safeRevalidatePath("/finance/onboarding");
      safeRevalidatePath("/settings");
      safeRevalidatePath("/dashboard");

      return {
        ...updated,
        simulated: isSimulatedAsaasKey(
          decryptSecret(photographer.asaasApiKeyEncrypted)
        ),
        alreadyCreated: true,
      };
    }

    // Gera e persiste a Idempotency-Key (UUID v4, sem PII) uma única vez antes da chamada ao gateway
    let onboardingKey = photographer.asaasOnboardingIdempotencyKey;
    if (!onboardingKey) {
      onboardingKey = generateUuidV4();
      await db.photographer.updateMany({
        where: { id: photographerId, asaasOnboardingIdempotencyKey: null },
        data: { asaasOnboardingIdempotencyKey: onboardingKey },
      });
      const reloaded = await db.photographer.findUnique({
        where: { id: photographerId },
        select: { asaasOnboardingIdempotencyKey: true },
      });
      onboardingKey = reloaded?.asaasOnboardingIdempotencyKey || onboardingKey;
    }

    const subaccount = await createAsaasSubaccount({
      photographerId,
      idempotencyKey: onboardingKey,
      name: input.name.trim(),
      email: photographer.email,
      cpfCnpj: cpfCnpjDigits,
      birthDate: input.birthDate || null,
      companyType: input.companyType || "",
      phone: e164Phone,
      incomeValue: input.incomeValue,
      postalCode: input.postalCode,
      address: input.address.trim(),
      addressNumber: input.addressNumber.trim(),
      complement: input.complement?.trim() || null,
      province: input.province.trim(),
    });

    const encryptedApiKey = encryptSecret(subaccount.apiKey);
    const now = new Date();

    const saved = await withServiceDb(async (tx) => {
      const ph = await tx.photographer.update({
        where: { id: photographerId },
        data: {
          name: input.name.trim(),
          studioName: input.studioName?.trim() || null,
          cpfCnpj: cpfCnpjDigits,
          phone: e164Phone,
          asaasAccountId: subaccount.id,
          asaasWalletId: subaccount.walletId,
          asaasApiKeyEncrypted: encryptedApiKey,
          asaasOnboardingStatus: subaccount.onboardingStatus,
          activePaymentProvider: "ASAAS",
          pixKeyType: input.pixKeyType,
          pixKey: normalizedPixKey,
        },
        select: {
          id: true,
          asaasAccountId: true,
          asaasWalletId: true,
          asaasOnboardingStatus: true,
          pixKeyType: true,
          pixKey: true,
        },
      });

      await tx.gatewayConnection.updateMany({
        where: {
          photographerId,
          provider: { not: "ASAAS" },
          isActive: true,
        },
        data: { isActive: false },
      });

      await tx.gatewayConnection.upsert({
        where: {
          photographerId_provider: {
            photographerId,
            provider: "ASAAS",
          },
        },
        create: {
          photographerId,
          provider: "ASAAS",
          isActive: true,
          status: subaccount.connectionStatus,
          externalAccountId: subaccount.id,
          externalWalletId: subaccount.walletId,
          externalEmail: photographer.email,
          apiKeyEncrypted: encryptedApiKey,
          onboardingIdempotencyKey: onboardingKey,
          kycStatusDetailsJson: (subaccount.kycDetails ?? {}) as Prisma.InputJsonValue,
          connectedAt: now,
          lastSyncedAt: now,
        },
        update: {
          isActive: true,
          status: subaccount.connectionStatus,
          externalAccountId: subaccount.id,
          externalWalletId: subaccount.walletId,
          externalEmail: photographer.email,
          apiKeyEncrypted: encryptedApiKey,
          onboardingIdempotencyKey: onboardingKey,
          kycStatusDetailsJson: (subaccount.kycDetails ?? {}) as Prisma.InputJsonValue,
          connectedAt: now,
          disconnectedAt: null,
          lastSyncedAt: now,
          rejectionReason: null,
        },
      });

      return ph;
    });

    safeRevalidatePath("/finance");
    safeRevalidatePath("/finance/onboarding");
    safeRevalidatePath("/settings");
    safeRevalidatePath("/dashboard");

    return {
      ...saved,
      connectionStatus: subaccount.connectionStatus,
      kycDetails: subaccount.kycDetails,
      simulated: subaccount.simulated,
      alreadyCreated: false,
    };
  });
}

export async function updatePhotographerPixKey(
  photographerId: string,
  input: PixKeyUpdateInput
) {
  const normalizedPixKey = normalizePixKeyValue(input.pixKeyType, input.pixKey);

  const existing = await db.photographer.findUnique({
    where: { id: photographerId },
    select: {
      id: true,
      pixKeyType: true,
      pixKey: true,
      twoFactorEnabled: true,
      twoFactorSecretEncrypted: true,
    },
  });

  if (!existing) {
    throw new PaymentServiceError("Perfil do fotógrafo não encontrado.", 404);
  }

  const isChangingPixKey =
    existing.pixKey !== normalizedPixKey ||
    existing.pixKeyType !== input.pixKeyType;

  if (existing.twoFactorEnabled && isChangingPixKey) {
    const providedCode = (input.totpCode ?? "").replace(/\D/g, "");
    if (!providedCode || providedCode.length !== 6) {
      throw new PaymentServiceError(
        "2FA ativo: informe o código de 6 dígitos do autenticador para alterar sua chave Pix.",
        403
      );
    }
    if (!existing.twoFactorSecretEncrypted) {
      throw new PaymentServiceError(
        "Configuração 2FA inconsistente no estúdio. Reconfigure o TOTP em Configurações.",
        403
      );
    }
    const secret = decryptSecret(existing.twoFactorSecretEncrypted);
    const valid = await verifyAndConsumeTotpCode({
      scope: `photographer:${photographerId}`,
      secret,
      code: providedCode,
    });
    if (!valid) {
      throw new PaymentServiceError(
        "Código 2FA inválido, expirado ou já utilizado para alterar a chave Pix.",
        403
      );
    }
  }

  const updated = await db.photographer.update({
    where: { id: photographerId },
    data: {
      pixKeyType: input.pixKeyType,
      pixKey: normalizedPixKey,
    },
    select: {
      id: true,
      pixKeyType: true,
      pixKey: true,
    },
  });

  safeRevalidatePath("/finance");
  safeRevalidatePath("/finance/onboarding");
  safeRevalidatePath("/settings");

  return updated;
}

export interface SerializedEntryPaymentIntent {
  id: string;
  method: PaymentMethod;
  status: PaymentStatus;
  baseAmount: number;
  grossAmount: number;
  platformSplitFee: number;
  gatewayFee: number;
  dueDate: string;
  gatewayProvider: PaymentProvider;
  externalPaymentId: string | null;
  checkoutUrl: string | null;
  gatewayConfigured: boolean;
  asaasPaymentId: string | null;
  asaasInvoiceUrl: string | null;
  pixQrCodeBase64: string | null;
  pixCopyPastePayload: string | null;
  pixKey: string | null;
  pixKeyType: string | null;
  asaasConfigured: boolean;
}

/**
 * Emite cobrança com Split + repasse das taxas ao cliente para a Entrada do Contrato (`/p/[proposalToken]`).
 */
export async function createContractEntryCharge(params: {
  proposalToken: string;
  method: "PIX" | "CREDIT_CARD" | "BOLETO";
}): Promise<SerializedEntryPaymentIntent> {
  return withDistributedResourceLock(
    `lock:contract_entry:${params.proposalToken}`,
    async () => {
      const proposal = await db.proposal.findUnique({
        where: { publicToken: params.proposalToken },
        include: {
          photographer: {
            select: {
              id: true,
              name: true,
              studioName: true,
              platformFeePercent: true,
              pixKey: true,
              pixKeyType: true,
              asaasWalletId: true,
              asaasApiKeyEncrypted: true,
            },
          },
          client: {
            select: {
              id: true,
              name: true,
              email: true,
              cpf: true,
              phone: true,
              asaasCustomerId: true,
              asaasCustomerIdempotencyKey: true,
              mercadoPagoCustomerId: true,
            },
          },
          contract: true,
        },
      });

      if (!proposal || !proposal.contract) {
        throw new PaymentServiceError(
          "Contrato assinado não encontrado para esta proposta.",
          404
        );
      }

      if (
        proposal.status === "CANCELED" ||
        proposal.contract.status === "CANCELED"
      ) {
        throw new PaymentServiceError(
          "Este contrato foi cancelado pelo estúdio e não aceita novos pagamentos.",
          409
        );
      }

      if (
        proposal.contract.status === "ACTIVE" ||
        proposal.contract.status === "COMPLETED"
      ) {
        throw new PaymentServiceError(
          "A entrada deste contrato já foi confirmada.",
          409
        );
      }

      if (params.method === "CREDIT_CARD" && !proposal.allowCreditCard) {
        throw new PaymentServiceError(
          "Este orçamento aceita pagamento somente via Pix.",
          400
        );
      }

      const gatewayCtx = await resolveActiveGatewayContext(proposal.photographer.id);
      const activeProvider: PaymentProvider = gatewayCtx.provider ?? "ASAAS";
      const gatewayConfigured = gatewayCtx.configured;

      const existingSameMethod = await db.paymentTransaction.findFirst({
        where: {
          contractId: proposal.contract.id,
          origin: "CONTRACT_ENTRY",
          status: "PENDING",
          method: params.method,
        },
        orderBy: { createdAt: "desc" },
      });

      const existingProviderMatches =
        existingSameMethod &&
        (existingSameMethod.gatewayProvider ?? "ASAAS") === activeProvider;

      const existingSatisfied =
        Boolean(existingSameMethod && existingProviderMatches) &&
        (params.method === "PIX"
          ? Boolean(
              existingSameMethod!.pixCopyPastePayload &&
                (activeProvider === "MERCADOPAGO" && gatewayConfigured
                  ? existingSameMethod!.externalPaymentId
                  : existingSameMethod!.pixQrCodeBase64)
            )
          : Boolean(
              !gatewayConfigured ||
                existingSameMethod!.checkoutUrl ||
                existingSameMethod!.externalPaymentId ||
                existingSameMethod!.asaasPaymentId
            ));

      if (existingSameMethod && existingSatisfied) {
        const effectiveCheckoutUrl =
          existingSameMethod.checkoutUrl ?? existingSameMethod.asaasInvoiceUrl;
        const effectiveExternalId =
          existingSameMethod.externalPaymentId ?? existingSameMethod.asaasPaymentId;
        return {
          id: existingSameMethod.id,
          method: existingSameMethod.method,
          status: existingSameMethod.status,
          baseAmount: Number(
            existingSameMethod.baseAmount ?? existingSameMethod.grossAmount
          ),
          grossAmount: Number(existingSameMethod.grossAmount),
          platformSplitFee: Number(existingSameMethod.platformSplitFee),
          gatewayFee: Number(existingSameMethod.gatewayFee),
          dueDate: existingSameMethod.dueDate.toISOString(),
          gatewayProvider: existingSameMethod.gatewayProvider ?? "ASAAS",
          externalPaymentId: effectiveExternalId,
          checkoutUrl: effectiveCheckoutUrl,
          gatewayConfigured,
          asaasPaymentId: existingSameMethod.asaasPaymentId,
          asaasInvoiceUrl: effectiveCheckoutUrl,
          pixQrCodeBase64: existingSameMethod.pixQrCodeBase64,
          pixCopyPastePayload: existingSameMethod.pixCopyPastePayload,
          pixKey: proposal.photographer.pixKey,
          pixKeyType: proposal.photographer.pixKeyType,
          asaasConfigured: gatewayConfigured,
        };
      }

      // Cancela intenções pendentes de outro método OU emitidas anteriormente em outro gateway antes da troca
      const staleCandidates = await db.paymentTransaction.findMany({
        where: {
          contractId: proposal.contract.id,
          origin: "CONTRACT_ENTRY",
          status: "PENDING",
          ...(existingSameMethod && existingProviderMatches
            ? { id: { not: existingSameMethod.id } }
            : {}),
        },
        select: {
          id: true,
          gatewayProvider: true,
          gatewayConnectionId: true,
          externalPaymentId: true,
          asaasPaymentId: true,
        },
      });

      for (const stale of staleCandidates) {
        const staleExternalId = stale.externalPaymentId ?? stale.asaasPaymentId;
        if (!staleExternalId) continue;
        const staleProvider = stale.gatewayProvider ?? "ASAAS";
        const staleCtx = await resolveGatewayContextForTransaction({
          photographerId: proposal.photographerId,
          gatewayProvider: staleProvider,
          gatewayConnectionId: stale.gatewayConnectionId,
        }).catch(() => null);
        if (staleCtx?.configured) {
          await getGatewayProvider(staleProvider).cancelOrDeleteCharge(staleCtx, {
            externalPaymentId: staleExternalId,
          });
        }
      }

      const baseAmount = Number(proposal.calculatedEntryAmount);
      const pricing = calculateClientPassThroughPricing({
        baseAmount,
        provider: activeProvider,
        method: params.method,
        platformFeePercent: Number(proposal.photographer.platformFeePercent),
        gatewayConfigured,
      });
      const dueDate = existingSameMethod?.dueDate ?? new Date();

      const activeTx = await db.$transaction(async (tx) => {
        const toCancelIds = staleCandidates
          .filter((s) => !existingSameMethod || s.id !== existingSameMethod.id)
          .map((s) => s.id);
        if (toCancelIds.length > 0) {
          await tx.paymentTransaction.updateMany({
            where: {
              id: { in: toCancelIds },
              status: "PENDING",
            },
            data: { status: "CANCELED" },
          });
        }

        // Em caso de retry após falha transitória no mesmo método/provedor, reaproveita registro e UUID v4
        if (existingSameMethod && existingProviderMatches) {
          return tx.paymentTransaction.update({
            where: { id: existingSameMethod.id },
            data: {
              baseAmount: pricing.baseAmount.toFixed(2),
              grossAmount: pricing.grossAmount.toFixed(2),
              platformSplitFee: pricing.platformSplitFee.toFixed(2),
              gatewayFee: pricing.gatewayFee.toFixed(2),
              netPhotographerAmount: pricing.netPhotographerAmount.toFixed(2),
              gatewayProvider: activeProvider,
              gatewayConnectionId: gatewayCtx.connectionId,
            },
          });
        }

        return tx.paymentTransaction.create({
          data: {
            photographerId: proposal.photographerId,
            contractId: proposal.contract!.id,
            origin: "CONTRACT_ENTRY",
            method: params.method,
            status: "PENDING",
            gatewayProvider: activeProvider,
            gatewayConnectionId: gatewayCtx.connectionId,
            baseAmount: pricing.baseAmount.toFixed(2),
            grossAmount: pricing.grossAmount.toFixed(2),
            platformSplitFee: pricing.platformSplitFee.toFixed(2),
            gatewayFee: pricing.gatewayFee.toFixed(2),
            netPhotographerAmount: pricing.netPhotographerAmount.toFixed(2),
            dueDate,
            gatewayIdempotencyKey: generateUuidV4(),
          },
        });
      });

      const studioName =
        proposal.photographer.studioName || proposal.photographer.name;
      const charge = await issueChargeViaStrategy({
        gatewayCtx,
        studioName,
        client: proposal.client,
        origin: "CONTRACT_ENTRY",
        billingType: params.method,
        pricing,
        dueDate,
        description: `Entrada do Contrato - ${proposal.title}`,
        externalReference: `contract_entry_${activeTx.id}`,
        transactionId: activeTx.id,
        idempotencyKey: activeTx.gatewayIdempotencyKey,
        maxCardInstallments: proposal.maxCardInstallments,
        backUrlPath: `/p/${params.proposalToken}`,
      });

      const updatedTx = await db.paymentTransaction.update({
        where: { id: activeTx.id },
        data: {
          gatewayProvider: charge.provider,
          gatewayConnectionId: gatewayCtx.connectionId,
          externalPaymentId: charge.externalPaymentId,
          externalPreferenceId: charge.externalPreferenceId,
          checkoutUrl: charge.checkoutUrl,
          asaasPaymentId: charge.asaasPaymentId,
          asaasInvoiceUrl: charge.asaasInvoiceUrl,
          pixQrCodeBase64: charge.pixQrCodeBase64,
          pixCopyPastePayload: charge.pixCopyPastePayload,
        },
      });

      safeRevalidatePath("/finance");
      safeRevalidatePath(`/p/${params.proposalToken}`);

      const effectiveCheckoutUrl =
        updatedTx.checkoutUrl ?? updatedTx.asaasInvoiceUrl;
      return {
        id: updatedTx.id,
        method: updatedTx.method,
        status: updatedTx.status,
        baseAmount: Number(updatedTx.baseAmount ?? updatedTx.grossAmount),
        grossAmount: Number(updatedTx.grossAmount),
        platformSplitFee: Number(updatedTx.platformSplitFee),
        gatewayFee: Number(updatedTx.gatewayFee),
        dueDate: updatedTx.dueDate.toISOString(),
        gatewayProvider: updatedTx.gatewayProvider ?? activeProvider,
        externalPaymentId:
          updatedTx.externalPaymentId ?? updatedTx.asaasPaymentId,
        checkoutUrl: effectiveCheckoutUrl,
        gatewayConfigured,
        asaasPaymentId: updatedTx.asaasPaymentId,
        asaasInvoiceUrl: effectiveCheckoutUrl,
        pixQrCodeBase64: updatedTx.pixQrCodeBase64,
        pixCopyPastePayload: updatedTx.pixCopyPastePayload,
        pixKey: proposal.photographer.pixKey,
        pixKeyType: proposal.photographer.pixKeyType,
        asaasConfigured: gatewayConfigured,
      };
    }
  );
}

export interface SerializedContractInstallment extends SerializedEntryPaymentIntent {
  installmentNumber: number;
  totalInstallments: number;
  paidAt: string | null;
}

export function serializeContractInstallments(params: {
  payments: Array<{
    id: string;
    origin: PaymentOrigin;
    method: PaymentMethod;
    status: PaymentStatus;
    baseAmount?: Prisma.Decimal | number | null;
    grossAmount: Prisma.Decimal | number;
    platformSplitFee: Prisma.Decimal | number;
    gatewayFee?: Prisma.Decimal | number;
    dueDate: Date;
    paidAt: Date | null;
    gatewayProvider?: PaymentProvider | null;
    externalPaymentId?: string | null;
    checkoutUrl?: string | null;
    asaasPaymentId: string | null;
    asaasInvoiceUrl: string | null;
    pixQrCodeBase64: string | null;
    pixCopyPastePayload: string | null;
  }>;
  pixKey: string | null;
  pixKeyType: string | null;
  asaasConfigured: boolean;
  gatewayProvider?: PaymentProvider | null;
}): SerializedContractInstallment[] {
  const installments = params.payments.filter(
    (p) => p.origin === "CONTRACT_INSTALLMENT" && p.status !== "CANCELED"
  );
  const totalInstallments = installments.length;

  return installments.map((tx, idx) => {
    const effectiveCheckoutUrl = tx.checkoutUrl ?? tx.asaasInvoiceUrl;
    return {
      id: tx.id,
      installmentNumber: idx + 1,
      totalInstallments,
      method: tx.method,
      status: tx.status,
      baseAmount: Number(tx.baseAmount ?? tx.grossAmount),
      grossAmount: Number(tx.grossAmount),
      platformSplitFee: Number(tx.platformSplitFee),
      gatewayFee: Number(tx.gatewayFee ?? 0),
      dueDate: tx.dueDate.toISOString(),
      paidAt: tx.paidAt ? tx.paidAt.toISOString() : null,
      gatewayProvider: tx.gatewayProvider ?? params.gatewayProvider ?? "ASAAS",
      externalPaymentId: tx.externalPaymentId ?? tx.asaasPaymentId,
      checkoutUrl: effectiveCheckoutUrl,
      gatewayConfigured: params.asaasConfigured,
      asaasPaymentId: tx.asaasPaymentId,
      asaasInvoiceUrl: effectiveCheckoutUrl,
      pixQrCodeBase64: tx.pixQrCodeBase64,
      pixCopyPastePayload: tx.pixCopyPastePayload,
      pixKey: params.pixKey,
      pixKeyType: params.pixKeyType,
      asaasConfigured: params.asaasConfigured,
    };
  });
}

/**
 * Emite ou alterna método de cobrança (PIX ou Cartão) para uma parcela restante (`CONTRACT_INSTALLMENT`).
 */
export async function issueContractInstallmentCharge(params: {
  proposalToken: string;
  transactionId: string;
  method: "PIX" | "CREDIT_CARD" | "BOLETO";
}): Promise<SerializedContractInstallment> {
  return withDistributedResourceLock(
    `lock:contract_installment:${params.transactionId}`,
    async () => {
      const proposal = await db.proposal.findUnique({
        where: { publicToken: params.proposalToken },
        include: {
          photographer: {
            select: {
              id: true,
              name: true,
              studioName: true,
              platformFeePercent: true,
              pixKey: true,
              pixKeyType: true,
              asaasWalletId: true,
              asaasApiKeyEncrypted: true,
            },
          },
          client: {
            select: {
              id: true,
              name: true,
              email: true,
              cpf: true,
              phone: true,
              asaasCustomerId: true,
              asaasCustomerIdempotencyKey: true,
              mercadoPagoCustomerId: true,
            },
          },
          contract: {
            include: {
              payments: {
                where: {
                  origin: "CONTRACT_INSTALLMENT",
                  status: { not: "CANCELED" },
                },
                orderBy: [{ dueDate: "asc" }, { createdAt: "asc" }],
              },
            },
          },
        },
      });

      if (!proposal || !proposal.contract) {
        throw new PaymentServiceError(
          "Contrato assinado não encontrado para esta proposta.",
          404
        );
      }

      if (
        proposal.status === "CANCELED" ||
        proposal.contract.status === "CANCELED"
      ) {
        throw new PaymentServiceError(
          "Este contrato foi cancelado pelo estúdio.",
          409
        );
      }

      if (proposal.contract.status === "AWAITING_ENTRY_PAYMENT") {
        throw new PaymentServiceError(
          "Conclua primeiro o pagamento da entrada do contrato para liberar as parcelas.",
          409
        );
      }

      const installments = proposal.contract.payments;
      const targetIndex = installments.findIndex(
        (p) => p.id === params.transactionId
      );
      if (targetIndex === -1) {
        throw new PaymentServiceError(
          "Parcela não encontrada neste contrato.",
          404
        );
      }

      const target = installments[targetIndex]!;
      if (target.status === "RECEIVED" || target.status === "CONFIRMED") {
        throw new PaymentServiceError(
          "Esta parcela já foi confirmada anteriormente.",
          409
        );
      }

      if (params.method === "CREDIT_CARD" && !proposal.allowCreditCard) {
        throw new PaymentServiceError(
          "Este orçamento aceita pagamento das parcelas somente via Pix.",
          400
        );
      }

      const gatewayCtx = await resolveActiveGatewayContext(proposal.photographer.id);
      const activeProvider: PaymentProvider = gatewayCtx.provider ?? "ASAAS";
      const gatewayConfigured = gatewayCtx.configured;
      const installmentNumber = targetIndex + 1;
      const totalInstallments = installments.length;

      const targetProvider: PaymentProvider = target.gatewayProvider ?? "ASAAS";
      const targetHasRemote = Boolean(
        target.externalPaymentId || target.asaasPaymentId || target.externalPreferenceId
      );

      // Só reaproveita cobrança já emitida se estiver no mesmo método e (se ainda não emitida externamente, usa provedor ativo atual; se já emitida, respeita o gateway que a emitiu se for o ativo ou mesmo método)
      const providerCompatible = !targetHasRemote || targetProvider === activeProvider;

      const existingSatisfied =
        providerCompatible &&
        target.method === params.method &&
        (params.method === "PIX"
          ? Boolean(
              target.pixCopyPastePayload &&
                (targetProvider === "MERCADOPAGO"
                  ? target.externalPaymentId
                  : target.pixQrCodeBase64)
            )
          : Boolean(
              !gatewayConfigured ||
                target.checkoutUrl ||
                target.externalPaymentId ||
                target.asaasPaymentId
            ));

      if (existingSatisfied) {
        const effectiveCheckoutUrl = target.checkoutUrl ?? target.asaasInvoiceUrl;
        return {
          id: target.id,
          installmentNumber,
          totalInstallments,
          method: target.method,
          status: target.status,
          baseAmount: Number(target.baseAmount ?? target.grossAmount),
          grossAmount: Number(target.grossAmount),
          platformSplitFee: Number(target.platformSplitFee),
          gatewayFee: Number(target.gatewayFee),
          dueDate: target.dueDate.toISOString(),
          paidAt: target.paidAt ? target.paidAt.toISOString() : null,
          gatewayProvider: targetProvider,
          externalPaymentId: target.externalPaymentId ?? target.asaasPaymentId,
          checkoutUrl: effectiveCheckoutUrl,
          gatewayConfigured,
          asaasPaymentId: target.asaasPaymentId,
          asaasInvoiceUrl: effectiveCheckoutUrl,
          pixQrCodeBase64: target.pixQrCodeBase64,
          pixCopyPastePayload: target.pixCopyPastePayload,
          pixKey: proposal.photographer.pixKey,
          pixKeyType: proposal.photographer.pixKeyType,
          asaasConfigured: gatewayConfigured,
        };
      }

      const methodOrProviderChanged =
        target.method !== params.method || !providerCompatible;

      const existingRemoteId = target.externalPaymentId ?? target.asaasPaymentId;
      if (methodOrProviderChanged && existingRemoteId) {
        const oldCtx = await resolveGatewayContextForTransaction({
          photographerId: proposal.photographerId,
          gatewayProvider: targetProvider,
          gatewayConnectionId: target.gatewayConnectionId,
        }).catch(() => null);
        if (oldCtx?.configured) {
          await getGatewayProvider(targetProvider).cancelOrDeleteCharge(oldCtx, {
            externalPaymentId: existingRemoteId,
          });
        }
      }

      const baseAmount = Number(target.baseAmount ?? target.grossAmount);
      const pricing = calculateClientPassThroughPricing({
        baseAmount,
        provider: activeProvider,
        method: params.method,
        platformFeePercent: Number(proposal.photographer.platformFeePercent),
        gatewayConfigured,
      });

      const nextIdempotencyKey = methodOrProviderChanged
        ? generateUuidV4()
        : target.gatewayIdempotencyKey;

      await db.paymentTransaction.update({
        where: { id: target.id },
        data: {
          method: params.method,
          gatewayProvider: activeProvider,
          gatewayConnectionId: gatewayCtx.connectionId,
          baseAmount: pricing.baseAmount.toFixed(2),
          grossAmount: pricing.grossAmount.toFixed(2),
          platformSplitFee: pricing.platformSplitFee.toFixed(2),
          gatewayFee: pricing.gatewayFee.toFixed(2),
          netPhotographerAmount: pricing.netPhotographerAmount.toFixed(2),
          gatewayIdempotencyKey: nextIdempotencyKey,
          ...(methodOrProviderChanged
            ? {
                externalPaymentId: null,
                externalPreferenceId: null,
                checkoutUrl: null,
                asaasPaymentId: null,
                asaasInvoiceUrl: null,
                pixQrCodeBase64: null,
                pixCopyPastePayload: null,
              }
            : {}),
        },
      });

      const studioName =
        proposal.photographer.studioName || proposal.photographer.name;
      const charge = await issueChargeViaStrategy({
        gatewayCtx,
        studioName,
        client: proposal.client,
        origin: "CONTRACT_INSTALLMENT",
        billingType: params.method,
        pricing,
        dueDate: target.dueDate,
        description: `Parcela ${installmentNumber}/${totalInstallments} - ${proposal.title}`,
        externalReference: `installment_${target.id}`,
        transactionId: target.id,
        idempotencyKey: nextIdempotencyKey,
        maxCardInstallments: proposal.maxCardInstallments,
        backUrlPath: `/p/${params.proposalToken}`,
      });

      const updated = await db.paymentTransaction.update({
        where: { id: target.id },
        data: {
          method: params.method,
          gatewayProvider: charge.provider,
          gatewayConnectionId: gatewayCtx.connectionId,
          externalPaymentId: charge.externalPaymentId,
          externalPreferenceId: charge.externalPreferenceId,
          checkoutUrl: charge.checkoutUrl,
          asaasPaymentId: charge.asaasPaymentId,
          asaasInvoiceUrl: charge.asaasInvoiceUrl,
          pixQrCodeBase64: charge.pixQrCodeBase64,
          pixCopyPastePayload: charge.pixCopyPastePayload,
        },
      });

      safeRevalidatePath("/finance");
      safeRevalidatePath("/contracts");
      safeRevalidatePath(`/p/${params.proposalToken}`);

      const effectiveCheckoutUrl =
        updated.checkoutUrl ?? updated.asaasInvoiceUrl;
      return {
        id: updated.id,
        installmentNumber,
        totalInstallments,
        method: updated.method,
        status: updated.status,
        baseAmount: Number(updated.baseAmount ?? updated.grossAmount),
        grossAmount: Number(updated.grossAmount),
        platformSplitFee: Number(updated.platformSplitFee),
        gatewayFee: Number(updated.gatewayFee),
        dueDate: updated.dueDate.toISOString(),
        paidAt: updated.paidAt ? updated.paidAt.toISOString() : null,
        gatewayProvider: updated.gatewayProvider ?? activeProvider,
        externalPaymentId: updated.externalPaymentId ?? updated.asaasPaymentId,
        checkoutUrl: effectiveCheckoutUrl,
        gatewayConfigured,
        asaasPaymentId: updated.asaasPaymentId,
        asaasInvoiceUrl: effectiveCheckoutUrl,
        pixQrCodeBase64: updated.pixQrCodeBase64,
        pixCopyPastePayload: updated.pixCopyPastePayload,
        pixKey: proposal.photographer.pixKey,
        pixKeyType: proposal.photographer.pixKeyType,
        asaasConfigured: gatewayConfigured,
      };
    }
  );
}

/**
 * Cancela no gateway remoto todas as cobranças PENDING de fotos extras da galeria
 * antes de reabrir seleção ou emitir novo pedido, impedindo liquidação tardia de Pix antigo.
 */
export async function cancelPendingGalleryExtraCharges(
  galleryId: string
): Promise<void> {
  const pendingTxs = await db.paymentTransaction.findMany({
    where: {
      origin: "EXTRA_PHOTOS_ORDER",
      status: "PENDING",
      extraPhotoOrder: { galleryId },
    },
    select: {
      id: true,
      photographerId: true,
      gatewayProvider: true,
      gatewayConnectionId: true,
      externalPaymentId: true,
      asaasPaymentId: true,
    },
  });

  for (const row of pendingTxs) {
    const extId = row.externalPaymentId ?? row.asaasPaymentId;
    if (!extId) continue;
    const provider = row.gatewayProvider ?? "ASAAS";
    try {
      const ctx = await resolveGatewayContextForTransaction({
        photographerId: row.photographerId,
        gatewayProvider: provider,
        gatewayConnectionId: row.gatewayConnectionId,
      }).catch(() => null);
      if (ctx?.configured) {
        await getGatewayProvider(provider).cancelOrDeleteCharge(ctx, {
          externalPaymentId: extId,
        });
      }
    } catch (err) {
      console.warn(
        `[cancelPendingGalleryExtraCharges] Falha ao cancelar cobrança remota ${extId}:`,
        err instanceof Error ? err.message : String(err)
      );
    }
  }
}

/**
 * Emite ou atualiza cobrança com repasse de taxas ao cliente para Pedido de Fotos Extras.
 */
export async function issueExtraOrderCharge(params: {
  extraOrderId: string;
  method: "PIX" | "CREDIT_CARD" | "BOLETO";
}) {
  return withDistributedResourceLock(
    `lock:extra_order:${params.extraOrderId}`,
    async () => {
      const order = await db.extraPhotoOrder.findUnique({
        where: { id: params.extraOrderId },
        include: {
          paymentTransaction: true,
          gallery: {
            include: {
              client: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                  cpf: true,
                  phone: true,
                  asaasCustomerId: true,
                  asaasCustomerIdempotencyKey: true,
                  mercadoPagoCustomerId: true,
                },
              },
              photographer: {
                select: {
                  id: true,
                  name: true,
                  studioName: true,
                  platformFeePercent: true,
                  pixKey: true,
                  pixKeyType: true,
                  asaasWalletId: true,
                  asaasApiKeyEncrypted: true,
                },
              },
            },
          },
        },
      });

      if (!order) {
        throw new PaymentServiceError(
          "Pedido de fotos extras não encontrado.",
          404
        );
      }

      if (order.status !== "PENDING") {
        throw new PaymentServiceError(
          "Este pedido de fotos extras não está mais pendente para cobrança.",
          409
        );
      }

      const { gallery } = order;
      const { photographer } = gallery;
      const gatewayCtx = await resolveActiveGatewayContext(photographer.id);
      const activeProvider: PaymentProvider = gatewayCtx.provider ?? "ASAAS";
      const gatewayConfigured = gatewayCtx.configured;

      const existingTx = order.paymentTransaction;
      const existingProviderMatches =
        existingTx && (existingTx.gatewayProvider ?? "ASAAS") === activeProvider;

      // Se já existir cobrança compatível com o mesmo método e provedor, reutiliza
      if (
        existingTx &&
        existingProviderMatches &&
        existingTx.status === "PENDING" &&
        existingTx.method === params.method &&
        (params.method === "PIX"
          ? Boolean(
              existingTx.pixCopyPastePayload &&
                (activeProvider === "MERCADOPAGO" && gatewayConfigured
                  ? existingTx.externalPaymentId
                  : existingTx.pixQrCodeBase64)
            )
          : Boolean(
              !gatewayConfigured ||
                existingTx.checkoutUrl ||
                existingTx.externalPaymentId ||
                existingTx.asaasPaymentId
            ))
      ) {
        return {
          order,
          transaction: existingTx,
          asaasConfigured: gatewayConfigured,
          gatewayConfigured,
          gatewayProvider: activeProvider,
        };
      }

      const isRetrySameMethodAndProvider =
        Boolean(existingTx && existingProviderMatches) &&
        existingTx!.status === "PENDING" &&
        existingTx!.method === params.method;

      const oldExternalId =
        existingTx?.externalPaymentId ?? existingTx?.asaasPaymentId;
      if (!isRetrySameMethodAndProvider && oldExternalId) {
        const oldProvider = existingTx!.gatewayProvider ?? "ASAAS";
        const oldCtx = await resolveGatewayContextForTransaction({
          photographerId: gallery.photographerId,
          gatewayProvider: oldProvider,
          gatewayConnectionId: existingTx!.gatewayConnectionId,
        }).catch(() => null);
        if (oldCtx?.configured) {
          await getGatewayProvider(oldProvider).cancelOrDeleteCharge(oldCtx, {
            externalPaymentId: oldExternalId,
          });
        }
      }

      const baseAmount = Number(order.totalAmount);
      const pricing = calculateClientPassThroughPricing({
        baseAmount,
        provider: activeProvider,
        method: params.method,
        platformFeePercent: Number(photographer.platformFeePercent),
        gatewayConfigured,
      });
      const dueDate =
        (isRetrySameMethodAndProvider ? existingTx?.dueDate : null) ?? new Date();

      const preparedTx = existingTx
        ? isRetrySameMethodAndProvider
          ? await db.paymentTransaction.update({
              where: { id: existingTx.id },
              data: {
                gatewayProvider: activeProvider,
                gatewayConnectionId: gatewayCtx.connectionId,
                baseAmount: pricing.baseAmount.toFixed(2),
                grossAmount: pricing.grossAmount.toFixed(2),
                platformSplitFee: pricing.platformSplitFee.toFixed(2),
                gatewayFee: pricing.gatewayFee.toFixed(2),
                netPhotographerAmount: pricing.netPhotographerAmount.toFixed(2),
              },
            })
          : await db.paymentTransaction.update({
              where: { id: existingTx.id },
              data: {
                method: params.method,
                status: "PENDING",
                gatewayProvider: activeProvider,
                gatewayConnectionId: gatewayCtx.connectionId,
                baseAmount: pricing.baseAmount.toFixed(2),
                grossAmount: pricing.grossAmount.toFixed(2),
                platformSplitFee: pricing.platformSplitFee.toFixed(2),
                gatewayFee: pricing.gatewayFee.toFixed(2),
                netPhotographerAmount: pricing.netPhotographerAmount.toFixed(2),
                dueDate,
                externalPaymentId: null,
                externalPreferenceId: null,
                checkoutUrl: null,
                asaasPaymentId: null,
                asaasInvoiceUrl: null,
                pixQrCodeBase64: null,
                pixCopyPastePayload: null,
                gatewayIdempotencyKey: generateUuidV4(),
              },
            })
        : await db.paymentTransaction.create({
            data: {
              photographerId: gallery.photographerId,
              extraPhotoOrderId: order.id,
              origin: "EXTRA_PHOTOS_ORDER",
              method: params.method,
              status: "PENDING",
              gatewayProvider: activeProvider,
              gatewayConnectionId: gatewayCtx.connectionId,
              baseAmount: pricing.baseAmount.toFixed(2),
              grossAmount: pricing.grossAmount.toFixed(2),
              platformSplitFee: pricing.platformSplitFee.toFixed(2),
              gatewayFee: pricing.gatewayFee.toFixed(2),
              netPhotographerAmount: pricing.netPhotographerAmount.toFixed(2),
              dueDate,
              gatewayIdempotencyKey: generateUuidV4(),
            },
          });

      const studioName = photographer.studioName || photographer.name;
      const charge = await issueChargeViaStrategy({
        gatewayCtx,
        studioName,
        client: gallery.client,
        origin: "EXTRA_PHOTOS_ORDER",
        billingType: params.method,
        pricing,
        dueDate,
        description: `Fotos Extras - Galeria ${gallery.title} (${order.extraPhotosCount} fotos adicionais)`,
        externalReference: `extra_order_${order.id}`,
        transactionId: preparedTx.id,
        idempotencyKey: preparedTx.gatewayIdempotencyKey,
        backUrlPath: `/g/${gallery.publicToken}`,
      });

      const savedTx = await db.paymentTransaction.update({
        where: { id: preparedTx.id },
        data: {
          gatewayProvider: charge.provider,
          gatewayConnectionId: gatewayCtx.connectionId,
          externalPaymentId: charge.externalPaymentId,
          externalPreferenceId: charge.externalPreferenceId,
          checkoutUrl: charge.checkoutUrl,
          asaasPaymentId: charge.asaasPaymentId,
          asaasInvoiceUrl: charge.asaasInvoiceUrl,
          pixQrCodeBase64: charge.pixQrCodeBase64,
          pixCopyPastePayload: charge.pixCopyPastePayload,
        },
      });

      safeRevalidatePath(`/g/${gallery.publicToken}`);
      safeRevalidatePath(`/galleries/${gallery.id}`);
      safeRevalidatePath("/finance");

      return {
        order,
        transaction: savedTx,
        asaasConfigured: gatewayConfigured,
        gatewayConfigured,
        gatewayProvider: activeProvider,
      };
    }
  );
}

export interface AsaasWebhookPayload {
  event?: string;
  payment?: {
    id?: string;
    value?: number;
    netValue?: number;
    billingType?: string;
    externalReference?: string | null;
    status?: string;
    split?: Array<{
      walletId?: string;
      fixedValue?: number;
      percentualValue?: number;
      totalValue?: number;
    }>;
  };
  transfer?: {
    id?: string;
    value?: number;
    status?: string;
    failReason?: string | null;
  };
}

function mapTransferStatus(event: string): PayoutStatus | null {
  switch (event) {
    case "TRANSFER_DONE":
      return "DONE";
    case "TRANSFER_FAILED":
      return "FAILED";
    case "TRANSFER_CANCELLED":
      return "CANCELED";
    case "TRANSFER_CREATED":
    case "TRANSFER_PENDING":
    case "TRANSFER_IN_BANK_PROCESSING":
      return "PROCESSING";
    default:
      return null;
  }
}

const webhookTransactionInclude = {
  photographer: {
    select: {
      id: true,
      asaasApiKeyEncrypted: true,
      platformFeePercent: true,
    },
  },
  contract: {
    include: {
      proposal: {
        select: {
          id: true,
          publicToken: true,
          title: true,
          remainingInstallments: true,
          allowCreditCard: true,
        },
      },
      client: { select: { id: true, name: true, phone: true, email: true } },
      photographer: {
        select: {
          id: true,
          name: true,
          studioName: true,
          phone: true,
          email: true,
          platformFeePercent: true,
          asaasWalletId: true,
          asaasApiKeyEncrypted: true,
          pixKey: true,
        },
      },
    },
  },
  extraPhotoOrder: {
    include: {
      gallery: {
        select: {
          id: true,
          publicToken: true,
          mode: true,
          title: true,
        },
      },
    },
  },
} satisfies Prisma.PaymentTransactionInclude;

type WebhookDbClient = Prisma.TransactionClient | typeof db;

async function resolveTransactionForWebhook(
  client: WebhookDbClient,
  params: {
    provider: PaymentProvider;
    externalPaymentId?: string | null;
    externalReference?: string | null;
    expectedPhotographerId?: string | null;
  }
) {
  const extId = params.externalPaymentId?.trim() || "";
  if (extId) {
    const byUnified = await client.paymentTransaction.findFirst({
      where: {
        gatewayProvider: params.provider,
        externalPaymentId: extId,
        ...(params.expectedPhotographerId
          ? { photographerId: params.expectedPhotographerId }
          : {}),
      },
      include: webhookTransactionInclude,
    });
    if (byUnified) return byUnified;

    if (params.provider === "ASAAS") {
      const byAsaasId = await client.paymentTransaction.findUnique({
        where: { asaasPaymentId: extId },
        include: webhookTransactionInclude,
      });
      if (
        byAsaasId &&
        (!params.expectedPhotographerId ||
          byAsaasId.photographerId === params.expectedPhotographerId)
      ) {
        return byAsaasId;
      }
    }
  }

  const ref = params.externalReference?.trim() || "";
  if (ref.startsWith("extra_order_")) {
    const orderId = ref.slice("extra_order_".length);
    const byOrder = await client.paymentTransaction.findUnique({
      where: { extraPhotoOrderId: orderId },
      include: webhookTransactionInclude,
    });
    if (
      byOrder &&
      (!params.expectedPhotographerId ||
        byOrder.photographerId === params.expectedPhotographerId)
    ) {
      return byOrder;
    }
  }

  const txId = ref.startsWith("contract_entry_")
    ? ref.slice("contract_entry_".length)
    : ref.startsWith("installment_")
      ? ref.slice("installment_".length)
      : ref.startsWith("tx_")
        ? ref.slice("tx_".length)
        : /^[a-z0-9]{20,36}$/i.test(ref)
          ? ref
          : "";

  if (!txId) return null;

  const byTx = await client.paymentTransaction.findUnique({
    where: { id: txId },
    include: webhookTransactionInclude,
  });
  if (
    byTx &&
    params.expectedPhotographerId &&
    byTx.photographerId !== params.expectedPhotographerId
  ) {
    return null;
  }
  return byTx;
}

function mapAsaasRemoteTransferStatus(
  remoteStatus?: string | null,
  fallbackStatus?: PayoutStatus | null
): PayoutStatus | null {
  switch (remoteStatus?.trim().toUpperCase()) {
    case "DONE":
      return "DONE";
    case "FAILED":
    case "BANK_PROCESSING_FAILED":
      return "FAILED";
    case "CANCELLED":
    case "CANCELED":
      return "CANCELED";
    case "PENDING":
    case "BANK_PROCESSING":
    case "IN_BANK_PROCESSING":
      return "PROCESSING";
    default:
      return fallbackStatus ?? null;
  }
}

type PaymentWebhookIntent =
  | "SETTLED"
  | "REFUNDED"
  | "OVERDUE"
  | "PENDING"
  | "IGNORED";

function resolveAuthoritativePaymentIntent(
  event: string,
  remoteStatus?: string | null
): PaymentWebhookIntent {
  if (remoteStatus) {
    switch (remoteStatus.trim().toUpperCase()) {
      case "RECEIVED":
      case "CONFIRMED":
      case "RECEIVED_IN_CASH":
      case "DUNNING_RECEIVED":
        return "SETTLED";
      case "REFUNDED":
      case "REFUND_REQUESTED":
      case "REFUND_IN_PROGRESS":
      case "CHARGEBACK_REQUESTED":
      case "CHARGEBACK_DISPUTE":
      case "AWAITING_CHARGEBACK_REVERSAL":
        return "REFUNDED";
      case "OVERDUE":
        return "OVERDUE";
      case "PENDING":
      case "AWAITING_RISK_ANALYSIS":
        return "PENDING";
      case "DELETED":
        return "IGNORED";
      default:
        break;
    }
  }

  switch (event) {
    case "PAYMENT_CONFIRMED":
    case "PAYMENT_RECEIVED":
      return "SETTLED";
    case "PAYMENT_REFUNDED":
    case "PAYMENT_CHARGEBACK_REQUESTED":
      return "REFUNDED";
    case "PAYMENT_OVERDUE":
      return "OVERDUE";
    default:
      return "IGNORED";
  }
}

function resolveMercadoPagoWebhookIntent(status?: string | null): PaymentWebhookIntent {
  switch ((status ?? "").trim().toLowerCase()) {
    case "approved":
    case "authorized":
      return "SETTLED";
    case "refunded":
    case "charged_back":
      return "REFUNDED";
    case "cancelled":
    case "rejected":
      return "IGNORED";
    case "pending":
    case "in_process":
    case "in_mediation":
    default:
      return "PENDING";
  }
}

async function recomputeContractPaidAmount(
  tx: Prisma.TransactionClient,
  contractId: string,
  totalAmount: number
): Promise<number> {
  const paidRows = await tx.paymentTransaction.findMany({
    where: {
      contractId,
      origin: { in: ["CONTRACT_ENTRY", "CONTRACT_INSTALLMENT"] },
      status: { in: ["RECEIVED", "CONFIRMED"] },
    },
    select: {
      baseAmount: true,
      grossAmount: true,
    },
  });
  // Usa o principal contratual (baseAmount quando houver repasse de taxa ao cliente; senão grossAmount legado)
  const sum = paidRows.reduce(
    (acc, row) => acc + Number(row.baseAmount ?? row.grossAmount),
    0
  );
  return Math.min(totalAmount, Number(Math.max(0, sum).toFixed(2)));
}

const TERMINAL_PAYOUT_STATUSES = new Set<PayoutStatus>([
  "DONE",
  "CANCELED",
  "FAILED",
]);

interface UnifiedWebhookSettlementInput {
  preTargetId: string;
  contractId: string | null;
  extraPhotoOrderId: string | null;
  provider: PaymentProvider;
  event: string;
  intent: PaymentWebhookIntent;
  externalPaymentId?: string | null;
  paidAt?: Date | null;
  methodOverride?: PaymentMethod | null;
  remoteNetValue?: number | null;
  remoteGatewayFee?: number | null;
  remotePlatformSplitFee?: number | null;
  remoteSplitSum?: number;
  allowRevertFromRefunded?: boolean;
  awaitNotifications?: boolean;
}

/**
 * Motor unificado e 100% idempotente de liquidação de cobranças para qualquer gateway (Asaas ou Mercado Pago).
 */
async function applyUnifiedPaymentWebhookOutcome(
  input: UnifiedWebhookSettlementInput
) {
  if (input.intent === "IGNORED" || input.intent === "PENDING") {
    return {
      ok: true,
      ignored: true,
      event: input.event,
      resolvedIntent: input.intent,
    };
  }

  if (input.intent === "OVERDUE") {
    const overdueResult = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM "PaymentTransaction" WHERE id = ${input.preTargetId} FOR UPDATE`;
      const target = await tx.paymentTransaction.findUnique({
        where: { id: input.preTargetId },
        select: { id: true, status: true },
      });
      if (!target) return null;

      if (target.status === "PENDING") {
        await tx.paymentTransaction.update({
          where: { id: target.id },
          data: { status: "OVERDUE" },
        });
        return { id: target.id, idempotent: false };
      }

      return { id: target.id, idempotent: true };
    });

    if (overdueResult && !overdueResult.idempotent) {
      safeRevalidatePath("/finance");
      safeRevalidatePath("/dashboard");
    }

    return {
      ok: true,
      event: input.event,
      idempotent: overdueResult?.idempotent ?? true,
      transactionId: overdueResult?.id ?? null,
    };
  }

  if (input.intent === "REFUNDED") {
    const refundedResult = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM "PaymentTransaction" WHERE id = ${input.preTargetId} FOR UPDATE`;
      if (input.contractId) {
        await tx.$executeRaw`SELECT id FROM "Contract" WHERE id = ${input.contractId} FOR UPDATE`;
      }
      if (input.extraPhotoOrderId) {
        await tx.$executeRaw`SELECT id FROM "ExtraPhotoOrder" WHERE id = ${input.extraPhotoOrderId} FOR UPDATE`;
      }

      const target = await tx.paymentTransaction.findUnique({
        where: { id: input.preTargetId },
        include: webhookTransactionInclude,
      });
      if (!target) return null;

      if (target.status === "REFUNDED") {
        return { id: target.id, idempotent: true };
      }

      await tx.paymentTransaction.update({
        where: { id: target.id },
        data: { status: "REFUNDED" },
      });

      if (target.extraPhotoOrderId && target.extraPhotoOrder) {
        await tx.extraPhotoOrder.update({
          where: { id: target.extraPhotoOrderId },
          data: { status: "REFUNDED" },
        });
        const refundedPhotoIds = parseExtraOrderPhotoIds(
          target.extraPhotoOrder.photoIdsJson
        );
        if (refundedPhotoIds.length > 0) {
          await tx.galleryPhoto.updateMany({
            where: {
              galleryId: target.extraPhotoOrder.gallery.id,
              id: { in: refundedPhotoIds },
              selectionState: "SELECTED_EXTRA",
            },
            data: { isUnlockedForDownload: false },
          });
        }
      }

      if (target.contract) {
        const nextPaid = await recomputeContractPaidAmount(
          tx,
          target.contract.id,
          Number(target.contract.totalAmount)
        );
        await tx.contract.update({
          where: { id: target.contract.id },
          data: { paidAmount: nextPaid.toFixed(2) },
        });
      }

      return { id: target.id, idempotent: false };
    });

    if (refundedResult && !refundedResult.idempotent) {
      safeRevalidatePath("/finance");
      safeRevalidatePath("/dashboard");
      safeRevalidatePath("/contracts");
      safeRevalidatePath("/galleries");
    }

    return {
      ok: true,
      event: input.event,
      idempotent: refundedResult?.idempotent ?? true,
      transactionId: refundedResult?.id ?? null,
    };
  }

  // intent === "SETTLED"
  const now = input.paidAt ?? new Date();
  const pendingInstallmentsToIssue: Array<{
    txId: string;
    gatewayIdempotencyKey: string;
    baseAmount: number;
    pricing: ClientPassThroughPricing;
    dueDate: Date;
    index: number;
    totalCount: number;
    contractTitle: string;
    photographerId: string;
    studioName: string;
    proposalPublicToken: string;
    maxCardInstallments: number;
    client: {
      id: string;
      name: string;
      email: string | null;
      cpf: string | null;
      phone: string;
      asaasCustomerId: string | null;
      asaasCustomerIdempotencyKey: string | null;
      mercadoPagoCustomerId: string | null;
    };
  }> = [];

  const activeGatewayForEntry = await resolveActiveGatewayContext(
    (
      await db.paymentTransaction.findUnique({
        where: { id: input.preTargetId },
        select: { photographerId: true },
      })
    )?.photographerId ?? ""
  ).catch(() => null);

  const txResult = await db.$transaction(async (tx) => {
    const queuedNotifications: Array<StudioNotificationJobData | null> = [];

    await tx.$executeRaw`SELECT id FROM "PaymentTransaction" WHERE id = ${input.preTargetId} FOR UPDATE`;
    if (input.contractId) {
      await tx.$executeRaw`SELECT id FROM "Contract" WHERE id = ${input.contractId} FOR UPDATE`;
    }
    if (input.extraPhotoOrderId) {
      await tx.$executeRaw`SELECT id FROM "ExtraPhotoOrder" WHERE id = ${input.extraPhotoOrderId} FOR UPDATE`;
    }

    const target = await tx.paymentTransaction.findUnique({
      where: { id: input.preTargetId },
      include: {
        ...webhookTransactionInclude,
        contract: {
          include: {
            ...webhookTransactionInclude.contract.include,
            proposal: {
              select: {
                id: true,
                publicToken: true,
                title: true,
                remainingInstallments: true,
                allowCreditCard: true,
                maxCardInstallments: true,
              },
            },
            client: {
              select: {
                id: true,
                name: true,
                phone: true,
                email: true,
                cpf: true,
                asaasCustomerId: true,
                asaasCustomerIdempotencyKey: true,
                mercadoPagoCustomerId: true,
              },
            },
          },
        },
      },
    });
    if (!target) {
      return { found: false as const, queuedNotifications };
    }

    if (
      target.status === "RECEIVED" ||
      target.status === "CONFIRMED" ||
      target.status === "CANCELED" ||
      target.extraPhotoOrder?.status === "CANCELED" ||
      (target.status === "REFUNDED" && !input.allowRevertFromRefunded)
    ) {
      const canceledRejected =
        target.status === "CANCELED" ||
        target.extraPhotoOrder?.status === "CANCELED";
      return {
        found: true as const,
        idempotent: true,
        canceledRejected,
        transactionId: target.id,
        origin: target.origin,
        queuedNotifications,
      };
    }

    const grossAmount = Number(target.grossAmount);
    const splitFee =
      typeof input.remotePlatformSplitFee === "number" &&
      input.remotePlatformSplitFee >= 0
        ? input.remotePlatformSplitFee
        : Number(target.platformSplitFee);
    let gatewayFee = Number(target.gatewayFee);
    let netAmount = Number(target.netPhotographerAmount);

    if (
      typeof input.remoteGatewayFee === "number" &&
      input.remoteGatewayFee >= 0 &&
      grossAmount > 0
    ) {
      gatewayFee = Number(input.remoteGatewayFee.toFixed(2));
      netAmount =
        typeof input.remoteNetValue === "number" && input.remoteNetValue > 0
          ? Number(input.remoteNetValue.toFixed(2))
          : Math.max(
              0,
              Number((grossAmount - splitFee - gatewayFee).toFixed(2))
            );
    } else if (
      typeof input.remoteNetValue === "number" &&
      input.remoteNetValue > 0 &&
      grossAmount > 0
    ) {
      const rawDiff = Math.max(
        0,
        Number((grossAmount - input.remoteNetValue).toFixed(2))
      );
      const splitIncluded =
        (input.remoteSplitSum ?? 0) > 0 && rawDiff >= splitFee - 0.02;

      gatewayFee = splitIncluded
        ? Math.max(0, Number((rawDiff - splitFee).toFixed(2)))
        : Math.min(
            rawDiff,
            Math.max(0, Number((grossAmount - splitFee).toFixed(2)))
          );

      netAmount = Math.max(
        0,
        Number((grossAmount - splitFee - gatewayFee).toFixed(2))
      );
    }

    await tx.paymentTransaction.update({
      where: { id: target.id },
      data: {
        status: "RECEIVED",
        paidAt: target.paidAt ?? now,
        method: input.methodOverride ?? undefined,
        gatewayProvider: target.gatewayProvider ?? input.provider,
        platformSplitFee: splitFee.toFixed(2),
        gatewayFee: gatewayFee.toFixed(2),
        netPhotographerAmount: netAmount.toFixed(2),
        externalPaymentId:
          target.externalPaymentId ?? input.externalPaymentId ?? undefined,
        asaasPaymentId:
          input.provider === "ASAAS"
            ? target.asaasPaymentId ?? input.externalPaymentId ?? undefined
            : target.asaasPaymentId,
      },
    });

    if (target.origin === "CONTRACT_ENTRY" && target.contract) {
      const contract = target.contract;
      if (contract.status === "CANCELED") {
        return {
          found: true as const,
          idempotent: true,
          canceledRejected: true,
          transactionId: target.id,
          origin: target.origin,
          queuedNotifications,
        };
      }
      const totalAmount = Number(contract.totalAmount);
      const nextPaid = await recomputeContractPaidAmount(
        tx,
        contract.id,
        totalAmount
      );

      await tx.contract.update({
        where: { id: contract.id },
        data: {
          status: "ACTIVE",
          paidAmount: nextPaid.toFixed(2),
        },
      });

      const remainingAmount = Number(
        Math.max(0, totalAmount - nextPaid).toFixed(2)
      );

      if (remainingAmount > 0.01) {
        const existingInstallments = await tx.paymentTransaction.count({
          where: {
            contractId: contract.id,
            origin: "CONTRACT_INSTALLMENT",
          },
        });

        if (existingInstallments === 0) {
          const schedule = calculateRemainingSchedule(
            remainingAmount,
            contract.proposal.remainingInstallments
          );
          const installmentValues = resolveInstallmentAmounts(
            remainingAmount,
            schedule.installmentsCount
          );
          const platformPct = Number(contract.photographer.platformFeePercent);
          const instProvider =
            activeGatewayForEntry?.provider ?? input.provider;
          const instConfigured = activeGatewayForEntry?.configured ?? false;

          for (let i = 0; i < installmentValues.length; i += 1) {
            const instBaseAmount = installmentValues[i] ?? 0;
            if (instBaseAmount <= 0) continue;
            const instDue = addDays(now, (i + 1) * 30);
            const pricing = calculateClientPassThroughPricing({
              baseAmount: instBaseAmount,
              provider: instProvider,
              method: "PIX",
              platformFeePercent: platformPct,
              gatewayConfigured: instConfigured,
            });
            const installmentIdemKey = generateUuidV4();

            const createdInst = await tx.paymentTransaction.create({
              data: {
                photographerId: contract.photographerId,
                contractId: contract.id,
                origin: "CONTRACT_INSTALLMENT",
                method: "PIX",
                status: "PENDING",
                gatewayProvider: instProvider,
                gatewayConnectionId: activeGatewayForEntry?.connectionId ?? null,
                baseAmount: pricing.baseAmount.toFixed(2),
                grossAmount: pricing.grossAmount.toFixed(2),
                platformSplitFee: pricing.platformSplitFee.toFixed(2),
                gatewayFee: pricing.gatewayFee.toFixed(2),
                netPhotographerAmount: pricing.netPhotographerAmount.toFixed(2),
                dueDate: instDue,
                gatewayIdempotencyKey: installmentIdemKey,
              },
            });

            pendingInstallmentsToIssue.push({
              txId: createdInst.id,
              gatewayIdempotencyKey: createdInst.gatewayIdempotencyKey,
              baseAmount: instBaseAmount,
              pricing,
              dueDate: instDue,
              index: i + 1,
              totalCount: installmentValues.length,
              contractTitle: contract.proposal.title,
              photographerId: contract.photographerId,
              studioName:
                contract.photographer.studioName?.trim() ||
                contract.photographer.name,
              proposalPublicToken: contract.proposal.publicToken,
              maxCardInstallments: contract.proposal.maxCardInstallments,
              client: contract.client,
            });
          }
        }
      } else {
        const linkedGalleries = await tx.gallery.findMany({
          where: { contractId: contract.id, status: "DELIVERED" },
          select: { id: true, mode: true, status: true },
        });
        for (const g of linkedGalleries) {
          await syncDeliveredGalleryUnlockState(tx, {
            galleryId: g.id,
            mode: g.mode,
            status: g.status,
            contractSettled: true,
          });
        }
      }

      const studioName =
        contract.photographer.studioName?.trim() || contract.photographer.name;

      queuedNotifications.push(
        await createQueuedNotificationLog(tx, {
          photographerId: contract.photographerId,
          recipientRole: "CLIENT",
          recipientName: contract.client.name,
          recipientPhone: contract.client.phone,
          recipientEmail: contract.client.email,
          triggerEvent: "CONTRACT_ENTRY_PAID",
          dedupKey: `notify:CONTRACT_ENTRY_PAID:CLIENT:${contract.id}:${target.id}`,
          subject: `Entrada confirmada: "${contract.proposal.title}" - ${studioName}`,
          messageText: `Pagamento da entrada (${formatCurrencyBrl(
            grossAmount
          )}) confirmado para "${contract.proposal.title}" em *${studioName}*! Seu contrato está ativo e a data garantida na agenda.`,
          templateVars: {
            cliente_nome: contract.client.name.split(" ")[0] || contract.client.name,
            estudio_nome: studioName,
            titulo: contract.proposal.title,
            valor_entrada: formatCurrencyBrl(grossAmount),
          },
        })
      );

      queuedNotifications.push(
        await createPhotographerAlert(tx, {
          photographerId: contract.photographerId,
          photographerName: contract.photographer.name,
          photographerPhone: contract.photographer.phone,
          photographerEmail: contract.photographer.email,
          category: "SALE",
          triggerEvent: "CONTRACT_ENTRY_PAID",
          title: `Entrada recebida de ${contract.client.name}`,
          body: `Entrada de ${formatCurrencyBrl(grossAmount)} confirmada de ${
            contract.client.name
          } no contrato "${contract.proposal.title}". Contrato ativado no painel.`,
          subject: `Entrada recebida de ${contract.client.name}`,
          href: "/finance",
          entityType: "CONTRACT",
          entityId: contract.id,
          externalDedupKey: `notify:CONTRACT_ENTRY_PAID:PHOTOGRAPHER:${contract.id}:${target.id}`,
          panelDedupKey: `panel:CONTRACT_ENTRY_PAID:${contract.id}:${target.id}`,
        })
      );

      return {
        found: true as const,
        idempotent: false,
        transactionId: target.id,
        origin: target.origin,
        proposalToken: contract.proposal.publicToken,
        queuedNotifications,
      };
    }

    if (target.origin === "CONTRACT_INSTALLMENT" && target.contract) {
      const contract = target.contract;
      const totalAmount = Number(contract.totalAmount);
      const nextPaid = await recomputeContractPaidAmount(
        tx,
        contract.id,
        totalAmount
      );

      const openRemaining = await tx.paymentTransaction.count({
        where: {
          contractId: contract.id,
          status: { in: ["PENDING", "OVERDUE"] },
        },
      });

      const contractFullySettled =
        openRemaining === 0 && nextPaid + 0.01 >= totalAmount;

      await tx.contract.update({
        where: { id: contract.id },
        data: {
          paidAmount: nextPaid.toFixed(2),
          ...(contractFullySettled ? { status: "COMPLETED" } : {}),
        },
      });

      if (contractFullySettled) {
        const linkedGalleries = await tx.gallery.findMany({
          where: { contractId: contract.id, status: "DELIVERED" },
          select: { id: true, mode: true, status: true },
        });
        for (const g of linkedGalleries) {
          await syncDeliveredGalleryUnlockState(tx, {
            galleryId: g.id,
            mode: g.mode,
            status: g.status,
            contractSettled: true,
          });
        }
      }

      const studioName =
        contract.photographer.studioName?.trim() || contract.photographer.name;
      queuedNotifications.push(
        await createQueuedNotificationLog(tx, {
          photographerId: contract.photographerId,
          recipientRole: "CLIENT",
          recipientName: contract.client.name,
          recipientPhone: contract.client.phone,
          recipientEmail: contract.client.email,
          triggerEvent: "INSTALLMENT_PAID",
          dedupKey: `notify:INSTALLMENT_PAID:CLIENT:${contract.id}:${target.id}`,
          subject: `Parcela confirmada: "${contract.proposal.title}" - ${studioName}`,
          messageText: `Confirmamos o pagamento da sua parcela (${formatCurrencyBrl(
            grossAmount
          )}) para o contrato "${contract.proposal.title}" (${studioName}). Obrigado!`,
          templateVars: {
            cliente_nome: contract.client.name.split(" ")[0] || contract.client.name,
            estudio_nome: studioName,
            titulo: contract.proposal.title,
            valor_parcela: formatCurrencyBrl(grossAmount),
          },
        })
      );

      queuedNotifications.push(
        await createPhotographerAlert(tx, {
          photographerId: contract.photographerId,
          photographerName: contract.photographer.name,
          photographerPhone: contract.photographer.phone,
          photographerEmail: contract.photographer.email,
          category: "SALE",
          triggerEvent: contractFullySettled
            ? "CONTRACT_COMPLETED"
            : "INSTALLMENT_PAID",
          title: contractFullySettled
            ? `Venda 100% quitada por ${contract.client.name}`
            : `Parcela recebida de ${contract.client.name}`,
          body: contractFullySettled
            ? `${contract.client.name} pagou ${formatCurrencyBrl(grossAmount)} e quitou integralmente o contrato "${contract.proposal.title}" (${formatCurrencyBrl(totalAmount)}).`
            : `${contract.client.name} pagou uma parcela de ${formatCurrencyBrl(grossAmount)} no contrato "${contract.proposal.title}".`,
          subject: contractFullySettled
            ? `Contrato 100% quitado: "${contract.proposal.title}"`
            : `Parcela recebida de ${contract.client.name}`,
          href: "/finance",
          entityType: "CONTRACT",
          entityId: contract.id,
          externalDedupKey: `notify:${contractFullySettled ? "CONTRACT_COMPLETED" : "INSTALLMENT_PAID"}:PHOTOGRAPHER:${contract.id}:${target.id}`,
          panelDedupKey: `panel:${contractFullySettled ? "CONTRACT_COMPLETED" : "INSTALLMENT_PAID"}:${contract.id}:${target.id}`,
        })
      );

      return {
        found: true as const,
        idempotent: false,
        transactionId: target.id,
        origin: target.origin,
        proposalToken: contract.proposal.publicToken,
        queuedNotifications,
      };
    }

    if (target.origin === "EXTRA_PHOTOS_ORDER" && target.extraPhotoOrder) {
      const extraOrder = target.extraPhotoOrder;

      if (extraOrder.status !== "RECEIVED") {
        await tx.extraPhotoOrder.update({
          where: { id: extraOrder.id },
          data: {
            status: "RECEIVED",
            paidAt: extraOrder.paidAt ?? now,
          },
        });
      }

      const advanced = await advanceGalleryAfterSelectionOrPayment(tx, {
        galleryId: extraOrder.gallery.id,
        triggerEvent: "EXTRA_PHOTOS_PAID",
        dedupKeyPrefix: `extra_order:${extraOrder.id}`,
        paidExtraPhotoIds: parseExtraOrderPhotoIds(extraOrder.photoIdsJson),
      });
      queuedNotifications.push(...advanced.notificationJobs);

      return {
        found: true as const,
        idempotent: false,
        transactionId: target.id,
        origin: target.origin,
        galleryToken: extraOrder.gallery.publicToken,
        galleryId: extraOrder.gallery.id,
        queuedNotifications,
      };
    }

    return {
      found: true as const,
      idempotent: false,
      transactionId: target.id,
      origin: target.origin,
      queuedNotifications,
    };
  });

  if (!txResult.found) {
    return { ok: true, ignored: true, reason: "PAYMENT_NOT_FOUND" };
  }

  // Emissão externa via Strategy das parcelas futuras agendadas (fora da transação PostgreSQL)
  if (!txResult.idempotent && pendingInstallmentsToIssue.length > 0 && activeGatewayForEntry) {
    for (const item of pendingInstallmentsToIssue) {
      try {
        const charge = await issueChargeViaStrategy({
          gatewayCtx: activeGatewayForEntry,
          studioName: item.studioName,
          client: item.client,
          origin: "CONTRACT_INSTALLMENT",
          billingType: "PIX",
          pricing: item.pricing,
          dueDate: item.dueDate,
          description: `Parcela ${item.index}/${item.totalCount} - ${item.contractTitle}`,
          externalReference: `installment_${item.txId}`,
          transactionId: item.txId,
          idempotencyKey: item.gatewayIdempotencyKey,
          maxCardInstallments: item.maxCardInstallments,
          backUrlPath: `/p/${item.proposalPublicToken}`,
        });

        await db.paymentTransaction.update({
          where: { id: item.txId },
          data: {
            gatewayProvider: charge.provider,
            gatewayConnectionId: activeGatewayForEntry.connectionId,
            externalPaymentId: charge.externalPaymentId,
            externalPreferenceId: charge.externalPreferenceId,
            checkoutUrl: charge.checkoutUrl,
            asaasPaymentId: charge.asaasPaymentId,
            asaasInvoiceUrl: charge.asaasInvoiceUrl,
            pixQrCodeBase64: charge.pixQrCodeBase64,
            pixCopyPastePayload: charge.pixCopyPastePayload,
          },
        });
      } catch {
        // Mantém a parcela registrada no painel mesmo se a geração remota atrasar
      }
    }
  }

  if (!txResult.idempotent && txResult.queuedNotifications.length > 0) {
    await dispatchStudioNotifications(txResult.queuedNotifications, {
      awaitCompletion: input.awaitNotifications ?? false,
    });
  }

  safeRevalidatePath("/finance");
  safeRevalidatePath("/contracts");
  safeRevalidatePath("/proposals");
  safeRevalidatePath("/dashboard");
  safeRevalidatePath("/galleries");
  safeRevalidatePath("/settings");

  if ("proposalToken" in txResult && txResult.proposalToken) {
    safeRevalidatePath(`/p/${txResult.proposalToken}`);
  }
  if ("galleryToken" in txResult && txResult.galleryToken) {
    safeRevalidatePath(`/g/${txResult.galleryToken}`);
  }
  if ("galleryId" in txResult && txResult.galleryId) {
    safeRevalidatePath(`/galleries/${txResult.galleryId}`);
  }

  return {
    ok: true,
    event: input.event,
    idempotent: txResult.idempotent,
    ...("canceledRejected" in txResult && txResult.canceledRejected
      ? { canceledRejected: true }
      : {}),
    transactionId: txResult.transactionId,
    origin: txResult.origin,
  };
}

/**
 * Processa eventos de Webhook do Asaas: KYC de subcontas (`ACCOUNT_STATUS_*`),
 * transferências (`TRANSFER_*`) e cobranças (`PAYMENT_*`) com consulta autoritativa e idempotência.
 */
export async function processAsaasWebhookEvent(
  payload: AsaasWebhookPayload & {
    account?: { id?: string | null };
    accountStatus?: {
      id?: string | null;
      commercialInfo?: string;
      document?: string;
      bankAccountInfo?: string;
      general?: string;
    };
  },
  options?: { awaitNotifications?: boolean }
) {
  const event = payload.event?.trim() || "";
  if (!event) {
    throw new PaymentServiceError("Campo `event` ausente no webhook.", 400);
  }

  // 0. Eventos de Situação Cadastral / KYC da Subconta Asaas
  if (event.toUpperCase().startsWith("ACCOUNT_STATUS")) {
    const kycResult = await applyAsaasAccountStatusWebhook(payload);
    return {
      ok: true,
      event,
      ignored: !kycResult.handled,
      ...kycResult,
    };
  }

  // 1. Eventos de Transferência / Saque (PayoutRequest)
  const webhookTransferStatus = mapTransferStatus(event);
  if (webhookTransferStatus && payload.transfer?.id) {
    const transferId = payload.transfer.id;
    const prePayout = await db.payoutRequest.findUnique({
      where: { asaasTransferId: transferId },
      select: {
        id: true,
        status: true,
        amount: true,
        photographerId: true,
        photographer: {
          select: {
            name: true,
            phone: true,
            email: true,
            asaasApiKeyEncrypted: true,
          },
        },
      },
    });

    if (!prePayout) {
      return { ok: true, ignored: true, reason: "TRANSFER_NOT_FOUND" };
    }

    const asaasCtx = await resolveGatewayContextForTransaction({
      photographerId: prePayout.photographerId,
      gatewayProvider: "ASAAS",
    }).catch(() => null);

    let remoteTransfer: Awaited<ReturnType<typeof getAsaasTransfer>> = null;
    const subKeyPlain =
      asaasCtx?.credential ??
      (prePayout.photographer?.asaasApiKeyEncrypted
        ? decryptSecret(prePayout.photographer.asaasApiKeyEncrypted)
        : null);

    if (subKeyPlain) {
      try {
        remoteTransfer = await getAsaasTransfer(subKeyPlain, transferId);
      } catch (err) {
        if (!(err instanceof AsaasApiError && err.status === 404)) {
          throw err;
        }
      }
    }

    const authoritativeStatus =
      mapAsaasRemoteTransferStatus(remoteTransfer?.status, webhookTransferStatus) ??
      webhookTransferStatus;
    const authoritativeFailReason =
      remoteTransfer?.failReason ?? payload.transfer.failReason;

    const txResult = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM "PayoutRequest" WHERE id = ${prePayout.id} FOR UPDATE`;
      const locked = await tx.payoutRequest.findUnique({
        where: { id: prePayout.id },
        select: { id: true, status: true },
      });
      if (!locked) {
        return { found: false as const, idempotent: true, status: authoritativeStatus };
      }

      if (locked.status === authoritativeStatus) {
        return { found: true as const, idempotent: true, status: locked.status };
      }

      if (
        locked.status === "DONE" ||
        (TERMINAL_PAYOUT_STATUSES.has(locked.status) &&
          !TERMINAL_PAYOUT_STATUSES.has(authoritativeStatus))
      ) {
        return {
          found: true as const,
          idempotent: true,
          ignoredOutOfOrder: true,
          status: locked.status,
        };
      }

      await tx.payoutRequest.update({
        where: { id: locked.id },
        data: {
          status: authoritativeStatus,
          completedAt: authoritativeStatus === "DONE" ? new Date() : undefined,
          failureReason:
            authoritativeStatus === "FAILED"
              ? authoritativeFailReason ||
                "Falha reportada pelo banco na transferência Pix."
              : null,
        },
      });

      return {
        found: true as const,
        idempotent: false,
        status: authoritativeStatus,
      };
    });

    if (!txResult.found) {
      return { ok: true, ignored: true, reason: "TRANSFER_NOT_FOUND" };
    }

    if (
      !txResult.idempotent &&
      (txResult.status === "DONE" || txResult.status === "FAILED")
    ) {
      await notifyPayoutStatusChanged({
        photographerId: prePayout.photographerId,
        photographerName: prePayout.photographer.name,
        photographerPhone: prePayout.photographer.phone,
        photographerEmail: prePayout.photographer.email,
        payoutId: prePayout.id,
        amount: Number(prePayout.amount),
        status: txResult.status,
        failureReason: authoritativeFailReason ?? null,
      }).catch(() => undefined);
    }

    safeRevalidatePath("/finance");
    safeRevalidatePath("/dashboard");

    return {
      ok: true,
      event,
      payoutId: prePayout.id,
      status: txResult.status,
      idempotent: txResult.idempotent,
    };
  }

  // 2. Eventos de Cobrança (PaymentTransaction)
  if (!payload.payment) {
    return { ok: true, ignored: true, event };
  }

  const webhookPayment = payload.payment;
  const preTarget = await resolveTransactionForWebhook(db, {
    provider: "ASAAS",
    externalPaymentId: webhookPayment.id,
    externalReference: webhookPayment.externalReference,
  });
  if (!preTarget) {
    return { ok: true, ignored: true, reason: "PAYMENT_NOT_FOUND" };
  }

  const paymentIdToFetch =
    preTarget.externalPaymentId ??
    preTarget.asaasPaymentId ??
    webhookPayment.id ??
    null;

  const txAsaasCtx = await resolveGatewayContextForTransaction({
    photographerId: preTarget.photographerId,
    gatewayProvider: "ASAAS",
    gatewayConnectionId: preTarget.gatewayConnectionId,
  }).catch(() => null);

  let remotePayment: Awaited<ReturnType<typeof getAsaasPayment>> = null;
  if (paymentIdToFetch && txAsaasCtx?.credential) {
    try {
      remotePayment = await getAsaasPayment(txAsaasCtx.credential, paymentIdToFetch);
    } catch (err) {
      if (!(err instanceof AsaasApiError && err.status === 404)) {
        throw err;
      }
    }

    if (
      !remotePayment &&
      !isSimulatedAsaasKey(txAsaasCtx.credential) &&
      !paymentIdToFetch.startsWith("pay_local_")
    ) {
      return { ok: true, ignored: true, event, reason: "ASAAS_PAYMENT_NOT_FOUND" };
    }
  }

  const effectiveSplit = remotePayment?.split ?? webhookPayment.split;
  const splitSum = Array.isArray(effectiveSplit)
    ? effectiveSplit.reduce((acc, item) => acc + Number(item.totalValue ?? 0), 0)
    : 0;

  const intent = resolveAuthoritativePaymentIntent(event, remotePayment?.status);
  if (intent === "SETTLED") {
    const authoritativeGross = remotePayment?.value ?? webhookPayment.value;
    if (
      typeof authoritativeGross === "number" &&
      Number.isFinite(authoritativeGross) &&
      authoritativeGross > 0 &&
      Math.abs(authoritativeGross - Number(preTarget.grossAmount)) > 0.01
    ) {
      return { ok: true, ignored: true, event, reason: "AMOUNT_MISMATCH" };
    }
  }
  const allowRevertFromRefunded = Boolean(
    remotePayment &&
      (remotePayment.status === "RECEIVED" ||
        remotePayment.status === "CONFIRMED" ||
        remotePayment.status === "RECEIVED_IN_CASH")
  );

  return applyUnifiedPaymentWebhookOutcome({
    preTargetId: preTarget.id,
    contractId: preTarget.contractId,
    extraPhotoOrderId: preTarget.extraPhotoOrderId,
    provider: "ASAAS",
    event,
    intent,
    externalPaymentId: remotePayment?.id || webhookPayment.id || null,
    remoteNetValue: remotePayment?.netValue ?? webhookPayment.netValue ?? null,
    remoteSplitSum: splitSum,
    allowRevertFromRefunded,
    awaitNotifications: options?.awaitNotifications,
  });
}

export interface MercadoPagoWebhookPayload {
  id?: string | number;
  live_mode?: boolean;
  type?: string;
  topic?: string;
  action?: string;
  user_id?: string | number;
  data?: {
    id?: string | number;
  };
}

/**
 * Processa notificações de Webhook do Mercado Pago consultando a API oficial (`GET /v1/payments/{id}`)
 * com auto-refresh OAuth2 e aplicando a liquidação no motor unificado idempotente.
 */
export async function processMercadoPagoWebhookEvent(
  payload: MercadoPagoWebhookPayload,
  options?: { awaitNotifications?: boolean }
) {
  const topic = String(payload.type || payload.topic || "").trim().toLowerCase();
  const action = String(payload.action || "").trim().toLowerCase();
  const eventLabel = action || topic || "mercadopago.payment";

  if (topic && topic !== "payment") {
    return {
      ok: true,
      ignored: true,
      event: eventLabel,
      reason: "NON_PAYMENT_TOPIC",
    };
  }

  const mpPaymentId = String(payload.data?.id ?? payload.id ?? "").trim();
  if (!mpPaymentId) {
    return {
      ok: true,
      ignored: true,
      event: eventLabel,
      reason: "MP_PAYMENT_ID_MISSING",
    };
  }

  const webhookUserId =
    payload.user_id !== undefined && payload.user_id !== null
      ? String(payload.user_id).trim()
      : null;

  // 1. Tenta localizar transação já vinculada ao paymentId (ex.: Pix direto)
  let preTarget = await resolveTransactionForWebhook(db, {
    provider: "MERCADOPAGO",
    externalPaymentId: mpPaymentId,
  });

  // 2. Descobre conexão MP do fotógrafo (pela transação encontrada ou via user_id do webhook)
  const mpConnection = await withServiceDb(async (tx) => {
    if (preTarget) {
      return tx.gatewayConnection.findUnique({
        where: {
          photographerId_provider: {
            photographerId: preTarget.photographerId,
            provider: "MERCADOPAGO",
          },
        },
        select: { id: true, photographerId: true, externalAccountId: true },
      });
    }

    if (webhookUserId) {
      return tx.gatewayConnection.findFirst({
        where: {
          provider: "MERCADOPAGO",
          externalAccountId: webhookUserId,
        },
        select: { id: true, photographerId: true, externalAccountId: true },
      });
    }

    return null;
  });

  if (!mpConnection) {
    return {
      ok: true,
      ignored: true,
      event: eventLabel,
      reason: "MP_CONNECTION_NOT_FOUND",
    };
  }

  // Garante validade e eventual refresh automático do token OAuth2 antes de consultar o pagamento
  const accessToken = await ensureValidMercadoPagoTokenForConnection(mpConnection.id);
  const remotePayment = await getMercadoPagoPayment(accessToken, mpPaymentId);

  if (!remotePayment?.id) {
    return {
      ok: true,
      ignored: true,
      event: eventLabel,
      reason: "MP_PAYMENT_NOT_FOUND",
    };
  }

  // Em Checkout Pro (Cartão), o externalPaymentId só é conhecido após pagamento; resolvemos por external_reference
  if (!preTarget) {
    preTarget = await resolveTransactionForWebhook(db, {
      provider: "MERCADOPAGO",
      externalPaymentId: String(remotePayment.id),
      externalReference: remotePayment.external_reference ?? null,
      expectedPhotographerId: mpConnection.photographerId,
    });
  }

  if (!preTarget || preTarget.photographerId !== mpConnection.photographerId) {
    return {
      ok: true,
      ignored: true,
      event: eventLabel,
      reason: "PAYMENT_NOT_FOUND",
    };
  }

  let gatewayFee = 0;
  let platformSplitFee = 0;
  if (Array.isArray(remotePayment.fee_details)) {
    for (const fee of remotePayment.fee_details) {
      const amount = Number(fee.amount ?? 0);
      if (!Number.isFinite(amount) || amount <= 0) continue;
      if (fee.type === "application_fee" || fee.type === "marketplace_fee") {
        platformSplitFee += amount;
      } else {
        gatewayFee += amount;
      }
    }
  }

  const intent = resolveMercadoPagoWebhookIntent(remotePayment.status);
  if (intent === "SETTLED") {
    if (
      remotePayment.currency_id &&
      String(remotePayment.currency_id).toUpperCase() !== "BRL"
    ) {
      return {
        ok: true,
        ignored: true,
        event: eventLabel,
        reason: "CURRENCY_MISMATCH",
      };
    }

    if (
      typeof remotePayment.transaction_amount === "number" &&
      Number.isFinite(remotePayment.transaction_amount) &&
      Math.abs(remotePayment.transaction_amount - Number(preTarget.grossAmount)) >
        0.01
    ) {
      return {
        ok: true,
        ignored: true,
        event: eventLabel,
        reason: "AMOUNT_MISMATCH",
      };
    }
  }

  const methodOverride: PaymentMethod | null =
    remotePayment.payment_method_id === "pix" ||
    remotePayment.payment_type_id === "bank_transfer"
      ? "PIX"
      : remotePayment.payment_type_id === "credit_card"
        ? "CREDIT_CARD"
        : null;

  return applyUnifiedPaymentWebhookOutcome({
    preTargetId: preTarget.id,
    contractId: preTarget.contractId,
    extraPhotoOrderId: preTarget.extraPhotoOrderId,
    provider: "MERCADOPAGO",
    event: eventLabel,
    intent,
    externalPaymentId: String(remotePayment.id),
    paidAt: remotePayment.date_approved
      ? new Date(remotePayment.date_approved)
      : null,
    methodOverride,
    remoteNetValue:
      typeof remotePayment.transaction_details?.net_received_amount === "number"
        ? remotePayment.transaction_details.net_received_amount
        : null,
    remoteGatewayFee: gatewayFee > 0 ? gatewayFee : null,
    remotePlatformSplitFee: platformSplitFee > 0 ? platformSplitFee : null,
    allowRevertFromRefunded: remotePayment.status === "approved",
    awaitNotifications: options?.awaitNotifications,
  });
}

export interface SerializedFinanceTransaction {
  id: string;
  origin: PaymentOrigin;
  method: PaymentMethod;
  status: PaymentStatus;
  gatewayProvider: PaymentProvider;
  baseAmount: number;
  grossAmount: number;
  platformSplitFee: number;
  gatewayFee: number;
  netPhotographerAmount: number;
  dueDate: string;
  paidAt: string | null;
  createdAt: string;
  externalPaymentId: string | null;
  checkoutUrl: string | null;
  asaasPaymentId: string | null;
  asaasInvoiceUrl: string | null;
  clientName: string;
  title: string;
  contextHref: string | null;
}

export interface SerializedPayoutRecord {
  id: string;
  amount: number;
  status: PayoutStatus;
  asaasTransferId: string | null;
  destinationPixKey: string;
  failureReason: string | null;
  requestedAt: string;
  completedAt: string | null;
}

export interface PhotographerFinanceSnapshot {
  photographer: {
    id: string;
    name: string;
    studioName: string | null;
    email: string;
    cpfCnpj: string;
    phone: string;
    platformFeePercent: number;
    activePaymentProvider: PaymentProvider | null;
    asaasAccountId: string | null;
    asaasWalletId: string | null;
    asaasOnboardingStatus: string;
    hasSubaccount: boolean;
    hasRealAsaasKey: boolean;
    maskedApiKey: string;
    pixKeyType: string | null;
    pixKey: string | null;
    asaasMasterConfigured: boolean;
  };
  gatewayOverview: PhotographerGatewayOverview;
  kpis: {
    availableBalance: number;
    balanceSource: "ASAAS_API" | "SIMULATED_LEDGER";
    balanceError: string | null;
    pendingBalance: number;
    monthlyExtraPhotosRevenue: number;
    overdueAmount: number;
    totalReceivedNet: number;
    totalPlatformSplit: number;
  };
  transactions: SerializedFinanceTransaction[];
  payouts: SerializedPayoutRecord[];
}

function computeLedgerBalance(
  transactions: Array<{
    status: PaymentStatus;
    gatewayProvider?: PaymentProvider | null;
    netPhotographerAmount: Prisma.Decimal;
  }>,
  payouts: Array<{ status: PayoutStatus; amount: Prisma.Decimal }>
): number {
  const receivedNet = transactions
    .filter(
      (t) =>
        (t.gatewayProvider ?? "ASAAS") === "ASAAS" &&
        (t.status === "RECEIVED" || t.status === "CONFIRMED")
    )
    .reduce((acc, t) => acc + Number(t.netPhotographerAmount), 0);

  const committedPayouts = payouts
    .filter(
      (p) =>
        p.status === "PENDING" ||
        p.status === "PROCESSING" ||
        p.status === "DONE"
    )
    .reduce((acc, p) => acc + Number(p.amount), 0);

  return Number(Math.max(0, receivedNet - committedPayouts).toFixed(2));
}

export async function getPhotographerFinanceDashboard(
  photographerId: string
): Promise<PhotographerFinanceSnapshot> {
  const [photographer, gatewayOverview, rawTransactions, rawPayouts] =
    await Promise.all([
      db.photographer.findUnique({
        where: { id: photographerId },
        select: {
          id: true,
          name: true,
          studioName: true,
          email: true,
          cpfCnpj: true,
          phone: true,
          platformFeePercent: true,
          activePaymentProvider: true,
          asaasAccountId: true,
          asaasWalletId: true,
          asaasOnboardingStatus: true,
          pixKeyType: true,
          pixKey: true,
        },
      }),
      getPhotographerGatewayOverview(photographerId),
      db.paymentTransaction.findMany({
        where: { photographerId },
        include: {
          contract: {
            select: {
              id: true,
              client: { select: { name: true } },
              proposal: { select: { title: true, publicToken: true } },
            },
          },
          extraPhotoOrder: {
            select: {
              id: true,
              extraPhotosCount: true,
              gallery: {
                select: {
                  id: true,
                  title: true,
                  publicToken: true,
                  client: { select: { name: true } },
                },
              },
            },
          },
        },
        orderBy: [{ createdAt: "desc" }],
      }),
      db.payoutRequest.findMany({
        where: { photographerId },
        orderBy: { requestedAt: "desc" },
      }),
    ]);

  if (!photographer) {
    throw new PaymentServiceError("Fotógrafo não encontrado.", 404);
  }

  const hasActiveAsaasCredential =
    gatewayOverview.asaas.hasCredential &&
    gatewayOverview.asaas.status !== "DISCONNECTED" &&
    gatewayOverview.asaas.status !== "REJECTED";
  const shouldFetchLiveAsaasBalance =
    hasActiveAsaasCredential && !gatewayOverview.asaas.isSimulated;

  const ledgerBalance = computeLedgerBalance(rawTransactions, rawPayouts);
  let availableBalance = ledgerBalance;
  let balanceSource: "ASAAS_API" | "SIMULATED_LEDGER" = "SIMULATED_LEDGER";
  let balanceError: string | null = null;

  if (shouldFetchLiveAsaasBalance) {
    const asaasCtx = await resolveGatewayContextForTransaction({
      photographerId,
      gatewayProvider: "ASAAS",
    }).catch(() => null);

    if (
      asaasCtx?.configured &&
      asaasCtx.credential &&
      !isSimulatedAsaasKey(asaasCtx.credential)
    ) {
      try {
        const remote = await getAsaasFinanceBalance(asaasCtx.credential);
        availableBalance = remote.balance;
        balanceSource = "ASAAS_API";
      } catch (err) {
        balanceError =
          err instanceof Error
            ? err.message
            : "Não foi possível consultar saldo em tempo real no Asaas.";
      }
    }
  }

  const now = new Date();
  const startOfToday = normalizeStartOfTodayUtc(now);
  const currentYear = now.getUTCFullYear();
  const currentMonth = now.getUTCMonth();

  let pendingBalance = 0;
  let monthlyExtraPhotosRevenue = 0;
  let overdueAmount = 0;
  let totalReceivedNet = 0;
  let totalPlatformSplit = 0;

  for (const tx of rawTransactions) {
    const gross = Number(tx.grossAmount);
    const net = Number(tx.netPhotographerAmount);
    const split = Number(tx.platformSplitFee);
    const isReceived = tx.status === "RECEIVED" || tx.status === "CONFIRMED";

    if (isReceived) {
      totalReceivedNet += net;
      totalPlatformSplit += split;

      if (tx.origin === "EXTRA_PHOTOS_ORDER") {
        const refDate = tx.paidAt ?? tx.createdAt;
        if (
          refDate.getUTCFullYear() === currentYear &&
          refDate.getUTCMonth() === currentMonth
        ) {
          monthlyExtraPhotosRevenue += net;
        }
      }
    } else if (tx.status === "OVERDUE") {
      overdueAmount += gross;
    } else if (tx.status === "PENDING") {
      if (tx.dueDate < startOfToday) {
        overdueAmount += gross;
      } else {
        pendingBalance += net;
      }
    }
  }

  const transactions: SerializedFinanceTransaction[] = rawTransactions.map((tx) => {
    const isExtra = tx.origin === "EXTRA_PHOTOS_ORDER";
    const clientName = isExtra
      ? tx.extraPhotoOrder?.gallery.client.name ?? "Cliente"
      : tx.contract?.client.name ?? "Cliente";

    const extraQty = tx.extraPhotoOrder?.extraPhotosCount ?? 0;
    const title = isExtra
      ? `${tx.extraPhotoOrder?.gallery.title ?? "Galeria"} (${extraQty} ${extraQty === 1 ? "extra" : "extras"})`
      : tx.contract?.proposal.title ?? "Contrato do estúdio";

    const contextHref = isExtra
      ? tx.extraPhotoOrder?.gallery.id
        ? `/galleries/${tx.extraPhotoOrder.gallery.id}`
        : null
      : tx.contract
        ? "/contracts?tab=contracts"
        : null;

    const checkoutUrl = tx.checkoutUrl ?? tx.asaasInvoiceUrl;
    return {
      id: tx.id,
      origin: tx.origin,
      method: tx.method,
      status: tx.status,
      gatewayProvider: tx.gatewayProvider ?? "ASAAS",
      baseAmount: Number(tx.baseAmount ?? tx.grossAmount),
      grossAmount: Number(tx.grossAmount),
      platformSplitFee: Number(tx.platformSplitFee),
      gatewayFee: Number(tx.gatewayFee),
      netPhotographerAmount: Number(tx.netPhotographerAmount),
      dueDate: tx.dueDate.toISOString(),
      paidAt: tx.paidAt ? tx.paidAt.toISOString() : null,
      createdAt: tx.createdAt.toISOString(),
      externalPaymentId: tx.externalPaymentId ?? tx.asaasPaymentId,
      checkoutUrl,
      asaasPaymentId: tx.asaasPaymentId,
      asaasInvoiceUrl: checkoutUrl,
      clientName,
      title,
      contextHref,
    };
  });

  const payouts: SerializedPayoutRecord[] = rawPayouts.map((p) => ({
    id: p.id,
    amount: Number(p.amount),
    status: p.status,
    asaasTransferId: p.asaasTransferId,
    destinationPixKey: p.destinationPixKey,
    failureReason: p.failureReason,
    requestedAt: p.requestedAt.toISOString(),
    completedAt: p.completedAt ? p.completedAt.toISOString() : null,
  }));

  return {
    photographer: {
      id: photographer.id,
      name: photographer.name,
      studioName: photographer.studioName,
      email: photographer.email,
      cpfCnpj: photographer.cpfCnpj,
      phone: photographer.phone,
      platformFeePercent: Number(photographer.platformFeePercent),
      activePaymentProvider: gatewayOverview.activePaymentProvider,
      asaasAccountId: photographer.asaasAccountId,
      asaasWalletId: photographer.asaasWalletId,
      asaasOnboardingStatus: photographer.asaasOnboardingStatus,
      hasSubaccount: gatewayOverview.asaas.hasCredential,
      hasRealAsaasKey: shouldFetchLiveAsaasBalance,
      maskedApiKey: hasActiveAsaasCredential
        ? gatewayOverview.asaas.maskedCredential
        : "Não gerada",
      pixKeyType: photographer.pixKeyType,
      pixKey: photographer.pixKey,
      asaasMasterConfigured: isAsaasMasterConfigured(),
    },
    gatewayOverview,
    kpis: {
      availableBalance: Number(availableBalance.toFixed(2)),
      balanceSource,
      balanceError,
      pendingBalance: Number(pendingBalance.toFixed(2)),
      monthlyExtraPhotosRevenue: Number(monthlyExtraPhotosRevenue.toFixed(2)),
      overdueAmount: Number(overdueAmount.toFixed(2)),
      totalReceivedNet: Number(totalReceivedNet.toFixed(2)),
      totalPlatformSplit: Number(totalPlatformSplit.toFixed(2)),
    },
    transactions,
    payouts,
  };
}

/**
 * Solicita transferência Pix da subconta Asaas para a chave Pix do fotógrafo (`POST /v3/transfers`).
 * Usa lock distribuído por fotógrafo + `SELECT ... FOR UPDATE` para impedir saque duplo em
 * requisições simultâneas e persiste a `gatewayIdempotencyKey` (UUID v4) antes de chamar o gateway.
 */
export async function requestPhotographerPayout(
  photographerId: string,
  input: PayoutRequestInput,
  options?: { retryPayoutId?: string }
): Promise<SerializedPayoutRecord> {
  return withDistributedResourceLock(`lock:payout:${photographerId}`, async () => {
    const requestedValue = Number(input.amount.toFixed(2));

    const existingForCheck = await db.photographer.findUnique({
      where: { id: photographerId },
      select: {
        id: true,
        asaasAccountId: true,
        asaasApiKeyEncrypted: true,
        asaasOnboardingStatus: true,
        pixKeyType: true,
        pixKey: true,
        twoFactorEnabled: true,
        twoFactorSecretEncrypted: true,
      },
    });

    if (!existingForCheck) {
      throw new PaymentServiceError("Perfil do fotógrafo não encontrado.", 404);
    }

    if (existingForCheck.twoFactorEnabled) {
      const providedCode = (input.totpCode ?? "").replace(/\D/g, "");
      if (!providedCode || providedCode.length !== 6) {
        throw new PaymentServiceError(
          "Autenticação em duas etapas (2FA) está ativa neste estúdio. Informe o código de 6 dígitos do aplicativo autenticador.",
          403
        );
      }
      if (!existingForCheck.twoFactorSecretEncrypted) {
        throw new PaymentServiceError(
          "Configuração 2FA inconsistente no estúdio. Reconfigure o TOTP em Configurações.",
          403
        );
      }
      const decryptedTotpSecret = decryptSecret(
        existingForCheck.twoFactorSecretEncrypted
      );
      if (
        !(await verifyAndConsumeTotpCode({
          scope: `photographer:${photographerId}`,
          secret: decryptedTotpSecret,
          code: providedCode,
        }))
      ) {
        throw new PaymentServiceError(
          "Código 2FA inválido ou expirado para autorização do saque.",
          403
        );
      }
    }

    const asaasCtx = await resolveGatewayContextForTransaction({
      photographerId,
      gatewayProvider: "ASAAS",
    }).catch(() => null);

    if (!asaasCtx?.configured || !asaasCtx.credential) {
      throw new PaymentServiceError(
        "Conclua primeiro o Onboarding Financeiro para criar sua subconta Asaas.",
        400
      );
    }

    if (!existingForCheck.pixKey || !existingForCheck.pixKeyType) {
      throw new PaymentServiceError(
        "Cadastre uma chave Pix de destino antes de solicitar um saque.",
        400
      );
    }

    const subaccountApiKey = asaasCtx.credential;
    const simulatedKey = isSimulatedAsaasKey(subaccountApiKey);
    let remoteAvailableBalance: number | null = null;

    if (!simulatedKey) {
      const remote = await getAsaasFinanceBalance(subaccountApiKey);
      remoteAvailableBalance = remote.balance;
    }

    const pixType = existingForCheck.pixKeyType as PixKeyTypeValue;
    const normalizedPixKey = normalizePixKeyValue(pixType, existingForCheck.pixKey);
    const destinationLabel = `${pixType}: ${normalizedPixKey}`;

    const prep = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM "Photographer" WHERE id = ${photographerId} FOR UPDATE`;

      if (options?.retryPayoutId) {
        const retryRow = await tx.payoutRequest.findFirst({
          where: { id: options.retryPayoutId, photographerId },
        });
        if (retryRow) {
          if (retryRow.status === "DONE" || retryRow.status === "PROCESSING") {
            return { alreadyProcessed: true as const, payout: retryRow };
          }
          if (
            retryRow.status === "PENDING" ||
            (retryRow.status === "FAILED" && !retryRow.asaasTransferId)
          ) {
            const resetRow =
              retryRow.status === "FAILED"
                ? await tx.payoutRequest.update({
                    where: { id: retryRow.id },
                    data: { status: "PENDING", failureReason: null },
                  })
                : retryRow;
            return { alreadyProcessed: false as const, payout: resetRow };
          }
        }
      }

      let availableBalance = 0;
      if (remoteAvailableBalance !== null) {
        const inFlightPending = await tx.payoutRequest.findMany({
          where: {
            photographerId,
            status: "PENDING",
            asaasTransferId: null,
          },
          select: { amount: true },
        });
        const reservedAmount = inFlightPending.reduce(
          (acc, row) => acc + Number(row.amount),
          0
        );
        availableBalance = Number(
          Math.max(0, remoteAvailableBalance - reservedAmount).toFixed(2)
        );
      } else {
        const [txs, payouts] = await Promise.all([
          tx.paymentTransaction.findMany({
            where: { photographerId },
            select: {
              status: true,
              gatewayProvider: true,
              netPhotographerAmount: true,
            },
          }),
          tx.payoutRequest.findMany({
            where: { photographerId },
            select: { status: true, amount: true },
          }),
        ]);
        availableBalance = computeLedgerBalance(txs, payouts);
      }

      if (requestedValue > availableBalance + 0.001) {
        throw new PaymentServiceError(
          `Saldo disponível insuficiente (disponível: R$ ${availableBalance.toFixed(2).replace(".", ",")}).`,
          422
        );
      }

      const reserved = await tx.payoutRequest.create({
        data: {
          photographerId,
          amount: requestedValue.toFixed(2),
          status: "PENDING",
          asaasTransferId: null,
          gatewayIdempotencyKey: generateUuidV4(),
          destinationPixKey: destinationLabel,
        },
      });

      return { alreadyProcessed: false as const, payout: reserved };
    });

    if (prep.alreadyProcessed) {
      const doneRow = prep.payout;
      return {
        id: doneRow.id,
        amount: Number(doneRow.amount),
        status: doneRow.status,
        asaasTransferId: doneRow.asaasTransferId,
        destinationPixKey: doneRow.destinationPixKey,
        failureReason: doneRow.failureReason,
        requestedAt: doneRow.requestedAt.toISOString(),
        completedAt: doneRow.completedAt ? doneRow.completedAt.toISOString() : null,
      };
    }

    const reservedPayout = prep.payout;

    let transferResult;
    try {
      transferResult = await createAsaasPixTransfer(subaccountApiKey, {
        value: Number(reservedPayout.amount),
        pixAddressKey: normalizedPixKey,
        pixAddressKeyType: pixType,
        description: input.description?.trim() || "Saque Painel Fotógrafo",
        idempotencyKey: reservedPayout.gatewayIdempotencyKey,
      });
    } catch (err) {
      const reason =
        err instanceof AsaasApiError
          ? err.message
          : "Falha ao solicitar transferência Pix junto ao Asaas.";

      await db.payoutRequest.update({
        where: { id: reservedPayout.id },
        data: {
          status: "FAILED",
          failureReason: reason.slice(0, 240),
        },
      });

      safeRevalidatePath("/finance");
      throw new PaymentServiceError(reason, err instanceof AsaasApiError ? err.status : 502);
    }

    const mappedStatus: PayoutStatus =
      transferResult.status === "DONE" ? "DONE" : "PROCESSING";

    const updatedPayout = await db.payoutRequest.update({
      where: { id: reservedPayout.id },
      data: {
        status: mappedStatus,
        asaasTransferId: transferResult.id,
        completedAt: mappedStatus === "DONE" ? new Date() : null,
      },
    });

    safeRevalidatePath("/finance");
    safeRevalidatePath("/dashboard");

    return {
      id: updatedPayout.id,
      amount: Number(updatedPayout.amount),
      status: updatedPayout.status,
      asaasTransferId: updatedPayout.asaasTransferId,
      destinationPixKey: updatedPayout.destinationPixKey,
      failureReason: updatedPayout.failureReason,
      requestedAt: updatedPayout.requestedAt.toISOString(),
      completedAt: updatedPayout.completedAt
        ? updatedPayout.completedAt.toISOString()
        : null,
    };
  });
}

export type AdminRetryPayoutOutcome =
  | "SYNCED_DONE"
  | "STILL_PROCESSING"
  | "RE_DISPATCHED";

/**
 * Reconsulta e, se necessário, reenvia a transferência Pix de um saque na subconta Asaas.
 * Consulta `GET /v3/transfers/{id}` antes de criar nova transferência para evitar pagamento duplo.
 */
export async function retryPayoutTransferAsAdmin(payoutId: string): Promise<{
  outcome: AdminRetryPayoutOutcome;
  studioLabel: string;
  previousStatus: PayoutStatus;
  payout: SerializedPayoutRecord;
}> {
  const preloaded = await db.payoutRequest.findUnique({
    where: { id: payoutId },
    select: { id: true, photographerId: true },
  });

  if (!preloaded) {
    throw new PaymentServiceError("Solicitação de saque não encontrada.", 404);
  }

  return withDistributedResourceLock(
    `lock:payout:${preloaded.photographerId}`,
    async () => {
      const existing = await db.payoutRequest.findUnique({
        where: { id: payoutId },
        include: {
          photographer: {
            select: {
              id: true,
              name: true,
              studioName: true,
              asaasAccountId: true,
              asaasApiKeyEncrypted: true,
              pixKeyType: true,
              pixKey: true,
            },
          },
        },
      });

      if (!existing) {
        throw new PaymentServiceError("Solicitação de saque não encontrada.", 404);
      }

      const studioLabel =
        existing.photographer.studioName || existing.photographer.name;
      const previousStatus = existing.status;

      if (existing.status === "DONE") {
        throw new PaymentServiceError(
          "Este saque já foi concluído anteriormente e não pode ser reenviado.",
          409
        );
      }

      if (existing.status === "CANCELED") {
        throw new PaymentServiceError(
          "Saques cancelados não podem ser reprocessados.",
          409
        );
      }

      if (
        !existing.photographer.asaasAccountId ||
        !existing.photographer.asaasApiKeyEncrypted
      ) {
        throw new PaymentServiceError(
          "Estúdio não possui subconta Asaas configurada para reprocessar saque.",
          400
        );
      }

      const subaccountApiKey = decryptSecret(
        existing.photographer.asaasApiKeyEncrypted
      );
      const simulatedKey = isSimulatedAsaasKey(subaccountApiKey);

      if (existing.asaasTransferId && !simulatedKey) {
        try {
          const remoteTransfer = await getAsaasTransfer(
            subaccountApiKey,
            existing.asaasTransferId
          );
          if (remoteTransfer) {
            const remoteStatus = remoteTransfer.status.toUpperCase();
            if (remoteStatus === "DONE") {
              const synced = await db.payoutRequest.update({
                where: { id: existing.id },
                data: {
                  status: "DONE",
                  completedAt: existing.completedAt ?? new Date(),
                  failureReason: null,
                },
              });
              safeRevalidatePath("/finance");
              safeRevalidatePath("/dashboard");
              return {
                outcome: "SYNCED_DONE",
                studioLabel,
                previousStatus,
                payout: {
                  id: synced.id,
                  amount: Number(synced.amount),
                  status: synced.status,
                  asaasTransferId: synced.asaasTransferId,
                  destinationPixKey: synced.destinationPixKey,
                  failureReason: synced.failureReason,
                  requestedAt: synced.requestedAt.toISOString(),
                  completedAt: synced.completedAt
                    ? synced.completedAt.toISOString()
                    : null,
                },
              };
            }

            if (
              remoteStatus === "PENDING" ||
              remoteStatus === "BANK_PROCESSING" ||
              remoteStatus === "AUTHORIZED"
            ) {
              const synced = await db.payoutRequest.update({
                where: { id: existing.id },
                data: {
                  status: "PROCESSING",
                  failureReason: null,
                },
              });
              safeRevalidatePath("/finance");
              return {
                outcome: "STILL_PROCESSING",
                studioLabel,
                previousStatus,
                payout: {
                  id: synced.id,
                  amount: Number(synced.amount),
                  status: synced.status,
                  asaasTransferId: synced.asaasTransferId,
                  destinationPixKey: synced.destinationPixKey,
                  failureReason: synced.failureReason,
                  requestedAt: synced.requestedAt.toISOString(),
                  completedAt: synced.completedAt
                    ? synced.completedAt.toISOString()
                    : null,
                },
              };
            }
          }
        } catch (err) {
          if (err instanceof AsaasApiError && err.status !== 404) {
            throw new PaymentServiceError(err.message, err.status);
          }
        }
      }

      const frozenMatch = existing.destinationPixKey?.match(
        /^(CPF|CNPJ|EMAIL|PHONE|EVP):\s*(.+)$/i
      );
      const pixType = (frozenMatch?.[1]?.toUpperCase() ??
        existing.photographer.pixKeyType) as PixKeyTypeValue | null;
      const rawPixKey =
        frozenMatch?.[2]?.trim() ?? existing.photographer.pixKey;

      if (!rawPixKey || !pixType) {
        throw new PaymentServiceError(
          "Fotógrafo não possui chave Pix cadastrada no perfil financeiro.",
          400
        );
      }

      const requestedAmount = Number(existing.amount);
      if (!simulatedKey) {
        const remoteBalance = await getAsaasFinanceBalance(subaccountApiKey);
        if (requestedAmount > remoteBalance.balance + 0.001) {
          throw new PaymentServiceError(
            `Saldo disponível insuficiente na subconta Asaas para reenvio (disponível: R$ ${remoteBalance.balance.toFixed(2).replace(".", ",")}).`,
            422
          );
        }
      }

      const normalizedPixKey = normalizePixKeyValue(pixType, rawPixKey);
      const destinationLabel = `${pixType}: ${normalizedPixKey}`;
      const newIdempotencyKey = generateUuidV4();

      await db.payoutRequest.update({
        where: { id: existing.id },
        data: {
          status: "PENDING",
          asaasTransferId: null,
          failureReason: null,
          completedAt: null,
          gatewayIdempotencyKey: newIdempotencyKey,
          destinationPixKey: destinationLabel,
        },
      });

      let transferResult;
      try {
        transferResult = await createAsaasPixTransfer(subaccountApiKey, {
          value: requestedAmount,
          pixAddressKey: normalizedPixKey,
          pixAddressKeyType: pixType,
          description: "Reprocessamento Administrativo de Saque - Enquadra",
          idempotencyKey: newIdempotencyKey,
        });
      } catch (err) {
        const reason =
          err instanceof AsaasApiError
            ? err.message
            : "Falha ao reenviar transferência Pix junto ao Asaas.";

        await db.payoutRequest.update({
          where: { id: existing.id },
          data: {
            status: "FAILED",
            failureReason: reason.slice(0, 240),
          },
        });

        safeRevalidatePath("/finance");
        throw new PaymentServiceError(
          reason,
          err instanceof AsaasApiError ? err.status : 502
        );
      }

      const mappedStatus: PayoutStatus =
        transferResult.status === "DONE" ? "DONE" : "PROCESSING";

      const updated = await db.payoutRequest.update({
        where: { id: existing.id },
        data: {
          status: mappedStatus,
          asaasTransferId: transferResult.id,
          failureReason: null,
          completedAt: mappedStatus === "DONE" ? new Date() : null,
        },
      });

      safeRevalidatePath("/finance");
      safeRevalidatePath("/dashboard");

      return {
        outcome: "RE_DISPATCHED",
        studioLabel,
        previousStatus,
        payout: {
          id: updated.id,
          amount: Number(updated.amount),
          status: updated.status,
          asaasTransferId: updated.asaasTransferId,
          destinationPixKey: updated.destinationPixKey,
          failureReason: updated.failureReason,
          requestedAt: updated.requestedAt.toISOString(),
          completedAt: updated.completedAt
            ? updated.completedAt.toISOString()
            : null,
        },
      };
    }
  );
}
