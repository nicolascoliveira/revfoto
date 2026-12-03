import sharp, { type Metadata, type OverlayOptions } from "sharp";

const DEFAULT_MAX_PHOTO_PIXELS = 64_000_000;
const DEFAULT_MAX_ASSET_PIXELS = 16_000_000;
const ALLOWED_RASTER_FORMATS = new Set(["jpeg", "png", "webp"]);

export async function assertSafeRasterImageBuffer(
  buffer: Buffer,
  maxPixels = DEFAULT_MAX_PHOTO_PIXELS
): Promise<Metadata> {
  const metadata = await sharp(buffer, {
    limitInputPixels: maxPixels,
    failOn: "error",
    pages: 1,
  }).metadata();

  if (!metadata.format || !ALLOWED_RASTER_FORMATS.has(metadata.format)) {
    throw new Error(
      `Formato de imagem não suportado (${metadata.format ?? "desconhecido"}). Utilize apenas JPEG, PNG ou WebP.`
    );
  }

  const width = metadata.width ?? 0;
  const height = metadata.height ?? 0;
  if (width <= 0 || height <= 0 || width * height > maxPixels) {
    throw new Error(
      "Dimensões da imagem excedem o limite seguro de processamento."
    );
  }

  return metadata;
}

export type WatermarkPatternMode =
  | "PLATFORM_TILED"
  | "STUDIO_TILED"
  | "HYBRID_CENTER_PLUS_TILED";

export const WATERMARK_PATTERN_MODES: readonly WatermarkPatternMode[] = [
  "PLATFORM_TILED",
  "STUDIO_TILED",
  "HYBRID_CENTER_PLUS_TILED",
] as const;

export interface GeneratedDerivatives {
  width: number;
  height: number;
  thumbBuffer: Buffer;
  previewBuffer: Buffer;
  thumbBytes: number;
  previewBytes: number;
  cleanProofBuffer?: Buffer;
  cleanProofBytes?: number;
}

export function normalizeWatermarkPatternMode(
  raw: string | null | undefined
): WatermarkPatternMode {
  if (
    raw === "PLATFORM_TILED" ||
    raw === "STUDIO_TILED" ||
    raw === "HYBRID_CENTER_PLUS_TILED"
  ) {
    return raw;
  }
  return "PLATFORM_TILED";
}

function clampOpacity(opacityPercent: number): number {
  if (!Number.isFinite(opacityPercent)) return 40;
  return Math.min(100, Math.max(10, Math.round(opacityPercent)));
}

