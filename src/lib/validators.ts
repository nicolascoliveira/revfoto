import { z } from "zod";

export function normalizeDigits(value: string): string {
  return value.replace(/\D/g, "");
}

export function isValidCpf(raw: string): boolean {
  const digits = normalizeDigits(raw);
  if (digits.length !== 11 || /^(\d)\1{10}$/.test(digits)) {
    return false;
  }

  let sum = 0;
  for (let i = 0; i < 9; i++) {
    sum += Number(digits[i]) * (10 - i);
  }
  let remainder = (sum * 10) % 11;
  if (remainder === 10) remainder = 0;
  if (remainder !== Number(digits[9])) return false;

  sum = 0;
  for (let i = 0; i < 10; i++) {
    sum += Number(digits[i]) * (11 - i);
  }
  remainder = (sum * 10) % 11;
  if (remainder === 10) remainder = 0;
  return remainder === Number(digits[10]);
}

export function isValidCnpj(raw: string): boolean {
  const digits = normalizeDigits(raw);
  if (digits.length !== 14 || /^(\d)\1{13}$/.test(digits)) {
    return false;
  }

  const calcDigit = (length: number): number => {
    let sum = 0;
    let pos = length - 7;
    for (let i = length; i >= 1; i--) {
      sum += Number(digits[length - i]) * pos--;
      if (pos < 2) pos = 9;
    }
    const result = sum % 11;
    return result < 2 ? 0 : 11 - result;
  };

  return (
    calcDigit(12) === Number(digits[12]) &&
    calcDigit(13) === Number(digits[13])
  );
}

export function isValidCpfCnpj(raw: string): boolean {
  const digits = normalizeDigits(raw);
  if (digits.length === 11) return isValidCpf(digits);
  if (digits.length === 14) return isValidCnpj(digits);
  return false;
}

export function formatCpfCnpj(raw: string): string {
  const digits = normalizeDigits(raw).slice(0, 14);
  if (digits.length <= 11) {
    return digits
      .replace(/(\d{3})(\d)/, "$1.$2")
      .replace(/(\d{3})(\d)/, "$1.$2")
      .replace(/(\d{3})(\d{1,2})$/, "$1-$2");
  }
  return digits
    .replace(/^(\d{2})(\d)/, "$1.$2")
    .replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3")
    .replace(/\.(\d{3})(\d)/, ".$1/$2")
    .replace(/(\d{4})(\d)/, "$1-$2");
}

export function formatPhoneBr(raw: string): string {
  const digits = normalizeDigits(raw).slice(0, 11);
  if (digits.length <= 2) return digits;
  if (digits.length <= 6) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  }
  if (digits.length <= 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

export function toE164Brazil(raw: string): string {
  const digits = normalizeDigits(raw);
  if (digits.startsWith("55") && (digits.length === 12 || digits.length === 13)) {
    return digits;
  }
  return `55${digits}`;
}

export const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, "Informe seu e-mail")
    .email("Digite um e-mail válido"),
  password: z
    .string()
    .min(1, "Informe sua senha")
    .min(6, "A senha deve ter pelo menos 6 caracteres"),
  totpCode: z
    .string()
    .trim()
    .refine(
      (val) => val === "" || /^\d{6}$/.test(val.replace(/\s+/g, "")),
      "Informe o código 2FA de 6 dígitos."
    )
    .optional()
    .or(z.literal("")),
});

export const registerSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(3, "Informe seu nome completo (mínimo 3 caracteres)")
      .max(120, "Nome muito longo"),
    studioName: z
      .string()
      .trim()
      .max(120, "Nome do estúdio muito longo")
      .optional()
      .or(z.literal("")),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .min(1, "Informe um e-mail profissional")
      .email("Digite um e-mail válido"),
    cpfCnpj: z
      .string()
      .trim()
      .refine(isValidCpfCnpj, "Informe um CPF (11 dígitos) ou CNPJ (14 dígitos) válido"),
    phone: z
      .string()
      .trim()
      .refine((val) => {
        const digits = normalizeDigits(val);
        return digits.length === 10 || digits.length === 11;
      }, "Informe um WhatsApp válido com DDD"),
    password: z
      .string()
      .min(8, "A senha deve ter no mínimo 8 caracteres")
      .max(72, "A senha deve ter no máximo 72 caracteres"),
    confirmPassword: z.string().min(1, "Confirme sua senha"),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "As senhas não coincidem",
    path: ["confirmPassword"],
  });

export type LoginInput = z.infer<typeof loginSchema>;
export type RegisterInput = z.infer<typeof registerSchema>;

export const forgotPasswordSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, "Informe seu e-mail cadastrado")
    .email("Digite um e-mail válido"),
});

export const resetPasswordSchema = z
  .object({
    token: z.string().trim().min(20, "Token de redefinição inválido."),
    password: z
      .string()
      .min(8, "A nova senha deve ter no mínimo 8 caracteres")
      .max(72, "A senha deve ter no máximo 72 caracteres"),
    confirmPassword: z.string().min(1, "Confirme sua nova senha"),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "As senhas não coincidem",
    path: ["confirmPassword"],
  });

