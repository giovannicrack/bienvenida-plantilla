// Interfaz común de proveedores de datos de vuelo.

import type { LegConfig } from "../config-types";
import type { NormalizedLeg, SimScenario } from "../types";

export type ProviderErrorKind =
  | "not_configured"
  | "auth"
  | "rate_limited"
  | "quota"
  | "http"
  | "timeout"
  | "network"
  | "empty"
  | "invalid";

export class ProviderError extends Error {
  constructor(
    public kind: ProviderErrorKind,
    message: string,
  ) {
    super(message);
    this.name = "ProviderError";
  }
}

export interface ProviderContext {
  /** Reloj del canal en ms (simulado en "sim"). */
  now: number;
  /** Índice del tramo que se consulta (0 = primero). */
  legIndex: number;
  signal: AbortSignal;
  /** Reserva cupo ANTES de cada llamada HTTP que cuesta. Devuelve false si no hay cupo. */
  reserve: (n: number) => Promise<boolean>;
  fetchImpl?: typeof fetch;
  /** Sólo para el mock. */
  sim?: { scenario: SimScenario; callNumber: number; failEvery: number };
}

export interface FlightProvider {
  name: string;
  /** Si cada llamada descuenta del cupo pago/limitado. */
  countsQuota: boolean;
  configured(): boolean;
  fetchLeg(leg: LegConfig, ctx: ProviderContext): Promise<NormalizedLeg>;
}

/** fetch con manejo uniforme de errores HTTP, timeout y JSON inválido. */
export async function fetchJson(url: string, init: RequestInit, ctx: ProviderContext): Promise<unknown> {
  const f = ctx.fetchImpl ?? fetch;
  let res: Response;
  try {
    res = await f(url, { ...init, signal: ctx.signal, cache: "no-store" });
  } catch (err) {
    const e = err as Error;
    if (e.name === "AbortError" || e.name === "TimeoutError" || ctx.signal.aborted)
      throw new ProviderError("timeout", "La API no respondió a tiempo");
    throw new ProviderError("network", `Error de red: ${e.message}`);
  }
  if (res.status === 401 || res.status === 403) throw new ProviderError("auth", `API key inválida (HTTP ${res.status})`);
  if (res.status === 429) throw new ProviderError("rate_limited", "La API pidió bajar el ritmo (HTTP 429)");
  if (!res.ok) throw new ProviderError("http", `HTTP ${res.status}`);
  try {
    return await res.json();
  } catch {
    throw new ProviderError("invalid", "La respuesta no es JSON válido");
  }
}