export function clampWatermarkScale(scalePercent: number | null | undefined): number {
  if (scalePercent === null || scalePercent === undefined || !Number.isFinite(scalePercent)) {
    return 100;
  }
  return Math.min(150, Math.max(60, Math.round(scalePercent)));
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Ajusta o canal alfa de uma marca d'água PNG proporcionalmente à opacidade (10%..100%)
 * para composição centralizada (modo híbrido ou destaque).
 */
async function buildScaledCenteredWatermarkOverlay(
  watermarkBuffer: Buffer,
  targetPreviewWidth: number,
  targetPreviewHeight: number,
  opacityPercent: number,
  scalePercent: number
): Promise<Buffer> {
  const scaleFactor = clampWatermarkScale(scalePercent) / 100;
  const maxWidth = Math.max(
    90,
    Math.min(
      Math.round(targetPreviewWidth * 0.72),
      Math.round(targetPreviewWidth * 0.42 * scaleFactor)
    )
  );
  const maxHeight = Math.max(
    60,
    Math.min(
      Math.round(targetPreviewHeight * 0.62),
      Math.round(targetPreviewHeight * 0.32 * scaleFactor)
    )
  );

  const { data, info } = await sharp(watermarkBuffer, {
    limitInputPixels: DEFAULT_MAX_ASSET_PIXELS,
    failOn: "error",
    pages: 1,
  })
    .rotate()
    .resize({
      width: maxWidth,
      height: maxHeight,
      fit: "inside",
      withoutEnlargement: false,
    })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const factor = clampOpacity(opacityPercent) / 100;
  const adjusted = Buffer.from(data);
  for (let i = 3; i < adjusted.length; i += 4) {
    const currentAlpha = adjusted[i] ?? 255;
    adjusted[i] = Math.min(255, Math.max(0, Math.round(currentAlpha * factor)));
  }

  return sharp(adjusted, {
    raw: {
      width: info.width,
      height: info.height,
      channels: 4,
    },
  })
    .png()
    .toBuffer();
}

/**
 * Gera um ladrilho (brick tile) transparente com a marca PNG personalizada do estúdio
 * rotacionada em -24° e repetida em 2 posições intercaladas, pronto para composite `tile: true`.
 */
async function buildStudioPngBrickTile(
  watermarkBuffer: Buffer,
  targetWidth: number,
  opacityPercent: number,
  scalePercent: number
): Promise<Buffer> {
  const scaleFactor = clampWatermarkScale(scalePercent) / 100;
  const stampMaxW = Math.max(72, Math.round(targetWidth * 0.2 * scaleFactor));
  const stampMaxH = Math.max(44, Math.round(stampMaxW * 0.65));

  const rotatedRaw = await sharp(watermarkBuffer, {
    limitInputPixels: DEFAULT_MAX_ASSET_PIXELS,
    failOn: "error",
    pages: 1,
  })
    .rotate()
    .resize({
      width: stampMaxW,
      height: stampMaxH,
      fit: "inside",
      withoutEnlargement: false,
    })
    .ensureAlpha()
    .rotate(-24, { background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .raw()
    .toBuffer({ resolveWithObject: true });

  const factor = clampOpacity(opacityPercent) / 100;
  const adjusted = Buffer.from(rotatedRaw.data);
  for (let i = 3; i < adjusted.length; i += 4) {
    const currentAlpha = adjusted[i] ?? 255;
    adjusted[i] = Math.min(255, Math.max(0, Math.round(currentAlpha * factor)));
  }

  const stampPng = await sharp(adjusted, {
    raw: {
      width: rotatedRaw.info.width,
      height: rotatedRaw.info.height,
      channels: 4,
    },
  })
    .png()
    .toBuffer();

  const padX = Math.max(24, Math.round(rotatedRaw.info.width * 0.45));
  const padY = Math.max(22, Math.round(rotatedRaw.info.height * 0.55));
  const cellW = rotatedRaw.info.width + padX;
  const cellH = rotatedRaw.info.height + padY;
  const tileW = cellW * 2;
  const tileH = cellH * 2;

  return sharp({
    create: {
      width: tileW,
      height: tileH,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite([
      { input: stampPng, left: Math.round(padX / 2), top: Math.round(padY / 2) },
      {
        input: stampPng,
        left: cellW + Math.round(padX / 2),
        top: cellH + Math.round(padY / 2),
      },
    ])
    .png()
    .toBuffer();
}

/**
 * Marca d'água oficial da plataforma Enquadra em mosaico diagonal repetido (brick pattern -24°)
 * cobrindo 100% da imagem com o monograma óptico oficial + legenda dupla de alto contraste
 * (branco translúcido + contorno escuro sutil para leitura em fotos claras e escuras).
 */
export function buildEnquadraPlatformTiledWatermarkSvg(params: {
  width: number;
  height: number;
  opacityPercent: number;
  scalePercent: number;
  studioLabel?: string;
  includeStudioLine?: boolean;
}): string {
  const w = Math.max(200, Math.round(params.width));
  const h = Math.max(150, Math.round(params.height));
  const opacity = (clampOpacity(params.opacityPercent) / 100).toFixed(2);
  const scaleFactor = clampWatermarkScale(params.scalePercent) / 100;

  const baseUnit = Math.max(145, Math.round(Math.max(w, h) * 0.22 * scaleFactor));
  const tileW = Math.round(baseUnit * 1.48);
  const tileH = Math.round(baseUnit * 0.96);

  const iconSize = Math.max(18, Math.round(baseUnit * 0.17));
  const iconScale = (iconSize / 64).toFixed(4);
  const brandFontSize = Math.max(12, Math.round(baseUnit * 0.11));
  const subFontSize = Math.max(8, Math.round(baseUnit * 0.058));

  const cleanStudio = (params.studioLabel || "").trim().slice(0, 26);
  const subText = escapeXml(
    params.includeStudioLine && cleanStudio
      ? `${cleanStudio.toUpperCase()} · PROVA`
      : "PROVA PROTEGIDA"
  );

  const renderStamp = (cx: number, cy: number) => {
    const iconX = Math.round(cx - baseUnit * 0.36);
    const iconY = Math.round(cy - iconSize * 0.56);
    const textX = Math.round(iconX + iconSize + baseUnit * 0.055);
    const titleY = Math.round(cy - subFontSize * 0.15);
    const subY = Math.round(cy + subFontSize * 1.15);

    return `
      <g>
        <g transform="translate(${iconX} ${iconY}) scale(${iconScale})">
          <path d="M8.5 20.5V8.5H20.5" stroke="#09090B" stroke-opacity="0.45" fill="none" stroke-width="6.2" stroke-linecap="square" stroke-linejoin="miter" />
          <path d="M43.5 8.5H55.5V20.5" stroke="#09090B" stroke-opacity="0.45" fill="none" stroke-width="6.2" stroke-linecap="square" stroke-linejoin="miter" />
          <path d="M55.5 43.5V55.5H43.5" stroke="#09090B" stroke-opacity="0.45" fill="none" stroke-width="6.2" stroke-linecap="square" stroke-linejoin="miter" />
          <path d="M20.5 55.5H8.5V43.5" stroke="#09090B" stroke-opacity="0.45" fill="none" stroke-width="6.2" stroke-linecap="square" stroke-linejoin="miter" />
          <path d="M8.5 20.5V8.5H20.5" stroke="#FFFFFF" fill="none" stroke-width="3.8" stroke-linecap="square" stroke-linejoin="miter" />
          <path d="M43.5 8.5H55.5V20.5" stroke="#FFFFFF" fill="none" stroke-width="3.8" stroke-linecap="square" stroke-linejoin="miter" />
          <path d="M55.5 43.5V55.5H43.5" stroke="#FFFFFF" fill="none" stroke-width="3.8" stroke-linecap="square" stroke-linejoin="miter" />
          <path d="M20.5 55.5H8.5V43.5" stroke="#FFFFFF" fill="none" stroke-width="3.8" stroke-linecap="square" stroke-linejoin="miter" />
          <path d="M20 18H44V22.2H24.2V29.9H37.2V34.1H24.2V41.8H44V46H20V18Z" fill="#FFFFFF" stroke="#09090B" stroke-opacity="0.42" stroke-width="1.6" />
          <circle cx="41.9" cy="32" r="2.1" fill="#FFFFFF" />
        </g>
        <text
          x="${textX}"
          y="${titleY}"
          font-family="sans-serif"
          font-size="${brandFontSize}"
          font-weight="700"
          letter-spacing="3"
          fill="#FFFFFF"
          stroke="#09090B"
          stroke-opacity="0.45"
          stroke-width="1.2"
          paint-order="stroke"
        >ENQUADRA</text>
        <text
          x="${textX}"
          y="${subY}"
          font-family="sans-serif"
          font-size="${subFontSize}"
          font-weight="600"
          letter-spacing="2.2"
          fill="#FFFFFF"
          stroke="#09090B"
          stroke-opacity="0.4"
          stroke-width="0.9"
          paint-order="stroke"
        >${subText}</text>
      </g>
    `;
  };

  const patternW = tileW * 2;
  const patternH = tileH * 2;

  return `
    <svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
      <defs>
        <pattern
          id="enquadra-wm-tile"
          width="${patternW}"
          height="${patternH}"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(-24)"
        >
          ${renderStamp(Math.round(tileW * 0.5), Math.round(tileH * 0.52))}
          ${renderStamp(Math.round(tileW * 1.5), Math.round(tileH * 1.52))}
        </pattern>
      </defs>
      <rect x="0" y="0" width="${w}" height="${h}" fill="url(#enquadra-wm-tile)" opacity="${opacity}" />
    </svg>
  `;
}

/**
 * Monta camadas de composite Sharp para aplicar marca d'água cobrindo toda a imagem
 * tanto na prova 1600px quanto na miniatura 500px.
 */
async function buildWatermarkCompositeLayers(params: {
  targetWidth: number;
  targetHeight: number;
  patternMode: WatermarkPatternMode;
  watermarkBuffer?: Buffer | null;
  watermarkOpacity: number;
  watermarkScale: number;
  watermarkLabel: string;
}): Promise<OverlayOptions[]> {
  const mode = normalizeWatermarkPatternMode(params.patternMode);
  const opacity = clampOpacity(params.watermarkOpacity);
  const scale = clampWatermarkScale(params.watermarkScale);

  if (mode === "STUDIO_TILED" && params.watermarkBuffer) {
    const brickTile = await buildStudioPngBrickTile(
      params.watermarkBuffer,
      params.targetWidth,
      opacity,
      scale
    );
    return [
      {
        input: brickTile,
        tile: true,
        blend: "over",
      },
    ];
  }

  if (mode === "HYBRID_CENTER_PLUS_TILED") {
    const meshOpacity = Math.max(12, Math.round(opacity * 0.52));
    const meshSvg = buildEnquadraPlatformTiledWatermarkSvg({
      width: params.targetWidth,
      height: params.targetHeight,
      opacityPercent: meshOpacity,
      scalePercent: scale,
      studioLabel: params.watermarkLabel,
      includeStudioLine: false,
    });
    const meshPng = await sharp(Buffer.from(meshSvg)).png().toBuffer();

    const layers: OverlayOptions[] = [
      {
        input: meshPng,
        gravity: "center",
        blend: "over",
      },
    ];

    if (params.watermarkBuffer) {
      const centerOverlay = await buildScaledCenteredWatermarkOverlay(
        params.watermarkBuffer,
        params.targetWidth,
        params.targetHeight,
        opacity,
        scale
      );
      layers.push({
        input: centerOverlay,
        gravity: "center",
        blend: "over",
      });
    }

    return layers;
  }

  // Padrão Oficial Enquadra (PLATFORM_TILED) — também usado como fallback quando STUDIO_TILED ainda não tem PNG
  const platformSvg = buildEnquadraPlatformTiledWatermarkSvg({
    width: params.targetWidth,
    height: params.targetHeight,
    opacityPercent: opacity,
    scalePercent: scale,
    studioLabel: params.watermarkLabel,
    includeStudioLine: true,
  });
  const platformPng = await sharp(Buffer.from(platformSvg)).png().toBuffer();

  return [
    {
      input: platformPng,
      gravity: "center",
      blend: "over",
    },
  ];
}

/**
 * Normaliza e valida uma imagem PNG/WebP/JPEG enviada pelo fotógrafo como
 * marca d'água oficial em formato PNG com canal alfa.
 */
export async function normalizePhotographerWatermarkPng(
  rawBuffer: Buffer
): Promise<{ pngBuffer: Buffer; width: number; height: number }> {
  await assertSafeRasterImageBuffer(rawBuffer, DEFAULT_MAX_ASSET_PIXELS);
  const result = await sharp(rawBuffer, {
    limitInputPixels: DEFAULT_MAX_ASSET_PIXELS,
    failOn: "error",
    pages: 1,
  })
    .rotate()
    .resize({
      width: 900,
      height: 600,
      fit: "inside",
      withoutEnlargement: true,
    })
    .ensureAlpha()
    .png({ compressionLevel: 9 })
    .toBuffer({ resolveWithObject: true });

  return {
    pngBuffer: result.data,
    width: result.info.width,
    height: result.info.height,
  };
}

/**
 * Pipeline obrigatório com Sharp (docs/02_ARQUITETURA_E_STACK.md seção 3):
 * - Thumb WebP max 500px (qualidade 80) para carregamento rápido da grade (agora também protegida com marca d'água repetida quando ativa).
 * - Preview de prova WebP max 1600px (qualidade 85) com composite repetido por toda a foto quando ativada.
 */
export async function generateGalleryDerivatives(params: {
  originalBuffer: Buffer;
  applyWatermark: boolean;
  watermarkBuffer?: Buffer | null;
  watermarkOpacity?: number;
  watermarkLabel?: string;
  watermarkPatternMode?: WatermarkPatternMode | string | null;
  watermarkScale?: number | null;
  includeCleanProof?: boolean;
}): Promise<GeneratedDerivatives> {
  await assertSafeRasterImageBuffer(
    params.originalBuffer,
    DEFAULT_MAX_PHOTO_PIXELS
  );
  if (params.watermarkBuffer) {
    await assertSafeRasterImageBuffer(
      params.watermarkBuffer,
      DEFAULT_MAX_ASSET_PIXELS
    );
  }

  const oriented = await sharp(params.originalBuffer, {
    limitInputPixels: DEFAULT_MAX_PHOTO_PIXELS,
    failOn: "error",
    pages: 1,
  })
    .rotate()
    .keepIccProfile()
    .toBuffer({ resolveWithObject: true });

  const originalWidth = oriented.info.width;
  const originalHeight = oriented.info.height;

  const thumbBase = await sharp(oriented.data)
    .resize({ width: 500, withoutEnlargement: true })
    .keepIccProfile()
    .toBuffer({ resolveWithObject: true });

  const previewBase = await sharp(oriented.data)
    .resize({ width: 1600, withoutEnlargement: true })
    .keepIccProfile()
    .toBuffer({ resolveWithObject: true });

  let thumbPipeline = sharp(thumbBase.data).keepIccProfile();
  let previewPipeline = sharp(previewBase.data).keepIccProfile();

  if (params.applyWatermark) {
    const patternMode = normalizeWatermarkPatternMode(params.watermarkPatternMode);
    const opacity = clampOpacity(params.watermarkOpacity ?? 40);
    const scale = clampWatermarkScale(params.watermarkScale ?? 100);
    const label = params.watermarkLabel || "Enquadra Studio";

    const [thumbLayers, previewLayers] = await Promise.all([
      buildWatermarkCompositeLayers({
        targetWidth: thumbBase.info.width,
        targetHeight: thumbBase.info.height,
        patternMode,
        watermarkBuffer: params.watermarkBuffer,
        watermarkOpacity: opacity,
        watermarkScale: scale,
        watermarkLabel: label,
      }),
      buildWatermarkCompositeLayers({
        targetWidth: previewBase.info.width,
        targetHeight: previewBase.info.height,
        patternMode,
        watermarkBuffer: params.watermarkBuffer,
        watermarkOpacity: opacity,
        watermarkScale: scale,
        watermarkLabel: label,
      }),
    ]);

    thumbPipeline = thumbPipeline.composite(thumbLayers);
    previewPipeline = previewPipeline.composite(previewLayers);
  }

  const [thumbResult, previewResult, cleanProofResult] = await Promise.all([
    thumbPipeline.webp({ quality: 80 }).toBuffer({ resolveWithObject: true }),
    previewPipeline.webp({ quality: 85 }).toBuffer({ resolveWithObject: true }),
    params.includeCleanProof
      ? sharp(previewBase.data)
          .keepIccProfile()
          .webp({ quality: 85 })
          .toBuffer({ resolveWithObject: true })
      : Promise.resolve(null),
  ]);

  return {
    width: originalWidth,
    height: originalHeight,
    thumbBuffer: thumbResult.data,
    previewBuffer: previewResult.data,
    thumbBytes: thumbResult.info.size,
    previewBytes: previewResult.info.size,
    ...(cleanProofResult
      ? {
          cleanProofBuffer: cleanProofResult.data,
          cleanProofBytes: cleanProofResult.info.size,
        }
      : {}),
  };
}

export async function normalizeStudioLogoPng(inputBuffer: Buffer): Promise<{
  pngBuffer: Buffer;
  width: number;
  height: number;
}> {
  await assertSafeRasterImageBuffer(inputBuffer, DEFAULT_MAX_ASSET_PIXELS);
  const { data, info } = await sharp(inputBuffer, {
    limitInputPixels: DEFAULT_MAX_ASSET_PIXELS,
    failOn: "error",
    pages: 1,
  })
    .rotate()
    .resize({
      width: 400,
      height: 400,
      fit: "inside",
      withoutEnlargement: true,
    })
    .ensureAlpha()
    .png()
    .toBuffer({ resolveWithObject: true });

  return {
    pngBuffer: data,
    width: info.width,
    height: info.height,
  };
}
