# La bienvenida ✉️ (plantilla)

Web mobile-first para organizar la **fiesta de bienvenida de alguien que vuelve del exterior**. La idea central: la persona que vuelve es un **"paquete" que viene por correo**. Los invitados reciben un sobre, se registran, y el día del viaje siguen el envío en vivo: el vuelo real (API de vuelos) y después el tramo final por ruta, que el organizador maneja desde un panel. Suma actividades para la previa y la fiesta: bingo, predicciones, muro de mensajes, fotos y ranking. Después del evento queda online como recuerdo.

> Todos los datos de este repo son **de ejemplo** (Sofi, un vuelo ficticio `XY1234`, una fiesta en Buenos Aires). Todo lo del evento está en un único archivo, [`config/event.ts`](config/event.ts): buscá `⚠` para ver qué reemplazar.

- **Stack:** Next.js 16 (App Router) + TypeScript + Tailwind 4 · Postgres (Supabase) · deploy en Vercel. Todo entra en planes gratis.
- **Local y tests:** la app trae **PGlite** (Postgres embebido): `npm run dev` funciona sin instalar ni configurar nada, con el mismo SQL que producción.

### La experiencia, pantalla por pantalla

| Pantalla | Qué pasa |
|---|---|
| `/` · el sobre | Invitación cerrada ("Tenés una invitación ✉️"). Registro con nombre y celular; "Ya me registré" entra sólo con el celular. |
| `/espera` · "en aduana" | Quien se registra espera hasta que el organizador lo aprueba. La pantalla se abre sola. |
| `/invitacion` | La tarjeta: foto, fecha, hora (puede ser estimada), lugar, "Guardar en el calendario". |
| `/hub` | Inicio del invitado: cuenta regresiva, estado del paquete y accesos a todo. |
| `/tracker` | Seguimiento del envío en 9 estados (ver sección 4), con mapa del vuelo y del tramo por ruta. |
| `/bingo` · `/predicciones` · `/muro` · `/fotos` · `/ranking` | Actividades: bingo de palabras que trae del exterior, apuestas, mensajes que se revelan en la fiesta, carpeta de fotos con QR, puntos. |
| `/para-ella` | El muro de mensajes para la homenajeada, con un link secreto. |
| `/admin` | Panel del organizador: aprobar invitados, manejar el tracker, simulación, actividades, salud de la API. |

**Lenguaje visual:** correo aéreo. Banda par avion, matasellos, estampillas, papel crema, tinta azul y sellos rojos (paleta en `config/event.ts → theme` y en `src/app/globals.css`). Tipografías: Shrikhand (títulos), Instrument Sans (texto) y Martian Mono (datos tipo etiqueta de envío). Los componentes de esa estética están en `src/components/postal.tsx`.

---

## 1. Correr en local (2 minutos)

```bash
npm install
npm run dev
```

- Invitados: <http://localhost:3000>
- Panel: <http://localhost:3000/admin> — PIN de desarrollo: **1234** (sólo en local; en producción es obligatorio configurar `ADMIN_PIN`).
- **Modo simulación:** en `/admin` tocá **SIMULACIÓN** → pestaña **Simulación** → velocidad **600×** → **▶ Iniciar**. El vuelo completo dura ~2 minutos. "Ver como invitado" abre el tracker simulado. El tramo final (estados 6–9) lo manejás desde la pestaña **Tracker** con SIMULACIÓN activa, igual que el día del evento. Los invitados **nunca** ven la simulación.

La base local vive en `node_modules/.cache/recibida-pglite`. Para empezar de cero, borrá esa carpeta.

---

## 2. Deploy paso a paso

### 2.1 Supabase (base de datos)

Si el plan gratis ya no te deja crear otro proyecto, la base puede vivir **aislada dentro de un proyecto existente**: un esquema propio `recibida` y un usuario de Postgres propio que no ve las otras tablas. El SQL está en [`supabase/rol-aislado.sql`](supabase/rol-aislado.sql). Para borrar todo después del evento: `drop schema recibida cascade; drop role recibida_app;`.

Con un proyecto propio:
1. <https://supabase.com> → **New project** → región **South America (São Paulo)**.
2. **Connect** → **Transaction pooler** (puerto **6543**) → copiá la URI con la contraseña: esa es tu `DATABASE_URL`.
3. Las tablas **se crean solas** en el primer request. También podés pegar [`supabase/schema.sql`](supabase/schema.sql) en el SQL Editor; es idempotente.

