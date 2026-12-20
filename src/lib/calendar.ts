// "Guardar fecha": .ics y link a Google Calendar.

import { cfg } from "./event";
import { arLocalToMs } from "./time";

/** Inicio y (opcional) fin. Sin `endTime` en la config, el evento no tiene hora de fin. */
export function eventTimes(): { start: number; end: number | null } {
  const start = arLocalToMs(cfg.event.date, cfg.event.startTime);
  if (!cfg.event.endTime) return { start, end: null };
  let end = arLocalToMs(cfg.event.date, cfg.event.endTime);
  if (end <= start) end += 24 * 3600_000; // termina después de medianoche
  return { start, end };
}

const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

const escapeIcs = (s: string) => s.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;");

/** Corta líneas a 75 octetos como pide RFC 5545. */
function fold(line: string): string {
  const out: string[] = [];
  let rest = line;
  while (Buffer.byteLength(rest, "utf8") > 74) {
    let cut = 74;
    while (Buffer.byteLength(rest.slice(0, cut), "utf8") > 74) cut--;
    out.push(rest.slice(0, cut));
    rest = " " + rest.slice(cut);
  }
  out.push(rest);
  return out.join("\r\n");
}

export function buildIcs(e: { title: string; description: string; location: string; start: number; end: number | null }): string {
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//recibida//ES",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:recibida-${cfg.event.date}@recibida`,
    `DTSTAMP:${stamp(Date.now())}`,
    `DTSTART:${stamp(e.start)}`,
    ...(e.end !== null ? [`DTEND:${stamp(e.end)}`] : []),
    `SUMMARY:${escapeIcs(e.title)}`,
    `DESCRIPTION:${escapeIcs(e.description)}`,
    `LOCATION:${escapeIcs(e.location)}`,
    "BEGIN:VALARM",
    "TRIGGER:-PT3H",
    "ACTION:DISPLAY",
    `DESCRIPTION:${escapeIcs(e.title)}`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ]
    .map(fold)
    .join("\r\n");
}

export function googleCalendarUrl(e: { title: string; description: string; location: string; start: number; end: number | null }): string {
  const p = new URLSearchParams({
    action: "TEMPLATE",
    text: e.title,
    dates: `${stamp(e.start)}/${stamp(e.end ?? e.start)}`,
    details: e.description,
    location: e.location,
    ctz: cfg.event.timezone,
  });
  return `https://calendar.google.com/calendar/render?${p.toString()}`;
}
