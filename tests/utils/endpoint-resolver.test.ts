import { describe, test, expect } from 'bun:test'
import { resolveBaseUrl } from '../../src/utils/endpoint-resolver.js'
import { TipoAmbiente } from '../../src/types/enums.js'
import type { NfseContext } from '../../src/types/context.js'

const BASE: NfseContext = {
  ambiente: TipoAmbiente.Producao,
  certificatePath: './cert.pfx',
  certificatePassword: 'senha',
}

describe('resolveBaseUrl', () => {
  test('produção → endpoint SEFIN Nacional padrão', () => {
    expect(resolveBaseUrl({ ...BASE, ambiente: TipoAmbiente.Producao }))
      .toBe('https://sefin.nfse.gov.br/v2')
  })

  test('homologação → endpoint de produção restrita', () => {
    expect(resolveBaseUrl({ ...BASE, ambiente: TipoAmbiente.Homologacao }))
      .toBe('https://sefin.producaorestrita.nfse.gov.br/sefinNacional')
  })

  test('endpoint customizado tem prioridade (produção)', () => {
    const url = resolveBaseUrl({
      ...BASE,
      endpoint: { producao: 'https://mun.gov.br/nfse', homologacao: 'https://hmg.mun.gov.br/nfse' },
    })
    expect(url).toBe('https://mun.gov.br/nfse')
  })

  test('endpoint customizado tem prioridade (homologação)', () => {
    const url = resolveBaseUrl({
      ...BASE,
      ambiente: TipoAmbiente.Homologacao,
      endpoint: { producao: 'https://prod.gov.br', homologacao: 'https://hmg.gov.br' },
    })
    expect(url).toBe('https://hmg.gov.br')
  })

  test('codigoMunicipio não altera o endpoint', () => {
    expect(resolveBaseUrl({ ...BASE, codigoMunicipio: '9999999' }))
      .toBe('https://sefin.nfse.gov.br/v2')
  })
})
