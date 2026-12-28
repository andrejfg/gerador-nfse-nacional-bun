/**
 * Serviço principal para emissão e consulta de NFS-e pelo prestador
 * Migrado de nfse-php/src/Service/ContribuinteService.php
 *
 * Fluxo: DPS → XML → XMLDSig → GZip+Base64 → API SEFIN Nacional
 */

import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { NfseContext } from '../types/context.js'
import type {
  DpsData,
  EmissaoNfseResponse,
  ConsultaNfseResponse,
  ConsultaDpsResponse,
  RegistroEventoResponse,
  PedRegEventoData,
} from '../types/dtos.js'
import type {
  ConsultaAliquotasResponse,
  ConsultaBeneficioResponse,
  ConsultaConvenioResponse,
  ConsultaExcecoesRetencaoResponse,
  ConsultaRegimesEspeciaisResponse,
  ConsultaRetencoesResponse,
  ConsultaServicosResponse,
  DocumentoDistribuido,
  FiltroDistribuicao,
  ListaNotas,
} from '../types/adn.js'
import { TipoEvento } from '../types/enums.js'
import { parseNfseXml, type NfseSchema } from '../xml/nfse-parser.js'
import { buildDpsXml } from '../xml/dps-builder.js'
import { buildPedRegEventoXml } from '../xml/eventos-builder.js'
import { loadCertificate, resolveCertSource } from '../crypto/certificate.js'
import { signXml, compressXml } from '../crypto/xml-signer.js'
import { SefinClient, NfseApiError } from '../http/sefin-client.js'
import { validateDps } from '../validator/dps-validator.js'

export class ContribuinteService {
  private client: SefinClient

  constructor(private context: NfseContext) {
    this.client = new SefinClient(context)
  }

  /**
   * Emite uma NFS-e a partir de um DPS.
   * Valida o DPS (schema XSD v1.02 + regras de negócio) antes de enviar.
   * Lança `DpsValidationError` se houver erros, evitando chamadas desnecessárias à API.
   */
  async emitir(dps: DpsData): Promise<EmissaoNfseResponse> {
    const validation = validateDps(dps)
    if (!validation.isValid) {
      throw new DpsValidationError(validation.errors)
    }
    const xml = buildDpsXml(dps)
    const cert = loadCertificate(resolveCertSource(this.context), this.context.certificatePassword)
    const signedXml = signXml(xml, 'infDPS', cert, 'SHA256')
    if (this.context.debug) {
      await saveDebugXml(xml, signedXml)
    }
    const gzipB64 = await compressXml(signedXml)
    return this.client.emitirNfse(gzipB64)
  }

  async consultar(chaveAcesso: string): Promise<ConsultaNfseResponse> {
    return this.client.consultarNfse(chaveAcesso)
  }

  async consultarDps(idDps: string): Promise<ConsultaDpsResponse> {
    return this.client.consultarDps(idDps)
  }

  async verificarDps(idDps: string): Promise<boolean> {
    return this.client.verificarDps(idDps)
  }

  /**
   * Registra qualquer evento da NFS-e: cancelamento, substituição, análise fiscal,
   * manifestação (confirmação ou rejeição) e eventos de ofício.
   *
   * Consulta a NFS-e antes de enviar e lança `NfseNaoEncontradaError` se ela não existir.
   */
  async registrarEvento(evento: PedRegEventoData): Promise<RegistroEventoResponse> {
    const consulta = await this.client.consultarNfse(evento.chNFSe)
    if (!consulta.nfse?.originalXml) {
      throw new NfseNaoEncontradaError(
        evento.chNFSe,
        consulta.cStat || '404',
        consulta.xMotivo || 'NFS-e não localizada na SEFIN.',
      )
    }

    const eventoXml = buildPedRegEventoXml(evento)
    const cert = loadCertificate(resolveCertSource(this.context), this.context.certificatePassword)
    const signedEvento = signXml(eventoXml, 'infPedReg', cert, 'SHA256')
    if (this.context.debug) {
      await saveDebugXml(eventoXml, signedEvento)
    }
    const gzipB64 = await compressXml(signedEvento)
    try {
      return await this.client.registrarEvento(evento.chNFSe, gzipB64)
    } catch (err) {
      if (err instanceof NfseApiError && err.body?.includes('E0840')) {
        throw new NfseJaCanceladaError(evento.chNFSe)
      }
      throw err
    }
  }

  /** Cancela uma NFS-e. O mesmo que `registrarEvento`, com o nome do caso mais comum. */
  async cancelar(evento: PedRegEventoData): Promise<RegistroEventoResponse> {
    return this.registrarEvento(evento)
  }

