# Especificação de Integrações, Fluxos Financeiros e Webhooks (`API_AND_INTEGRATIONS.md`)

## 1. Algoritmo de Cálculo de Entrada Flexível e Fotos Extras (`src/services/pricing.service.ts`)

O agente de IA deve implementar estas duas funções puras e testáveis no serviço de precificação:

### 1.1. Cálculo da Entrada do Contrato
```typescript
export function calculateProposalEntry(
  totalAmount: number,
  entryType: 'FULL_AMOUNT' | 'FIXED_VALUE' | 'PERCENTAGE',
  entryConfigValue: number
): { entryAmount: number; remainingAmount: number } {
  if (entryType === 'FULL_AMOUNT') {
    return { entryAmount: totalAmount, remainingAmount: 0 };
  }
  if (entryType === 'FIXED_VALUE') {
    const entry = Math.min(entryConfigValue, totalAmount);
    return {
      entryAmount: Number(entry.toFixed(2)),
      remainingAmount: Number((totalAmount - entry).toFixed(2)),
    };
  }
  // PERCENTAGE
  const entry = (totalAmount * entryConfigValue) / 100;
  return {
    entryAmount: Number(entry.toFixed(2)),
    remainingAmount: Number((totalAmount - entry).toFixed(2)),
  };
}
```

### 1.2. Cálculo de Fotos Extras com Tabela Progressiva
```typescript
export interface PricingTier {
  minExtraCount: number;
  maxExtraCount: number | null;
  pricePerPhoto: number;
}

export function calculateExtraPhotosOrder(
  totalSelected: number,
  includedLimit: number,
  baseExtraPrice: number,
  tiers: PricingTier[]
): {
  includedCount: number;
  extraCount: number;
  appliedUnitPrice: number;
  extraTotalAmount: number;
  nextTierHint: string | null;
} {
  const extraCount = Math.max(0, totalSelected - includedLimit);
  if (extraCount === 0) {
    return {
      includedCount: totalSelected,
      extraCount: 0,
      appliedUnitPrice: baseExtraPrice,
      extraTotalAmount: 0,
      nextTierHint: null,
    };
  }

  const matchedTier = tiers.find(
    (t) =>
      extraCount >= t.minExtraCount &&
      (t.maxExtraCount === null || extraCount <= t.maxExtraCount)
  );

  const appliedUnitPrice = matchedTier ? matchedTier.pricePerPhoto : baseExtraPrice;
  const extraTotalAmount = Number((extraCount * appliedUnitPrice).toFixed(2));

  // Verifica se há uma faixa mais barata logo acima para gamificação na UI
  const nextBetterTier = tiers
    .filter((t) => t.minExtraCount > extraCount && t.pricePerPhoto < appliedUnitPrice)
    .sort((a, b) => a.minExtraCount - b.minExtraCount)[0];

  const nextTierHint = nextBetterTier
    ? `Selecione mais ${nextBetterTier.minExtraCount - extraCount} foto(s) para pagar apenas R$ ${nextBetterTier.pricePerPhoto.toFixed(2)} por foto extra!`
    : null;

  return {
    includedCount: includedLimit,
    extraCount,
    appliedUnitPrice,
    extraTotalAmount,
    nextTierHint,
  };
}
```

## 2. Integração Financeira Asaas (Subcontas, Split e Saque)

### 2.1. Criação Automática da Subconta do Fotógrafo (`POST /api/onboarding/asaas`)
Quando o fotógrafo completa o cadastro com CPF/CNPJ, endereço e telefone, o backend chama a API Master do Asaas:
* **Endpoint Asaas:** `POST https://api.asaas.com/v3/accounts`
* **Header:** `access_token: process.env.ASAAS_MASTER_API_KEY`
* **Retorno salvo no banco (`Photographer`):**
  * `id` -> `asaasAccountId`
  * `walletId` -> `asaasWalletId`
  * `apiKey` -> Criptografado com AES-256 e salvo em `asaasApiKeyEncrypted`.

### 2.2. Geração de Cobrança com Split (`src/services/payment.service.ts`)
Toda cobrança (seja a **Entrada do Contrato**, **Parcela Restante** ou **Pedido de Fotos Extras**) é emitida diretamente na Subconta do Fotógrafo (usando a `apiKey` descriptografada da subconta dele) com regra de `split` enviando a comissão da plataforma para a `ASAAS_MASTER_WALLET_ID` (ou vice-versa):

