import { expect, request, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";

const PIN = "e2e-4321";

let adminApi: APIRequestContext | null = null;
/** Sesión de admin por API (para aprobar invitados sin pasar por la pantalla). */
async function adminSession() {
  if (!adminApi) {
    adminApi = await request.newContext({ baseURL: test.info().project.use.baseURL });
    expect((await adminApi.post("/api/admin/session", { data: { pin: PIN } })).ok()).toBeTruthy();
  }
  return adminApi;
}

async function approve(guestId: string) {
  const res = await (await adminSession()).post("/api/admin/action", { data: { channel: "live", payload: { action: "guestStatus", id: guestId, status: "approved" } } });
  expect(res.ok()).toBeTruthy();
}

let phoneSeq = 100;
/** Registro (con un celular distinto cada vez) + aprobación del admin. */
async function register(page: Page, name: string, phone = `341 5${String(phoneSeq++).padStart(6, "0")}`) {
  const res = await page.request.post("/api/guest", { data: { firstName: name, contact: phone, rsvp: "yes" } });
  expect(res.ok()).toBeTruthy();
  const { guest } = await res.json();
  expect(guest.status).toBe("pending");
  await approve(guest.id);
}

async function adminPage(browser: Browser) {
  const ctx = await browser.newContext({ baseURL: test.info().project.use.baseURL });
  const page = await ctx.newPage();
  await page.goto("/admin");
  await page.getByPlaceholder("PIN").fill(PIN);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.getByRole("tab", { name: /EN VIVO/ })).toBeVisible();
  return page;
}

test("registro → espera en aduana → el admin aprueba → invitación → hub", async ({ page, browser }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /Te llegó/ })).toBeVisible();
  // Lo que ve cualquiera con el link: nada de la dirección.
  expect(await page.content()).not.toContain("Calle Falsa");
  await page.getByPlaceholder("Tu nombre *").fill("Ana");
  await page.getByPlaceholder("Apellido o apodo (opcional)").fill("Pérez");
  await page.getByPlaceholder(/Tu celular/).fill("341 555-0101");
  await page.getByRole("button", { name: "Voy", exact: true }).click();
  await page.getByRole("button", { name: /Abrir el sobre/ }).click();

  // Queda en aduana: sin dirección ni tracker hasta que el admin la apruebe.
  await expect(page).toHaveURL(/\/espera/);
  await expect(page.getByRole("heading", { name: /en aduana/ })).toBeVisible();
  expect(await page.content()).not.toContain("Calle Falsa");
  expect((await page.request.get("/api/state")).status()).toBe(403);
  await page.goto("/hub");
  await expect(page).toHaveURL(/\/espera/);

  const adm = await adminPage(browser);
  const strip = adm.getByRole("region", { name: "Pedidos de ingreso" });
  await expect(strip.getByText("Ana Pérez")).toBeVisible();
  await strip.getByRole("button", { name: "Aprobar", exact: true }).click();
  await expect(adm.getByText("Ana aprobado ✔")).toBeVisible();

  // La sala de espera se abre sola y muestra la invitación.
  await expect(page).toHaveURL(/\/invitacion/, { timeout: 20_000 });
  await expect(page.getByRole("heading", { name: /Estás invitado\/a a la bienvenida/ })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText("Para", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: /Guardar fecha/ })).toHaveAttribute("href", "/api/ics");
  await page.getByRole("link", { name: /Seguir al paquete/ }).click();
  await expect(page).toHaveURL(/\/hub/);
  await expect(page.getByRole("heading", { name: /Hola, Ana/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Voy/ })).toHaveAttribute("aria-pressed", "true");
  // se puede volver a ver la invitación
  await page.getByRole("link", { name: "Ver invitación" }).click();
  await expect(page.getByRole("heading", { name: /Estás invitado\/a/ })).toBeVisible({ timeout: 10_000 });
});

test("mismo celular: avisa que ya está registrado/a y entra sólo con el celu", async ({ page, browser }) => {
  await register(page, "Rocío", "341 555-0202");
  // Otro navegador (ej. abrió el link desde WhatsApp y después desde Chrome) intenta registrarse de nuevo.
  const ctx = await browser.newContext({ baseURL: test.info().project.use.baseURL });
  const p2 = await ctx.newPage();
  await p2.goto("/");
  await expect(p2.getByRole("tab", { name: /Ya me registré/ })).toBeVisible();
  await p2.getByPlaceholder("Tu nombre *").fill("Rocio");
  await p2.getByPlaceholder(/Tu celular/).fill("+54 9 341 555 0202");
  await p2.getByRole("button", { name: /Abrir el sobre/ }).click();
  await expect(p2.getByText(/ya estás registrado/)).toBeVisible();
  await expect(p2.getByRole("tab", { name: /Ya me registré/ })).toHaveAttribute("aria-selected", "true");
  await p2.getByRole("button", { name: "Entrar" }).click();
  await expect(p2).toHaveURL(/\/hub/);
  await expect(p2.getByRole("heading", { name: /Hola, Rocío/ })).toBeVisible();
  // El admin no recibió un pedido repetido.
  const ov = await (await (await adminSession()).get("/api/admin/overview?channel=live")).json();
  expect(ov.guests.list.filter((g: { first_name: string }) => /^roc/i.test(g.first_name))).toHaveLength(1);
  await ctx.close();
});