  /**
   * Lista os eventos de uma NFS-e, de qualquer tipo ou de um só. Um evento recém-registrado
   * pode demorar a aparecer; para conferir na hora, use `consultarEvento`.
   *
   * @throws {Error} Ao filtrar por tipo, se algum evento vier ilegível: ele poderia ser o procurado.
   */
  async consultarEventos(chaveAcesso: string, tipoEvento?: number): Promise<DocumentoDistribuido[]> {
    const documentos = await this.client.distribuirPorChave(chaveAcesso)
    const eventos = documentos.filter(d => d.tipoDocumento === 'EVENTO')
    if (!tipoEvento) return eventos
    if (eventos.some(e => !e.xml)) throw new Error('O ADN devolveu um evento ilegível, de tipo desconhecido. Consulte sem o filtro de tipo.')
    return eventos.filter(e => e.tipoEvento === tipoEvento)
  }

  /** Consulta um evento específico por tipo e número sequencial. */
  async consultarEvento(chaveAcesso: string, tipoEvento: number, numSeqEvento = 1): Promise<unknown> {
    return this.client.consultarEvento(chaveAcesso, tipoEvento, numSeqEvento)
  }

  /**
   * Lista as notas emitidas e recebidas pelo contribuinte, inclusive as feitas fora do SDK.
   * O ADN não filtra por data: percorre tudo a partir de `desdeNsu` (padrão: o início).
   * Para volume alto, use `distribuir` e grave cada lote.
   *
   * @throws {ListagemInterrompidaError} Se falhar depois do primeiro lote. O que já foi lido
   * vem em `parcial`; retome com `desdeNsu: erro.parcial.ultimoNsu`.
   */
  async listarNotas(opcoes: FiltroDistribuicao & { desdeNsu?: number } = {}): Promise<ListaNotas> {
    const { desdeNsu = 0, ...filtro } = opcoes
    const documentos: DocumentoDistribuido[] = []
    let ultimoNsu = desdeNsu
    for (;;) {
      let lote: DocumentoDistribuido[]
      try {
        lote = await this.client.distribuir(ultimoNsu, filtro)
      } catch (err) {
        if (!documentos.length) throw err
        throw new ListagemInterrompidaError(montarLista(documentos, ultimoNsu), err)
      }
      const maior = Math.max(ultimoNsu, ...lote.map(d => d.nsu))
      if (maior === ultimoNsu) break
      documentos.push(...lote)
      ultimoNsu = maior
    }
    return montarLista(documentos, ultimoNsu)
  }

  /** Um lote de até 50 documentos com NSU maior que `ultimoNsu`. Vazio quando acabou. */
  async distribuir(ultimoNsu: number, filtro?: FiltroDistribuicao): Promise<DocumentoDistribuido[]> {
    return this.client.distribuir(ultimoNsu, filtro)
  }

  /** Primeiro NSU gerado no dia (`AAAA-MM-DD`) para o titular do certificado; `undefined` se não houve. */
  async primeiroNsu(data: string): Promise<number | undefined> {
    return this.client.primeiroNsu(data)
  }

  /** Adesão do município ao Sistema Nacional. */
  async consultarConvenio(codMunicipio: string): Promise<ConsultaConvenioResponse> {
    return this.client.consultarParametros(codMunicipio, 'convenio')
  }

  /** Serviços administrados pelo município, com código municipal e alíquota. */
  async consultarServicos(codMunicipio: string, competencia: string): Promise<ConsultaServicosResponse> {
    return this.client.consultarParametros(codMunicipio, competencia, 'servicos')
  }

  /** `codServico`: `cTribNac` + `cTribMun`, com ou sem pontos (`010201001` ou `01.02.01.001`). */
  async consultarAliquota(codMunicipio: string, codServico: string, competencia: string): Promise<ConsultaAliquotasResponse> {
    return this.client.consultarParametros(codMunicipio, pontuarServico(codServico), competencia, 'aliquota')
  }

  async consultarHistoricoAliquotas(codMunicipio: string, codServico: string): Promise<ConsultaAliquotasResponse> {
    return this.client.consultarParametros(codMunicipio, pontuarServico(codServico), 'historicoaliquotas')
  }

  async consultarRegimesEspeciais(codMunicipio: string, codServico: string, competencia: string): Promise<ConsultaRegimesEspeciaisResponse> {
    return this.client.consultarParametros(codMunicipio, pontuarServico(codServico), competencia, 'regimes_especiais')
  }

  async consultarBeneficio(codMunicipio: string, numeroBeneficio: string, competencia: string): Promise<ConsultaBeneficioResponse> {
    return this.client.consultarParametros(codMunicipio, numeroBeneficio, competencia, 'beneficio')
  }

