# MundoRepuestos POS (escritorio)

POS de mostrador: Tauri 2 + React 19 + TypeScript + Vite, Tailwind v4 + Radix (estilo shadcn), TanStack Query, Zustand y
react-router (HashRouter). Habla **solo** con el servidor EDGE de la tienda por la API del backend.
**Parte 1:** PIN, apertura de turno, venta, cobro, autorizaciones, impresión y configuración.
**Parte 2:** ventas en espera y «modo vendedor» (Enviar a caja), devoluciones, movimientos de caja, cierre de turno con conteo
ciego, historial/reimpresión, cambio rápido de usuario, tolerancia a cortes de conexión, modo kiosko, inicio automático e
instalador de Windows (secciones más abajo).

## Dos modos de ejecución

| | Navegador | Tauri (escritorio) |
|---|---|---|
| Comando | `npm run dev` → http://127.0.0.1:1420 | `npm run tauri dev` |
| Token del dispositivo | `localStorage` (aviso visible «solo desarrollo») | Almacén seguro del SO (Credential Manager) |
| Impresora | Vista previa 80 mm + `window.print` | ESC/POS crudo por TCP 9100 o cola de Windows |
| Cajón | Simulado (aviso en pantalla) | Pulso `ESC p` por la impresora |

Todo el hardware pasa por la interfaz `Hardware` (`src/hardware/`): `HardwareTauri` y `HardwareNavegador`. La pantalla no sabe cuál usa.
El puerto 1420 es fijo (`strictPort`): coincide con `devUrl` de Tauri y con `CORS_ORIGINS` del backend.

### Requisitos
- Node 20+ y `npm install` (todo queda en `node_modules`; nada global).
- Tauri: Rust estable (`cargo`), Visual Studio Build Tools (MSVC) y WebView2 (viene con Windows 11).
- Backend corriendo (ver `CLAUDE.md`) con `CORS_ORIGINS` que incluya `http://localhost:1420`, `http://127.0.0.1:1420`, `tauri://localhost` y `http://tauri.localhost` (es el valor por defecto).

### Primer arranque
1. `POST /cajas/dispositivos` (backoffice, Swagger) → guarda el `token` (se muestra una sola vez).
2. En el POS: URL del servidor → «Probar conexión» (`/health`) → pegar el token → Guardar.
3. Entrar con PIN o carné (demo: cajero `123456`).

### Configuración del equipo: quién puede cambiarla
- **Equipo sin configurar:** la pantalla de configuración abre directo (no hay a quién pedirle nada todavía).
- **Equipo ya configurado:** cambiar la URL del servidor, la impresora o re-registrar el dispositivo exige el login de un
  **administrador** (usuario y contraseña de backoffice, validados contra el servidor configurado; el usuario debe tener el
  permiso `admin.configuracion`). Desde la pantalla de PIN solo queda un botón discreto (engranaje) que pide esas credenciales.
  La autorización vale 5 minutos y vive solo en memoria.
- **El token del dispositivo vive en el Credential Manager del usuario de Windows** que lo guardó. Si el POS se abre con
  **otro usuario de Windows**, no verá el token y habrá que **registrar el dispositivo de nuevo** (crear otro token en
  `POST /cajas/dispositivos`). Por eso: un usuario de Windows dedicado para el POS en cada caja.
- Umbral del escáner: 30 ms entre teclas por defecto (un lector HID real entrega teclas en 1–5 ms). Solo el E2E lo sube, y lo hace por configuración (`mr.config`), no en el código.