test("sin registro, el hub redirige al inicio y la API protege los datos", async ({ page }) => {
  await page.goto("/hub");
  await expect(page).toHaveURL(/\/$/);
  expect((await page.request.get("/api/bingo")).status()).toBe(401);
  expect((await page.request.get("/api/state?channel=sim")).status()).toBe(401);
  expect((await page.request.get("/api/state")).status()).toBe(401);
  expect((await page.request.get("/api/ics")).status()).toBe(401);
  expect((await page.request.get("/api/wall")).status()).toBe(401);
  // Un sitio ajeno no puede disparar acciones con la sesión de nadie.
  expect((await page.request.post("/api/guest", { data: { firstName: "X" }, headers: { origin: "https://malo.example" } })).status()).toBe(403);
  expect((await page.request.get("/api/admin/overview")).status()).toBe(401);
  expect((await page.request.post("/api/admin/session", { data: { pin: "0000" } })).status()).toBe(401);
  expect((await page.request.get("/api/cron/refresh")).status()).toBe(401);
  expect((await page.request.get("/api/cron/refresh?secret=e2e-cron")).status()).toBe(200);
  const robots = await page.request.get("/robots.txt");
  expect(await robots.text()).toContain("Disallow: /");
  const home = await page.request.get("/");
  expect(home.headers()["x-robots-tag"]).toContain("noindex");
  expect(home.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(home.headers()["x-frame-options"]).toBe("DENY");
  expect(home.headers()["x-powered-by"]).toBeUndefined();
  expect(await home.text()).not.toContain("Calle Falsa");
});

test("sin quiz: no aparece en el menú ni en el inicio, y /quiz vuelve al inicio", async ({ page }) => {
  await register(page, "Juli");
  await page.goto("/hub");
  await expect(page.getByRole("heading", { name: /Hola, Juli/ })).toBeVisible();
  const nav = page.getByRole("navigation", { name: "Secciones" });
  await expect(nav.getByRole("link", { name: "Bingo" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Quiz" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /^Quiz/ })).toHaveCount(0);
  await page.goto("/quiz");
  await expect(page).toHaveURL(/\/hub/);
  expect((await page.request.get("/api/quiz")).status()).toBe(404);
  await page.goto("/ranking");
  await expect(page.getByRole("heading", { name: "Ranking" })).toBeVisible();
  await expect(page.getByText("Predicciones + bingo")).toBeVisible();
});

test("predicción con comentario", async ({ page }) => {
  await register(page, "Tomi");
  await page.goto("/predicciones");
  const card = page.getByRole("region", { name: /Llora o no llora/ });
  await card.getByRole("button", { name: /Para mí sí/ }).click();
  await expect(card.getByRole("button", { name: /Para mí sí/ })).toHaveAttribute("aria-pressed", "true");
  await card.getByPlaceholder(/Comentario/).fill("llora en el primer abrazo");
  await card.getByRole("button", { name: "Mandar" }).click();
  await expect(card.getByText("“llora en el primer abrazo”")).toBeVisible();
});

test("mensaje en el muro (oculto hasta revelar)", async ({ page, browser }) => {
  await register(page, "Cami");
  await page.goto("/muro");
  await page.getByPlaceholder(/Escribile algo/).fill("¡Te extrañamos un montón! <b>sin html</b>");
  await page.getByRole("button", { name: "🫂" }).click();
  await page.getByRole("button", { name: /Dejar mensaje/ }).click();
  await expect(page.getByText("¡Guardado! 💌")).toBeVisible();
  await expect(page.getByText(/se revelan en la fiesta/)).toBeVisible();

  // vista "para ella": sin el link secreto no se ve nada; con el link, todavía secreto
  const pub = await browser.newPage({ baseURL: test.info().project.use.baseURL });
  await pub.goto("/para-ella");
  await expect(pub.getByText("Primero registrate 🙂")).toBeVisible();
  const ov = await (await (await adminSession()).get("/api/admin/overview?channel=live")).json();
  await pub.goto(`/para-ella?k=${ov.guests.paraEllaKey}`);
  await expect(pub.getByText("Todavía es secreto 🤫")).toBeVisible();

  // el admin revela → aparece, con el HTML escapado como texto
  const admin = await adminPage(browser);
  await admin.getByRole("button", { name: "Actividades" }).click();
  await admin.getByRole("switch", { name: /Revelar muro/ }).click();
  await expect(admin.getByText("¡Muro revelado! 💌")).toBeVisible();
  await pub.reload();
  await expect(pub.getByText("¡Te extrañamos un montón! <b>sin html</b>")).toBeVisible();
  await expect(pub.getByText("— Cami")).toBeVisible();
});

test("flujo del admin en vivo: el invitado ve los cambios", async ({ page, browser }) => {
  await register(page, "Fede");
  await page.goto("/tracker");
  await expect(page.getByRole("heading", { name: /En Barcelona/ })).toBeVisible();

  const admin = await adminPage(browser);
  await admin.getByRole("button", { name: /Salimos del aeropuerto/ }).click();
  await expect(admin.getByText("¡Salieron del aeropuerto!")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Salió del aeropuerto" })).toBeVisible();

  await admin.getByRole("button", { name: /^Perito Moreno/ }).click();
  await admin.getByPlaceholder("Escribí un mensaje…").fill("Paramos a tomar un cafecito ☕");
  await admin.getByRole("button", { name: "Publicar" }).click();
  await expect(admin.getByText("Mensaje publicado")).toBeVisible();
  await page.reload();
  await expect(page.getByText(/Pasando por Perito Moreno\. Llega en ~\d+ min/).first()).toBeVisible();
  await expect(page.getByText("Paramos a tomar un cafecito ☕")).toBeVisible();

  await admin.getByRole("button", { name: /ENTREGADO/ }).click();
  await page.reload();
  await expect(page.getByRole("heading", { name: "¡Entregado!" })).toBeVisible();

  // volver a automático
  await admin.getByRole("button", { name: /Volver a automático/ }).click();
  await page.reload();
  await expect(page.getByRole("heading", { name: /En Barcelona/ })).toBeVisible();

  // salud: fuera de ventana, sin consultas
  await admin.getByRole("button", { name: "Salud" }).click();
  await expect(admin.getByText(/Fuera de ventana/)).toBeVisible();
});

test("simulación acelerada: el tracker avanza solo y los invitados no la ven", async ({ page, browser }) => {
  await register(page, "Sofi");
  const before = await (await page.request.get("/api/state")).json();
  const admin = await adminPage(browser);
  await admin.getByRole("tab", { name: "SIMULACIÓN" }).click();
  await expect(admin.getByText(/SIMULACIÓN · los invitados no la ven/)).toBeVisible();
  await admin.getByRole("button", { name: "Simulación", exact: true }).click();
  await admin.getByRole("button", { name: "600×" }).click();
  await admin.getByRole("button", { name: /Iniciar/ }).click();
  await expect(admin.getByText(/corriendo a 600×/)).toBeVisible();

  const preview = await admin.context().newPage();
  await preview.goto("/admin/preview");
  await expect(preview.getByText("SIMULACIÓN · sólo admin")).toBeVisible();
  await expect(preview.getByRole("heading", { name: /En el aeropuerto|Despachado|En tránsito/ })).toBeVisible({ timeout: 30_000 });
  await expect(preview.getByRole("heading", { name: "En tránsito" })).toBeVisible({ timeout: 60_000 });
  await expect(preview.getByRole("img", { name: /Mapa con el recorrido/ })).toBeVisible();

  // el canal en vivo sigue intacto
  const live = await (await page.request.get("/api/state")).json();
  expect(live.channel).toBe("live");
  expect(live.state).toBe(before.state);
  expect(live.timeline).toEqual(before.timeline);
  await admin.getByRole("button", { name: /Pausa/ }).click();
});

test("fotos: botón + QR con el link de la config, y el admin lo puede pisar", async ({ page, browser }) => {
  await register(page, "Lu");
  await page.goto("/fotos");
  const link = page.getByRole("link", { name: /Abrir la carpeta de fotos/ });
  await expect(link).toHaveAttribute("href", /drive\.google\.com\/drive\/folders\//);
  await expect(page.getByRole("img", { name: /Código QR/ })).toBeVisible();
  const admin = await adminPage(browser);
  await admin.getByRole("button", { name: "Actividades" }).click();
  const input = admin.getByPlaceholder("https://drive.google.com/…");
  await input.fill("https://drive.google.com/drive/folders/prueba123");
  await admin.getByRole("button", { name: "Guardar", exact: true }).first().click();
  await expect(admin.getByText("Link guardado")).toBeVisible();
  await page.reload();
  await expect(link).toHaveAttribute("href", /prueba123/);
});