Notas técnicas que costaron descubrir:
- El driver de producción es **`pg` (node-postgres)**. El primero que usé, `postgres.js`, encola varias consultas en la misma conexión, y eso **se cuelga** a través del pooler de Supabase en modo transacción. Está verificado.
- `attachDatabasePool` (de `@vercel/functions`) cierra las conexiones ociosas antes de que Vercel suspenda la instancia. Sin eso, las instancias dormidas acaparan las 200 conexiones del pooler.
- Los parámetros JSON van como `$n::text::jsonb`. Hay un test que impide volver a `$n::jsonb`, que con algunos drivers guarda el JSON doble-codificado.
- RLS activado sin políticas: la API pública de Supabase (anon key) no puede leer nada de esto.

### 2.2 API del vuelo: AirLabs (gratis, sin tarjeta)
1. <https://airlabs.co> → **Sign up**. Plan **Free**: 1.000 consultas por mes, para uso personal. La key aparece en el panel.
2. Esa key es `AIRLABS_KEY` (Vercel → Environment Variables → Production) → redeploy.
3. El tope de la app es **900 consultas por mes y 800 por día** (`config/event.ts → api`). Un vuelo completo usa ~400–450.
4. Si AirLabs no reconoce el código ICAO del vuelo (`ident`, ej. `XYZ1234`), la app reintenta sola con el IATA (`flightNumber`, ej. `XY1234`).

*(Opcional)* **FlightAware AeroAPI** como respaldo (es la mejor fuente, pero pide tarjeta): <https://www.flightaware.com/aeroapi/portal>, plan Personal (US$5 gratis por mes) → `AEROAPI_KEY`. Si no la cargás, no pasa nada: el respaldo es la estimación por horario + tu control manual.

### 2.3 Vercel
1. Subí el proyecto a GitHub. Después, en <https://vercel.com/new>, importalo.
   - O desde la terminal: `npx vercel` y luego `npx vercel --prod`.
2. **Settings → Environment Variables** (Production):

| Variable | Obligatoria | Qué es |
|---|---|---|
| `DATABASE_URL` | ✅ | URI del *Transaction pooler* de Supabase (puerto 6543) |
| `ADMIN_PIN` | ✅ | PIN del panel. Que sea largo (8+ dígitos) |
| `ADMIN_SESSION_SECRET` | ✅ | `openssl rand -base64 32` |
| `AIRLABS_KEY` | ✅ | Key de AirLabs (gratis) |
| `CRON_SECRET` | recomendada | `openssl rand -hex 24` (para el cron externo) |
| `AEROAPI_KEY` | opcional | Respaldo (FlightAware, pide tarjeta) |
| `FLIGHT_PROVIDER` | no | Pisa el proveedor de la config (`aeroapi`/`airlabs`/`mock`) |
| `SITE_URL` | no | URL pública si usás dominio propio (para el preview de WhatsApp) |

3. `vercel.json` ya fija la región de las funciones en **São Paulo (`gru1`)**, cerca de Supabase y de los invitados.
4. Redeploy después de cargar las variables.

### 2.4 Cron externo gratis (recomendado)
El plan Hobby de Vercel **sólo permite crons 1 vez por día**, así que la app **no depende de crons**. Cada vez que alguien mira el tracker se "despierta" un refresco, con lock, a lo sumo uno por intervalo. Para que también refresque cuando nadie mira:

1. <https://cron-job.org> (gratis) → **Create cronjob**.
2. URL: `https://TU-APP.vercel.app/api/cron/refresh`. En *Advanced → Headers* agregá `Authorization: Bearer TU_CRON_SECRET`. O usá la URL con `?secret=TU_CRON_SECRET`.
3. Cada **2 minutos**. Tranquilo: llamarlo de más **no gasta de más**, porque el endpoint respeta ventana, cupo e intervalo.
4. Un segundo job **1 vez por día** a `https://TU-APP.vercel.app/api/health` mantiene despierta la base: Supabase pausa los proyectos gratis tras 7 días sin actividad. Dejalo andando **después** del evento, para el modo recuerdo.

---

## 3. Lo que tenés que completar

En [`config/event.ts`](config/event.ts) (todo marcado con `⚠`). El panel también los lista en **Salud → Pendientes de configurar**:

