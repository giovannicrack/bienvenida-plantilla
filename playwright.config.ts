import { defineConfig, devices } from "@playwright/test";

const PORT = 3311;

// E2E contra el build de producción (next build + next start) con una base
// PGlite en memoria: cada corrida arranca de cero.
export default defineConfig({
  testDir: "e2e",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  workers: 1,
  fullyParallel: false,
  reporter: [["list"]],
  use: {
    ...devices["Pixel 7"],
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    locale: "es-AR",
    timezoneId: "America/Argentina/Buenos_Aires",
  },
  webServer: {
    command: `npx next build && npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}/api/health`,
    timeout: 300_000,
    reuseExistingServer: false,
    env: {
      // NUNCA la base de producción: base vacía forzada (next start carga los .env*).
      DATABASE_URL: "",
      PGLITE_DIR: "memory://",
      ADMIN_PIN: "e2e-4321",
      ADMIN_SESSION_SECRET: "e2e-secret-para-tests-0123456789",
      CRON_SECRET: "e2e-cron",
      FLIGHT_PROVIDER: "mock",
    },
  },
});