```json
{
  "customer": "cus_000005123123",
  "billingType": "PIX",
  "value": 250.00,
  "dueDate": "2026-11-12",
  "description": "Fotos Extras - Galeria Ensaio Gestante (10 fotos adicionais)",
  "externalReference": "extra_order_cm3abc123",
  "split": [
    {
      "walletId": "WALLET_ID_DA_PLATAFORMA_SAAS",
      "percentualValue": 2.50
    }
  ]
}
```
Logo após criar a cobrança `PIX`, o backend chama `GET /v3/payments/{id}/pixQrCode` para obter `encodedImage` (QR Code em Base64) e `payload` (Pix Copia e Cola) e retorna para o modal do cliente final.

### 2.3. Webhook do Asaas (`POST /api/webhooks/asaas`)
O endpoint valida o header `asaas-access-token` contra `process.env.ASAAS_WEBHOOK_SECRET` e processa os eventos:

| Evento Asaas | Origem (`PaymentOrigin`) | Ação Automatizada do Sistema |
| :--- | :--- | :--- |
| `PAYMENT_CONFIRMED` ou `PAYMENT_RECEIVED` | `CONTRACT_ENTRY` | 1. Atualiza `PaymentTransaction.status = RECEIVED`.<br>2. Muda `Contract.status = ACTIVE` e incrementa `Contract.paidAmount`.<br>3. Se houver saldo restante (`remainingAmount > 0`), gera as cobranças das parcelas futuras.<br>4. Dispara WhatsApp via Evolution API para o cliente e para o fotógrafo confirmando a reserva da data. |
| `PAYMENT_CONFIRMED` ou `PAYMENT_RECEIVED` | `EXTRA_PHOTOS_ORDER` | 1. Atualiza `ExtraPhotoOrder.status = RECEIVED`.<br>2. Se `Gallery.mode === 'READY_TO_DOWNLOAD'` (**Modo B**): Marca todas as fotos selecionadas (`SELECTED_INCLUDED` e `SELECTED_EXTRA`) com `isUnlockedForDownload = true`, muda `Gallery.status = DELIVERED` e envia o link de download imediato no WhatsApp do cliente.<br>3. Se `Gallery.mode === 'PROOFING_FIRST'` (**Modo A**): Muda `Gallery.status = IN_POST_PRODUCTION` e avisa o fotógrafo no WhatsApp com a lista de arquivos para edição final. |
| `TRANSFER_DONE` | `PayoutRequest` | Atualiza o saque do fotógrafo para `DONE` e registra `completedAt`. |

### 2.4. Saque pelo Fotógrafo (`POST /api/finance/payouts`)
Quando o fotógrafo clica em **"Sacar Saldo"** no dashboard:
1. O backend consulta o saldo real na subconta Asaas (`GET /v3/finance/balance`).
2. Verifica se `valorSolicitado <= saldoDisponivel`.
3. Dispara `POST /v3/transfers` autenticando com a `apiKey` da subconta do fotógrafo:
```json
{
  "value": 1200.00,
  "operationType": "PIX",
  "pixAddressKey": "chave-pix-cadastrada-pelo-fotografo",
  "pixAddressKeyType": "CPF",
  "description": "Saque Painel Fotógrafo"
}
```

## 3. Integração WhatsApp com Evolution API v2 (`src/lib/evolution.ts`)

### 3.1. Conexão do Número do Fotógrafo (QR Code)
1. No menu `Configurações > WhatsApp`, quando o fotógrafo clica em "Conectar WhatsApp":
2. O backend chama `POST {EVOLUTION_API_URL}/instance/create` com `instanceName: "tenant_{photographerId}"`, `qrcode: true` e `integration: "WHATSAPP-BAILEYS"`.
3. O frontend exibe o Base64 do QR Code retornado e faz polling (ou escuta o webhook `CONNECTION_UPDATE`) a cada 3 segundos até o estado mudar para `"open"`.
4. Ao conectar, o banco atualiza `Photographer.evolutionConnected = true`.

### 3.2. Envio de Mensagens Automatizadas via Fila (`whatsapp.worker.ts`)
Para evitar bloqueios e garantir retentativa caso o celular do fotógrafo oscile:
* Todos os disparos entram na fila BullMQ `whatsapp-notifications`.
* O worker chama `POST {EVOLUTION_API_URL}/message/sendText/tenant_{photographerId}`:
```json
{
  "number": "5511999999999",
  "options": {
    "delay": 1500,
    "presence": "composing"
  },
  "textMessage": {
    "text": "Olá {{cliente_nome}}! Sua galeria *{{galeria_titulo}}* já está disponível para seleção: {{link_galeria}}"
  }
}
```
* Caso a instância do WhatsApp esteja desconectada no momento do envio, o worker faz fallback enviando a notificação por e-mail (via Resend) e alerta o fotógrafo no painel.
