// Utilidades compartidas por los scripts que hablan con un servidor corriendo.

export function args() {
  const out: Record<string, string> = {};
  for (const a of process.argv.slice(2)) {
    const m = /^--([^=]+)=(.*)$/.exec(a);
    if (m) out[m[1]] = m[2];
  }
  return {
    url: (out.url ?? process.env.URL ?? "http://localhost:3000").replace(/\/$/, ""),
    pin: out.pin ?? process.env.ADMIN_PIN ?? "1234",
    raw: out,
  };
}

export class Client {
  cookie = "";
  constructor(public base: string) {}

  async req<T = unknown>(path: string, init: { method?: string; body?: unknown } = {}): Promise<{ status: number; data: T; ms: number }> {
    const t0 = performance.now();
    const res = await fetch(this.base + path, {
      method: init.method ?? (init.body !== undefined ? "POST" : "GET"),
      headers: {
        ...(init.body !== undefined ? { "content-type": "application/json" } : {}),
        ...(this.cookie ? { cookie: this.cookie } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
    const set = res.headers.getSetCookie?.() ?? [];
    for (const c of set) {
      const pair = c.split(";")[0];
      const name = pair.split("=")[0];
      this.cookie = [...this.cookie.split("; ").filter((x) => x && !x.startsWith(name + "=")), pair].join("; ");
    }
    let data: unknown = null;
    try {
      data = await res.json();
    } catch {}
    return { status: res.status, data: data as T, ms: performance.now() - t0 };
  }

  async loginAdmin(pin: string) {
    const r = await this.req("/api/admin/session", { body: { pin } });
    if (r.status !== 200) throw new Error(`No pude entrar como admin (HTTP ${r.status}): ${JSON.stringify(r.data)}`);
  }

  act(channel: "live" | "sim", payload: Record<string, unknown>) {
    return this.req("/api/admin/action", { body: { channel, payload } });
  }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function pct(values: number[], p: number) {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
}

export const ok = (msg: string) => console.log(`  ✔ ${msg}`);
export const bad = (msg: string) => console.log(`  ✘ ${msg}`);