- [ ] **Nombre** de la persona homenajeada (`guestOfHonor.name`, hoy "Sofi" de ejemplo) y nombre completo (`fullName`).
- [ ] **Foto**: poné el archivo en `private/homenajeada.jpg` (JPG 4:5). No va en `public/` a propósito: la sirve `/api/foto` sólo a invitados aprobados, y git la ignora.
- [ ] **Fecha y hora** de la fiesta (`event.date`, `event.startTime`; `timeNote` para mostrarla como estimada) y fin (`endTime`).
- [ ] **Lugar**: `venueName`, `address`, `mapsUrl` y **coordenadas** (`coords`). Hoy apuntan al Obelisco, de ejemplo: sacalas de Google Maps con clic derecho sobre el punto.
- [ ] **Vuelo**: `flightNumber` (IATA), `ident` (ICAO), **fecha y horarios** (`scheduledDeparture`, `scheduledArrival`) según el pasaje. **El guard de consultas se basa en estos horarios.**
- [ ] Si hay **escala**, agregá un tramo más en `legs` (y el aeropuerto en `airports` si no está).
- [ ] **Link de Drive** (`driveFolderUrl` o desde el panel → Actividades).
- [ ] **Preguntas del quiz** (`quiz.questions`, o desde el panel en JSON).
- [ ] **Predicciones** (`predictions`, o desde el panel).
- [ ] **Localidades del trayecto** y sus minutos (`route.EZE` / `route.AEP`): son estimaciones de ejemplo hasta el centro de Buenos Aires. Ajustalas al camino real.
- [ ] Variables de entorno de la sección 2.3: **PIN de admin**, secretos y keys.
- [ ] `surpriseMode`: si ella **no** debe ver nada, dejalo en `true`. Así los previews de WhatsApp muestran "Tenés una invitación" sin nombre.

---

## 4. Cómo funciona el tracker

**Estados** (máquina de estados explícita en `src/lib/tracker/machine.ts`, textos en la config):

| # | Estado | Cómo se dispara |
|---|---|---|
| 1 | `AT_ORIGIN` | Por defecto, antes de T−3h |
| 2 | `AT_AIRPORT` | Faltan ≤ 3 h para la salida programada |
| 3 | `DEPARTED` | La API informa despegue (primeros 20 min) |
| 4 | `IN_FLIGHT` | En el aire: mapa, altitud, velocidad, tiempo restante |
| 4b | `CONNECTION` | Si hay escala: aterrizó el tramo 1 y falta el 2 |
| 5 | `LANDED` | La API informa aterrizaje |
| 6 | `LEFT_AIRPORT` | **Manual**: "Salimos del aeropuerto" |
| 7 | `ON_ROAD` | **Manual**: por localidad o por tu GPS |
| 8 | `NEARBY` | Automático cuando faltan ≤ 15 min (o manual) |
| 9 | `ARRIVED` | **Manual**: "¡ENTREGADO!" + festejo |

Desde el panel **siempre** podés forzar cualquier estado, adelante o atrás, y después **volver a automático**.

**Presupuesto de consultas** (`src/lib/flight/budget.ts`):
- **Cero consultas antes del día del vuelo.** El guard rechaza todo fuera de la ventana: desde **T−3h** de la salida programada hasta **2 h después del aterrizaje estimado**, o **20 min después de aterrizar**, lo que pase primero.
- Intervalo adaptativo: **~2 min en vuelo, ~5 min en tierra**. Se espacia solo si el cupo restante no alcanzaría para cubrir lo que queda de ventana.
- Cupo **persistente en la base** con reserva atómica: nunca se pasa de 800/día ni de 900/mes, aunque haya 100 requests al mismo tiempo.
- **Los invitados nunca consultan la API.** Leen `/api/state`, que sólo lee el cache (y el CDN de Vercel lo sirve 5 s a todos). Un único refresco con **lock en la base** (single-flight) consulta al proveedor.

**Proveedores** (`src/lib/flight/providers/`): una interfaz común con AeroAPI (principal) → AirLabs (respaldo, si hay key) → `mock` (simulación). La posición del avión sale de **ADSB.lol**, que es gratis, no usa key y no gasta cupo. Sobre el océano no hay antenas: ahí el mapa **estima** la posición por tiempo sobre la ruta y lo aclara.

**Si la API falla**, por error, timeout, datos raros, cupo agotado, cancelación o desvío: se muestra el último estado conocido, con un cartelito discreto "Última actualización del vuelo hace X min". Reintenta con backoff (30 s → 15 min), avisa en **Salud**, y si los datos se ponen viejos estima por horario.

---

## 5. Tests y ensayos

```bash
npm run test          # 95 tests unitarios/integración (PGlite en memoria)
npm run e2e           # 9 tests E2E con Playwright contra el build de producción (celu Pixel 7)
npm run ensayo        # ensayo general automatizado (simulación completa, 9 estados, escala, fallas)
npm run ensayo:vivo -- --url=https://TU-APP.vercel.app --pin=TU_PIN   # ensayo contra el servidor real
npm run carga -- --url=https://TU-APP.vercel.app --pin=TU_PIN         # 100 invitados/seg + el admin
npm run check         # typecheck + tests + build
```

