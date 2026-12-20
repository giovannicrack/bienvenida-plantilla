// Fechas y horas. Todo se guarda en UTC (ISO) y se muestra en hora argentina.

export const AR_TZ = "America/Argentina/Buenos_Aires";

export function toMs(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

/** Normaliza cualquier string de fecha con zona a ISO UTC. Devuelve undefined si no es válida. */
export function normalizeIso(value: unknown): string | undefined {
  if (typeof value === "number" && Number.isFinite(value)) {
    // epoch en segundos o milisegundos
    const ms = value < 1e12 ? value * 1000 : value;
    return new Date(ms).toISOString();
  }
  if (typeof value !== "string" || !value.trim()) return undefined;
  let s = value.trim();
  // "2027-03-11 13:15" sin zona: se asume UTC (así lo documentan los proveedores *_utc)
  if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/.test(s)) s = s.replace(" ", "T") + "Z";
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : undefined;
}

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function fmt(opts: Intl.DateTimeFormatOptions, tz = AR_TZ) {
  const key = tz + JSON.stringify(opts);
  let f = fmtCache.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat("es-AR", { timeZone: tz, ...opts });
    fmtCache.set(key, f);
  }
  return f;
}

/** "10:15" en hora argentina (o la zona indicada). */
export function formatTime(iso: string | number | null | undefined, tz = AR_TZ): string {
  if (iso == null) return "--:--";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "--:--";
  return fmt({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" }, tz).format(d);
}

/** "jue 11/03" en hora argentina. */
export function formatDayShort(iso: string | number, tz = AR_TZ): string {
  const d = new Date(iso);
  return fmt({ weekday: "short", day: "2-digit", month: "2-digit" }, tz).format(d);
}

/** Partes de fecha (año, mes, día, hora, minuto) en una zona horaria. */
export function zonedParts(ms: number, tz = AR_TZ) {
  const parts = fmt(
    { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" },
    tz,
  ).formatToParts(new Date(ms));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return { year: get("year"), month: get("month"), day: get("day"), hour: get("hour"), minute: get("minute") };
}

/** Clave de día en hora argentina (para el cupo diario): "2027-03-11". */
export function arDayKey(ms: number): string {
  const p = zonedParts(ms);
  return `${p.year}-${p.month}-${p.day}`;
}

export function arMonthKey(ms: number): string {
  const p = zonedParts(ms);
  return `${p.year}-${p.month}`;
}

/** Convierte "2027-03-11" + "21:00" en hora argentina (UTC−3, sin horario de verano) a ms UTC. */
export function arLocalToMs(date: string, time: string): number {
  return Date.parse(`${date}T${time.length === 5 ? time + ":00" : time}-03:00`);
}

/** "2 h 05 min" / "45 min" / "menos de 1 min". */
export function formatDuration(ms: number): string {
  if (ms <= 0) return "0 min";
  const totalMin = Math.round(ms / 60000);
  if (totalMin < 1) return "menos de 1 min";
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h === 0) return `${m} min`;
  if (h >= 48) return `${Math.round(h / 24)} días`;
  return `${h} h ${String(m).padStart(2, "0")} min`;
}

/** "hace 3 min" */
export function formatAgo(ms: number): string {
  const min = Math.floor(ms / 60000);
  if (min < 1) return "recién";
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  return `hace ${h} h ${min % 60} min`;
}
