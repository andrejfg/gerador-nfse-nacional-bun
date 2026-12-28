/** Consultas ao ADN com `fetch` simulado. Dados fictícios. */
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import forge from 'node-forge'
import { compressXml } from '../../src/crypto/xml-signer.js'
import { NfseApiError } from '../../src/http/sefin-client.js'
import { ContribuinteService, ListagemInterrompidaError } from '../../src/service/contribuinte-service.js'
import { TipoAmbiente, TipoEvento } from '../../src/types/enums.js'

const CNPJ = '12345678000195'
const chave = (n: number) => `3106200${'2'.repeat(2)}${CNPJ}${String(n).padStart(27, '0')}`
const fetchOriginal = globalThis.fetch

let pfx: Buffer
let urls: string[] = []

beforeAll(() => {
  const keys = forge.pki.rsa.generateKeyPair(1024)
  const cert = forge.pki.createCertificate()
  cert.publicKey = keys.publicKey
  cert.validity.notAfter = new Date(Date.now() + 86_400_000)
  cert.setSubject([{ name: 'commonName', value: `EMPRESA EXEMPLO LTDA:${CNPJ}` }])
  cert.setIssuer(cert.subject.attributes)
  cert.sign(keys.privateKey, forge.md.sha256.create())
  const p12 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], 'senha', { algorithm: '3des' })
  pfx = Buffer.from(forge.asn1.toDer(p12).getBytes(), 'binary')
})

afterEach(() => { globalThis.fetch = fetchOriginal })

/** Responde cada URL com `[status, corpo]`; corpo string vai cru (HTML). */
function servico(responder: (url: string) => [number, unknown]) {
  urls = []
  globalThis.fetch = (async (url: string) => {
    urls.push(url)
    const [status, corpo] = responder(url)
    return new Response(typeof corpo === 'string' ? corpo : JSON.stringify(corpo), { status })
  }) as unknown as typeof fetch
  return new ContribuinteService({ ambiente: TipoAmbiente.Producao, certificateData: pfx, certificatePassword: 'senha' })
}

const nota = async (nsu: number, n: number, xml = `<NFSe><infNFSe Id="NFS${chave(n)}"><nNFSe>${n}</nNFSe></infNFSe></NFSe>`) => ({
  NSU: nsu, ChaveAcesso: chave(n), TipoDocumento: 'NFSE', ArquivoXml: await compressXml(xml), DataHoraGeracao: '2026-12-01T10:00:00',
})
const evento = async (nsu: number, n: number, tipo: number) => ({
  NSU: nsu, ChaveAcesso: chave(n), TipoDocumento: 'EVENTO', TipoEvento: 'NOME_DO_ADN', DataHoraGeracao: '2026-12-01T10:00:00',
  ArquivoXml: await compressXml(`<evento><infEvento><pedRegEvento><infPedReg><e${tipo}><xDesc>x</xDesc></e${tipo}></infPedReg></pedRegEvento></infEvento></evento>`),
})
const VAZIO: [number, unknown] = [404, { StatusProcessamento: 'NENHUM_DOCUMENTO_LOCALIZADO', LoteDFe: [], Erros: [{ Codigo: 'E2220', Descricao: 'Nenhum documento localizado' }] }]