La primera vez que corras `npm run e2e`: `npx playwright install chromium`.

Qué cubren:
- **Unitarios:** máquina de estados (automáticos, manuales, forzados, escala, cancelado, desviado, datos viejos), ventana de polling y guard, intervalo adaptativo y cupo (incluida la concurrencia), lock single-flight, backoff, localidad/GPS → minutos (OSRM y fallback), normalización de AeroAPI/AirLabs/ADSB.lol, zonas horarias (UTC ↔ Argentina, cambio de fecha), quiz, predicciones, muro, ranking y esquema SQL.
- **Carga:** 100 lecturas simultáneas → **1 sola consulta** al proveedor (test unitario + script HTTP). En producción, el estado que leen los invitados sale **del CDN** (HIT): 100 invitados por segundo no tocan la base.
- **Fallas:** error HTTP, timeout, respuesta vacía, JSON roto, vuelo de otra fecha u otro origen, cupo agotado, pausa de emergencia.
- **E2E:** registro → espera en aduana → el admin aprueba → invitación → hub; quiz completo; predicción con comentario; muro oculto → revelado; flujo del admin visto por un invitado; simulación acelerada; fotos con QR; seguridad básica (401s, noindex, cron con secreto).

---

## 6. Checklist pre-evento (2–3 días antes)

- [ ] `npm run check` en verde.
- [ ] Variables de entorno cargadas en Vercel (Production). Abrí `/admin` → **Salud**: base "Postgres (Supabase)", `aeroapi ✓`, "Cron externo: configurado".
- [ ] **Probar el proveedor con un vuelo real de hoy**: `/admin` → Salud → *Probar proveedor* → cualquier vuelo de hoy (ej. `ARG1140`) → "Hacer 1 consulta". Tiene un tope de 10 por día, y verificás que la key y el formato andan.
- [ ] **Ensayo general contra producción:** `npm run ensayo:vivo -- --url=https://TU-APP.vercel.app --pin=TU_PIN`. Tiene que terminar con "ENSAYO GENERAL OK".
- [ ] `npm run carga -- --url=... --pin=...` sin errores.
- [ ] Probá desde **2 celulares (iOS y Android)**, abriendo el link **desde WhatsApp**: registro, invitación, "Guardar fecha", tracker, quiz.
- [ ] En el celular con el que vas a manejar el panel: entrá a `/admin` con el PIN, dejalo guardado en favoritos, y probá **"📍 Actualizar mi ubicación"** (aceptá el permiso).
- [ ] Confirmá el **link de Drive** (Actividades) y escaneá el QR.
- [ ] Confirmá **vuelo, fecha y horarios** con el pasaje (sección 3).
- [ ] cron-job.org: los dos jobs activos (refresh cada 2 min + health diario).
- [ ] Ensayá vos el tramo final con SIMULACIÓN: salir del aeropuerto → localidades → GPS → mensaje → ETA manual → ¡ENTREGADO!.
- [ ] **Antes de mandar el link:** `/admin` → **Invitados** → **🧹 Borrar datos de prueba** (escribís BORRAR). Borra los invitados de prueba con su actividad, reinicia el tracker EN VIVO y oculta el muro; no toca Drive, preguntas ni simulación.
- [ ] En **Salud**, "Cron externo" tiene que mostrar un llamado de hace menos de 3 min.

### El día del vuelo
- La ventana se abre sola 3 h antes de la salida. En **Salud** vas a ver pasar de "Fuera de ventana" a "Lista para consultar" o "Dato fresco".
- Al aterrizar, cuando salgan del aeropuerto: **🚗 Salimos del aeropuerto**. En el camino, tocá la localidad por la que pasan, o **📍 Actualizar mi ubicación**.
- Mensajes rápidos ("Paramos a tomar un cafecito ☕") y **ETA manual** si hace falta.
- Al llegar: **🎉 ¡ENTREGADO!**. En la fiesta: **Revelar muro** y resolver las predicciones.
- Al final, o al día siguiente: **Modo recuerdo** (Actividades).

---

## 7. Plan B: tracker 100% manual

Si la API falla, se agota el cupo o los datos son raros:

1. `/admin` → **Salud** → **Pausar API (todo manual)**. Corta todas las consultas.
2. `/admin` → **Tracker** → **Forzar cualquier estado**. Por ejemplo, "4 · En vuelo" cuando despegue (lo sabés por el pasaje o por la app de la aerolínea) y "5 · Aterrizó" cuando te avise.
3. Si la hora de llegada cambió, usá **ETA manual**: la cuenta regresiva de los invitados se ajusta.
4. El resto (6–9) ya es manual de por sí.
5. Aunque no hagas nada, el tracker **estima por horario** (con el cartel "Estimado según el horario programado"), así que nunca queda trabado ni roto.
6. Si querés volver a la API: despausá y tocá **↺ Volver a automático**.

---

## 8. Límites de los planes gratis

| Servicio | Límite relevante | ¿Alcanza? |
|---|---|---|
| Vercel Hobby | Cron sólo 1 vez/día · 1M invocaciones/mes · uso personal no comercial | ✅ No dependemos del cron. `/api/state` va cacheado por el CDN |
| Supabase Free | 500 MB · 2 proyectos activos · **pausa tras 7 días sin actividad** | ✅ Usamos KB. Job diario a `/api/health` para que no se pause |
| AirLabs Free | 1.000 consultas/mes · uso personal · sin tarjeta | ✅ Tope duro 900/mes y un vuelo usa ~450 |
| ADSB.lol | Gratis, sin key, límites dinámicos | ✅ Sólo 1 consulta por refresco, y si falla no pasa nada |
| OSRM público | Servidor demo, sin garantías | ✅ Fallback a línea recta ÷ velocidad promedio |
| OpenStreetMap tiles | Uso liviano con atribución | ✅ Un evento con ~100 personas está bien |
| cron-job.org | Gratis, mínimo cada 1 min | ✅ |

---

## 9. Estructura

```
config/event.ts              ← TODO lo del evento (único lugar a editar)
supabase/schema.sql          ← esquema (generado desde src/lib/db/schema.ts)
src/app/                     ← páginas y API (route handlers)
  (invitado)/                ← hub, tracker, quiz, predicciones, muro, fotos, ranking
  admin/                     ← panel (+ /admin/preview de la simulación)
  api/state                  ← estado del tracker (sólo lee cache)
  api/cron/refresh           ← refresco para el cron externo (con secreto)
  api/health                 ← salud mínima
src/lib/flight/              ← proveedores, presupuesto, refresco single-flight
src/lib/tracker/             ← máquina de estados, tramos, ruta, estado público
src/lib/sim.ts               ← reloj y escenarios de la simulación
src/components/              ← UI (postal, invitación, tracker, admin…)
tests/                       ← vitest (incluye el ensayo general)
e2e/                         ← Playwright
scripts/                     ← ensayo en vivo, carga, export del esquema
```

**Seguridad:**
- **Aprobación del organizador:** quien se registra queda "en aduana" (`/espera`) hasta que el admin lo aprueba (franja amarilla arriba del panel, o pestaña Invitados). Mientras tanto no ve la dirección, el tracker, el muro, las fotos ni el ranking: el servidor responde 401/403 y la pantalla de espera se abre sola cuando lo aprueban. Se puede apagar en Invitados → Control de acceso. Los rechazados no aparecen en ranking, muro ni apuestas, y quitarle el acceso a alguien corta todo al instante.
- **Datos privados fuera del HTML público:** la dirección, el mapa, las notas, el apellido y el vuelo sólo viajan en `GET /api/guest` a invitados aprobados (`privateDetails()`); el HTML que ve cualquiera con el link no los tiene. El tracker en vivo ya no se cachea en el CDN.
- **Link "para ella":** el muro se ve sin registrarse sólo con el link secreto que copia el admin (Invitados → Control de acceso).
- **Anti-hackeo:** PIN del panel con bloqueo por intentos fallidos (6 por IP cada 15 min y 25 en total por hora), comparación en tiempo constante y cookie firmada `SameSite=Strict`. Toda escritura exige JSON y se rechaza si viene de otro sitio (CSRF: `Sec-Fetch-Site`/`Origin`). Headers: Content-Security-Policy (sólo scripts y conexiones del propio sitio), `X-Frame-Options: DENY`, HSTS, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, sin `X-Powered-By`. Rate limit en registro, login y escrituras; tope de 80 pedidos pendientes.
- Secretos sólo en variables de entorno; el cron va con secreto; validación con zod; el texto de los usuarios se escapa; nunca se indexa (`noindex`, `robots.txt`, `X-Robots-Tag`). De los invitados se guarda sólo nombre y contacto opcional, y el token de sesión se guarda hasheado. La base tiene RLS sin políticas (la API pública de Supabase no ve nada).
