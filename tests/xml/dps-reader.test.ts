/** Leitura de XML para `DpsData`: o inverso do builder. */
import { describe, expect, test } from 'bun:test'
import { validateDps } from '../../src/validator/dps-validator.js'
import { buildDpsXml } from '../../src/xml/dps-builder.js'
import { camposPerdidos, parseDpsData } from '../../src/xml/dps-reader.js'
import { DPS_COMPLETAS } from '../fixtures/dps-completas.js'

const COMPLETAS = Object.entries(DPS_COMPLETAS).map(([nome, infDps]) => [nome, buildDpsXml({ infDps })] as const)
const comExt = COMPLETAS.map(([, xml]) => xml).find(xml => xml.includes('<mdPrestacao>'))!

describe('parseDpsData', () => {
  test.each(COMPLETAS)('%s: reemitir o que foi lido dá o mesmo XML', (_, xml) => {
    const dps = parseDpsData(xml)
    expect(buildDpsXml(dps)).toBe(xml)
    expect(validateDps(dps).errors).toEqual([])
    expect(camposPerdidos(xml)).toEqual([])
  })

  test('lê a DPS de dentro da NFS-e', () => {
    const dps = comExt.replace(/<\?xml[^>]*\?>/, '')
    expect(buildDpsXml(parseDpsData(`<NFSe><infNFSe>${dps}</infNFSe></NFSe>`))).toBe(comExt)
  })

  test('decodifica acento e quebra de linha escritos como entidade', () => {
    const xml = comExt.replace(/<xDescServ>[^<]*/, '<xDescServ>Linha 1&#13;&#10;caf&#xE9; &amp; cia')
    expect(parseDpsData(xml).infDps.servico.xDescServ).toBe('Linha 1\r\ncafé & cia')
  })

  test('mdPrestacao da 1.01: renumera o 4, recusa o 3 extinto e não mexe na 1.02', () => {
    const com = (versao: string, modo: string) =>
      comExt.replace('versao="1.02"', `versao="${versao}"`).replace(/<mdPrestacao>\d/, `<mdPrestacao>${modo}`)
    const modo = (xml: string) => parseDpsData(xml).infDps.servico.comercioExterior?.mdPrestacao
    expect(modo(com('1.01', '4'))).toBe('3')
    expect(modo(com('1.02', '4'))).toBe('4')
    expect(() => modo(com('1.01', '3'))).toThrow('não existe mais')
    expect(() => camposPerdidos(com('1.01', '3'))).toThrow('não existe mais')
  })

  test('na 1.01, finalidade e CST vêm de dentro do IBSCBS', () => {
    const xml = COMPLETAS.map(([, x]) => x).find(x => x.includes('<IBSCBS>'))!
      .replace(/<finNFSe>.*?<\/finNFSe>/, '').replace(/<indDest>.*?<\/indDest>/, '')
      .replace(/<IBSCBS>.*<\/IBSCBS>/s, '<IBSCBS><finNFSe>0</finNFSe><indFinal>0</indFinal><cIndOp>100301</cIndOp><indDest>0</indDest><valores><trib><gIBSCBS><CST>000</CST><cClassTrib>000001</cClassTrib></gIBSCBS></trib></valores></IBSCBS>')
    const { infDps } = parseDpsData(xml)
    expect(infDps).toMatchObject({ finNFSe: '0', indDest: '0' })
    expect(infDps.ibsCbs).toEqual({ indFinal: '0', cIndOp: '100301', valores: { trib: { CST: '000', cClassTrib: '000001' } } } as never)
  })

  test('camposPerdidos avisa a dedução da 1.01, que não existe na 1.02', () => {
    const xml = comExt.replace('<trib>', '<vDedRed><vDR>200.00</vDR></vDedRed><trib>')
    expect(camposPerdidos(xml)).toEqual(['vDR=200'])
  })

  test('recusa XML sem DPS', () => {
    expect(() => parseDpsData('<evento/>')).toThrow('DPS/infDPS')
  })
})
