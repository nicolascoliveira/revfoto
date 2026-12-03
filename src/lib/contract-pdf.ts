import { formatCurrencyBrl } from "@/lib/utils";
import { formatCpfCnpj } from "@/lib/validators";

const PAGE_WIDTH = 595.28; // A4 pt
const PAGE_HEIGHT = 841.89; // A4 pt
const MARGIN_X = 50;
const TOP_MARGIN = 54;
const BOTTOM_MARGIN = 62;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2;

const WIN_ANSI_EXTENDED: Record<number, number> = {
  0x20ac: 0x80, // €
  0x201a: 0x82, // ‚
  0x0192: 0x83, // ƒ
  0x201e: 0x84, // „
  0x2026: 0x85, // …
  0x2020: 0x86, // †
  0x2021: 0x87, // ‡
  0x02c6: 0x88, // ˆ
  0x2030: 0x89, // ‰
  0x0160: 0x8a, // Š
  0x2039: 0x8b, // ‹
  0x0152: 0x8c, // Œ
  0x017d: 0x8e, // Ž
  0x2018: 0x91, // ‘
  0x2019: 0x92, // ’
  0x201c: 0x93, // “
  0x201d: 0x94, // ”
  0x2022: 0x95, // •
  0x2013: 0x96, // –
  0x2014: 0x97, // —
  0x02dc: 0x98, // ˜
  0x2122: 0x99, // ™
  0x0161: 0x9a, // š
  0x203a: 0x9b, // ›
  0x0153: 0x9c, // œ
  0x017e: 0x9e, // ž
  0x0178: 0x9f, // Ÿ
};

function normalizeUnsupportedText(input: string): string {
  return input
    .replace(/\u2192/g, "->")
    .replace(/\u2190/g, "<-")
    .replace(/\u00a0/g, " ")
    .replace(/\t/g, "  ");
}

function encodePdfWinAnsiLiteral(text: string): string {
  const clean = normalizeUnsupportedText(text);
  let out = "(";
  for (let i = 0; i < clean.length; i += 1) {
    const code = clean.charCodeAt(i);
    if (code === 0x28 || code === 0x29 || code === 0x5c) {
      out += `\\${clean[i]}`;
      continue;
    }
    if (code >= 0x20 && code <= 0x7e) {
      out += clean[i];
      continue;
    }
    if (code >= 0xa0 && code <= 0xff) {
      out += `\\${code.toString(8).padStart(3, "0")}`;
      continue;
    }
    const mapped = WIN_ANSI_EXTENDED[code];
    if (mapped !== undefined) {
      out += `\\${mapped.toString(8).padStart(3, "0")}`;
      continue;
    }
    // Fallback para caracteres fora do Windows-1252 (ex: emojis)
    const stripped = clean[i]?.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
    if (stripped && stripped.length === 1) {
      const sc = stripped.charCodeAt(0);
      if (sc === 0x28 || sc === 0x29 || sc === 0x5c) {
        out += `\\${stripped}`;
      } else if (sc >= 0x20 && sc <= 0x7e) {
        out += stripped;
      } else if (code >= 0x20) {
        out += "?";
      }
    } else if (code >= 0x20) {
      out += "?";
    }
  }
  out += ")";
  return out;
}

type FontKey = "F1" | "F2" | "F3"; // Helvetica, Helvetica-Bold, Courier

function estimateCharWidth(ch: string, font: FontKey, size: number): number {
  if (font === "F3") {
    return size * 0.6;
  }
  const boldFactor = font === "F2" ? 1.06 : 1.0;
  if (ch === " ") return size * 0.28 * boldFactor;
  if ("ilIjtf.,:;!'|".includes(ch)) return size * 0.29 * boldFactor;
  if ("MWm@%&".includes(ch)) return size * 0.85 * boldFactor;
  if (ch >= "A" && ch <= "Z") return size * 0.67 * boldFactor;
  return size * 0.52 * boldFactor;
}