export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

export function formatCep(raw: string): string {
  const digits = normalizeDigits(raw).slice(0, 8);
  if (digits.length <= 5) return digits;
  return `${digits.slice(0, 5)}-${digits.slice(5)}`;
}

export function formatBrazilPhoneFromE164(raw: string): string {
  const digits = normalizeDigits(raw);
  const local =
    digits.startsWith("55") && digits.length >= 12 ? digits.slice(2) : digits;
  return formatPhoneBr(local);
}

export const clientSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Informe o nome do cliente (mínimo 2 caracteres)")
    .max(120, "Nome muito longo"),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .refine(
      (val) => val === "" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val),
      "Digite um e-mail válido"
    )
    .optional()
    .or(z.literal("")),
  phone: z
    .string()
    .trim()
    .refine((val) => {
      const digits = normalizeDigits(val);
      const local =
        digits.startsWith("55") && digits.length >= 12
          ? digits.slice(2)
          : digits;
      return local.length === 10 || local.length === 11;
    }, "Informe um WhatsApp válido com DDD"),
  cpf: z
    .string()
    .trim()
    .refine(
      (val) => val === "" || isValidCpf(val),
      "Informe um CPF válido (11 dígitos)"
    )
    .optional()
    .or(z.literal("")),
  rg: z
    .string()
    .trim()
    .max(30, "RG muito longo")
    .optional()
    .or(z.literal("")),
  address: z
    .string()
    .trim()
    .max(200, "Endereço muito longo")
    .optional()
    .or(z.literal("")),
  city: z
    .string()
    .trim()
    .max(100, "Cidade muito longa")
    .optional()
    .or(z.literal("")),
  state: z
    .string()
    .trim()
    .toUpperCase()
    .refine(
      (val) => val === "" || /^[A-Z]{2}$/.test(val),
      "Informe a sigla da UF (ex.: SP)"
    )
    .optional()
    .or(z.literal("")),
  zipCode: z
    .string()
    .trim()
    .refine(
      (val) => val === "" || normalizeDigits(val).length === 8,
      "Informe um CEP válido com 8 dígitos"
    )
    .optional()
    .or(z.literal("")),
  notes: z
    .string()
    .trim()
    .max(1000, "Observações devem ter no máximo 1000 caracteres")
    .optional()
    .or(z.literal("")),
});

export const optionalAddonItemSchema = z.object({
  id: z.string().trim().min(1).max(64),
  title: z.string().trim().min(2, "Informe o título do opcional").max(120),
  description: z.string().trim().max(240).optional().or(z.literal("")),
  price: z.coerce
    .number({ invalid_type_error: "Preço inválido" })
    .min(0, "Preço não pode ser negativo")
    .max(999999.99, "Preço acima do permitido"),
});

export const servicePackageSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Informe o nome do pacote")
    .max(120, "Nome muito longo"),
  description: z
    .string()
    .trim()
    .max(1000, "Descrição muito longa")
    .optional()
    .or(z.literal("")),
  basePrice: z.coerce
    .number({ invalid_type_error: "Informe um valor numérico válido" })
    .min(0, "O preço base não pode ser negativo")
    .max(9999999.99, "Valor acima do permitido"),
  includedPhotosCount: z.coerce
    .number({ invalid_type_error: "Informe a quantidade de fotos" })
    .int("Informe um número inteiro de fotos")
    .min(0, "Quantidade não pode ser negativa")
    .max(50000, "Quantidade acima do limite"),
  defaultExtraPhotoPrice: z.coerce
    .number({ invalid_type_error: "Informe um valor numérico válido" })
    .min(0, "O valor por foto extra não pode ser negativo")
    .max(99999.99, "Valor acima do permitido"),
  optionalAddons: z.array(optionalAddonItemSchema).max(20).optional().default([]),
  active: z.boolean().default(true),
});

export const contractTemplateSchema = z.object({
  title: z
    .string()
    .trim()
    .min(3, "Informe um título para o template")
    .max(120, "Título muito longo"),
  bodyMarkdown: z
    .string()
    .trim()
    .min(20, "O texto do contrato deve ter pelo menos 20 caracteres")
    .max(50000, "Texto do contrato excede o tamanho máximo"),
  isDefault: z.boolean().default(false),
});

function isValidIsoDateInput(val: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) return false;
  const dt = new Date(`${val}T00:00:00.000Z`);
  return !Number.isNaN(dt.getTime());
}

