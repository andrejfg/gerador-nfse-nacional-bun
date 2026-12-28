/**
 * Cliente HTTP para a API SEFIN Nacional com mTLS
 * Migrado de nfse-php/src/Http/Client/SefinClient.php
 *
 * Bun: fetch() com opção não padrão `tls` (certificado de cliente).
 * Node: Undici não suporta `tls` no RequestInit — usa `https.request`.
 */

import * as https from 'node:https'
import type { NfseContext } from '../types/context.js'
import type {
  EmissaoNfseResponse,
  ConsultaNfseResponse,
  ConsultaDpsResponse,
  RegistroEventoResponse,
} from '../types/dtos.js'
import type { DocumentoDistribuido, FiltroDistribuicao } from '../types/adn.js'
import { normalizeCnpj, onlyDigits } from '../utils/cpf-cnpj.js'
import { resolveAdnUrl, resolveBaseUrl } from '../utils/endpoint-resolver.js'
import { decompressXml } from '../crypto/xml-signer.js'
import { parseNfseXml } from '../xml/nfse-parser.js'
import { loadCertificate, resolveCertSource } from '../crypto/certificate.js'

const DEFAULT_TIMEOUT_MS = 60_000

function isBunRuntime(): boolean {
  return typeof process !== 'undefined'
    && process.versions != null
    && 'bun' in process.versions
}

export class SefinClient {
  private baseUrl: string
  private adnUrl: string
  /** CNPJ do titular (o CN do e-CNPJ é `RAZAO SOCIAL:CNPJ`). Ausente em e-CPF. */
  private cnpjCertificado?: string
  private tlsKey: string
  private tlsCert: string
  private readonly bunMtls: boolean

  constructor(private context: NfseContext) {
    this.baseUrl = resolveBaseUrl(context).replace(/\/$/, '')
    const cert = loadCertificate(resolveCertSource(context), context.certificatePassword)
    this.adnUrl = resolveAdnUrl(context).replace(/\/$/, '')
    this.cnpjCertificado = cert.commonName.match(/:([0-9A-Z]{12}\d{2})$/)?.[1]
    this.tlsKey = cert.privateKeyPem
    this.tlsCert = cert.certificatePem
    this.bunMtls = isBunRuntime()
  }

  /**
   * Requisição HTTPS com certificado de cliente (mTLS).
   * Bun e Node divergem na API suportada pelo fetch global.
   * O certificado do servidor é sempre verificado. CA privada (proxy corporativo,
   * endpoint próprio): use a variável `NODE_EXTRA_CA_CERTS`.
   */
  private async mtlsFetch(
    urlStr: string,
    opts: { method: string; headers: Record<string, string>; body?: string },
  ): Promise<Response> {
    const signal = AbortSignal.timeout(this.context.timeoutMs ?? DEFAULT_TIMEOUT_MS)
    if (this.bunMtls) {
      type BunMtlsInit = RequestInit & {
        tls: { key: string; cert: string }
      }
      return fetch(urlStr, {
        method: opts.method,
        headers: opts.headers,
        body: opts.body,
        tls: { key: this.tlsKey, cert: this.tlsCert },
        signal,
      } as BunMtlsInit)
    }

    const u = new URL(urlStr)
    const port = u.port === '' ? 443 : Number(u.port)

    return await new Promise<Response>((resolve, reject) => {
      const req = https.request(
        {
          hostname: u.hostname,
          port,
          path: `${u.pathname}${u.search}`,
          method: opts.method,
          headers: opts.headers,
          key: this.tlsKey,
          cert: this.tlsCert,
          signal,
        },
        (incoming) => {
          const chunks: Buffer[] = []
          incoming.on('data', (chunk: Buffer) => { chunks.push(chunk) })
          incoming.on('error', reject) // conexão caiu ou expirou no meio da resposta
          incoming.on('end', () => {
            const text = Buffer.concat(chunks).toString('utf8')
            const status = incoming.statusCode ?? 0
            resolve(new Response(text, { status, statusText: incoming.statusMessage ?? '' }))
          })
        },
      )
      req.on('error', reject)
      if (opts.body !== undefined) req.write(opts.body)
      req.end()
    })
  }

