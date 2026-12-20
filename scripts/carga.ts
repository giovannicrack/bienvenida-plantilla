// ============================================================================
// PRUEBA DE CARGA LIGERA
//   npm run carga -- --url=http://localhost:3000 --pin=1234
//   npm run carga -- --url=https://tu-app.vercel.app --pin=TU_PIN
//
// Simula ~100 invitados leyendo /api/state a la vez durante 20 s y verifica que
// el proveedor de vuelos NO se consulte más de una vez por intervalo.
// Usa el canal de SIMULACIÓN (mock): no gasta cupo real ni lo ven los invitados.
// ============================================================================

import { args, bad, Client, ok, pct, sleep } from "./lib";

interface Overview {
  health: { cache: { totalProviderCalls: number }; intervalSec: number | null };
  state: { state: string };
}

async function main() {
  const { url, pin, raw } = args();
  const guests = Number(raw.invitados ?? 100);
  const simConcurrent = Number(raw.sim ?? 10); // el admin + su vista previa (en la realidad son 1–2)
  const seconds = Number(raw.segundos ?? 20);
  const admin = new Client(url);
  console.log(`\nPrueba de carga contra ${url} — ${guests} invitados + ${simConcurrent} admin (sim) por segundo × ${seconds} s\n`);
  await admin.loginAdmin(pin);

  // Simulación en pleno vuelo a 60× (intervalo de 2 min simulados = 2 s reales)
  await admin.act("sim", { action: "sim", op: "scenario", scenario: "directo" });
  await admin.act("sim", { action: "sim", op: "speed", speed: 60 });
  await admin.act("sim", { action: "sim", op: "jump", minutes: 330 });
  await admin.act("sim", { action: "sim", op: "start" });
  await admin.req("/api/state?channel=sim");
  const before = (await admin.req<Overview>("/api/admin/overview?channel=sim")).data;
  if (!before?.health) throw new Error("No pude leer el panel (overview) antes de la prueba");
  const interval = before.health.intervalSec ?? 120;
  const c0 = before.health.cache.totalProviderCalls;

  const latLive: number[] = [];
  const latSim: number[] = [];
  let errors = 0;
  const t0 = Date.now();
  while (Date.now() - t0 < seconds * 1000) {
    const wave = [
      ...Array.from({ length: guests }, () =>
        // El tracker en vivo sólo responde con sesión (invitado aprobado o admin): usamos la del admin.
        admin.req("/api/state").then((r) => (r.status === 200 ? latLive.push(r.ms) : errors++)),
      ),
      ...Array.from({ length: simConcurrent }, () =>
        admin.req("/api/state?channel=sim").then((r) => (r.status === 200 ? latSim.push(r.ms) : errors++)),
      ),
    ];
    await Promise.all(wave);
    await sleep(1000);
  }
  const elapsed = (Date.now() - t0) / 1000;
  let after = (await admin.req<Overview>("/api/admin/overview?channel=sim")).data;
  if (!after?.health) {
    await sleep(2000);
    after = (await admin.req<Overview>("/api/admin/overview?channel=sim")).data;
  }
  if (!after?.health) throw new Error("No pude leer el panel (overview) después de la prueba");
  const calls = after.health.cache.totalProviderCalls - c0;
  // 60× → cada segundo real son 60 s simulados
  const allowed = Math.ceil((elapsed * 60) / interval) + 2;
  await admin.act("sim", { action: "sim", op: "pause" });

  console.log(`Pedidos: ${latLive.length + latSim.length} OK, ${errors} con error`);
  console.log(`Latencia /api/state (en vivo): p50 ${pct(latLive, 50).toFixed(0)} ms · p95 ${pct(latLive, 95).toFixed(0)} ms`);
  console.log(`Latencia /api/state (sim):     p50 ${pct(latSim, 50).toFixed(0)} ms · p95 ${pct(latSim, 95).toFixed(0)} ms`);
  console.log(`Consultas al proveedor: ${calls} en ${elapsed.toFixed(0)} s (máximo esperable con intervalo de ${interval} s simulados: ${allowed})\n`);

  let fail = false;
  if (calls <= allowed) ok("El lock single-flight funciona: no hubo consultas de más");
  else {
    bad("Hubo más consultas que intervalos");
    fail = true;
  }
  if (errors === 0) ok("Ningún pedido falló");
  else {
    bad(`${errors} pedidos fallaron`);
    fail = true;
  }
  if (pct(latLive, 95) < 2500) ok("La lectura de estado es rápida");
  else bad("Latencia alta (revisá región de Vercel/Supabase)");
  process.exit(fail ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
