import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// Los route handlers llaman a connection()/after(), que sólo existen dentro de un pedido
// real de Next. Acá los llamamos directo, así que los reemplazamos por no-ops.
vi.mock("next/server", async (importOriginal) => {
  const mod = await importOriginal<typeof import("next/server")>();
  return { ...mod, connection: async () => {}, after: () => {} };
});
import { cfg } from "@/lib/event";
import { publicConfig } from "@/lib/public-config";
import { loginByContact, registerOrLogin, setGuestStatus } from "@/lib/guests";
import { runAction } from "@/lib/admin";
import { ranking, votePrediction, adminPrediction, listPredictions } from "@/lib/activities";
import { getSettings, patchSettings } from "@/lib/db/kv";
import { paraEllaKey } from "@/lib/auth";
import * as guestRoute from "@/app/api/guest/route";
import * as loginRoute from "@/app/api/guest/login/route";
import * as stateRoute from "@/app/api/state/route";
import * as icsRoute from "@/app/api/ics/route";
import * as wallRoute from "@/app/api/wall/route";
import * as rankingRoute from "@/app/api/ranking/route";
import * as fotoRoute from "@/app/api/foto/route";
import * as sessionRoute from "@/app/api/admin/session/route";
import { freshDb } from "./helpers";

const BASE = "http://localhost:3000";

