import { defineConfig, configDefaults } from 'vitest/config'
import path from 'path'

// Os testes de datas assumem o fuso do produto; sem isto falham em máquinas fora de Portugal (o CI corre em UTC).
process.env.TZ = 'Europe/Lisbon'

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
