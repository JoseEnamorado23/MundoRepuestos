// Con el backend ya arriba: genera los Excel de prueba y deja el estado para los tests.
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const aqui = dirname(fileURLToPath(import.meta.url))
const raiz = resolve(aqui, '../..')

export default async function globalSetup() {
  const est = JSON.parse(readFileSync(resolve(raiz, 'pos/e2e/.estado-backend.json'), 'utf8'))
  const salida = resolve(aqui, 'fixtures')
  mkdirSync(salida, { recursive: true })
  const r = spawnSync('uv', ['run', 'python', resolve(aqui, 'generar_excel.py'), salida], {
    cwd: resolve(raiz, 'backend'),
    encoding: 'utf8',
    shell: process.platform === 'win32',
  })
  if (r.status !== 0) throw new Error(`No se pudieron generar los Excel:\n${r.stdout}\n${r.stderr}`)
  writeFileSync(resolve(aqui, '.estado.json'), JSON.stringify({ ...est, fixtures: salida }, null, 2))
}
