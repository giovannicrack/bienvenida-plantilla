// ============================================================================
// ENSAYO GENERAL CONTRA UN SERVIDOR REAL (local o producción)
//   npm run ensayo:vivo -- --url=https://tu-app.vercel.app --pin=TU_PIN
//
// Corre la simulación completa a 600× en el canal SIMULACIÓN (los invitados no
// lo ven, no gasta cupo), recorre los 9 estados manejando el tramo final como
// lo harías el día del evento, y verifica que el canal en vivo quede intacto.
// ============================================================================

import { args, bad, Client, ok, sleep } from "./lib";

interface State {
  state: string;
  headline: string;
  detail: string;
  message: { text: string } | null;
  timeline: { state: string; status: string }[];
}
interface Overview {
  route: { name: string }[];
  states: string[];
}

async function main() {
  const { url, pin } = args();
  const c = new Client(url);
  console.log(`\nEnsayo general contra ${url}\n`);
  const health = await c.req<{ ok: boolean; db: string }>("/api/health");
  if (!health.data?.ok) throw new Error(`/api/health no responde bien: ${JSON.stringify(health.data)}`);
  ok(`Servidor y base OK (${health.data.db}, ${health.ms.toFixed(0)} ms)`);
  await c.loginAdmin(pin);
  ok("PIN de admin correcto");

  const liveBefore = (await c.req<State>("/api/state")).data;

  await c.act("sim", { action: "sim", op: "scenario", scenario: "directo" });
  await c.act("sim", { action: "sim", op: "speed", speed: 600 });
  await c.act("sim", { action: "sim", op: "start" });
  const ov = (await c.req<Overview>("/api/admin/overview?channel=sim")).data;

  const seen: string[] = [];
  const t0 = Date.now();
  let st: State | null = null;
  process.stdout.write("  … simulando el vuelo (≈2 min) ");
  while (Date.now() - t0 < 4 * 60_000) {
    st = (await c.req<State>("/api/state?channel=sim")).data;
    if (seen[seen.length - 1] !== st.state) {
      seen.push(st.state);
      process.stdout.write(`→ ${st.state} `);
    }
    if (st.state === "LANDED") break;
    await sleep(1500);
  }
  console.log("");
  await c.act("sim", { action: "sim", op: "pause" });
  for (const s of ["AT_ORIGIN", "AT_AIRPORT", "IN_FLIGHT", "LANDED"]) {
    if (seen.includes(s)) ok(`Estado automático ${s}`);
    else bad(`No se vio ${s}`);
  }

  const step = async (payload: Record<string, unknown>, expectState: string, label: string) => {
    await c.act("sim", payload);
    const s = (await c.req<State>("/api/state?channel=sim")).data;
    if (s.state === expectState) ok(`${label}: ${s.detail}`);
    else bad(`${label}: esperaba ${expectState}, quedó ${s.state}`);
    seen.push(s.state);
    return s;
  };
  await step({ action: "leftAirport" }, "LEFT_AIRPORT", "Salimos del aeropuerto");
  await step({ action: "locality", index: Math.floor(ov.route.length / 2) }, "ON_ROAD", "Por localidad");
  await c.act("sim", { action: "message", text: "Ensayo: paramos a tomar un cafecito ☕" });
  await step({ action: "locality", index: ov.route.length - 1 }, "NEARBY", "Cerca (automático ≤ 15 min)");
  await step({ action: "arrived" }, "ARRIVED", "¡Entregado!");

  const liveAfter = (await c.req<State>("/api/state")).data;
  if (liveAfter.state === liveBefore.state && JSON.stringify(liveAfter.message) === JSON.stringify(liveBefore.message))
    ok("El canal EN VIVO no se tocó (los invitados no vieron el ensayo)");
  else bad("¡El canal en vivo cambió durante el ensayo!");

  // dejar todo prolijo
  await c.act("sim", { action: "sim", op: "reset", scenario: "directo" });

  const missing = ov.states.filter((s) => !seen.includes(s) && s !== "DEPARTED" && s !== "CONNECTION");
  console.log(missing.length ? `\n✘ Faltaron estados: ${missing.join(", ")}\n` : "\n✔ ENSAYO GENERAL OK — los 9 estados funcionan de punta a punta\n");
  process.exit(missing.length ? 1 : 0);
}

main().catch((e) => {
  console.error("\n✘", e.message ?? e);
  process.exit(1);
});
