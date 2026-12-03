import zlib from "node:zlib";

export interface ZipArchiveEntryInput {
  filename: string;
  data: Buffer;
  modifiedAt?: Date;
}

function toDosTimeAndDate(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, Math.min(2107, date.getUTCFullYear()));
  const month = date.getUTCMonth() + 1;
  const day = date.getUTCDate();
  const hours = date.getUTCHours();
  const minutes = date.getUTCMinutes();
  const seconds = Math.floor(date.getUTCSeconds() / 2);

  const dosTime = (hours << 11) | (minutes << 5) | seconds;
  const dosDate = ((year - 1980) << 9) | (month << 5) | day;
  return { dosTime, dosDate };
}

export function sanitizeZipEntryFilename(rawName: string): string {
  const cleaned = rawName
    .replace(/\\/g, "/")
    .split("/")
    .pop()
    ?.replace(/[\x00-\x1f<>:"|?*]/g, "_")
    .trim();
  if (!cleaned || cleaned === "." || cleaned === "..") {
    return "arquivo.bin";
  }
  return cleaned.slice(0, 180);
}

export function deduplicateZipFilenames(
  entries: ZipArchiveEntryInput[]
): Array<ZipArchiveEntryInput & { uniqueName: string }> {
  const seen = new Map<string, number>();

  return entries.map((entry) => {
    const safeName = sanitizeZipEntryFilename(entry.filename);
    const lowerKey = safeName.toLowerCase();
    const count = seen.get(lowerKey) ?? 0;
    seen.set(lowerKey, count + 1);

    if (count === 0) {
      return { ...entry, uniqueName: safeName };
    }

    const dotIdx = safeName.lastIndexOf(".");
    const uniqueName =
      dotIdx > 0
        ? `${safeName.slice(0, dotIdx)}_${count + 1}${safeName.slice(dotIdx)}`
        : `${safeName}_${count + 1}`;
    return { ...entry, uniqueName };
  });
}

/**
 * Empacota arquivos em formato PKZIP padrão (compression method 0 / STORE) usando CRC32 nativo do Node.
 * Ideal para imagens JPEG/PNG/WebP já comprimidas, sem dependências externas.
 */
export function createZipArchiveBuffer(entries: ZipArchiveEntryInput[]): Buffer {
  const normalized = deduplicateZipFilenames(entries);
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const item of normalized) {
    const nameBuf = Buffer.from(item.uniqueName, "utf8");
    const crc = zlib.crc32(item.data) >>> 0;
    const size = item.data.length;
    const { dosTime, dosDate } = toDosTimeAndDate(item.modifiedAt ?? new Date());

    // Local File Header (30 bytes + filename)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0); // signature
    localHeader.writeUInt16LE(20, 4); // version needed to extract (2.0)
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHeader.writeUInt16LE(0, 8); // compression method: 0 (STORE)
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(size, 18);
    localHeader.writeUInt32LE(size, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28); // extra length

    localParts.push(localHeader, nameBuf, item.data);

    // Central Directory Header (46 bytes + filename)
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0); // signature
    centralHeader.writeUInt16LE(20, 4); // version made by
    centralHeader.writeUInt16LE(20, 6); // version needed
    centralHeader.writeUInt16LE(0x0800, 8); // UTF-8 flag
    centralHeader.writeUInt16LE(0, 10); // STORE
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(size, 20);
    centralHeader.writeUInt32LE(size, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30); // extra length
    centralHeader.writeUInt16LE(0, 32); // comment length
    centralHeader.writeUInt16LE(0, 34); // disk number start
    centralHeader.writeUInt16LE(0, 36); // internal attrs
    centralHeader.writeUInt32LE(0, 38); // external attrs
    centralHeader.writeUInt32LE(offset, 42); // relative offset of local header

    centralParts.push(centralHeader, nameBuf);

    offset += localHeader.length + nameBuf.length + size;
  }

  const centralDirectory = Buffer.concat(centralParts);
  const endRecord = Buffer.alloc(22);
  endRecord.writeUInt32LE(0x06054b50, 0); // EOCD signature
  endRecord.writeUInt16LE(0, 4); // disk number
  endRecord.writeUInt16LE(0, 6); // central dir start disk
  endRecord.writeUInt16LE(normalized.length, 8);
  endRecord.writeUInt16LE(normalized.length, 10);
  endRecord.writeUInt32LE(centralDirectory.length, 12);
  endRecord.writeUInt32LE(offset, 16);
  endRecord.writeUInt16LE(0, 20); // comment length

  return Buffer.concat([...localParts, centralDirectory, endRecord]);
}
