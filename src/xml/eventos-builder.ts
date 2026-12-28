/**
 * Construtor do XML de eventos (cancelamento, etc.)
 * Referência: nfse-php/src/Xml/EventosXmlBuilder.php
 *
 * Formato do Id (TSIdPedRegEvt, desde jan/2026):
 *   PRE + chNFSe(50) + tipoEvento(6) = 59 chars
 *   (v1.02: a chave tem trechos alfanuméricos — CNPJ e código aleatório)
 *   (nPedRegEvento foi removido do Id)
 */

import type { PedRegEventoData } from '../types/dtos.js'
import { formatDhEmissao } from '../utils/id-generator.js'
import { escapeXml } from './escape.js'

const NAMESPACE = 'http://www.sped.fazenda.gov.br/nfse'
const VERSAO    = '1.02'
const VER_APLIC = 'nfse-nacional-1.0'

function tag(name: string, value: string | number | undefined | null): string {
  if (value === undefined || value === null || value === '') return ''
  return `<${name}>${escapeXml(value)}</${name}>`
}

/**
 * Por tipo de evento: `xDesc` (valor fixo no XSD tiposEventos_v1.02.xsd) e os campos
 * que o seguem, na ordem do `<xs:sequence>`. `?` marca os opcionais.
 */
const EVENTOS: Record<number, [xDesc: string, ...campos: string[]]> = {
  // Cancelamento
  101101: ['Cancelamento de NFS-e', 'cMotivo', 'xMotivo'],
  105102: ['Cancelamento de NFS-e por Substituição', 'cMotivo', 'xMotivo?', 'chSubstituta'],
  101103: ['Solicitação de Análise Fiscal para Cancelamento de NFS-e', 'cMotivo', 'xMotivo'],
  105104: ['Cancelamento de NFS-e Deferido por Análise Fiscal', 'CPFAgTrib', 'nProcAdm?', 'cMotivo', 'xMotivo'],
  105105: ['Cancelamento de NFS-e Indeferido por Análise Fiscal', 'CPFAgTrib', 'nProcAdm?', 'cMotivo', 'xMotivo'],
  // Manifestação
  202201: ['Manifestação de NFS-e - Confirmação do Prestador'],
  203202: ['Manifestação de NFS-e - Confirmação do Tomador'],
  204203: ['Manifestação de NFS-e - Confirmação do Intermediário'],
  205204: ['Manifestação de NFS-e - Confirmação Tácita'],
  202205: ['Manifestação de NFS-e - Rejeição do Prestador', 'cMotivo', 'xMotivo?'],
  203206: ['Manifestação de NFS-e - Rejeição do Tomador', 'cMotivo', 'xMotivo?'],
  204207: ['Manifestação de NFS-e - Rejeição do Intermediário', 'cMotivo', 'xMotivo?'],
  205208: ['Manifestação de NFS-e - Anulação da Rejeição', 'CPFAgTrib', 'idEvManifRej', 'xMotivo'],
  // Ofício
  305101: ['Cancelamento de NFS-e por Ofício', 'CPFAgTrib', 'nProcAdm', 'xProcAdm'],
  305102: ['Bloqueio de NFS-e por Ofício', 'CPFAgTrib', 'codEvento', 'xMotivo'],
  305103: ['Desbloqueio de NFS-e por Ofício', 'CPFAgTrib', 'idBloqOfic'],
}

/**
 * Monta o pedido de registro de evento. Lança erro se o tipo não existir no XSD ou
 * se faltar campo obrigatório: a SEFIN devolveria um E1235 sem dizer qual.
 */
export function buildPedRegEventoXml(data: PedRegEventoData): string {
  const evento = EVENTOS[data.tipoEvento]
  if (!evento) throw new Error(`Tipo de evento desconhecido: ${data.tipoEvento} (ver TipoEvento)`)
  const [xDesc, ...campos] = evento

  const camposXml = campos.map(campo => {
    const nome = campo.replace('?', '')
    const xml = tag(nome, data[nome as keyof PedRegEventoData])
    if (!xml && nome === campo) throw new Error(`Evento ${data.tipoEvento} exige ${nome}`)
    return xml
  }).join('')

  const eventoTag = `e${data.tipoEvento}`
  return `<?xml version="1.0" encoding="UTF-8"?><pedRegEvento xmlns="${NAMESPACE}" versao="${VERSAO}"><infPedReg Id="PRE${data.chNFSe}${data.tipoEvento}">${
    tag('tpAmb', data.tipoAmbiente ?? 1)
  }${tag('verAplic', VER_APLIC)
  }${tag('dhEvento', data.dhEvento ?? formatDhEmissao(new Date(), -3))
  }${tag('CNPJAutor', data.cnpjAutor)
  }${tag('CPFAutor', data.cpfAutor)
  }${tag('chNFSe', data.chNFSe)
  }<${eventoTag}>${tag('xDesc', xDesc)}${camposXml}</${eventoTag}></infPedReg></pedRegEvento>`
}