export const proposalSchema = z
  .object({
    clientId: z.string().trim().min(1, "Selecione um cliente"),
    title: z
      .string()
      .trim()
      .min(3, "Informe um título para o orçamento")
      .max(150, "Título muito longo"),
    eventDate: z
      .string()
      .trim()
      .refine(
        (val) => val === "" || isValidIsoDateInput(val),
        "Data do evento inválida"
      )
      .optional()
      .or(z.literal("")),
    eventLocation: z
      .string()
      .trim()
      .max(200, "Local do evento muito longo")
      .optional()
      .or(z.literal("")),
    validUntil: z
      .string()
      .trim()
      .refine(isValidIsoDateInput, "Informe uma data de validade válida"),
    totalAmount: z.coerce
      .number({ invalid_type_error: "Informe o valor total" })
      .gt(0, "O valor total deve ser maior que zero")
      .max(9999999.99, "Valor acima do permitido"),
    includedPhotosCount: z.coerce
      .number({ invalid_type_error: "Informe a quantidade de fotos inclusas" })
      .int("Informe um número inteiro")
      .min(0, "Quantidade não pode ser negativa")
      .max(50000, "Quantidade acima do limite"),
    extraPhotoUnitPrice: z.coerce
      .number({ invalid_type_error: "Informe o valor da foto extra" })
      .min(0, "O valor da foto extra não pode ser negativo")
      .max(99999.99, "Valor acima do permitido"),
    entryPaymentType: z.enum(["FULL_AMOUNT", "FIXED_VALUE", "PERCENTAGE"], {
      errorMap: () => ({ message: "Escolha uma modalidade de entrada" }),
    }),
    entryValueConfig: z.coerce
      .number({ invalid_type_error: "Informe o valor da entrada" })
      .min(0, "Valor de entrada inválido"),
    remainingInstallments: z.coerce
      .number({ invalid_type_error: "Informe o número de parcelas" })
      .int("Informe um número inteiro de parcelas")
      .min(1, "Mínimo de 1 parcela para o saldo restante")
      .max(36, "Máximo de 36 parcelas"),
    allowCreditCard: z.boolean().default(true),
    maxCardInstallments: z.coerce
      .number({ invalid_type_error: "Informe o máximo de parcelas no cartão" })
      .int("Informe um número inteiro")
      .min(1, "Mínimo de 1x no cartão")
      .max(24, "Máximo de 24x no cartão"),
    optionalAddons: z.array(optionalAddonItemSchema).max(20).optional().default([]),
    contractTemplateId: z
      .string()
      .trim()
      .optional()
      .nullable()
      .or(z.literal("")),
  })
  .superRefine((data, ctx) => {
    if (data.entryPaymentType === "FIXED_VALUE") {
      if (data.entryValueConfig <= 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["entryValueConfig"],
          message: "Informe um valor fixo de entrada maior que R$ 0,00.",
        });
      } else if (data.entryValueConfig > data.totalAmount) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["entryValueConfig"],
          message:
            "O valor de entrada fixa não pode ser maior que o valor total do orçamento.",
        });
      }
    }

    if (data.entryPaymentType === "PERCENTAGE") {
      if (data.entryValueConfig < 1 || data.entryValueConfig > 100) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["entryValueConfig"],
          message: "Informe um percentual de entrada entre 1% e 100%.",
        });
      }
    }
  });

export const publicProposalAcceptSchema = z.object({
  name: z
    .string()
    .trim()
    .min(3, "Informe seu nome completo (mínimo 3 caracteres)")
    .max(120, "Nome muito longo"),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, "Informe seu e-mail para receber o contrato")
    .email("Digite um e-mail no formato voce@exemplo.com"),
  phone: z
    .string()
    .trim()
    .refine((val) => {
      const digits = normalizeDigits(val);
      const local =
        digits.startsWith("55") && digits.length >= 12
          ? digits.slice(2)
          : digits;
      return local.length === 10 || local.length === 11;
    }, "Informe um WhatsApp válido com DDD"),
  cpf: z
    .string()
    .trim()
    .refine(isValidCpf, "Informe um CPF válido com 11 dígitos"),
  rg: z
    .string()
    .trim()
    .max(30, "RG muito longo")
    .optional()
    .or(z.literal("")),
  zipCode: z
    .string()
    .trim()
    .refine(
      (val) => val === "" || normalizeDigits(val).length === 8,
      "Informe um CEP válido com 8 dígitos ou deixe em branco"
    )
    .optional()
    .or(z.literal("")),
  address: z
    .string()
    .trim()
    .min(4, "Informe seu endereço completo (rua, número e bairro)")
    .max(200, "Endereço muito longo"),
  city: z
    .string()
    .trim()
    .min(2, "Informe sua cidade")
    .max(100, "Nome da cidade muito longo"),
  state: z
    .string()
    .trim()
    .toUpperCase()
    .refine((val) => /^[A-Z]{2}$/.test(val), "Informe a UF com 2 letras (ex.: SP)"),
  acceptedTerms: z.literal(true, {
    errorMap: () => ({
      message: "Confirme a leitura do contrato antes de assinar digitalmente.",
    }),
  }),
  selectedAddonIds: z
    .array(z.string().trim().min(1).max(64))
    .max(20)
    .optional()
    .default([]),
});

export const ALLOWED_IMAGE_MIME_TYPES = [
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
] as const;

export type AllowedImageMimeType = (typeof ALLOWED_IMAGE_MIME_TYPES)[number];

export function getExtensionForImageMime(mimeType: string): string {
  const normalized = mimeType.toLowerCase().trim();
  if (normalized === "image/png") return "png";
  if (normalized === "image/webp") return "webp";
  return "jpg";
}

