// Backend desechable para los E2E del backoffice: reutiliza el script del POS (recrea `mundorepuestos_e2e`, migra,
// inicializa, crea el admin, carga datos-demo --catalogo y levanta API :8010 + worker fiscal simulado).
// El estado queda en pos/e2e/.estado-backend.json (lo lee e2e/global-setup.ts).
await import('../../pos/scripts/e2e-servidor.mjs')