function estimateTextWidth(text: string, font: FontKey, size: number): number {
  let total = 0;
  for (let i = 0; i < text.length; i += 1) {
    total += estimateCharWidth(text[i] ?? " ", font, size);
  }
  return total * 1.03; // margem de segurança de 3% contra corte lateral
}

function wrapTextToWidth(
  text: string,
  maxWidth: number,
  font: FontKey,
  size: number
): string[] {
  const trimmed = normalizeUnsupportedText(text).trim();
  if (!trimmed) return [""];

  const words = trimmed.split(/\s+/);
  const lines: string[] = [];
  let current = "";

  const pushWrappedLongWord = (word: string) => {
    let chunk = "";
    for (let i = 0; i < word.length; i += 1) {
      const ch = word[i] ?? "";
      const candidate = chunk + ch;
      if (chunk && estimateTextWidth(candidate, font, size) > maxWidth) {
        lines.push(chunk);
        chunk = ch;
      } else {
        chunk = candidate;
      }
    }
    if (chunk) {
      current = chunk;
    }
  };

  for (const word of words) {
    if (!current) {
      if (estimateTextWidth(word, font, size) > maxWidth) {
        pushWrappedLongWord(word);
      } else {
        current = word;
      }
      continue;
    }

    const candidate = `${current} ${word}`;
    if (estimateTextWidth(candidate, font, size) <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = "";
      if (estimateTextWidth(word, font, size) > maxWidth) {
        pushWrappedLongWord(word);
      } else {
        current = word;
      }
    }
  }

  if (current) {
    lines.push(current);
  }

  return lines.length > 0 ? lines : [""];
}

function cleanMarkdownInline(text: string): string {
  return text
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/__(.+?)__/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .trim();
}

export interface SignedContractPdfInput {
  contractId: string;
  proposalTitle: string;
  studioDisplayName: string;
  photographerEmail: string;
  photographerPhone: string;
  clientName: string;
  clientCpf: string | null;
  clientEmail: string | null;
  totalAmount: number;
  paidAmount: number;
  renderedContent: string;
  contentHashSha256: string;
  signedAtIso: string;
  signerIp: string | null;
  signerUserAgent: string | null;
}

function formatDateTimeBrAndUtc(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  const br = dt.toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  return `${br} BRT (${dt.toISOString()})`;
}

class PdfPageBuilder {
  pages: string[][] = [];
  currentOps: string[] = [];
  cursorY = PAGE_HEIGHT - TOP_MARGIN;

  constructor() {
    this.startNewPage();
  }

  startNewPage(): void {
    if (this.currentOps.length > 0 || this.pages.length > 0) {
      this.pages.push(this.currentOps);
    }
    this.currentOps = [];
    this.cursorY = PAGE_HEIGHT - TOP_MARGIN;
  }

  ensureSpace(requiredHeight: number): void {
    if (this.cursorY - requiredHeight < BOTTOM_MARGIN) {
      this.startNewPage();
    }
  }

  drawText(
    x: number,
    y: number,
    text: string,
    options: { font?: FontKey; size?: number; rgb?: [number, number, number] } = {}
  ): void {
    const font = options.font ?? "F1";
    const size = options.size ?? 10;
    const [r, g, b] = options.rgb ?? [0.11, 0.106, 0.098];
    this.currentOps.push(
      `BT /${font} ${size} Tf ${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} rg 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm ${encodePdfWinAnsiLiteral(text)} Tj ET`
    );
  }