export const MAX_PHOTO_FILE_BYTES = 50 * 1024 * 1024; // 50 MB por arquivo

export const pricingTierSchema = z
  .object({
    minExtraCount: z.coerce
      .number({ invalid_type_error: "Informe a quantidade mínima da faixa" })
      .int("Informe um número inteiro")
      .min(1, "A quantidade mínima da faixa deve ser pelo menos 1")
      .max(10000, "Valor acima do limite"),
    maxExtraCount: z
      .union([
        z.literal(""),
        z.null(),
        z.coerce
          .number({ invalid_type_error: "Informe a quantidade máxima da faixa" })
          .int("Informe um número inteiro")
          .min(1, "O máximo deve ser pelo menos 1")
          .max(10000, "Valor acima do limite"),
      ])
      .transform((v) => (v === "" || v === null ? null : v)),
    pricePerPhoto: z.coerce
      .number({ invalid_type_error: "Informe o valor por foto nessa faixa" })
      .min(0, "O valor por foto extra não pode ser negativo")
      .max(99999.99, "Valor acima do permitido"),
  })
  .superRefine((tier, ctx) => {
    if (tier.maxExtraCount !== null && tier.maxExtraCount < tier.minExtraCount) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["maxExtraCount"],
        message: "O máximo da faixa não pode ser menor que o mínimo.",
      });
    }
  });

export const gallerySchema = z
  .object({
    clientId: z.string().trim().min(1, "Selecione um cliente para a galeria"),
    contractId: z
      .string()
      .trim()
      .optional()
      .nullable()
      .or(z.literal("")),
    title: z
      .string()
      .trim()
      .min(3, "Informe o título do álbum/galeria (mínimo 3 caracteres)")
      .max(150, "Título muito longo"),
    mode: z.enum(["PROOFING_FIRST", "READY_TO_DOWNLOAD"], {
      errorMap: () => ({ message: "Selecione o modo de operação (Modo A ou B)" }),
    }),
    accessPin: z
      .string()
      .trim()
      .refine(
        (val) => val === "" || /^\d{4,6}$/.test(val),
        "O PIN opcional deve conter apenas de 4 a 6 dígitos numéricos"
      )
      .optional()
      .or(z.literal("")),
    selectionDeadline: z
      .string()
      .trim()
      .refine(
        (val) => val === "" || isValidIsoDateInput(val),
        "Data limite de seleção inválida"
      )
      .optional()
      .or(z.literal("")),
    includedPhotosLimit: z.coerce
      .number({ invalid_type_error: "Informe a franquia de fotos inclusas" })
      .int("Informe um número inteiro de fotos inclusas")
      .min(0, "A franquia não pode ser negativa")
      .max(50000, "Quantidade acima do limite"),
    baseExtraPhotoPrice: z.coerce
      .number({ invalid_type_error: "Informe o preço base da foto extra" })
      .min(0, "O preço por foto extra não pode ser negativo")
      .max(99999.99, "Valor acima do permitido"),
    requireContractPaidToDownload: z.boolean().default(true),
    applyWatermark: z.boolean().default(true),
    pricingTiers: z.array(pricingTierSchema).max(20, "Máximo de 20 faixas de desconto").default([]),
  })
  .superRefine((data, ctx) => {
    const sorted = [...data.pricingTiers].sort(
      (a, b) => a.minExtraCount - b.minExtraCount
    );
    for (let i = 1; i < sorted.length; i += 1) {
      const prev = sorted[i - 1];
      const curr = sorted[i];
      if (!prev || !curr) continue;
      if (prev.maxExtraCount === null || curr.minExtraCount <= prev.maxExtraCount) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["pricingTiers"],
          message:
            "As faixas de desconto progressivo possuem intervalos sobrepostos. Ajuste os limites mínimo e máximo.",
        });
        break;
      }
    }
  });