describe('listarNotas', () => {
  test('percorre os lotes, separa eventos e marca só as canceladas', async () => {
    const lotes: Record<string, unknown[]> = {
      0: [await nota(1, 1), await nota(2, 2), await nota(3, 3)],
      // cancelamento, confirmação do tomador e substituição
      3: [await evento(4, 1, 101101), await evento(5, 2, 203202), await evento(6, 3, 105102)],
    }
    const service = servico(url => {
      const lote = lotes[url.match(/DFe\/(\d+)/)![1]!]
      return lote ? [200, { LoteDFe: lote }] : VAZIO
    })

    const { notas, eventos, ultimoNsu } = await service.listarNotas()
    expect(notas.map(n => [n.nfse?.infNFSe?.nNFSe, n.cancelada])).toEqual([['1', true], ['2', false], ['3', true]])
    expect(eventos.map(e => e.tipoEvento)).toEqual([TipoEvento.Cancelamento, TipoEvento.ConfirmacaoTomador, TipoEvento.CancelamentoPorSubstituicao])
    expect(ultimoNsu).toBe(6)
    expect(urls).toHaveLength(3)
    expect(urls[0]).toBe(`https://adn.nfse.gov.br/contribuintes/DFe/0?cnpjConsulta=${CNPJ}&lote=true`)
  })

  test('sem novidades, devolve o NSU recebido', async () => {
    expect(await servico(() => VAZIO).listarNotas({ desdeNsu: 9 })).toEqual({ notas: [], eventos: [], ultimoNsu: 9 })
  })

  test('para se o NSU não avançar', async () => {
    const lote = [await nota(5, 1)]
    const { notas } = await servico(() => [200, { LoteDFe: lote }]).listarNotas()
    expect(notas).toHaveLength(1)
    expect(urls).toHaveLength(2)
  })

  test('cpfConsulta dispensa o CNPJ do certificado: a API recusa os dois juntos', async () => {
    await servico(() => VAZIO).distribuir(0, { cpfConsulta: '12345678909' })
    expect(urls[0]).toContain('cpfConsulta=12345678909')
    expect(urls[0]).not.toContain('cnpjConsulta')
  })

  test('rejeição vira erro com o motivo, não lista vazia', async () => {
    const service = servico(() => [400, { StatusProcessamento: 'REJEICAO', Erros: [{ Codigo: 'E2245', Descricao: 'Sem procuração' }] }])
    const erro = await service.listarNotas().catch(e => e)
    expect(erro).toBeInstanceOf(NfseApiError)
    expect(erro).toMatchObject({ statusCode: 400, message: 'Erro 400 no ADN: E2245: Sem procuração' })
  })

  test('REJEICAO é erro mesmo com status 200 ou 404', async () => {
    for (const status of [200, 404]) {
      const service = servico(() => [status, { StatusProcessamento: 'REJEICAO', Erros: [{ Codigo: 'E2245', Descricao: 'Sem procuração' }] }])
      expect(await service.listarNotas().catch(e => e)).toMatchObject({ name: 'NfseApiError', statusCode: status })
    }
  })

  test('falha no meio lança com o que já foi lido, para retomar do último NSU', async () => {
    const lote = [await nota(1, 1), await evento(2, 1, 101101)]
    const erro = await servico(url => url.includes('DFe/0') ? [200, { LoteDFe: lote }] : [429, { mensagem: 'Muitas requisições' }]).listarNotas().catch(e => e)
    expect(erro).toBeInstanceOf(ListagemInterrompidaError)
    expect(erro.cause).toMatchObject({ name: 'NfseApiError', statusCode: 429 })
    expect(erro.parcial).toMatchObject({ notas: [{ nsu: 1, cancelada: true }], eventos: [{ nsu: 2 }], ultimoNsu: 2 })
  })

  test('arquivo ilegível vem sem xml e não retém o lote', async () => {
    const lote = [await nota(1, 1), { ...await nota(2, 2), ArquivoXml: 'bGl4bw==' }, { ...await evento(3, 1, 101101), ArquivoXml: null }, await nota(4, 4)]
    const { notas, eventos, ultimoNsu } = await servico(url => url.includes('DFe/0') ? [200, { LoteDFe: lote }] : VAZIO).listarNotas()
    expect(notas.map(n => [n.nsu, !!n.xml, !!n.nfse])).toEqual([[1, true, true], [2, false, false], [4, true, true]])
    expect(eventos).toMatchObject([{ nsu: 3, chaveAcesso: chave(1), xml: undefined }])
    expect(ultimoNsu).toBe(4)
  })

  test('aceita CNPJ e CPF com máscara', async () => {
    const service = servico(() => VAZIO)
    await service.distribuir(0, { cnpjConsulta: '12.345.678/0001-95' })
    await service.distribuir(0, { cpfConsulta: '123.456.789-09' })
    expect(urls[0]).toContain(`cnpjConsulta=${CNPJ}&`)
    expect(urls[1]).toContain('cpfConsulta=12345678909&')
  })

  test('404 em HTML (rota errada, serviço fora) não se passa por lista vazia', async () => {
    expect(servico(() => [404, '<html></html>']).listarNotas()).rejects.toMatchObject({ statusCode: 404 })
  })
})