  drawRect(
    x: number,
    yBottom: number,
    width: number,
    height: number,
    options: {
      fillRgb?: [number, number, number];
      strokeRgb?: [number, number, number];
      lineWidth?: number;
    }
  ): void {
    const ops: string[] = ["q"];
    if (options.fillRgb) {
      ops.push(
        `${options.fillRgb[0].toFixed(3)} ${options.fillRgb[1].toFixed(3)} ${options.fillRgb[2].toFixed(3)} rg`
      );
    }
    if (options.strokeRgb) {
      ops.push(
        `${(options.lineWidth ?? 0.75).toFixed(2)} w`,
        `${options.strokeRgb[0].toFixed(3)} ${options.strokeRgb[1].toFixed(3)} ${options.strokeRgb[2].toFixed(3)} RG`
      );
    }
    ops.push(
      `${x.toFixed(2)} ${yBottom.toFixed(2)} ${width.toFixed(2)} ${height.toFixed(2)} re`
    );
    if (options.fillRgb && options.strokeRgb) {
      ops.push("B");
    } else if (options.fillRgb) {
      ops.push("f");
    } else {
      ops.push("S");
    }
    ops.push("Q");
    this.currentOps.push(ops.join(" "));
  }

  drawLine(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    rgb: [number, number, number] = [0.85, 0.83, 0.79],
    lineWidth = 0.6
  ): void {
    this.currentOps.push(
      `q ${lineWidth.toFixed(2)} w ${rgb[0].toFixed(3)} ${rgb[1].toFixed(3)} ${rgb[2].toFixed(3)} RG ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S Q`
    );
  }

  writeWrappedLines(
    lines: string[],
    options: {
      x?: number;
      font?: FontKey;
      size?: number;
      lineHeight?: number;
      rgb?: [number, number, number];
      afterGap?: number;
    } = {}
  ): void {
    const x = options.x ?? MARGIN_X;
    const font = options.font ?? "F1";
    const size = options.size ?? 10;
    const lineHeight = options.lineHeight ?? 14.2;
    const rgb = options.rgb ?? [0.15, 0.145, 0.135];

    for (const line of lines) {
      this.ensureSpace(lineHeight + 2);
      this.cursorY -= lineHeight;
      this.drawText(x, this.cursorY, line, { font, size, rgb });
    }

    if (options.afterGap) {
      this.cursorY = Math.max(BOTTOM_MARGIN, this.cursorY - options.afterGap);
    }
  }

  finalizePages(contractId: string): string[] {
    this.pages.push(this.currentOps);
    const total = this.pages.length;

    return this.pages.map((ops, index) => {
      const footerOps: string[] = [];
      footerOps.push(
        `q 0.5 w 0.850 0.835 0.800 RG ${MARGIN_X.toFixed(2)} 42.00 m ${(PAGE_WIDTH - MARGIN_X).toFixed(2)} 42.00 l S Q`
      );
      const leftLabel = `Enquadra · Contrato Assinado Eletronicamente · Ref #${contractId.slice(-8).toUpperCase()}`;
      const rightLabel = `Página ${index + 1} de ${total}`;
      footerOps.push(
        `BT /F1 8 Tf 0.450 0.435 0.415 rg 1 0 0 1 ${MARGIN_X.toFixed(2)} 28.00 Tm ${encodePdfWinAnsiLiteral(leftLabel)} Tj ET`
      );
      const rightX =
        PAGE_WIDTH - MARGIN_X - estimateTextWidth(rightLabel, "F1", 8);
      footerOps.push(
        `BT /F1 8 Tf 0.450 0.435 0.415 rg 1 0 0 1 ${rightX.toFixed(2)} 28.00 Tm ${encodePdfWinAnsiLiteral(rightLabel)} Tj ET`
      );

      return [...ops, ...footerOps].join("\n");
    });
  }
}