export const uploadUrlsRequestSchema = z.object({
  files: z
    .array(
      z.object({
        filename: z.string().trim().min(1, "Nome do arquivo inválido").max(255),
        contentType: z
          .string()
          .trim()
          .toLowerCase()
          .refine(
            (val): val is AllowedImageMimeType =>
              (ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(val),
            "Formato não suportado. Envie imagens JPG, PNG ou WebP."
          ),
        sizeBytes: z.coerce
          .number()
          .int()
          .positive("Arquivo vazio não permitido")
          .max(
            MAX_PHOTO_FILE_BYTES,
            "Cada foto deve ter no máximo 50 MB"
          ),
      })
    )
    .min(1, "Selecione pelo menos uma foto para enviar")
    .max(100, "Solicite no máximo 100 URLs por lote"),
});

export const confirmPhotoUploadSchema = z.object({
  photoId: z.string().trim().min(6, "ID da foto inválido").max(64),
  originalKey: z.string().trim().min(10, "Chave do arquivo inválida").max(500),
  originalFilename: z.string().trim().min(1, "Nome original inválido").max(255),
  fileSizeBytes: z.coerce
    .number()
    .int()
    .positive("Tamanho do arquivo inválido")
    .max(MAX_PHOTO_FILE_BYTES),
});

export const galleryPinVerifySchema = z.object({
  pin: z
    .string()
    .trim()
    .regex(/^\d{4,6}$/, "Digite o PIN numérico de 4 a 6 dígitos."),
});

export const clientPhotoSelectionSchema = z.object({
  photoId: z.string().trim().min(6, "Foto inválida.").max(64),
  selected: z.boolean().optional(),
  comment: z
    .string()
    .trim()
    .max(400, "O comentário pode ter no máximo 400 caracteres.")
    .nullable()
    .optional(),
});

export const extraOrderPaymentSchema = z.object({
  method: z.enum(["PIX", "CREDIT_CARD", "BOLETO"]),
  action: z.enum(["create_intent", "confirm_sandbox"]).default("create_intent"),
});

export const finalUploadUrlsRequestSchema = z.object({
  items: z
    .array(
      z.object({
        photoId: z.string().trim().min(6, "ID da foto inválido").max(64),
        filename: z.string().trim().min(1, "Nome do arquivo inválido").max(255),
        contentType: z
          .string()
          .trim()
          .toLowerCase()
          .refine(
            (val): val is AllowedImageMimeType =>
              (ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(val),
            "Formato não suportado. Envie imagens JPG, PNG ou WebP."
          ),
        sizeBytes: z.coerce
          .number()
          .int()
          .positive("Arquivo vazio não permitido")
          .max(MAX_PHOTO_FILE_BYTES, "Cada foto final deve ter no máximo 50 MB"),
      })
    )
    .min(1, "Selecione pelo menos uma foto final tratada")
    .max(100, "Envie no máximo 100 fotos finais por lote"),
});

export const confirmFinalUploadSchema = z.object({
  photoId: z.string().trim().min(6, "ID da foto inválido").max(64),
  finalKey: z.string().trim().min(10, "Chave do arquivo final inválida").max(500),
  fileSizeBytes: z.coerce
    .number()
    .int()
    .positive("Tamanho do arquivo inválido")
    .max(MAX_PHOTO_FILE_BYTES),
});

export const PIX_KEY_TYPES = ["CPF", "CNPJ", "EMAIL", "PHONE", "EVP"] as const;
export type PixKeyTypeValue = (typeof PIX_KEY_TYPES)[number];

export const ASAAS_COMPANY_TYPES = [
  "MEI",
  "LIMITED",
  "INDIVIDUAL",
  "ASSOCIATION",
] as const;

export function isValidPixKeyByType(
  type: PixKeyTypeValue,
  rawValue: string
): boolean {
  const trimmed = rawValue.trim();
  if (!trimmed) return false;

  if (type === "CPF") {
    return isValidCpf(trimmed);
  }
  if (type === "CNPJ") {
    return isValidCnpj(trimmed);
  }
  if (type === "EMAIL") {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
  }
  if (type === "PHONE") {
    const digits = normalizeDigits(trimmed);
    const local =
      digits.startsWith("55") && digits.length >= 12 ? digits.slice(2) : digits;
    return local.length === 10 || local.length === 11;
  }
  // EVP (chave aleatória UUID ou token equivalente sem espaços)
  return /^[0-9a-zA-Z-]{16,77}$/.test(trimmed);
}

export function normalizePixKeyValue(
  type: PixKeyTypeValue,
  rawValue: string
): string {
  const trimmed = rawValue.trim();
  if (type === "CPF" || type === "CNPJ") {
    return normalizeDigits(trimmed);
  }
  if (type === "EMAIL") {
    return trimmed.toLowerCase();
  }
  if (type === "PHONE") {
    return `+${toE164Brazil(trimmed)}`;
  }
  return trimmed;
}

export function getPixKeyErrorMessage(type: PixKeyTypeValue): string {
  switch (type) {
    case "CPF":
      return "Informe um CPF válido (11 dígitos) cadastrado como chave Pix.";
    case "CNPJ":
      return "Informe um CNPJ válido (14 dígitos) cadastrado como chave Pix.";
    case "EMAIL":
      return "Informe um endereço de e-mail válido para a chave Pix.";
    case "PHONE":
      return "Informe um celular brasileiro com DDD válido para a chave Pix.";
    case "EVP":
      return "Informe a chave aleatória (EVP) completa sem espaços.";
  }
}

export const pixKeyUpdateSchema = z
  .object({
    pixKeyType: z.enum(PIX_KEY_TYPES, {
      errorMap: () => ({ message: "Selecione o tipo da chave Pix." }),
    }),
    pixKey: z.string().trim().min(3, "Informe sua chave Pix de destino."),
    totpCode: z
      .string()
      .trim()
      .refine(
        (val) => val === "" || /^\d{6}$/.test(val.replace(/\s+/g, "")),
        "Informe o código 2FA de 6 dígitos."
      )
      .optional()
      .or(z.literal("")),
  })
  .superRefine((data, ctx) => {
    if (!isValidPixKeyByType(data.pixKeyType, data.pixKey)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["pixKey"],
        message: getPixKeyErrorMessage(data.pixKeyType),
      });
    }
  });

