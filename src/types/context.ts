/**
 * Contexto de configuração para o cliente NFS-e
 * Equivalente a NfseContext.php
 */

import type { TipoAmbiente } from './enums.js'

export interface Endpoint {
  producao: string
  homologacao: string
}

export interface NfseContext {
  /** Ambiente de emissão (produção ou homologação) */
  ambiente: TipoAmbiente

  /** Caminho para o arquivo .pfx do certificado digital */
  certificatePath?: string

  /** Conteúdo do certificado .pfx em memória (alternativa ao certificatePath) */
  certificateData?: ArrayBuffer | Buffer

  /** Senha do certificado .pfx */
  certificatePassword: string

  /** Código IBGE do município (7 dígitos). Informativo: não altera o endpoint. */
  codigoMunicipio?: string

  /** Endpoint customizado (sobrescreve o padrão do SEFIN) */
  endpoint?: Endpoint

  /** Endereço base do ADN (distribuição de documentos e parâmetros municipais). */
  endpointAdn?: Endpoint

  /**
   * Tempo máximo de cada requisição, em ms (padrão: 60000). Se a emissão expirar,
   * a nota pode ter sido criada: use `consultarDps` antes de reenviar.
   */
  timeoutMs?: number

  /**
   * Quando `true`, salva o XML gerado (antes e após assinatura) em arquivos
   * na pasta `debug/` antes de enviar à API.
   */
  debug?: boolean
}