## Pantallas de la parte 2
| Pantalla | Ruta | Notas |
|---|---|---|
| En espera / suspender | `F7` / `F10` en Venta | Suspender con nombre o nota; retomar desde la lista de la sede (vendedor, hora, total, vencimiento). Un retomado conserva su id: al cobrar se convierte en la venta. |
| Modo vendedor | Venta | Sin el permiso de manejar turno, el botón de cobro es **Enviar a caja** (crea la venta en espera). La caja la ve por *polling* (3 s) con aviso y sonido. |
| Devoluciones | `/devoluciones` | Buscar por código de ticket (`C1-000001`), número o cliente; cantidades acotadas a lo devolvible; motivo; destino vendible/averías; reembolso efectivo o medio original; autorización por PIN o remota; estado de la nota crédito; comprobante impreso. |
| Movimientos de caja | `/caja` | Ingresos/retiros con motivo; política de autorización por monto; comprobante impreso. |
| Cierre de turno | `/cierre` | Conteo ciego (contador de billetes y monedas opcional) → confirmación → esperado vs contado por medio **solo después de declarar** → revisión posterior si hay diferencia → informe impreso. |
| Historial | `/historial` | Ventas del turno con estado fiscal, filtros, detalle y reimpresión; «pendientes por reimprimir» (comprobante provisional cuya FE ya fue aceptada). |
| Sesión | barra superior | «Cambiar usuario» vuelve al PIN **sin cerrar el turno**; si hay un carrito en curso ofrece suspenderlo o descartarlo. |
| Sin conexión | global | Banner rojo; el carrito queda guardado localmente; una venta de resultado incierto se reintenta sola, con el **mismo id**, al volver la conexión; nunca se muestra una venta como confirmada si el servidor no la confirmó. |

## Modo kiosko, inicio automático e instalador (Windows)
- **Kiosko** (Ajustes → Equipo, solo administrador): pantalla completa, sin barra de título, siempre al frente. La ventana **no se
  puede cerrar** (Alt+F4, barra de tareas) hasta que un administrador con `admin.configuracion` use el botón «Salir» de la barra
  superior (comando nativo `salir_app`). Se reaplica al arrancar la app.
- **Inicio automático con Windows** (Ajustes → Equipo): plugin oficial `tauri-plugin-autostart` (entrada en el registro de inicio del usuario actual).
- **Instalador:** `npm run tauri build` genera un instalador **NSIS** en `src-tauri/target/release/bundle/nsis/MundoRepuestos POS_<versión>_x64-setup.exe`.
  Se eligió NSIS sobre MSI porque: instala **por usuario** sin permisos de administrador (coherente con el Credential Manager y el autostart, que también son por usuario), no necesita descargar WiX, soporta el idioma español y es el formato que usa el updater de Tauri en Windows. MSI solo valdría si TI quisiera desplegarlo por GPO/SCCM.
  La versión sale de `src-tauri/tauri.conf.json` (`version`), junto con `Cargo.toml` y `package.json`: súbalas juntas.

### Instalar el POS en un equipo nuevo (paso a paso para el técnico)
1. **Windows 10/11 de 64 bits** con WebView2 (ya viene en Windows 11; en Windows 10 el instalador lo descarga si falta).
2. Crear (o usar) el usuario de Windows que operará la caja. **Siempre instalar y operar con ese mismo usuario** (el token del dispositivo queda en su Credential Manager).
3. Copiar `MundoRepuestos POS_<versión>_x64-setup.exe` al equipo y ejecutarlo con ese usuario. Instala en `%LOCALAPPDATA%\MundoRepuestos POS` y crea los accesos directos.
4. En el backoffice (Swagger `/api/v1/docs` hasta que exista la UI): `POST /cajas/dispositivos` con el `caja_id` de esa caja → copiar el `token` (se muestra **una sola vez**).
5. Abrir MundoRepuestos POS → URL del servidor EDGE (p. ej. `http://192.168.1.10:8000`) → «Probar conexión» → pegar el token → Guardar.
6. Impresora: en Ajustes elegir `tcp://IP:9100` (recomendado) o `windows://Nombre de la impresora` (cola instalada en Windows, modo RAW) → «Imprimir prueba» (y «Abrir cajón»).
7. Opcional: activar **Inicio automático** y **Modo kiosko** en Ajustes → Equipo.
8. Verificar: entrar con un PIN, abrir turno, hacer una venta de prueba y confirmar que imprime y que la barra muestra «Servidor conectado».

### Auto-actualización (solo documentada, no activada)
Tauri la resuelve con `tauri-plugin-updater`: se firma cada versión con un par de claves (`npx tauri signer generate`), se publica un
`latest.json` con la URL y la firma del instalador en un servidor propio (el EDGE o la nube), y se declara `plugins.updater`
(`pubkey`, `endpoints`) en `tauri.conf.json` más `bundle.createUpdaterArtifacts: true`. La llave privada nunca se versiona.
No se activó: no hay aún dónde publicar las versiones ni política de ventanas de actualización (no se debe actualizar con un turno abierto).