export const asaasOnboardingSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(3, "Informe o nome completo ou razão social (mínimo 3 caracteres).")
      .max(120, "Nome muito longo."),
    studioName: z
      .string()
      .trim()
      .max(120, "Nome do estúdio muito longo.")
      .optional()
      .or(z.literal("")),
    cpfCnpj: z
      .string()
      .trim()
      .refine(isValidCpfCnpj, "Informe um CPF (11 dígitos) ou CNPJ (14 dígitos) válido."),
    birthDate: z
      .string()
      .trim()
      .optional()
      .or(z.literal("")),
    companyType: z
      .union([z.literal(""), z.enum(ASAAS_COMPANY_TYPES)])
      .optional(),
    phone: z
      .string()
      .trim()
      .refine((val) => {
        const digits = normalizeDigits(val);
        const local =
          digits.startsWith("55") && digits.length >= 12
            ? digits.slice(2)
            : digits;
        return local.length === 10 || local.length === 11;
      }, "Informe um telefone celular válido com DDD."),
    incomeValue: z.coerce
      .number({ invalid_type_error: "Informe o faturamento mensal estimado em R$." })
      .min(100, "Informe um faturamento/renda mensal a partir de R$ 100,00.")
      .max(10000000, "Valor acima do limite."),
    postalCode: z
      .string()
      .trim()
      .refine(
        (val) => normalizeDigits(val).length === 8,
        "Informe um CEP válido com 8 dígitos."
      ),
    address: z
      .string()
      .trim()
      .min(3, "Informe o logradouro/endereço (mínimo 3 caracteres).")
      .max(160, "Endereço muito longo."),
    addressNumber: z
      .string()
      .trim()
      .min(1, "Informe o número do endereço.")
      .max(20, "Número muito longo."),
    complement: z
      .string()
      .trim()
      .max(80, "Complemento muito longo.")
      .optional()
      .or(z.literal("")),
    province: z
      .string()
      .trim()
      .min(2, "Informe o bairro.")
      .max(80, "Nome do bairro muito longo."),
    pixKeyType: z.enum(PIX_KEY_TYPES, {
      errorMap: () => ({ message: "Selecione o tipo da chave Pix." }),
    }),
    pixKey: z.string().trim().min(3, "Informe a chave Pix para saques."),
    totpCode: z
      .string()
      .trim()
      .refine(
        (val) => val === "" || /^\d{6}$/.test(val.replace(/\s+/g, "")),
        "Informe o código 2FA de 6 dígitos."
      )
      .optional()
      .or(z.literal("")),
  })
  .superRefine((data, ctx) => {
    const cpfCnpjDigits = normalizeDigits(data.cpfCnpj);
    if (cpfCnpjDigits.length === 11) {
      const birth = (data.birthDate ?? "").trim();
      if (!birth || !/^\d{4}-\d{2}-\d{2}$/.test(birth)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["birthDate"],
          message:
            "Informe sua data de nascimento (exigida pelo Asaas para contas CPF).",
        });
      }
    }

    if (!isValidPixKeyByType(data.pixKeyType, data.pixKey)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["pixKey"],
        message: getPixKeyErrorMessage(data.pixKeyType),
      });
    }
  });

export const payoutRequestSchema = z.object({
  amount: z.coerce
    .number({ invalid_type_error: "Informe o valor do saque em reais." })
    .min(1, "O valor mínimo para saque via Pix é R$ 1,00.")
    .max(500000, "Valor acima do limite por operação."),
  description: z
    .string()
    .trim()
    .max(120, "Descrição muito longa.")
    .optional()
    .or(z.literal("")),
  totpCode: z
    .string()
    .trim()
    .refine(
      (val) => val === "" || /^\d{6}$/.test(val.replace(/\s+/g, "")),
      "Informe o código 2FA de 6 dígitos."
    )
    .optional()
    .or(z.literal("")),
});

export const PAYMENT_PROVIDERS = ["ASAAS", "MERCADOPAGO"] as const;
export type PaymentProviderValue = (typeof PAYMENT_PROVIDERS)[number];

export const switchActiveProviderSchema = z.object({
  provider: z.enum(PAYMENT_PROVIDERS, {
    errorMap: () => ({
      message: "Selecione um provedor válido (ASAAS ou MERCADOPAGO).",
    }),
  }),
});

export const EXPENSE_CATEGORIES = [
  "STAFF",
  "ALBUM",
  "TRANSPORT",
  "EQUIPMENT",
  "OTHER",
] as const;

export type ExpenseCategoryValue = (typeof EXPENSE_CATEGORIES)[number];

export const eventExpenseSchema = z.object({
  description: z
    .string()
    .trim()
    .min(2, "Descreva a despesa (ex: Segundo Fotógrafo, Impressão de Álbum).")
    .max(160, "Descrição muito longa (máximo 160 caracteres)."),
  category: z.enum(EXPENSE_CATEGORIES, {
    errorMap: () => ({ message: "Selecione uma categoria de despesa válida." }),
  }),
  amount: z.coerce
    .number({ invalid_type_error: "Informe o valor da despesa em reais." })
    .positive("O valor da despesa deve ser maior que zero.")
    .max(999999.99, "Valor acima do limite permitido."),
  incurredAt: z
    .string()
    .trim()
    .refine(isValidIsoDateInput, "Informe uma data válida (AAAA-MM-DD)."),
  contractId: z
    .string()
    .trim()
    .max(64, "Contrato inválido.")
    .optional()
    .or(z.literal("")),
});

