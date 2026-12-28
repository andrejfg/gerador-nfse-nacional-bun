/**
 * Resolver de endpoints do SEFIN Nacional (endpoint próprio: `context.endpoint`)
 * Migrado de nfse-php/src/Support/SefinEndpointResolver.php
 */

import { TipoAmbiente } from '../types/enums.js'
import type { NfseContext } from '../types/context.js'

const DEFAULT_ENDPOINTS = {
  // Layout v1.02 (NT 009): produção usa o /v2; o /sefinNacional só aceita v1.01.
  // A produção restrita tem um ambiente só, e ele já exige v1.02.
  producao: 'https://sefin.nfse.gov.br/v2',
  homologacao: 'https://sefin.producaorestrita.nfse.gov.br/sefinNacional',
}

// Distribuição de documentos (/contribuintes) e parâmetros municipais (/parametrizacao).
const ADN_ENDPOINTS = {
  producao: 'https://adn.nfse.gov.br',
  homologacao: 'https://adn.producaorestrita.nfse.gov.br',
}

export function resolveAdnUrl(context: NfseContext): string {
  const endpoint = context.endpointAdn ?? ADN_ENDPOINTS
  return context.ambiente === TipoAmbiente.Producao ? endpoint.producao : endpoint.homologacao
}

export function resolveBaseUrl(context: NfseContext): string {
  if (context.endpoint) {
    return context.ambiente === TipoAmbiente.Producao
      ? context.endpoint.producao
      : context.endpoint.homologacao
  }

  return context.ambiente === TipoAmbiente.Producao
    ? DEFAULT_ENDPOINTS.producao
    : DEFAULT_ENDPOINTS.homologacao
}