export function generateSignedContractPdfBuffer(
  input: SignedContractPdfInput
): Buffer {
  const builder = new PdfPageBuilder();

  // Cabeçalho Editorial Monocromático no topo da Página 1
  const bannerHeight = 76;
  const bannerBottom = PAGE_HEIGHT - MARGIN_X + 10 - bannerHeight;
  builder.drawRect(MARGIN_X, bannerBottom, CONTENT_WIDTH, bannerHeight, {
    fillRgb: [0.067, 0.067, 0.075],
  });
  // Filete superior de contraste grafite
  builder.drawRect(MARGIN_X, bannerBottom, CONTENT_WIDTH, 3, {
    fillRgb: [0.85, 0.85, 0.88],
  });

  builder.drawText(MARGIN_X + 18, bannerBottom + 48, "ENQUADRA", {
    font: "F2",
    size: 13,
    rgb: [0.98, 0.98, 0.99],
  });
  builder.drawText(
    MARGIN_X + 18,
    bannerBottom + 31,
    "CONTRATO DE PRESTAÇÃO DE SERVIÇOS FOTOGRÁFICOS",
    {
      font: "F2",
      size: 10.5,
      rgb: [0.82, 0.82, 0.85],
    }
  );
  builder.drawText(
    MARGIN_X + 18,
    bannerBottom + 14,
    `${input.studioDisplayName} · ${input.proposalTitle}`.slice(0, 88),
    {
      font: "F1",
      size: 9,
      rgb: [0.82, 0.80, 0.77],
    }
  );

  builder.cursorY = bannerBottom - 14;

  // Quadro resumo das partes e valor contratado
  const metaRows = [
    `Contratante: ${input.clientName}${input.clientCpf ? ` (CPF ${formatCpfCnpj(input.clientCpf)})` : ""}`,
    `Estúdio Contratado: ${input.studioDisplayName} · ${input.photographerEmail}`,
    `Valor Total Contratado: ${formatCurrencyBrl(input.totalAmount)} · Pago até a emissão: ${formatCurrencyBrl(input.paidAmount)}`,
  ];
  const metaBoxHeight = 60;
  const metaBottom = builder.cursorY - metaBoxHeight;
  builder.drawRect(MARGIN_X, metaBottom, CONTENT_WIDTH, metaBoxHeight, {
    fillRgb: [0.968, 0.962, 0.945],
    strokeRgb: [0.86, 0.84, 0.80],
    lineWidth: 0.6,
  });

  metaRows.forEach((row, idx) => {
    const lineY = builder.cursorY - 17 - idx * 16;
    const fitted = wrapTextToWidth(row, CONTENT_WIDTH - 24, "F1", 9)[0] ?? row;
    builder.drawText(MARGIN_X + 12, lineY, fitted, {
      font: idx === 0 ? "F2" : "F1",
      size: 9,
      rgb: [0.16, 0.15, 0.14],
    });
  });

  builder.cursorY = metaBottom - 18;

  // Renderização estruturada das cláusulas Markdown do contrato
  const rawLines = input.renderedContent.split(/\r?\n/);
  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();

    if (!trimmed) {
      builder.cursorY = Math.max(BOTTOM_MARGIN, builder.cursorY - 7);
      continue;
    }

    if (/^---+$/.test(trimmed)) {
      builder.ensureSpace(14);
      builder.cursorY -= 8;
      builder.drawLine(MARGIN_X, builder.cursorY, PAGE_WIDTH - MARGIN_X, builder.cursorY);
      builder.cursorY -= 6;
      continue;
    }

    if (trimmed.startsWith("# ")) {
      const heading = cleanMarkdownInline(trimmed.slice(2));
      const wrapped = wrapTextToWidth(heading, CONTENT_WIDTH, "F2", 13);
      builder.ensureSpace(wrapped.length * 18 + 20);
      builder.cursorY -= 6;
      builder.writeWrappedLines(wrapped, {
        font: "F2",
        size: 13,
        lineHeight: 17.5,
        rgb: [0.095, 0.092, 0.088],
        afterGap: 4,
      });
      continue;
    }

    if (trimmed.startsWith("## ")) {
      const heading = cleanMarkdownInline(trimmed.slice(3));
      const wrapped = wrapTextToWidth(heading, CONTENT_WIDTH, "F2", 11);
      builder.ensureSpace(wrapped.length * 16 + 18);
      builder.cursorY -= 5;
      builder.writeWrappedLines(wrapped, {
        font: "F2",
        size: 11,
        lineHeight: 15.5,
        rgb: [0.12, 0.115, 0.105],
        afterGap: 3,
      });
      continue;
    }

    if (trimmed.startsWith("### ")) {
      const heading = cleanMarkdownInline(trimmed.slice(4));
      const wrapped = wrapTextToWidth(heading, CONTENT_WIDTH, "F2", 10);
      builder.ensureSpace(wrapped.length * 15 + 16);
      builder.cursorY -= 4;
      builder.writeWrappedLines(wrapped, {
        font: "F2",
        size: 10,
        lineHeight: 14.5,
        rgb: [0.15, 0.145, 0.135],
        afterGap: 2,
      });
      continue;
    }

    if (/^[-*]\s+/.test(trimmed)) {
      const itemText = cleanMarkdownInline(trimmed.replace(/^[-*]\s+/, ""));
      const wrapped = wrapTextToWidth(
        `• ${itemText}`,
        CONTENT_WIDTH - 14,
        "F1",
        9.8
      );
      builder.writeWrappedLines(wrapped, {
        x: MARGIN_X + 12,
        font: "F1",
        size: 9.8,
        lineHeight: 13.8,
        rgb: [0.18, 0.175, 0.165],
        afterGap: 2,
      });
      continue;
    }

    const paragraph = cleanMarkdownInline(trimmed);
    const wrapped = wrapTextToWidth(paragraph, CONTENT_WIDTH, "F1", 9.8);
    builder.writeWrappedLines(wrapped, {
      font: "F1",
      size: 9.8,
      lineHeight: 14,
      rgb: [0.18, 0.175, 0.165],
      afterGap: 3,
    });
  }

  // Bloco Jurídico / Certificado de Assinatura Eletrônica
  const uaWrapped = wrapTextToWidth(
    input.signerUserAgent?.trim() || "Não registrado",
    CONTENT_WIDTH - 28,
    "F1",
    8.5
  ).slice(0, 3);
  const hashWrapped = wrapTextToWidth(
    input.contentHashSha256,
    CONTENT_WIDTH - 28,
    "F3",
    8.5
  );

  const certHeight = 178 + (uaWrapped.length - 1) * 11.5 + (hashWrapped.length - 1) * 11.5;
  builder.ensureSpace(certHeight + 24);
  builder.cursorY -= 14;

  const certBottom = builder.cursorY - certHeight;
  builder.drawRect(MARGIN_X, certBottom, CONTENT_WIDTH, certHeight, {
    fillRgb: [0.965, 0.96, 0.942],
    strokeRgb: [0.76, 0.41, 0.28],
    lineWidth: 0.9,
  });

  // Cabeçalho interno do certificado
  builder.drawRect(MARGIN_X, builder.cursorY - 26, CONTENT_WIDTH, 26, {
    fillRgb: [0.11, 0.106, 0.098],
  });
  builder.drawText(
    MARGIN_X + 14,
    builder.cursorY - 17,
    "CERTIFICADO DE ASSINATURA ELETRÔNICA E INTEGRIDADE JURÍDICA",
    {
      font: "F2",
      size: 9.5,
      rgb: [0.98, 0.976, 0.96],
    }
  );

  let cy = builder.cursorY - 44;
  const drawCertRow = (label: string, value: string, mono = false) => {
    builder.drawText(MARGIN_X + 14, cy, label, {
      font: "F2",
      size: 8.5,
      rgb: [0.35, 0.33, 0.31],
    });
    cy -= 12;
    const valLines = wrapTextToWidth(
      value,
      CONTENT_WIDTH - 28,
      mono ? "F3" : "F1",
      8.8
    ).slice(0, 3);
    for (const vl of valLines) {
      builder.drawText(MARGIN_X + 14, cy, vl, {
        font: mono ? "F3" : "F1",
        size: 8.8,
        rgb: [0.11, 0.106, 0.098],
      });
      cy -= 11.5;
    }
    cy -= 4;
  };

  drawCertRow(
    "SIGNATÁRIO (CONTRATANTE):",
    `${input.clientName}${input.clientCpf ? ` · CPF ${formatCpfCnpj(input.clientCpf)}` : ""}${input.clientEmail ? ` · ${input.clientEmail}` : ""}`
  );
  drawCertRow("DATA E HORA DA ASSINATURA:", formatDateTimeBrAndUtc(input.signedAtIso));
  drawCertRow(
    "ENDEREÇO IP E REGISTRO DE NAVEGAÇÃO:",
    `IP: ${input.signerIp?.trim() || "Não registrado"}`
  );
  for (const line of uaWrapped) {
    builder.drawText(MARGIN_X + 14, cy + 4, line, {
      font: "F1",
      size: 8.2,
      rgb: [0.25, 0.24, 0.22],
    });
    cy -= 11;
  }
  cy -= 4;

  builder.drawText(
    MARGIN_X + 14,
    cy,
    "HASH CRIPTOGRÁFICO SHA-256 DO CONTEÚDO ASSINADO:",
    {
      font: "F2",
      size: 8.5,
      rgb: [0.35, 0.33, 0.31],
    }
  );
  cy -= 12;
  for (const hLine of hashWrapped) {
    builder.drawText(MARGIN_X + 14, cy, hLine, {
      font: "F3",
      size: 8.5,
      rgb: [0.11, 0.106, 0.098],
    });
    cy -= 11.5;
  }

  builder.drawText(
    MARGIN_X + 14,
    certBottom + 10,
    "Documento imutável armazenado em ambiente privado Enquadra (MP 2.200-2/2001 e Lei 14.063/2020).",
    {
      font: "F1",
      size: 7.8,
      rgb: [0.42, 0.40, 0.38],
    }
  );

  // Construção do binário PDF 1.4 válido com tabela xref precisa em bytes
  const pageStreams = builder.finalizePages(input.contractId);
  const objects: string[] = [];

  // Objetos fixos 1..5:
  // 1: Catalog, 2: Pages, 3: F1 Helvetica, 4: F2 Helvetica-Bold, 5: F3 Courier
  const pageObjectIds: number[] = [];
  for (let i = 0; i < pageStreams.length; i += 1) {
    pageObjectIds.push(6 + i * 2 + 1);
  }

  objects.push(`1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`);
  objects.push(
    `2 0 obj\n<< /Type /Pages /Kids [${pageObjectIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageStreams.length} >>\nendobj\n`
  );
  objects.push(
    `3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n`
  );
  objects.push(
    `4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n`
  );
  objects.push(
    `5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>\nendobj\n`
  );

  pageStreams.forEach((streamText, idx) => {
    const contentId = 6 + idx * 2;
    const pageId = 6 + idx * 2 + 1;
    const byteLen = Buffer.byteLength(streamText, "ascii");
    objects.push(
      `${contentId} 0 obj\n<< /Length ${byteLen} >>\nstream\n${streamText}\nendstream\nendobj\n`
    );
    objects.push(
      `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH.toFixed(2)} ${PAGE_HEIGHT.toFixed(2)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`
    );
  });

  const chunks: Buffer[] = [Buffer.from("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n", "latin1")];
  let currentOffset = chunks[0]!.length;
  const offsets: number[] = [0];

  for (const obj of objects) {
    offsets.push(currentOffset);
    const buf = Buffer.from(obj, "ascii");
    chunks.push(buf);
    currentOffset += buf.length;
  }

  const xrefOffset = currentOffset;
  const xrefLines = [
    `xref`,
    `0 ${objects.length + 1}`,
    `0000000000 65535 f `,
    ...offsets.slice(1).map((off) => `${String(off).padStart(10, "0")} 00000 n `),
    `trailer`,
    `<< /Size ${objects.length + 1} /Root 1 0 R >>`,
    `startxref`,
    `${xrefOffset}`,
    `%%EOF`,
  ];

  chunks.push(Buffer.from(`${xrefLines.join("\n")}\n`, "ascii"));
  return Buffer.concat(chunks);
}