describe('consultarEventos', () => {
  test('descarta a própria nota e filtra por tipo', async () => {
    const lote = [await nota(1, 1), await evento(2, 1, 203202), await evento(3, 1, 101101)]
    const service = servico(() => [200, { LoteDFe: lote }])
    expect((await service.consultarEventos(chave(1))).map(e => e.nsu)).toEqual([2, 3])
    expect((await service.consultarEventos(chave(1), TipoEvento.Cancelamento)).map(e => e.nsu)).toEqual([3])
    expect(urls[0]).toBe(`https://adn.nfse.gov.br/contribuintes/NFSe/${chave(1)}/Eventos`)
  })
})

test('consultarEventos por tipo lança se houver evento ilegível; sem filtro, devolve', async () => {
  const service = servico(() => [200, { LoteDFe: [ilegivel] }])
  const ilegivel = { ...await evento(1, 1, 101101), ArquivoXml: 'bGl4bw==' }
  expect(await service.consultarEventos(chave(1))).toHaveLength(1)
  expect(await service.consultarEventos(chave(1), TipoEvento.Cancelamento).catch(e => e.message)).toContain('ilegível')
})

test('primeiroNsu devolve undefined quando não houve documento no dia', async () => {
  expect(await servico(() => [200, { PrimeiroNSU: 70 }]).primeiroNsu('2026-12-01')).toBe(70)
  expect(await servico(() => VAZIO).primeiroNsu('2026-12-01')).toBeUndefined()
})

describe('parâmetros municipais', () => {
  test('cada consulta usa a rota do swagger', async () => {
    const s = servico(() => [200, {}])
    await s.consultarConvenio('3106200')
    await s.consultarServicos('3106200', '2026-12-01')
    await s.consultarAliquota('3106200', '010201001', '2026-12-01')
    await s.consultarHistoricoAliquotas('3106200', '01.02.01.001')
    await s.consultarRegimesEspeciais('3106200', '010201001', '2026-12-01')
    await s.consultarBeneficio('3106200', '31062000100001', '2026-12-01')
    await s.consultarRetencoes('3106200', '2026-12-01')
    await s.consultarExcecoesRetencao('3106200', '2026-12-01')
    expect(urls.map(u => u.replace('https://adn.nfse.gov.br/parametrizacao/3106200/', ''))).toEqual([
      'convenio',
      '2026-12-01/servicos',
      '01.02.01.001/2026-12-01/aliquota',
      '01.02.01.001/historicoaliquotas',
      '01.02.01.001/2026-12-01/regimes_especiais',
      '31062000100001/2026-12-01/beneficio',
      '2026-12-01/retencoes',
      '2026-12-01/retencoes/excecoes',
    ])
  })

  test('código de serviço incompleto lança antes de chamar a API', async () => {
    expect(await servico(() => [200, {}]).consultarAliquota('3106200', '010201', '2026-12-01').catch(e => e.message)).toContain('9 dígitos')
    expect(urls).toHaveLength(0)
  })

  test('município sem cadastro devolve null com a mensagem; chamada malformada lança', async () => {
    const semCadastro = { aliquotas: null, mensagem: 'Alíquotas não encontradas.' }
    expect(await servico(() => [404, semCadastro]).consultarAliquota('3106200', '010201001', '2026-12-01')).toEqual(semCadastro)
    expect(servico(() => [400, { mensagem: 'Chamada mal formada.' }]).consultarConvenio('1')).rejects.toThrow('Erro 400 no ADN: Chamada mal formada.')
  })
})