  async emitirNfse(dpsXmlGZipB64: string): Promise<EmissaoNfseResponse> {
    const data = await this.post('/nfse', { dpsXmlGZipB64 })
    return this.parseEmissaoResponse(data)
  }

  async consultarNfse(chaveAcesso: string): Promise<ConsultaNfseResponse> {
    const data = await this.get(`/nfse/${chaveAcesso}`)
    return this.parseConsultaResponse(data)
  }

  async consultarDps(idDps: string): Promise<ConsultaDpsResponse> {
    // O endpoint GET /dps/{id} espera 42 dígitos numéricos (sem prefixo DPS)
    // e retorna a chave de acesso da NFS-e correspondente.
    const id = idDps.replace(/^DPS/, '')
    const data = await this.get(`/dps/${id}`) as Record<string, unknown>

    if (this.context.debug) {
      console.log('[debug] Resposta bruta consultarDps:', JSON.stringify(data, null, 2))
    }

    return {
      chaveAcesso: data?.['chaveAcesso'] ? String(data['chaveAcesso']) : undefined,
      cStat:   data?.['cStat']   ? String(data['cStat'])   : undefined,
      xMotivo: data?.['xMotivo'] ? String(data['xMotivo']) : undefined,
    }
  }

  /**
   * HEAD /dps/{id} — verifica existência sem retornar chave de acesso.
   * Só 404 significa "não existe"; qualquer outra falha é lançada, para que o
   * chamador não reemita uma nota por causa de uma queda de rede.
   */
  async verificarDps(idDps: string): Promise<boolean> {
    const id = idDps.replace(/^DPS/, '')
    const res = await this.mtlsFetch(`${this.baseUrl}/dps/${id}`, { method: 'HEAD', headers: {} })
    if (res.status === 404) return false
    if (!res.ok) throw new NfseApiError(`Erro ${res.status}: ${res.statusText}`, res.status, '')
    return true
  }

  async registrarEvento(chaveAcesso: string, eventoXmlGZipB64: string): Promise<RegistroEventoResponse> {
    // Campo correto conforme PHP SDK de referência: pedidoRegistroEventoXmlGZipB64
    const data = await this.post(`/nfse/${chaveAcesso}/eventos`, { pedidoRegistroEventoXmlGZipB64: eventoXmlGZipB64 }) as Record<string, unknown>
    if (this.context.debug) {
      console.log('[debug] Resposta bruta registrarEvento:', JSON.stringify(data, null, 2))
    }

    const result: RegistroEventoResponse = {
      cStat:   String(data?.['cStat']   ?? ''),
      xMotivo: String(data?.['xMotivo'] ?? ''),
    }

    // A API retorna o XML do evento processado em eventoXmlGZipB64
    // cStat/xMotivo costumam estar dentro do XML, não na raiz do JSON
    const xmlB64 = data?.['eventoXmlGZipB64'] ? String(data['eventoXmlGZipB64']) : undefined
    if (xmlB64) {
      result.eventoXmlGZipB64 = xmlB64
      try {
        const xml = await decompressXml(xmlB64)
        // Extrai cStat/xMotivo do XML de retorno do evento
        const cStatMatch  = xml.match(/<cStat>(\d+)<\/cStat>/)
        const xMotivoMatch = xml.match(/<xMotivo>([^<]+)<\/xMotivo>/)
        if (!result.cStat   && cStatMatch?.[1])   result.cStat   = cStatMatch[1]
        if (!result.xMotivo && xMotivoMatch?.[1]) result.xMotivo = xMotivoMatch[1]
      } catch { /* mantém o que tiver */ }
    }

    return result
  }

  /** GET /nfse/{chaveAcesso}/eventos/{tipoEvento}/{numSeqEvento} */
  async consultarEvento(chaveAcesso: string, tipoEvento: number, numSeqEvento: number): Promise<unknown> {
    return this.get(`/nfse/${chaveAcesso}/eventos/${tipoEvento}/${numSeqEvento}`)
  }

