import type { PaymentProvider } from "@prisma/client";
import { AsaasGatewayProvider } from "@/lib/payments/asaas-provider";
import { MercadoPagoGatewayProvider } from "@/lib/payments/mercadopago-provider";
import type { PaymentGatewayProvider } from "@/lib/payments/types";

const asaasProvider = new AsaasGatewayProvider();
const mercadoPagoProvider = new MercadoPagoGatewayProvider();

/**
 * Factory / Strategy selector para o motor de cobranças multi-gateway.
 */
export function getGatewayProvider(
  provider: PaymentProvider | null | undefined
): PaymentGatewayProvider {
  if (provider === "MERCADOPAGO") {
    return mercadoPagoProvider;
  }
  return asaasProvider;
}

export {
  resolveActiveGatewayContext,
  resolveGatewayContextForTransaction,
} from "@/services/gateway-connection.service";
