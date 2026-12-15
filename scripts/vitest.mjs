// Lança o Vitest com a letra da unidade em maiúscula. No Windows, com a pasta aberta como "c:\..." (Git Bash,
// VS Code), o Vitest carrega-se duas vezes e todos os ficheiros falham com "failed to find the runner".
// Uso: npm test [-- caminho]   ·   npm run test:watch
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const cwd = process.platform === 'win32' ? raiz[0].toUpperCase() + raiz.slice(1) : raiz
const vitest = path.join(cwd, 'node_modules', 'vitest', 'vitest.mjs')

const r = spawnSync(process.execPath, [vitest, ...process.argv.slice(2)], { cwd, stdio: 'inherit' })
process.exit(r.status ?? 1)
