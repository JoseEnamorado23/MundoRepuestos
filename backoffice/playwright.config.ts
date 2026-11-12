import { defineConfig } from '@playwright/test'

// E2E del backoffice contra el MISMO backend desechable del POS (BD `mundorepuestos_e2e`, API en :8010, facturación
// simulada, `datos-demo --catalogo`). Corre uno a la vez con el del POS: comparten BD y puerto.
// El servidor de Vite hace proxy de /api al backend (BACKOFFICE_API).
export default defineConfig({
  testDir: 'e2e',
  globalSetup: './e2e/global-setup.ts',
  fullyParallel: false,
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  outputDir: 'test-results',
  use: {
    baseURL: 'http://127.0.0.1:5174',
    viewport: { width: 1366, height: 800 },
    locale: 'es-CO',
    timezoneId: 'America/Bogota',
    trace: 'retain-on-failure',
    acceptDownloads: true,
  },
  webServer: [
    {
      command: 'node scripts/e2e-servidor.mjs',
      url: 'http://127.0.0.1:8010/api/v1/health',
      timeout: 420_000,
      reuseExistingServer: false,
      stdout: 'ignore',
    },
    {
      command: 'npm run dev -- --host 127.0.0.1',
      url: 'http://127.0.0.1:5174/admin/',
      // puerto propio (5174): 5173 suele estar ocupado por otros proyectos; no se reutiliza para no apuntar a otra API
      reuseExistingServer: false,
      timeout: 60_000,
      env: { BACKOFFICE_API: 'http://127.0.0.1:8010', BACKOFFICE_PORT: '5174' },
    },
  ],
})