export const PLAN_TIERS = ["START", "PRO", "STUDIO"] as const;
export type PlanTierValue = (typeof PLAN_TIERS)[number];

export const TENANT_ACCOUNT_STATUSES = ["ACTIVE", "SUSPENDED"] as const;
export type TenantAccountStatusValue = (typeof TENANT_ACCOUNT_STATUSES)[number];

export const adminLoginSchema = z.object({
  email: z.string().trim().email("Informe um e-mail administrativo válido."),
  password: z.string().min(6, "Informe sua senha administrativa."),
  totpCode: z
    .string()
    .trim()
    .refine(
      (val) => val === "" || /^\d{6}$/.test(val.replace(/\s+/g, "")),
      "Informe o código 2FA de 6 dígitos."
    )
    .optional()
    .or(z.literal("")),
});

export const adminTwoFactorConfirmSchema = z.object({
  setupToken: z
    .string()
    .trim()
    .min(20, "Token de configuração 2FA inválido ou expirado."),
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Digite os 6 dígitos do aplicativo autenticador."),
});

export const adminCreateTenantSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Informe o nome do fotógrafo responsável.")
    .max(120),
  studioName: z.string().trim().max(120).optional().or(z.literal("")),
  email: z.string().trim().email("Informe um e-mail válido.").toLowerCase(),
  cpfCnpj: z
    .string()
    .trim()
    .refine((val) => isValidCpfCnpj(val), "CPF ou CNPJ inválido."),
  phone: z
    .string()
    .trim()
    .refine(
      (val) => {
        const digits = normalizeDigits(val);
        return digits.length >= 10 && digits.length <= 13;
      },
      "Informe um WhatsApp válido com DDD."
    ),
  password: z
    .string()
    .min(8, "A senha inicial deve ter pelo menos 8 caracteres.")
    .max(72),
  planTier: z.enum(PLAN_TIERS).default("START"),
  platformFeePercent: z.coerce
    .number()
    .min(0, "A taxa de split não pode ser negativa.")
    .max(25, "Taxa máxima permitida é 25%.")
    .optional(),
  storageLimitGb: z.coerce
    .number()
    .int("Informe a cota em GB inteiros.")
    .min(5, "Mínimo de 5 GB.")
    .max(20000, "Máximo de 20.000 GB.")
    .optional(),
  customMonthlyPrice: z
    .union([
      z.literal(""),
      z.coerce
        .number()
        .min(0, "Mensalidade não pode ser negativa.")
        .max(50000),
    ])
    .optional(),
  adminNotes: z.string().trim().max(1000).optional().or(z.literal("")),
});

export const adminUpdateTenantSchema = z.object({
  planTier: z.enum(PLAN_TIERS).optional(),
  applyPlanDefaults: z.boolean().optional(),
  storageLimitGb: z.coerce
    .number()
    .int("Informe a cota em GB inteiros.")
    .min(5, "Cota mínima de 5 GB.")
    .max(20000, "Cota máxima de 20.000 GB.")
    .optional(),
  platformFeePercent: z.coerce
    .number()
    .min(0, "A taxa de split não pode ser negativa.")
    .max(25, "A taxa de split não pode ultrapassar 25%.")
    .optional(),
  customMonthlyPrice: z
    .union([
      z.null(),
      z.literal(""),
      z.coerce
        .number()
        .min(0, "Mensalidade customizada não pode ser negativa.")
        .max(50000),
    ])
    .optional(),
  accountStatus: z.enum(TENANT_ACCOUNT_STATUSES).optional(),
  suspendedReason: z.string().trim().max(400).optional().or(z.literal("")),
  adminNotes: z.string().trim().max(1500).optional().or(z.literal("")),
  action: z
    .enum([
      "update",
      "recalculate_storage",
      "reset_whatsapp",
      "approve_asaas_sandbox",
    ])
    .optional(),
});

export const adminUpdatePlanSchema = z.object({
  tier: z.enum(PLAN_TIERS),
  displayName: z.string().trim().min(2).max(60),
  tagline: z.string().trim().max(200).optional().or(z.literal("")),
  monthlyPrice: z.coerce.number().min(0).max(99999.99),
  defaultStorageGb: z.coerce.number().int().min(5).max(20000),
  defaultPlatformFeePercent: z.coerce.number().min(0).max(25),
  maxMonthlyGalleries: z
    .union([z.null(), z.literal(""), z.coerce.number().int().min(1).max(10000)])
    .optional(),
  features: z.array(z.string().trim().min(1).max(140)).max(12).default([]),
  isFeatured: z.boolean().default(false),
  active: z.boolean().default(true),
  syncExistingTenants: z.boolean().optional(),
});