  async consultarRetencoes(codMunicipio: string, competencia: string): Promise<ConsultaRetencoesResponse> {
    return this.client.consultarParametros(codMunicipio, competencia, 'retencoes')
  }

  async consultarExcecoesRetencao(codMunicipio: string, competencia: string): Promise<ConsultaExcecoesRetencaoResponse> {
    return this.client.consultarParametros(codMunicipio, competencia, 'retencoes', 'excecoes')
  }
}

/** Eventos que tiram a nota de circulação. */
const CANCELAMENTOS = new Set<number>([
  TipoEvento.Cancelamento,
  TipoEvento.CancelamentoPorSubstituicao,
  TipoEvento.CancelamentoDeferidoAnaliseFiscal,
  TipoEvento.CancelamentoPorOficio,
])

function montarLista(documentos: DocumentoDistribuido[], ultimoNsu: number): ListaNotas {
  const eventos = documentos.filter(d => d.tipoDocumento === 'EVENTO')
  const canceladas = new Set(eventos.filter(e => CANCELAMENTOS.has(e.tipoEvento ?? 0)).map(e => e.chaveAcesso))
  const notas = documentos.filter(d => d.tipoDocumento === 'NFSE').map(d => ({
    ...d,
    nfse: lerNota(d.xml),
    cancelada: canceladas.has(d.chaveAcesso),
  }))
  return { notas, eventos, ultimoNsu }
}

/** Um XML ilegível não pode derrubar a listagem inteira. */
function lerNota(xml: string | undefined): NfseSchema | undefined {
  try { return xml ? parseNfseXml(xml) : undefined } catch { return undefined }
}

/** A API só aceita o código com pontos: `01.02.01.001`. */
function pontuarServico(codigo: string): string {
  const partes = codigo.replace(/\D/g, '').match(/^(\d{2})(\d{2})(\d{2})(\d{3})$/)
  if (!partes) throw new Error(`Código de serviço inválido: "${codigo}". Informe 9 dígitos: cTribNac (6) + cTribMun (3).`)
  return partes.slice(1).join('.')
}

async function saveDebugXml(xml: string, signedXml: string): Promise<void> {
  const dir = join(process.cwd(), 'debug')
  await mkdir(dir, { recursive: true })
  const ts = new Date().toISOString().replace(/[:.]/g, '-')
  await writeFile(join(dir, `${ts}_dps.xml`), xml, 'utf-8')
  await writeFile(join(dir, `${ts}_dps-signed.xml`), signedXml, 'utf-8')
  console.log(`[debug] XMLs salvos em debug/${ts}_dps.xml e debug/${ts}_dps-signed.xml`)
}

/**
 * Erro lançado quando o DPS falha na validação antes do envio à API.
 * A propriedade `errors` contém todas as mensagens em português com o campo correspondente.
 */
export class DpsValidationError extends Error {
  constructor(public readonly errors: string[]) {
    super(`DPS inválido — ${errors.length} erro(s):\n${errors.map(e => `  • ${e}`).join('\n')}`)
    this.name = 'DpsValidationError'
  }
}

/**
 * Erro lançado quando a NFS-e não é localizada na SEFIN antes do cancelamento.
 */
export class NfseNaoEncontradaError extends Error {
  override readonly name = 'NfseNaoEncontradaError'
  constructor(
    public readonly chaveAcesso: string,
    public readonly cStat: string,
    public readonly xMotivo: string,
  ) {
    super(`NFS-e nao encontrada para cancelamento - chave: ${chaveAcesso} | cStat: ${cStat} | ${xMotivo}`)
  }
}

/**
 * Erro lançado quando a NFS-e já possui um evento de cancelamento vinculado (E0840).
 * A nota não pode ser cancelada novamente.
 */
export class NfseJaCanceladaError extends Error {
  override readonly name = 'NfseJaCanceladaError'
  constructor(public readonly chaveAcesso: string) {
    super(`NFS-e ja esta cancelada - chave: ${chaveAcesso}`)
  }
}

/**
 * Erro lançado quando `listarNotas` falha no meio. O erro original está em `cause`.
 * Em `parcial`, `cancelada` pode estar desatualizada: o cancelamento pode vir em um lote não lido.
 */
export class ListagemInterrompidaError extends Error {
  override readonly name = 'ListagemInterrompidaError'
  constructor(public readonly parcial: ListaNotas, cause: unknown) {
    super(`Listagem interrompida após o NSU ${parcial.ultimoNsu}: ${cause instanceof Error ? cause.message : String(cause)}`, { cause })
  }
}
