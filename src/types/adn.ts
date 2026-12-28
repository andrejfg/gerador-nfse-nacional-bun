/**
 * Respostas do ADN (Ambiente de Dados Nacional).
 * Fonte: swagger oficial em adn.nfse.gov.br/contribuintes e /parametrizacao.
 */

import type { TipoEvento } from './enums.js'
import type { NfseSchema } from '../xml/nfse-parser.js'

export interface FiltroDistribuicao {
  /**
   * CNPJ completo a consultar. Padrão: o do certificado. Com outra raiz, exige
   * procuração na Receita Federal.
   */
  cnpjConsulta?: string
  /** CPF a consultar, no lugar do CNPJ. Exige procuração se não for o do certificado. */
  cpfConsulta?: string
}

/** Documento distribuído ao contribuinte: uma nota ou um evento de nota. */
export interface DocumentoDistribuido {
  /** Número sequencial do documento para este contribuinte. */
  nsu: number
  /** Chave da nota. Em evento, a chave da nota a que ele se refere. */
  chaveAcesso: string
  tipoDocumento: 'NFSE' | 'EVENTO' | (string & {})
  /** Código do evento, só quando `tipoDocumento` é `EVENTO`. */
  tipoEvento?: TipoEvento | number
  /** Quando o documento entrou na distribuição (não é a data de emissão). */
  dataHoraGeracao: string
  /** Ausente se o ADN mandou um arquivo ilegível; em evento, `tipoEvento` também falta. */
  xml?: string
}

export interface NotaListada extends DocumentoDistribuido {
  /** Nota lida por `parseNfseXml`. Ausente se o XML não puder ser lido. */
  nfse?: NfseSchema
  /**
   * Há cancelamento desta nota entre os documentos lidos nesta chamada. Um evento sem `xml`
   * não conta, porque o tipo é desconhecido.
   */
  cancelada: boolean
}

export interface ListaNotas {
  /** Notas emitidas e recebidas, em ordem de NSU. */
  notas: NotaListada[]
  eventos: DocumentoDistribuido[]
  /** Guarde e passe como `desdeNsu` para buscar só as novidades na próxima vez. */
  ultimoNsu: number
}

/** `mensagem` explica o resultado; o dado vem `null` quando o município não o cadastrou. */
interface RespostaMunicipal {
  mensagem?: string | null
}

export interface AliquotaMunicipal {
  Incidencia?: string | null
  /** Percentual: `2.9` = 2,9%. */
  Aliq?: number | null
  DtIni: string
  DtFim?: string | null
}

export interface ConsultaAliquotasResponse extends RespostaMunicipal {
  /** Alíquotas por código de serviço. */
  aliquotas: Record<string, AliquotaMunicipal[]> | null
}

export interface ConsultaConvenioResponse extends RespostaMunicipal {
  /** Indicadores: `1` sim, `0` não, `-1` não informado. */
  parametrosConvenio: {
    aderenteAmbienteNacional?: number
    aderenteEmissorNacional?: number
    situacaoEmissaoPadraoContribuintesRFB?: number
    aderenteMAN?: number
    /** Grafia da API. */
    permiteAproveitametoDeCreditos?: boolean | null
  } | null
}

export interface ServicoMunicipal {
  codigoTributacaoNacional?: string | null
  codigoTributacaoMunicipal?: string | null
  descricao?: string | null
  /** Percentual: `2.9` = 2,9%. */
  aliquota?: number | null
}

export interface ConsultaServicosResponse extends RespostaMunicipal {
  codigoMunicipio?: number | null
  competencia?: string | null
  servicos: ServicoMunicipal[] | null
}

interface Vigencia {
  dataInicioVigencia: string
  dataFimVigencia?: string | null
}

export interface BeneficioMunicipal extends Vigencia {
  codigoBeneficio?: string | null
  descricao?: string | null
  tipoBeneficio: number
  tipoReducaoBC?: number
  reducaoPercentualBC?: number | null
  aliquotaDiferenciada?: number | null
  restritoAoMunicipio?: boolean | null
  servicos?: (Vigencia & { codigoServico?: string | null })[] | null
  contribuintes?: (Vigencia & { tipoInscricao: number; inscricao?: string | null })[] | null
}

export interface ConsultaBeneficioResponse extends RespostaMunicipal {
  beneficio: BeneficioMunicipal | null
}

export interface RegimeEspecialMunicipal {
  situacao: number
  dataInicio: string
  dataFim?: string | null
  observacoes?: string | null
}

export interface ConsultaRegimesEspeciaisResponse extends RespostaMunicipal {
  regimesEspeciais: Record<string, Record<string, RegimeEspecialMunicipal[]>> | null
}

export interface ServicoComRetencao {
  codigoCompleto?: string | null
  historico?: Vigencia[] | null
}

export interface RetencaoMunicipal extends Vigencia {
  descricao?: string | null
  tiposRetencao?: number[] | null
  servicos?: ServicoComRetencao[] | null
  valorServico?: number | null
  naoAplicarPrestNaoOpt: boolean
  naoAplicarPrestMeEpp: boolean
  aplicarCPF: boolean
  naoAplicarTomaInterMeEpp: boolean
  naoAplicarTomaInterEmOutroMun: boolean
}

export interface ConsultaRetencoesResponse extends RespostaMunicipal {
  retencoes: {
    artigoSexto?: { habilitado: boolean; historico?: Vigencia[] | null }
    retencoesMunicipais?: RetencaoMunicipal[] | null
  } | null
}

export interface ConsultaExcecoesRetencaoResponse extends RespostaMunicipal {
  excecoes: (Vigencia & {
    descricao?: string | null
    perfilAplicacaoExcecaoRetencao?: number[] | null
    servicos?: ServicoComRetencao[] | null
  })[] | null
}