export const adminPlatformConfigSchema = z.object({
  platformName: z.string().trim().min(2).max(80),
  allowPublicSignups: z.boolean(),
  maintenanceMode: z.boolean(),
  maintenanceMessage: z.string().trim().max(400).optional().or(z.literal("")),
  defaultPlatformFeePercent: z.coerce.number().min(0).max(25),
  defaultStartStorageGb: z.coerce.number().int().min(5).max(20000),
  supportEmail: z
    .string()
    .trim()
    .email("Informe um e-mail de suporte válido.")
    .optional()
    .or(z.literal("")),
  supportWhatsapp: z.string().trim().max(30).optional().or(z.literal("")),
});

export const adminCreatePlatformAdminSchema = z.object({
  name: z.string().trim().min(2, "Informe o nome completo.").max(100),
  email: z
    .string()
    .trim()
    .email("Informe um e-mail administrativo válido.")
    .toLowerCase(),
  password: z
    .string()
    .min(8, "A senha do administrador deve ter ao menos 8 caracteres.")
    .max(72),
});

export const adminPayoutActionSchema = z.object({
  action: z.enum(["mark_done", "mark_failed", "retry_processing"]),
  failureReason: z.string().trim().max(240).optional().or(z.literal("")),
});

export const photographerProfileSchema = z.object({
  name: z
    .string()
    .trim()
    .min(3, "Informe seu nome completo (mínimo 3 caracteres)")
    .max(120, "Nome muito longo"),
  studioName: z
    .string()
    .trim()
    .max(120, "Nome do estúdio muito longo")
    .optional()
    .or(z.literal("")),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, "Informe seu e-mail profissional")
    .email("Digite um e-mail válido"),
  phone: z
    .string()
    .trim()
    .refine((val) => {
      const digits = normalizeDigits(val);
      return digits.length === 10 || digits.length === 11;
    }, "Informe um WhatsApp válido com DDD"),
  bankCode: z
    .string()
    .trim()
    .max(10, "Código do banco muito longo")
    .optional()
    .or(z.literal("")),
  bankAgency: z
    .string()
    .trim()
    .max(12, "Agência muito longa")
    .optional()
    .or(z.literal("")),
  bankAccount: z
    .string()
    .trim()
    .max(20, "Número de conta muito longo")
    .optional()
    .or(z.literal("")),
  bankAccountDigit: z
    .string()
    .trim()
    .max(4, "Dígito da conta muito longo")
    .optional()
    .or(z.literal("")),
  currentPassword: z
    .string()
    .max(128, "Senha atual muito longa")
    .optional()
    .or(z.literal("")),
  totpCode: z
    .string()
    .trim()
    .max(10, "Código 2FA inválido")
    .optional()
    .or(z.literal("")),
});

export const changePasswordSchema = z
  .object({
    currentPassword: z
      .string()
      .min(1, "Informe sua senha atual"),
    newPassword: z
      .string()
      .min(8, "A nova senha deve ter no mínimo 8 caracteres")
      .max(72, "A nova senha deve ter no máximo 72 caracteres"),
    confirmNewPassword: z.string().min(1, "Confirme a nova senha"),
  })
  .refine((data) => data.newPassword === data.confirmNewPassword, {
    message: "A confirmação da nova senha não coincide",
    path: ["confirmNewPassword"],
  })
  .refine((data) => data.newPassword !== data.currentPassword, {
    message: "A nova senha deve ser diferente da senha atual",
    path: ["newPassword"],
  });

export const PAYMENT_METHODS = ["PIX", "CREDIT_CARD", "BOLETO"] as const;
export type PaymentMethodValue = (typeof PAYMENT_METHODS)[number];

export const photographerSelfPlanSchema = z.object({
  targetTier: z.enum(PLAN_TIERS),
  billingMethod: z.enum(PAYMENT_METHODS).optional(),
});

export type PhotographerProfileInput = z.infer<typeof photographerProfileSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
export type ClientInput = z.infer<typeof clientSchema>;
export type ServicePackageInput = z.infer<typeof servicePackageSchema>;
export type ContractTemplateInput = z.infer<typeof contractTemplateSchema>;
export type ProposalInput = z.infer<typeof proposalSchema>;
export type PublicProposalAcceptInput = z.infer<typeof publicProposalAcceptSchema>;
export type PricingTierInput = z.infer<typeof pricingTierSchema>;
export type GalleryInput = z.infer<typeof gallerySchema>;
export type AsaasOnboardingInput = z.infer<typeof asaasOnboardingSchema>;
export type PixKeyUpdateInput = z.infer<typeof pixKeyUpdateSchema>;
export type PayoutRequestInput = z.infer<typeof payoutRequestSchema>;
export type EventExpenseInput = z.infer<typeof eventExpenseSchema>;
export type AdminCreateTenantInput = z.infer<typeof adminCreateTenantSchema>;
export type AdminUpdateTenantInput = z.infer<typeof adminUpdateTenantSchema>;
export type AdminUpdatePlanInput = z.infer<typeof adminUpdatePlanSchema>;
export type AdminPlatformConfigInput = z.infer<typeof adminPlatformConfigSchema>;

