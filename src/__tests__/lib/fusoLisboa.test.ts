import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fmtData, fmtDataHora } from '@/app/lib/format'
import { instanteLisboa } from '@/app/lib/dataLisboa'

// O Node relê a variável TZ quando muda: simula um computador no Brasil.
beforeEach(() => { vi.stubEnv('TZ', 'America/Sao_Paulo') })
afterEach(() => { vi.unstubAllEnvs() })

describe('hora de Lisboa num computador fora de Portugal', () => {
  it('o teste corre mesmo noutro fuso', () => {
    expect(new Date('2026-07-20T12:00:00Z').getHours()).toBe(9)
  })

  it('data sem hora não recua um dia', () => {
    expect(new Date('2026-07-20').toLocaleDateString('pt-PT')).toBe('20/07/2026')
    expect(fmtData('2026-07-20')).toBe('20/07/2026')
  })

  it('horas mostradas na hora de Lisboa', () => {
    expect(new Date('2026-07-20T07:00:00Z').toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' })).toBe('08:00')
    expect(new Intl.DateTimeFormat('pt-PT', { hour: '2-digit', minute: '2-digit' }).format(new Date('2026-01-20T07:00:00Z'))).toBe('07:00')
    expect(fmtDataHora('2026-07-20T22:30:00Z')).toBe('20/07/2026, 23:30')
  })

  it('fuso explícito no código é respeitado', () => {
    expect(new Date('2026-07-20T07:00:00Z').toLocaleTimeString('pt-PT', { timeZone: 'UTC', hour: '2-digit', minute: '2-digit' })).toBe('07:00')
  })

  it('Intl.DateTimeFormat continua a funcionar sem new e com instanceof', () => {
    // eslint-disable-next-line new-cap -- a API permite chamar sem new
    const f = Intl.DateTimeFormat('pt-PT', { day: '2-digit', month: '2-digit' })
    expect(f.format(new Date('2026-07-20'))).toBe('20/07')
    expect(f).toBeInstanceOf(Intl.DateTimeFormat)
    expect(typeof Intl.DateTimeFormat.supportedLocalesOf).toBe('function')
  })
})

describe('instanteLisboa', () => {
  it('converte dia e hora de Lisboa num instante UTC', () => {
    expect(instanteLisboa('2026-07-20', '08:00')).toBe('2026-07-20T07:00:00.000Z')
    expect(instanteLisboa('2026-01-20', '08:00')).toBe('2026-01-20T08:00:00.000Z')
    expect(instanteLisboa('2026-07-20', '00:30')).toBe('2026-07-19T23:30:00.000Z')
  })

  it('dias de mudança de hora', () => {
    expect(instanteLisboa('2026-03-29', '00:30')).toBe('2026-03-29T00:30:00.000Z')
    expect(instanteLisboa('2026-03-29', '08:00')).toBe('2026-03-29T07:00:00.000Z')
    expect(instanteLisboa('2026-10-25', '00:30')).toBe('2026-10-24T23:30:00.000Z')
    expect(instanteLisboa('2026-10-25', '08:00')).toBe('2026-10-25T08:00:00.000Z')
  })
})
