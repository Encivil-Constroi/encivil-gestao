// A empresa trabalha em Portugal: datas e horas mostram-se sempre na hora de Lisboa, mesmo num computador
// noutro fuso (ex.: quem trabalha a partir do Brasil). Sem isto, "2026-07-20" aparecia como 19/07 e as horas
// recuavam 3–4 h. Em Portugal não muda nada. Só se aplica quando o código não indica timeZone.
// Tem de ser o primeiro import de main.tsx: format.ts cria formatadores ao carregar.
const FUSO = 'Europe/Lisbon'

function comFuso(opcoes?: Intl.DateTimeFormatOptions): Intl.DateTimeFormatOptions {
  return opcoes?.timeZone ? opcoes : { ...opcoes, timeZone: FUSO }
}

const Original = Intl.DateTimeFormat

if (!(Original as { __lisboa?: true }).__lisboa) {
  const Lisboa = new Proxy(Original, {
    construct: (alvo, [locais, opcoes]) => new alvo(locais, comFuso(opcoes)),
    apply: (alvo, _this, [locais, opcoes]) => alvo(locais, comFuso(opcoes)),
    get: (alvo, chave, recetor) => (chave === '__lisboa' ? true : Reflect.get(alvo, chave, recetor)),
  })
  Object.defineProperty(Intl, 'DateTimeFormat', { value: Lisboa, writable: true, configurable: true })

  for (const metodo of ['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString'] as const) {
    const original = Date.prototype[metodo]
    Object.defineProperty(Date.prototype, metodo, {
      value: function (this: Date, locais?: Intl.LocalesArgument, opcoes?: Intl.DateTimeFormatOptions) {
        return original.call(this, locais, comFuso(opcoes))
      },
      writable: true,
      configurable: true,
    })
  }
}

export {}
