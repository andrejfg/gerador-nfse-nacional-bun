/** Ida e volta das DPS que cobrem todos os elementos do XSD v1.02. */
import { describe, test, expect } from 'bun:test'
import { buildDpsXml } from '../../src/xml/dps-builder.js'
import { parseDpsXml } from '../../src/xml/nfse-parser.js'
import { validateDps } from '../../src/validator/dps-validator.js'
import { DPS_COMPLETAS } from '../fixtures/dps-completas.js'

/** Textos de todas as folhas do XML, na ordem. */
const folhas = (xml: string) => [...xml.matchAll(/<(\w+)>([^<]+)<\/\1>/g)].map(m => ({ tag: m[1]!, valor: m[2]!.trim() }))

function valores(v: unknown, saida = new Set<string>()): Set<string> {
  if (v && typeof v === 'object') for (const filho of Object.values(v)) valores(filho, saida)
  else saida.add(typeof v === 'number' ? String(v) : String(v ?? ''))
  return saida
}

describe('DPS completas', () => {
  test.each(Object.entries(DPS_COMPLETAS))('%s: valida e nada se perde na leitura', (_, infDps) => {
    expect(validateDps({ infDps })).toMatchObject({ isValid: true, errors: [] })
    const xml = buildDpsXml({ infDps })
    const lidos = valores(parseDpsXml(xml))
    const perdidos = folhas(xml).filter(({ valor }) => !lidos.has(valor) && !lidos.has(String(Number(valor))))
    expect(perdidos).toEqual([])
  })
})