## Cliente de API generado
No hay tipos de API escritos a mano. `npm run api:gen` vuelca el OpenAPI del backend
(`uv run python -m scripts.volcar_openapi`, o `OPENAPI_URL=http://…/api/v1/openapi.json` si el backend ya corre) a
`openapi.json` y genera `src/api/schema.d.ts` con `openapi-typescript`; el cliente usa `openapi-fetch`.
Regenerar tras cualquier cambio de esquemas del backend; `npm run typecheck` avisa de lo que se rompa.
TypeScript está fijado en la 5.x porque `openapi-typescript` aún no soporta TS 7.

## Pruebas
- `npm test` — Vitest: detección de escáner (ráfaga vs. tecleo humano), cálculo de cambio/redondeo, snapshot de bytes ESC/POS, reintento idempotente de la venta.
- `npm run test:e2e` — Playwright (Chromium, modo navegador). `playwright.config.ts` levanta `scripts/e2e-servidor.mjs`, que
  **recrea la BD desechable `mundorepuestos_e2e`** (nunca la de desarrollo), migra, `inicializar`, `crear-admin`,
  `datos-demo --catalogo`, y arranca la API (8010) y el worker fiscal con `FISCAL_PROVEEDOR=simulado`. Flujo: PIN → turno → buscar «pastillas spark» → escanear → descuento que pide autorización (PIN de supervisor) → pago mixto → FE aceptada → vista previa con CUFE. Capturas en `e2e/capturas/`.
  Playwright entrega cada tecla con 30–50 ms de retraso (un lector real, 1–5 ms); el E2E sube la preferencia `umbralEscanerMs` a 80 ms y teclea «a mano» a 120 ms.
  Parte 2: `dia-completo.spec.ts` (turno → venta → vendedor envía a caja y la caja cobra → devolución parcial en efectivo → retiro con
  autorización **remota** aprobada por API desde el backoffice → cierre con diferencia en revisión posterior → informe),
  `pantallas.spec.ts` (puerta de administrador, cliente rápido, selector de vehículo) y `sin-conexion.spec.ts` (servidor cortado a
  mitad del cobro: queda UNA sola venta).
- `cd src-tauri && cargo test` — URL de destino, entrega de bytes por TCP, pulso del cajón y bloqueo de cierre en kiosko.

## Decisiones (Tauri 2)
- **Almacén seguro:** el plugin oficial Stronghold exige contraseña y snapshot propios, y los plugins de keyring son de terceros. Se usan comandos propios sobre el crate `keyring` (`secreto_leer/guardar/borrar`, Windows Credential Manager). El JWT de la sesión POS **nunca** se persiste: vive solo en memoria.
- **Capabilities:** ventana `main` con `core:default` más `autostart:allow-enable`, `allow-disable` y `allow-is-enabled`; los comandos propios (`secreto_*`, `imprimir_raw`, `abrir_cajon`, `kiosko_aplicar`, `salir_app`) no necesitan plugin.
- **ESC/POS:** los bytes se construyen en TypeScript (`@point-of-sale/receipt-printer-encoder`, QR nativo y Code128). Rust solo los entrega: `imprimir_raw(destino, bytes)` y `abrir_cajon(destino)` (el pulso `1B 70 00 19 FA` lo arma Rust).
- **Destinos:** `tcp://ip[:9100]` (recomendado) y `windows://Nombre de la impresora`. Este último usa el spooler en modo **RAW** (`OpenPrinter` + `StartDocPrinter` con datatype `RAW` + `WritePrinter`, crate `windows`), así que sirve para impresoras USB instaladas; si el driver diera problemas, alternativas: compartir la impresora o usar una térmica con red (TCP). El camino Windows está compilado pero **no probado con impresora física**.
- **Plantilla única:** `construirTirillaVenta` produce una representación intermedia (`Tirilla`) que consumen el renderer ESC/POS y el HTML de la vista previa.
- **Venta idempotente:** un UUIDv7 por contenido de venta; ante error de red o 5xx se reintenta con el mismo `id`; si el resultado queda incierto, el id se conserva aunque se edite el carrito.
- **Factura provisional:** si la FE no queda aceptada en N segundos (por defecto 8), se imprime un comprobante «PROVISIONAL» y la venta queda marcada en la barra de estado para reimprimir la FE.