function req(path: string, opts: { method?: string; token?: string; body?: unknown; headers?: Record<string, string> } = {}) {
  const headers: Record<string, string> = { host: "localhost:3000", ...opts.headers };
  if (opts.token) headers["x-guest-token"] = opts.token;
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  return new NextRequest(`${BASE}${path}`, {
    method: opts.method ?? (opts.body !== undefined ? "POST" : "GET"),
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
}

const reg = (firstName: string, contact: string | null = null) => registerOrLogin({ firstName, lastName: null, contact, rsvp: "yes" });

describe("lo que ve cualquiera que tenga el link", () => {
  it("el HTML público no lleva dirección, mapa, apellido ni datos del vuelo", () => {
    const json = JSON.stringify(publicConfig());
    expect(json).not.toContain(cfg.event.address);
    expect(json).not.toContain("maps");
    expect(json).not.toContain(cfg.guestOfHonor.fullName);
    for (const leg of cfg.legs) expect(json).not.toContain(leg.flightNumber);
    expect(json).not.toContain(cfg.package.trackingCode);
    expect(json).not.toContain("/api/foto");
    expect(json).toContain("hora estimada");
  });
});

describe("aprobación del admin", () => {
  beforeEach(async () => {
    await freshDb();
  });

  it("viene activada: quien se registra queda esperando y no ve nada privado", async () => {
    expect((await getSettings()).requireApproval).toBe(true);
    const { guest, token } = await reg("Intruso");
    expect(guest.status).toBe("pending");

    const me = await (await guestRoute.GET(req("/api/guest", { token }), undefined)).json();
    expect(me.guest.status).toBe("pending");
    expect(me.details).toBeNull();

    for (const [route, path] of [
      [stateRoute, "/api/state"],
      [icsRoute, "/api/ics"],
      [wallRoute, "/api/wall"],
      [rankingRoute, "/api/ranking"],
      [fotoRoute, "/api/foto"],
    ] as const) {
      const res = await route.GET(req(path, { token }), undefined);
      expect(res.status, path).toBe(403);
      const anon = await route.GET(req(path), undefined);
      expect(anon.status, `${path} sin registro`).toBe(401);
    }
  });

  it("el admin aprueba → ve la dirección y el calendario; si le quita el acceso, deja de verlos al instante", async () => {
    const { guest, token } = await reg("Lu", "341 555 1234");
    await runAction("live", { action: "guestStatus", id: guest.id, status: "approved" });

    const me = await (await guestRoute.GET(req("/api/guest", { token }), undefined)).json();
    expect(me.details.address).toBe(cfg.event.address);
    const ics = await icsRoute.GET(req("/api/ics", { token }), undefined);
    expect(ics.status).toBe(200);
    expect(me.details.photoUrl).toBe("/api/foto");
    // Con la foto en private/ responde la imagen (sin el archivo, redirige al dibujo), sólo si está aprobado.
    const foto = await fotoRoute.GET(req("/api/foto", { token }), undefined);
    expect([200, 307]).toContain(foto.status);
    if (foto.status === 200) expect(foto.headers.get("content-type")).toBe("image/jpeg");
    expect(await ics.text()).toContain(cfg.event.address.split(",")[0]);

    await runAction("live", { action: "guestStatus", id: guest.id, status: "rejected" });
    expect((await icsRoute.GET(req("/api/ics", { token }), undefined)).status).toBe(403);
    // Volver a registrarse con el mismo celular no crea otro pedido ni lo destraba.
    await expect(reg("Lucía", "+54 9 341 555-1234")).rejects.toThrow(/ya estás registrado/);
    expect((await loginByContact("341 555 1234"))?.guest.status).toBe("rejected");
  });

  it("aprobar a todos los que esperan, y apagar la aprobación deja entrar directo", async () => {
    await reg("A");
    await reg("B");
    expect(await runAction("live", { action: "approveAll" })).toEqual({ approved: 2 });
    await runAction("live", { action: "settings", requireApproval: false });
    expect((await reg("C")).guest.status).toBe("approved");
  });

  it("los rechazados no aparecen en el ranking ni en las apuestas", async () => {
    const ok = await reg("Ok");
    const bad = await reg("Malo");
    await setGuestStatus(ok.guest.id, "approved");
    await setGuestStatus(bad.guest.id, "rejected");
    const item = (await listPredictions(null))[0];
    const opt = item.options[0].id;
    await votePrediction(ok.guest.id, item.id, opt, "hola");
    await votePrediction(bad.guest.id, item.id, opt, "spam");
    await adminPrediction({ op: "resolve", id: item.id, option: opt });
    const names = (await ranking()).map((r) => r.name);
    expect(names).toContain("Ok");
    expect(names).not.toContain("Malo");
    const feed = (await listPredictions(null)).find((i) => i.id === item.id)!.feed.map((f) => f.name);
    expect(feed).not.toContain("Malo");
  });

  it("el link 'para ella' abre el muro sin registrarse sólo con la clave correcta", async () => {
    await patchSettings({ wallRevealed: true });
    const k = paraEllaKey()!;
    const okRes = await wallRoute.GET(req(`/api/wall?k=${k}`), undefined);
    expect(okRes.status).toBe(200);
    expect((await okRes.json()).honoree).toBe(cfg.guestOfHonor.fullName);
    expect((await wallRoute.GET(req(`/api/wall?k=${k.slice(0, -1)}x`), undefined)).status).toBe(401);
    expect((await wallRoute.GET(req("/api/wall?publico=1"), undefined)).status).toBe(401);
  });
});

describe("anti-hackeo", () => {
  beforeEach(async () => {
    await freshDb();
  });

  const body = { firstName: "Ana", lastName: null, contact: "341 555-0000", rsvp: "yes" };

  it("bloquea pedidos que vienen de otro sitio (CSRF)", async () => {
    const cross = await guestRoute.POST(req("/api/guest", { body, headers: { "sec-fetch-site": "cross-site", origin: "https://malo.example" } }), undefined);
    expect(cross.status).toBe(403);
    const badOrigin = await guestRoute.POST(req("/api/guest", { body, headers: { origin: "https://malo.example" } }), undefined);
    expect(badOrigin.status).toBe(403);
    const same = await guestRoute.POST(req("/api/guest", { body, headers: { "sec-fetch-site": "same-origin", origin: BASE } }), undefined);
    expect(same.status).toBe(200);
  });

  it("registro: el celular es obligatorio, no se duplica y después se entra sólo con él", async () => {
    const same = { "sec-fetch-site": "same-origin" };
    const noPhone = await guestRoute.POST(req("/api/guest", { body: { firstName: "Sin", rsvp: "yes" }, headers: same }), undefined);
    expect(noPhone.status).toBe(400);
    expect((await guestRoute.POST(req("/api/guest", { body, headers: same }), undefined)).status).toBe(200);
    const dup = await guestRoute.POST(req("/api/guest", { body: { ...body, firstName: "Anita", contact: "+54 9 341 555 0000" }, headers: same }), undefined);
    expect(dup.status).toBe(409);
    expect((await dup.json()).error).toMatch(/ya estás registrado/);
    const login = await loginRoute.POST(req("/api/guest/login", { body: { contact: "3415550000" }, headers: same }), undefined);
    expect(login.status).toBe(200);
    expect((await login.json()).guest.first_name).toBe("Ana");
    const unknown = await loginRoute.POST(req("/api/guest/login", { body: { contact: "341 999 9999" }, headers: same }), undefined);
    expect(unknown.status).toBe(404);
  });

  it("PIN de admin: 6 errores bloquean esa IP (aunque después acierte); otra IP sigue pudiendo", async () => {
    const pin = (p: string, ip: string) => sessionRoute.POST(req("/api/admin/session", { body: { pin: p }, headers: { "x-real-ip": ip } }), undefined);
    for (let i = 0; i < 6; i++) expect((await pin("0000", "1.1.1.1")).status).toBe(401);
    expect((await pin("1234", "1.1.1.1")).status).toBe(429);
    const other = await pin("1234", "2.2.2.2");
    expect(other.status).toBe(200);
    expect(other.headers.get("set-cookie")).toMatch(/SameSite=strict/i);
  }, 20_000);

  it("PIN de admin: un ataque repartido en muchas IPs también se frena", async () => {
    const pin = (p: string, ip: string) => sessionRoute.POST(req("/api/admin/session", { body: { pin: p }, headers: { "x-real-ip": ip } }), undefined);
    for (let i = 0; i < 25; i++) await pin("9999", `10.0.0.${i}`);
    expect((await pin("1234", "10.0.1.1")).status).toBe(429);
  }, 40_000);
});