  /**
   * GET /contribuintes/DFe/{NSU} — documentos com NSU maior que `ultimoNsu`, até 50 por
   * chamada. Lista vazia quando não há mais nada.
   */
  async distribuir(ultimoNsu: number, filtro: FiltroDistribuicao = {}): Promise<DocumentoDistribuido[]> {
    // Sem cnpjConsulta, o ADN recusa e-CNPJ válido sem dizer o motivo (visto em dez/2026).
    const cnpj = filtro.cnpjConsulta ?? (filtro.cpfConsulta ? undefined : this.cnpjCertificado)
    const query = new URLSearchParams({
      ...(cnpj && { cnpjConsulta: normalizeCnpj(cnpj) }),
      ...(filtro.cpfConsulta && { cpfConsulta: onlyDigits(filtro.cpfConsulta) }),
      lote: 'true',
    })
    return lerLote(await this.getAdn(`/contribuintes/DFe/${ultimoNsu}?${query}`))
  }

  /** GET /contribuintes/NFSe/{chaveAcesso}/Eventos — a resposta também traz a própria nota. */
  async distribuirPorChave(chaveAcesso: string): Promise<DocumentoDistribuido[]> {
    return lerLote(await this.getAdn(`/contribuintes/NFSe/${chaveAcesso}/Eventos`))
  }

  /** GET /contribuintes/DFe/PrimeiroNSU/{data} */
  async primeiroNsu(data: string): Promise<number | undefined> {
    const res = await this.getAdn<{ PrimeiroNSU?: number }>(`/contribuintes/DFe/PrimeiroNSU/${data}`)
    return res.PrimeiroNSU ?? undefined
  }

  /** GET /parametrizacao/{codigoMunicipio}/{...partes} */
  async consultarParametros<T>(codMunicipio: string, ...partes: string[]): Promise<T> {
    return this.getAdn(`/parametrizacao/${[codMunicipio, ...partes].map(encodeURIComponent).join('/')}`)
  }

  /**
   * No ADN, 404 com JSON é "nada encontrado"; sem JSON, é rota errada ou serviço fora do ar.
   * `REJEICAO` é erro em qualquer status HTTP.
   */
  private async getAdn<T>(path: string): Promise<T> {
    const res = await this.mtlsFetch(`${this.adnUrl}${path}`, { method: 'GET', headers: { 'Accept': 'application/json' } })
    const text = await res.text()
    let json: RespostaAdn | undefined
    try { json = JSON.parse(text) } catch { /* tratado abaixo */ }
    if (json && json.StatusProcessamento !== 'REJEICAO' && (res.ok || res.status === 404)) return json as T
    const motivo = json?.Erros?.map(e => `${e.Codigo}: ${e.Descricao}`).join('; ') || json?.mensagem || res.statusText
    throw new NfseApiError(`Erro ${res.status} no ADN: ${motivo}`, res.status, text)
  }

