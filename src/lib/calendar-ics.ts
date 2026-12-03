export interface StudioBlockedDateItem {
  date: string; // YYYY-MM-DD
  reason: string;
}

export interface AgendaTimelineItem {
  id: string;
  date: string; // YYYY-MM-DD
  kind: "SHOOT" | "PROPOSAL_HOLD" | "GALLERY_DEADLINE" | "PAYMENT_DUE" | "BLOCKED";
  title: string;
  subtitle: string;
  href?: string;
}

const ISO_DAY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export function isValidIsoDay(value: string): boolean {
  if (!ISO_DAY_REGEX.test(value)) return false;
  const parsed = new Date(`${value}T12:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function parseBlockedDatesJson(
  raw: string | null | undefined
): StudioBlockedDateItem[] {
  if (!raw || raw.trim() === "") return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const byDate = new Map<string, string>();
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const obj = item as Record<string, unknown>;
      const date = typeof obj.date === "string" ? obj.date.trim() : "";
      if (!isValidIsoDay(date)) continue;
      const reason =
        typeof obj.reason === "string" && obj.reason.trim()
          ? obj.reason.trim().slice(0, 160)
          : "Data bloqueada pelo estúdio";
      byDate.set(date, reason);
    }
    return Array.from(byDate.entries())
      .map(([date, reason]) => ({ date, reason }))
      .sort((a, b) => a.date.localeCompare(b.date));
  } catch {
    return [];
  }
}

export function serializeBlockedDatesJson(
  items: StudioBlockedDateItem[]
): string | null {
  const normalized = parseBlockedDatesJson(JSON.stringify(items));
  return normalized.length > 0 ? JSON.stringify(normalized) : null;
}

export function detectAgendaConflicts(
  events: Array<{ id: string; date: string; title: string; kind: string }>
): Record<string, string> {
  const byDate = new Map<
    string,
    { shoots: string[]; blockedReasons: string[] }
  >();

  for (const evt of events) {
    if (!isValidIsoDay(evt.date)) continue;
    const bucket = byDate.get(evt.date) ?? { shoots: [], blockedReasons: [] };
    if (evt.kind === "SHOOT") {
      bucket.shoots.push(evt.title);
    } else if (evt.kind === "BLOCKED") {
      bucket.blockedReasons.push(evt.title);
    }
    byDate.set(evt.date, bucket);
  }

  const conflicts: Record<string, string> = {};
  for (const [date, info] of byDate.entries()) {
    if (info.shoots.length > 0 && info.blockedReasons.length > 0) {
      conflicts[date] =
        `Conflito com data bloqueada (${info.blockedReasons[0]}): ${info.shoots.join(", ")}`;
    } else if (info.shoots.length > 1) {
      conflicts[date] =
        `${info.shoots.length} ensaios confirmados na mesma data (${info.shoots.join(" · ")})`;
    }
  }

  return conflicts;
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

function toIcsCompactDate(isoDay: string): string {
  return isoDay.replace(/-/g, "");
}

function nextIcsCompactDate(isoDay: string): string {
  const dt = new Date(`${isoDay}T12:00:00.000Z`);
  dt.setUTCDate(dt.getUTCDate() + 1);
  return dt.toISOString().slice(0, 10).replace(/-/g, "");
}

function formatIcsStamp(now = new Date()): string {
  return now
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "Z");
}

export function buildStudioCalendarIcs(params: {
  studioName: string;
  shoots: Array<{
    id: string;
    title: string;
    clientName: string;
    date: string;
    location?: string | null;
    status: string;
  }>;
  galleries: Array<{
    id: string;
    title: string;
    clientName: string;
    deadline: string;
  }>;
  payments: Array<{
    id: string;
    clientName: string;
    title: string;
    dueDate: string;
    amount: number;
    status: string;
  }>;
  blockedDates: StudioBlockedDateItem[];
}): string {
  const dtStamp = formatIcsStamp();
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Enquadra//Agenda do Estudio//PT-BR",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeIcsText(`${params.studioName} - Agendo Enquadra`)}`,
  ];

  for (const shoot of params.shoots) {
    if (!isValidIsoDay(shoot.date)) continue;
    const prefix = shoot.status === "ACCEPTED" ? "Ensaio" : "Reserva Pendente";
    lines.push(
      "BEGIN:VEVENT",
      `UID:fotogem-shoot-${shoot.id}@fotogem.app`,
      `DTSTAMP:${dtStamp}`,
      `DTSTART;VALUE=DATE:${toIcsCompactDate(shoot.date)}`,
      `DTEND;VALUE=DATE:${nextIcsCompactDate(shoot.date)}`,
      `SUMMARY:${escapeIcsText(`${prefix}: ${shoot.title} (${shoot.clientName})`)}`,
      ...(shoot.location
        ? [`LOCATION:${escapeIcsText(shoot.location)}`]
        : []),
      `DESCRIPTION:${escapeIcsText(`Cliente: ${shoot.clientName} | Status: ${shoot.status}`)}`,
      "END:VEVENT"
    );
  }

  for (const gal of params.galleries) {
    if (!isValidIsoDay(gal.deadline)) continue;
    lines.push(
      "BEGIN:VEVENT",
      `UID:fotogem-gallery-${gal.id}@fotogem.app`,
      `DTSTAMP:${dtStamp}`,
      `DTSTART;VALUE=DATE:${toIcsCompactDate(gal.deadline)}`,
      `DTEND;VALUE=DATE:${nextIcsCompactDate(gal.deadline)}`,
      `SUMMARY:${escapeIcsText(`Prazo Seleção: ${gal.title} (${gal.clientName})`)}`,
      `DESCRIPTION:${escapeIcsText(`Limite para seleção de fotos na galeria de ${gal.clientName}.`)}`,
      "END:VEVENT"
    );
  }

  for (const pay of params.payments) {
    if (!isValidIsoDay(pay.dueDate)) continue;
    lines.push(
      "BEGIN:VEVENT",
      `UID:fotogem-pay-${pay.id}@fotogem.app`,
      `DTSTAMP:${dtStamp}`,
      `DTSTART;VALUE=DATE:${toIcsCompactDate(pay.dueDate)}`,
      `DTEND;VALUE=DATE:${nextIcsCompactDate(pay.dueDate)}`,
      `SUMMARY:${escapeIcsText(`Vencimento R$ ${pay.amount.toFixed(2)}: ${pay.clientName}`)}`,
      `DESCRIPTION:${escapeIcsText(`${pay.title} (${pay.status})`)}`,
      "END:VEVENT"
    );
  }

  for (const blk of params.blockedDates) {
    if (!isValidIsoDay(blk.date)) continue;
    lines.push(
      "BEGIN:VEVENT",
      `UID:fotogem-block-${blk.date}@fotogem.app`,
      `DTSTAMP:${dtStamp}`,
      `DTSTART;VALUE=DATE:${toIcsCompactDate(blk.date)}`,
      `DTEND;VALUE=DATE:${nextIcsCompactDate(blk.date)}`,
      `SUMMARY:${escapeIcsText(`Agenda Bloqueada: ${blk.reason}`)}`,
      `DESCRIPTION:${escapeIcsText(blk.reason)}`,
      "END:VEVENT"
    );
  }

  lines.push("END:VCALENDAR");
  return `${lines.join("\r\n")}\r\n`;
}
