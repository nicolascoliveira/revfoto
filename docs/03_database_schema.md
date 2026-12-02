# Modelagem de Banco de Dados (`DATABASE_SCHEMA.md`)

## 1. Visão Geral do Modelo Relacional
O esquema abaixo foi desenhado para **PostgreSQL + Prisma ORM**. Ele contempla isolamento multi-tenant (`photographerId`), subcontas financeiras com saque, propostas com pagamento flexível (100% ou entrada fixa/percentual), assinatura eletrônica de contratos, galerias operando em **Modo A (`PROOFING_FIRST`)** ou **Modo B (`READY_TO_DOWNLOAD`)**, faixas progressivas de preço para fotos extras e integração com a Evolution API.

## 2. Esquema Completo do Prisma (`prisma/schema.prisma`)

Copie este conteúdo diretamente para o arquivo `prisma/schema.prisma` no Antigravity:

```prisma
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

// ==========================================
// ENUMS DO SISTEMA
// ==========================================

enum PlanTier {
  START
  PRO
  STUDIO
}

enum ProposalStatus {
  DRAFT
  SENT
  VIEWED
  ACCEPTED
  EXPIRED
  CANCELED
}

enum EntryPaymentType {
  FULL_AMOUNT        // 100% do valor no ato do fechamento
  FIXED_VALUE        // Valor fixo em R$ escolhido pelo fotógrafo
  PERCENTAGE         // Percentual (%) escolhido pelo fotógrafo
}

enum ContractStatus {
  PENDING_SIGNATURE
  AWAITING_ENTRY_PAYMENT
  ACTIVE
  COMPLETED
  CANCELED
}

enum PaymentOrigin {
  CONTRACT_ENTRY       // Sinal / Entrada do contrato
  CONTRACT_INSTALLMENT // Parcelas restantes do contrato
  EXTRA_PHOTOS_ORDER   // Compra de fotos extras na galeria
}

enum PaymentMethod {
  PIX
  CREDIT_CARD
  BOLETO
}

enum PaymentStatus {
  PENDING
  CONFIRMED
  RECEIVED
  OVERDUE
  REFUNDED
  CANCELED
}

enum PayoutStatus {
  PENDING
  PROCESSING
  DONE
  FAILED
  CANCELED
}

enum GalleryMode {
  PROOFING_FIRST     // Modo A: Cliente escolhe na prova -> Fotógrafo edita escolhidas -> Sobe finais
  READY_TO_DOWNLOAD  // Modo B: Fotos já sobem prontas -> Cliente escolhe/paga extras -> Download imediato
}

enum GalleryStatus {
  DRAFT              // Fotógrafo ainda subindo fotos
  AWAITING_SELECTION // Liberada para o cliente escolher
  PENDING_EXTRA_PAY  // Cliente finalizou seleção com extras, aguardando pagamento do Pix/Cartão
  IN_POST_PRODUCTION // Modo A: Seleção concluída/paga, fotógrafo tratando as fotos escolhidas
  DELIVERED          // Download em alta resolução liberado para o cliente
  ARCHIVED
}

enum PhotoSelectionState {
  UNSELECTED
  SELECTED_INCLUDED  // Dentro da franquia gratuita do pacote
  SELECTED_EXTRA     // Excedente cobrado como foto extra
}

// ==========================================
// 1. FOTÓGRAFO / ESTÚDIO (TENANT)
// ==========================================

model Photographer {
  id                    String   @id @default(cuid())
  name                  String
  studioName            String?
  email                 String   @unique
  passwordHash          String
  cpfCnpj               String   @unique
  phone                 String
  logoUrl               String?
  watermarkImageUrl     String?
  watermarkOpacity      Int      @default(40)

  // Assinatura SaaS e Cota de Armazenamento
  planTier              PlanTier @default(START)
  storageLimitBytes     BigInt   @default(53687091200) // 50 GB padrão
  storageUsedBytes      BigInt   @default(0)
  platformFeePercent    Decimal  @default(2.50) @db.Decimal(5, 2) // Taxa de split do SaaS

  // Subconta Digital Asaas (Banking as a Service)
  asaasAccountId        String?  @unique
  asaasWalletId         String?  @unique
  asaasApiKeyEncrypted  String?  // Chave da subconta criptografada com AES-256
  asaasOnboardingStatus String   @default("PENDING") // PENDING, APPROVED, REJECTED

  // Dados Bancários para Saque (Payout)
  pixKeyType            String?  // CPF, CNPJ, EMAIL, PHONE, EVP
  pixKey                String?
  bankCode              String?
  bankAgency            String?
  bankAccount           String?
  bankAccountDigit      String?

  // Instância WhatsApp (Evolution API)
  evolutionInstanceName String?  @unique
  evolutionConnected    Boolean  @default(false)

  createdAt             DateTime @default(now())
  updatedAt             DateTime @updatedAt

  clients               Client[]
  packages              ServicePackage[]
  contractTemplates     ContractTemplate[]
  proposals             Proposal[]
  contracts             Contract[]
  galleries             Gallery[]
  payments              PaymentTransaction[]
  payouts               PayoutRequest[]
  expenses              EventExpense[]
  messageLogs           MessageLog[]
}

// ==========================================
// 2. CLIENTES E PACOTES COMERCIAIS
// ==========================================

model Client {
  id             String       @id @default(cuid())
  photographerId String
  photographer   Photographer @relation(fields: [photographerId], references: [id], onDelete: Cascade)

  name           String
  email          String?
  phone          String       // Formato E.164 (ex: 5511999999999) para Evolution API
  cpf            String?
  rg             String?
  address        String?
  city           String?
  state          String?
  zipCode        String?
  notes          String?

  createdAt      DateTime     @default(now())
  updatedAt      DateTime     @updatedAt

  proposals      Proposal[]
  contracts      Contract[]
  galleries      Gallery[]

  @@index([photographerId])
}

model ServicePackage {
  id                  String       @id @default(cuid())
  photographerId      String
  photographer        Photographer @relation(fields: [photographerId], references: [id], onDelete: Cascade)

  name                String       // Ex: "Ensaio Gestante Ouro"
  description         String?
  basePrice           Decimal      @db.Decimal(10, 2)
  includedPhotosCount Int          // Quantidade X de fotos inclusas no pacote
  defaultExtraPhotoPrice Decimal   @db.Decimal(10, 2) // Preço padrão por foto extra
  active              Boolean      @default(true)

  createdAt           DateTime     @default(now())
  updatedAt           DateTime     @updatedAt
}

// ==========================================
// 3. ORÇAMENTOS (PROPOSTAS) E CONTRATOS
// ==========================================

model ContractTemplate {
  id             String       @id @default(cuid())
  photographerId String
  photographer   Photographer @relation(fields: [photographerId], references: [id], onDelete: Cascade)

  title          String
  bodyMarkdown   String       // Texto com variáveis {{cliente_nome}}, {{valor_total}}, etc.
  isDefault      Boolean      @default(false)

  createdAt      DateTime     @default(now())
  updatedAt      DateTime     @updatedAt
}

model Proposal {
  id                   String           @id @default(cuid())
  publicToken          String           @unique @default(cuid())
  photographerId       String
  photographer         Photographer     @relation(fields: [photographerId], references: [id], onDelete: Cascade)
  clientId             String
  client               Client           @relation(fields: [clientId], references: [id], onDelete: Cascade)

  title                String
  eventDate            DateTime?
  eventLocation        String?
  validUntil           DateTime
  status               ProposalStatus   @default(SENT)

  // Valores e Franquia de Fotos
  totalAmount          Decimal          @db.Decimal(10, 2)
  includedPhotosCount  Int
  extraPhotoUnitPrice  Decimal          @db.Decimal(10, 2)

  // Regra Flexível de Pagamento Definida pelo Fotógrafo
  entryPaymentType     EntryPaymentType @default(FULL_AMOUNT)
  entryValueConfig     Decimal          @default(100.00) @db.Decimal(10, 2) // Se FIXED_VALUE = R$, se PERCENTAGE = %
  calculatedEntryAmount Decimal         @db.Decimal(10, 2) // Valor exato que o cliente paga no ato
  remainingInstallments Int             @default(1)        // Em quantas vezes pode pagar o restante
  allowCreditCard      Boolean          @default(true)
  maxCardInstallments  Int              @default(12)

  contractTemplateId   String?
  createdAt            DateTime         @default(now())
  updatedAt            DateTime         @updatedAt

  contract             Contract?

  @@index([photographerId, status])
}

model Contract {
  id                   String         @id @default(cuid())
  proposalId           String         @unique
  proposal             Proposal       @relation(fields: [proposalId], references: [id])
  photographerId       String
  photographer         Photographer   @relation(fields: [photographerId], references: [id])
  clientId             String
  client               Client         @relation(fields: [clientId], references: [id])

  renderedContent      String         // Texto final com variáveis preenchidas
  contentHashSha256    String         // Hash de integridade jurídica
  signedPdfUrl         String?        // PDF final armazenado no R2

  status               ContractStatus @default(PENDING_SIGNATURE)
  signedAt             DateTime?
  signerIp             String?
  signerUserAgent      String?

  totalAmount          Decimal        @db.Decimal(10, 2)
  paidAmount           Decimal        @default(0.00) @db.Decimal(10, 2)

  createdAt            DateTime       @default(now())
  updatedAt            DateTime       @updatedAt

  payments             PaymentTransaction[]
  galleries            Gallery[]
  expenses             EventExpense[]

  @@index([photographerId, status])
}

// ==========================================
// 4. GALERIAS (MODO A e MODO B) E FOTOS EXTRAS
// ==========================================

model Gallery {
  id                          String        @id @default(cuid())
  publicToken                 String        @unique @default(cuid())
  accessPin                   String?       // Senha opcional de 4-6 dígitos para o cliente
  photographerId              String
  photographer                Photographer  @relation(fields: [photographerId], references: [id], onDelete: Cascade)
  clientId                    String
  client                      Client        @relation(fields: [clientId], references: [id])
  contractId                  String?
  contract                    Contract?     @relation(fields: [contractId], references: [id])

  title                       String
  mode                        GalleryMode   @default(PROOFING_FIRST) // Modo A ou Modo B
  status                      GalleryStatus @default(DRAFT)
  selectionDeadline           DateTime?

  // Regras de Seleção e Upsell de Fotos Extras
  includedPhotosLimit         Int           // Ex: 20 fotos já pagas no pacote
  baseExtraPhotoPrice         Decimal       @db.Decimal(10, 2) // Preço base por foto extra
  requireContractPaidToDownload Boolean     @default(true)
  applyWatermark              Boolean       @default(true)

  // Contadores Consolidados
  totalSelectedCount          Int           @default(0)
  extraSelectedCount          Int           @default(0)
  extraPhotosTotalAmount      Decimal       @default(0.00) @db.Decimal(10, 2)
  selectionSubmittedAt        DateTime?
  deliveredAt                 DateTime?

  createdAt                   DateTime      @default(now())
  updatedAt                   DateTime      @updatedAt

  pricingTiers                ExtraPhotoPricingTier[]
  photos                      GalleryPhoto[]
  extraPhotoOrders            ExtraPhotoOrder[]

  @@index([photographerId, status])
}

// Tabela de Desconto Progressivo por Quantidade de Fotos Extras
model ExtraPhotoPricingTier {
  id             String   @id @default(cuid())
  galleryId      String
  gallery        Gallery  @relation(fields: [galleryId], references: [id], onDelete: Cascade)

  minExtraCount  Int      // Ex: a partir de 6 fotos extras
  maxExtraCount  Int?     // Ex: até 15 fotos extras (null = sem limite)
  pricePerPhoto  Decimal  @db.Decimal(10, 2) // Ex: cai de R$ 25 para R$ 20 por unidade
}

model GalleryPhoto {
  id                 String              @id @default(cuid())
  galleryId          String
  gallery            Gallery             @relation(fields: [galleryId], references: [id], onDelete: Cascade)

  originalFilename   String              // Ex: "IMG_4821.JPG" (usado pelo fotógrafo no Lightroom)
  fileSizeBytes      BigInt
  width              Int?
  height             Int?

  // Caminhos no Cloudflare R2
  thumbUrl           String              // WebP 500px (CDN)
  previewWatermarkUrl String             // WebP 1600px com marca d'água (CDN)
  originalStorageKey String              // Chave privada da foto original subida no início
  finalTreatedKey    String?             // Modo A: Chave privada da foto tratada subida após seleção

  // Seleção do Cliente
  selectionState     PhotoSelectionState @default(UNSELECTED)
  clientComment      String?             // Ex: "Tirar mancha no rosto" (útil no Modo A)
  selectedAt         DateTime?
  isUnlockedForDownload Boolean          @default(false)

  createdAt          DateTime            @default(now())

  @@index([galleryId, selectionState])
}

model ExtraPhotoOrder {
  id                 String             @id @default(cuid())
  galleryId          String
  gallery            Gallery            @relation(fields: [galleryId], references: [id], onDelete: Cascade)

  extraPhotosCount   Int
  unitPriceApplied   Decimal            @db.Decimal(10, 2)
  totalAmount        Decimal            @db.Decimal(10, 2)
  status             PaymentStatus      @default(PENDING)
  photoIdsJson       String             // Array JSON dos IDs das GalleryPhoto extras inclusas neste pedido

  paymentTransaction PaymentTransaction?
  createdAt          DateTime           @default(now())
  paidAt             DateTime?
}

// ==========================================
// 5. FINANCEIRO, PAGAMENTOS (ASAAS) E SAQUES
// ==========================================

model PaymentTransaction {
  id                   String           @id @default(cuid())
  photographerId       String
  photographer         Photographer     @relation(fields: [photographerId], references: [id])
  contractId           String?
  contract             Contract?        @relation(fields: [contractId], references: [id])
  extraPhotoOrderId    String?          @unique
  extraPhotoOrder      ExtraPhotoOrder? @relation(fields: [extraPhotoOrderId], references: [id])

  origin               PaymentOrigin
  method               PaymentMethod
  status               PaymentStatus    @default(PENDING)

  grossAmount          Decimal          @db.Decimal(10, 2) // Valor pago pelo cliente
  platformSplitFee     Decimal          @default(0.00) @db.Decimal(10, 2) // Taxa da plataforma
  gatewayFee           Decimal          @default(0.00) @db.Decimal(10, 2) // Taxa Asaas
  netPhotographerAmount Decimal         @db.Decimal(10, 2) // Líquido na subconta do fotógrafo

  dueDate              DateTime
  paidAt               DateTime?

  // Dados da Cobrança no Asaas
  asaasPaymentId       String?          @unique
  asaasInvoiceUrl      String?
  pixQrCodeBase64      String?
  pixCopyPastePayload  String?

  createdAt            DateTime         @default(now())
  updatedAt            DateTime         @updatedAt

  @@index([photographerId, status])
}

model PayoutRequest {
  id                String       @id @default(cuid())
  photographerId    String
  photographer      Photographer @relation(fields: [photographerId], references: [id])

  amount            Decimal      @db.Decimal(10, 2)
  status            PayoutStatus @default(PENDING)
  asaasTransferId   String?      @unique
  destinationPixKey String
  failureReason     String?

  requestedAt       DateTime     @default(now())
  completedAt       DateTime?
}

model EventExpense {
  id             String       @id @default(cuid())
  photographerId String
  photographer   Photographer @relation(fields: [photographerId], references: [id], onDelete: Cascade)
  contractId     String?
  contract       Contract?    @relation(fields: [contractId], references: [id], onDelete: SetNull)

  description    String       // Ex: "Segundo Fotógrafo", "Impressão Álbum"
  category       String       // STAFF, ALBUM, TRANSPORT, EQUIPMENT, OTHER
  amount         Decimal      @db.Decimal(10, 2)
  incurredAt     DateTime

  createdAt      DateTime     @default(now())
}

// ==========================================
// 6. LOG DE DISPAROS WHATSAPP / E-MAIL
// ==========================================

model MessageLog {
  id             String       @id @default(cuid())
  photographerId String
  photographer   Photographer @relation(fields: [photographerId], references: [id], onDelete: Cascade)

  channel        String       // WHATSAPP_EVOLUTION, EMAIL
  recipientPhone String?
  recipientEmail String?
  triggerEvent   String       // PROPOSAL_SENT, GALLERY_PUBLISHED, EXTRA_PHOTOS_PAID, etc.
  contentSent    String
  status         String       // QUEUED, SENT, DELIVERED, FAILED
  errorMessage   String?

  sentAt         DateTime     @default(now())
}
```