  private async post(path: string, body: unknown): Promise<unknown> {
    const res = await this.mtlsFetch(`${this.baseUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify(body),
    })
    return this.handleResponse(res)
  }

  private async get(path: string): Promise<unknown> {
    const res = await this.mtlsFetch(`${this.baseUrl}${path}`, {
      method: 'GET',
      headers: { 'Accept': 'application/json' },
    })
    return this.handleResponse(res)
  }

  private async handleResponse(res: Response): Promise<unknown> {
    const text = await res.text()
    if (!res.ok) throw new NfseApiError(`Erro ${res.status}: ${res.statusText}`, res.status, text)
    try { return JSON.parse(text) } catch { return { raw: text } }
  }

  private async parseEmissaoResponse(data: unknown): Promise<EmissaoNfseResponse> {
    const d = data as Record<string, unknown>

    if (this.context.debug) {
      console.log('[debug] Resposta bruta da API:', JSON.stringify(d, null, 2))
    }

    const result: EmissaoNfseResponse = {
      cStat:       String(d?.['cStat'] ?? ''),
      xMotivo:     String(d?.['xMotivo'] ?? ''),
      chaveAcesso: d?.['chaveAcesso'] ? String(d['chaveAcesso']) : undefined,
      idNfse:      d?.['idDps'] ? String(d['idDps']) : undefined,
    }

    if (d?.['nfseXmlGZipB64']) {
      result.nfseXmlGZipB64 = String(d['nfseXmlGZipB64'])
      try {
        const xml = await decompressXml(result.nfseXmlGZipB64)
        const schema = parseNfseXml(xml)
        result.nfse = {
          infNfse: schema.infNFSe ? {
            id: schema.infNFSe.id,
            chNFSe: schema.infNFSe.chNFSe,
            nNFSe: schema.infNFSe.nNFSe,
            dhProc: schema.infNFSe.dhProc,
            cStat: schema.infNFSe.cStat,
            xMotivo: schema.infNFSe.xMotivo,
          } : undefined,
          originalXml: xml,
        }
        // A API retorna cStat/xMotivo no XML da NFS-e quando não os inclui na raiz
        if (!result.cStat && schema.infNFSe?.cStat) result.cStat = String(schema.infNFSe.cStat)
        if (!result.xMotivo && schema.infNFSe?.xMotivo) result.xMotivo = String(schema.infNFSe.xMotivo)
        // chaveAcesso pode vir no XML como chNFSe
        if (!result.chaveAcesso && schema.infNFSe?.chNFSe) result.chaveAcesso = String(schema.infNFSe.chNFSe)
      } catch { /* mantém só o base64 */ }
    }

    // Fallback: nfseXmlGZipB64 presente = emissão aprovada
    if (!result.cStat && result.nfseXmlGZipB64) result.cStat = '100'
    if (result.cStat === '100' && !result.xMotivo) result.xMotivo = 'NFS-e emitida com sucesso'

    return result
  }

  private async parseConsultaResponse(data: unknown): Promise<ConsultaNfseResponse> {
    const d = data as Record<string, unknown>

    if (this.context.debug) {
      console.log('[debug] Resposta bruta consulta:', JSON.stringify(d, null, 2))
    }

    const result: ConsultaNfseResponse = {
      cStat: String(d?.['cStat'] ?? ''),
      xMotivo: String(d?.['xMotivo'] ?? ''),
    }

    const xmlB64 = d?.['nfseXmlGZipB64'] ? String(d['nfseXmlGZipB64']) : undefined
    if (xmlB64) {
      try {
        const xml = await decompressXml(xmlB64)
        const schema = parseNfseXml(xml)
        result.nfse = { originalXml: xml }
        // cStat/xMotivo costumam vir dentro do XML, não no root do JSON
        if (!result.cStat && schema.infNFSe?.cStat)   result.cStat   = String(schema.infNFSe.cStat)
        if (!result.xMotivo && schema.infNFSe?.xMotivo) result.xMotivo = String(schema.infNFSe.xMotivo)
      } catch { /* mantém o que tiver */ }
      // Fallback: se o XML chegou, a nota existe (pode estar cancelada: ver consultarEventos)
      if (!result.cStat)   result.cStat   = '100'
      if (!result.xMotivo) result.xMotivo = 'NFS-e localizada'
    }

    return result
  }
}

interface RespostaAdn {
  StatusProcessamento?: string
  mensagem?: string | null
  Erros?: { Codigo?: string; Descricao?: string }[] | null
  LoteDFe?: {
    NSU: number
    ChaveAcesso: string
    TipoDocumento: string
    ArquivoXml?: string | null
    DataHoraGeracao: string
  }[] | null
}

function lerLote(res: RespostaAdn): Promise<DocumentoDistribuido[]> {
  return Promise.all((res.LoteDFe ?? []).map(async d => {
    // Um arquivo ilegível não pode reter o lote: sem o NSU, a listagem nunca passaria dele.
    const xml = d.ArquivoXml ? await decompressXml(d.ArquivoXml).catch(() => undefined) : undefined
    // O ADN manda o tipo do evento por nome; o código, o mesmo de `TipoEvento`, está no XML.
    const evento = d.TipoDocumento === 'EVENTO' ? xml?.match(/<e(\d{6})[\s>/]/)?.[1] : undefined
    return {
      nsu: d.NSU,
      chaveAcesso: d.ChaveAcesso,
      tipoDocumento: d.TipoDocumento,
      ...(evento && { tipoEvento: Number(evento) }),
      dataHoraGeracao: d.DataHoraGeracao,
      xml,
    }
  }))
}

export class NfseApiError extends Error {
  constructor(message: string, public readonly statusCode: number, public readonly body: string) {
    super(message)
    this.name = 'NfseApiError'
  }
}
