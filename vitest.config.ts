import { defineConfig, configDefaults } from 'vitest/config'
import path from 'path'

// Os testes de datas assumem o fuso do produto (o CI corre em UTC; há quem trabalhe a partir do Brasil).
// FUSO_TESTES=America/Sao_Paulo corre a suite noutro fuso, para apanhar código que dependa do relógio local.
process.env.TZ = process.env.FUSO_TESTES || 'Europe/Lisbon'
export default defineConfig({
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/__tests__/setup.ts'],
    // .claude/ guarda ferramentas locais do assistente (skills com testes próprios)
    exclude: [...configDefaults.exclude, '.claude/**'],
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      'virtual:pwa-register/react': path.resolve(__dirname, './src/__tests__/stubs/pwa-register-react.ts'),
    },
  },
})
