/**
 * Construtor do XML do DPS (Declaração de Prestação de Serviços)
 * Migrado de nfse-php/src/Xml/DpsXmlBuilder.php
 *
 * Namespace: http://www.sped.fazenda.gov.br/nfse
 */

import type {
  DpsData,
  PrestadorData,
  TomadorData,
  EnderecoAtvEventoData,
  ServicoData,
  ValoresServicoData,
  TributacaoData,
  EnderecoData,
} from '../types/dtos.js'
import { escapeXml } from './escape.js'
import { normalizeCnpj } from '../utils/cpf-cnpj.js'

const NAMESPACE = 'http://www.sped.fazenda.gov.br/nfse'
const VERSAO = '1.02'

function fmt(value: number, decimals = 2): string {
  return value.toFixed(decimals)
}

function tag(name: string, value: string | number | undefined | null): string {
  if (value === undefined || value === null || value === '') return ''
  return `<${name}>${escapeXml(value)}</${name}>`
}

/**
 * Campo de um grupo: folha, subgrupo `[nome, campos]` ou função que devolve o XML
 * pronto. A ordem da lista é a ordem do `<xs:sequence>`.
 */
type Campo = string | [string, Campo[]] | ((v: Record<string, unknown>) => string)

function folha(nome: string, v: unknown): string {
  if (Array.isArray(v)) return v.map(i => folha(nome, i)).join('')
  return tag(nome, typeof v === 'number' && !nome.startsWith('qtd') ? fmt(v) : v as string | undefined)
}

/** Emite um grupo cujo DTO já tem os nomes do XSD. Arrays repetem o grupo; grupo vazio não sai. */
function grupo(nome: string, valor: unknown, campos: Campo[]): string {
  if (Array.isArray(valor)) return valor.map(v => grupo(nome, v, campos)).join('')
  if (!valor) return ''
  const v = valor as Record<string, unknown>
  const xml = campos.map(c =>
    typeof c === 'function' ? c(v) : typeof c === 'string' ? folha(c, v[c]) : grupo(c[0], v[c[0]], c[1]),
  ).join('')
  return xml && `<${nome}>${xml}</${nome}>`
}

// TCInfoAjusteBC
const CAMPOS_AJUSTE_BC: Campo[] = [
  'pAjusteBCISSQN', 'vAjusteBCISSQN',
  ['documentos', [['docAjusteBC', [
    'tpAjusteBC', 'xTpAjusteBC', 'vTotDoc', 'vAjusteAplic', 'dtEmiDoc', 'dtCompDoc',
    ['dFeNacional', ['tipoChaveDFe', 'xTipoChaveDFe', 'chaveDFe']],
    ['docFiscalOutro', ['cMunDocFiscal', 'nDocFiscal', 'xDocFiscal']],
    ['docOutro', ['nDoc', 'xDoc']],
    d => d.fornec ? buildPessoa('fornec', d.fornec as TomadorData) : '',
  ]]]],
  'vAjusteBCIBSCBSComExt',
]

// TCRTCInfoIBSCBS
const CAMPOS_IBSCBS: Campo[] = [
  'indFinal', 'cIndOp', 'tpOper',
  ['gRefNFSe', ['refNFSe']],
  'tpEnteGov',
  ['imovel', [
    'cMun',
    ['gLocacao', ['pCopropriedade', 'vTotOper', 'vDescIncondTot', 'vDescCondTot', 'dVencOrig']],
    ['gUnidImob', [
      'inscImobFisc', 'cCIB', ['end', ['CEP', 'xLgr', 'nro', 'xCpl', 'xBairro']],
      ['gAjusteBCLocImoveis', ['tpAjusteBCLocImoveis', 'xTpAjusteBCLocImoveis', 'vAjusteBCLocImoveis']],
    ]],
  ]],
  ['bensMoveis', ['cNCMBemMovel', 'xNCMBemMovel', 'qtdNCMBemMovel']],
  ['condominios', [
    'dVencOrig',
    ['gCobranca', [
      'tpCobranca', 'xTpCobranca', 'vCobranca',
      ['gDetCobranca', ['tpDetCobranca', 'xTpDetCobranca', 'vDetCobranca']],
    ]],
    ['gDesconto', ['tpDesconto', 'xTpDesconto', 'vDesconto']],
  ]],
  ['valores', [['trib', [
    'CST', 'cClassTrib',
    t => grupo('gIBSCBS', t, [
      'cCredPres', ['gTribRegular', ['CSTReg', 'cClassTribReg']], ['gDif', ['pDifUF', 'pDifMun', 'pDifCBS']],
    ]),
  ]]]],
]

function buildEndereco(end: EnderecoData): string {
  // TCEndereco (XSD): choice(endNac | endExt), seguido de xLgr, nro, xCpl, xBairro.
  const ext = end.exterior
  const endChoice = ext
    ? `<endExt>${
      tag('cPais', ext.cPais)
    }${tag('cEndPost', ext.cEndPost)
    }${tag('xCidade', ext.xCidade)
    }${tag('xEstProvReg', ext.xEstProvReg)
    }</endExt>`
    : `<endNac>${tag('cMun', end.cMun)}${tag('CEP', end.cep?.replace(/\D/g, ''))}</endNac>`
  return endChoice
    + tag('xLgr', end.xLgr)
    + tag('nro', end.nro)
    + tag('xCpl', end.xCpl)
    + tag('xBairro', end.xBairro)
}

function buildPrestador(prest: PrestadorData): string {
  const rt = prest.regimeTributario
  // regTrib é obrigatório em TCInfoPrestador; opSimpNac e regEspTrib são filhos
  // obrigatórios. Usamos defaults (1=Não Optante, 0=Nenhum) quando omitidos.
  const regTribXml = `<regTrib>${
    tag('opSimpNac', rt?.opSimpNac ?? 1)
  }${tag('regApTribSN', rt?.regApurSN)
  }${tag('regEspTrib', rt?.regEspTrib ?? 0)
  }</regTrib>`
  return `<prest>${
    tag('CNPJ', prest.cnpj && normalizeCnpj(prest.cnpj))
  }${tag('CPF', prest.cpf?.replace(/\D/g, ''))
  }${tag('NIF', prest.nif)
  }${tag('cNaoNIF', prest.codigoNaoNif)
  }${tag('CAEPF', prest.caepf)
  }${tag('IM', prest.inscricaoMunicipal)
  }${tag('xNome', prest.nome)
  }${prest.endereco ? `<end>${buildEndereco(prest.endereco)}</end>` : ''
  }${tag('fone', prest.telefone)
  }${tag('email', prest.email)
  }${regTribXml
  }</prest>`
}

/** TCInfoPessoa (toma, interm, fornec) e TCRTCInfoDest (dest, sem CAEPF nem IM). */
function buildPessoa(nome: string, p: TomadorData): string {
  return `<${nome}>${
    tag('CNPJ', p.cnpj && normalizeCnpj(p.cnpj))
  }${tag('CPF', p.cpf?.replace(/\D/g, ''))
  }${tag('NIF', p.nif)
  }${tag('cNaoNIF', p.codigoNaoNif)
  }${tag('CAEPF', p.caepf)
  }${tag('IM', p.inscricaoMunicipal)
  }${tag('xNome', p.nome)
  }${p.endereco ? `<end>${buildEndereco(p.endereco)}</end>` : ''
  }${tag('fone', p.telefone)
  }${tag('email', p.email)
  }</${nome}>`
}

/** TCEnderecoSimples e TCEnderObraEvento: choice(CEP | endExt sem cPais), xLgr, nro, xCpl?, xBairro. */
function buildEnderecoSimples(end: EnderecoAtvEventoData): string {
  return `<end>${
    end.exterior
      ? `<endExt>${
        tag('cEndPost', end.exterior.cEndPost)
      }${tag('xCidade', end.exterior.xCidade)
      }${tag('xEstProvReg', end.exterior.xEstProvReg)
      }</endExt>`
      : tag('CEP', end.cep?.replace(/\D/g, ''))
  }${tag('xLgr', end.xLgr)
  }${tag('nro', end.nro)
  }${tag('xCpl', end.xCpl)
  }${tag('xBairro', end.xBairro)
  }</end>`
}

function buildServico(serv: ServicoData): string {
  // TCInfoObra (XSD): inscImobFisc?, then choice(cObra | cCIB | end).
  // O elemento <art> não existe no schema — identificação de ART/RRT/DRT vai em <infoCompl><idDocTec>.
  const obra = serv.obra
  const obraXml = obra
    ? `<obra>${
      tag('inscImobFisc', obra.inscImobFisc)
    }${tag('cObra', obra.cObra)
    }${tag('cCIB', obra.cCIB)
    }${obra.endereco ? buildEnderecoSimples(obra.endereco) : ''
    }</obra>`
    : ''

  // TCAtvEvento (XSD): xNome, dtIni, dtFim, cMun?, choice(idAtvEvt | end).
  const atv = serv.atvEvento
  const atvEventoXml = atv
    ? `<atvEvento>${
      tag('xNome', atv.xNome)
    }${tag('dtIni', atv.dtIni)
    }${tag('dtFim', atv.dtFim)
    }${tag('cMun', atv.cMun)
    }${tag('idAtvEvt', atv.idAtvEvt)
    }${atv.endereco ? buildEnderecoSimples(atv.endereco) : ''
    }</atvEvento>`
    : ''

  // TCInfoCompl (XSD): idDocTec?, docRef?, xPed?, gItemPed?, xInfComp?
  const infoComplXml = grupo('infoCompl', serv.informacaoComplemento,
    ['idDocTec', 'docRef', 'xPed', ['gItemPed', ['xItemPed']], 'xInfComp'])

  // TCComExterior (XSD v1.02): mdPrestacao, vincPrest, tpMoeda, nFatura?, vFatura?,
  // mecAFComexP, mecAFComexT, movTempBens, nDUIMP?, nDUE?, mdic, nContCambio?
  // — emitido após <cServ>.
  const ce = serv.comercioExterior
  const comExtXml = ce
    ? `<comExt>${
      tag('mdPrestacao', ce.mdPrestacao)
    }${tag('vincPrest', ce.vincPrest)
    }${tag('tpMoeda', ce.tpMoeda)
    }${tag('nFatura', ce.nFatura)
    }${ce.vFatura !== undefined ? tag('vFatura', fmt(ce.vFatura)) : ''
    }${tag('mecAFComexP', ce.mecAFComexP)
    }${tag('mecAFComexT', ce.mecAFComexT)
    }${tag('movTempBens', ce.movTempBens)
    }${tag('nDUIMP', ce.nDUIMP)
    }${tag('nDUE', ce.nDUE)
    }${tag('mdic', ce.mdic)
    }${tag('nContCambio', ce.nContCambio)
    }</comExt>`
    : ''

  return `<serv><locPrest>${
    tag('cLocPrestacao', serv.localPrestacao.cLocPrestacao)
  }${tag('cPaisPrestacao', serv.localPrestacao.cPaisPrestacao)
  }</locPrest><cServ>${
    tag('cTribNac', serv.codigoServico.cServTribNac?.replace(/\D/g, ''))
  }${tag('cTribMun', serv.codigoServico.cServMun?.replace(/\D/g, ''))
  }${tag('cNBS', serv.codigoServico.cNBSPrinc?.replace(/\D/g, ''))
  }${tag('cIntContrib', serv.codigoServico.cIntContrib)
  }${tag('xDescServ', serv.xDescServ)
  }</cServ>${comExtXml}${obraXml}${atvEventoXml}${infoComplXml}</serv>`
}

function buildValores(val: ValoresServicoData, trib?: TributacaoData): string {
  const issqn = trib?.issqn
  const fed = trib?.federal

  // vDescCondIncond
  const descXml = (val.vDescIncondicionado !== undefined || val.vDescCondicionado !== undefined)
    ? `<vDescCondIncond>${tag('vDescIncond', val.vDescIncondicionado !== undefined ? fmt(val.vDescIncondicionado) : undefined)}${tag('vDescCond', val.vDescCondicionado !== undefined ? fmt(val.vDescCondicionado) : undefined)}</vDescCondIncond>`
    : ''

  // tribMun — obrigatório dentro de <trib>. tribISSQN e tpRetISSQN são obrigatórios;
  // usamos 1 (Operação tributável / Não retido) como fallback quando não informados.
  const exigSuspXml = issqn?.tipoSuspensao !== undefined
    ? `<exigSusp>${tag('tpSusp', issqn.tipoSuspensao)}${tag('nProcesso', issqn.numeroProcessoSuspensao)}</exigSusp>`
    : ''
  const tribMunXml = `<tribMun>${
    tag('tribISSQN', issqn?.tributacaoIssqn ?? 1)
  }${tag('cPaisResult', issqn?.paisResultado)
  }${tag('tpImunidade', issqn?.tipoImunidade)
  }${exigSuspXml
  }${grupo('BM', issqn?.beneficioMunicipal, ['nBM', 'vRedBCBM', 'pRedBCBM'])
  }${tag('tpRetISSQN', issqn?.tipoRetencaoIssqn ?? 1)
  }${issqn?.aliquota !== undefined ? tag('pAliq', fmt(issqn.aliquota * 100)) : ''
  }</tribMun>`

  // tribFed — opcional
  const tribFedXml = fed ? (() => {
    const piscofinXml = fed.cstPisCofins
      ? `<piscofins>${tag('CST', fed.cstPisCofins)}${fed.baseCalculoPisCofins !== undefined ? tag('vBCPisCofins', fmt(fed.baseCalculoPisCofins)) : ''}${fed.aliquotaPis !== undefined ? tag('pAliqPis', fmt(fed.aliquotaPis * 100)) : ''}${fed.aliquotaCofins !== undefined ? tag('pAliqCofins', fmt(fed.aliquotaCofins * 100)) : ''}${fed.valorPis !== undefined ? tag('vPis', fmt(fed.valorPis)) : ''}${fed.valorCofins !== undefined ? tag('vCofins', fmt(fed.valorCofins)) : ''}${tag('tpRetPisCofins', fed.tipoRetencaoPisCofins)}</piscofins>`
      : ''
    return `<tribFed>${piscofinXml}${fed.valorRetidoCp !== undefined ? tag('vRetCP', fmt(fed.valorRetidoCp)) : ''}${fed.valorRetidoIrrf !== undefined ? tag('vRetIRRF', fmt(fed.valorRetidoIrrf)) : ''}${fed.valorRetidoCsll !== undefined ? tag('vRetCSLL', fmt(fed.valorRetidoCsll)) : ''}</tribFed>`
  })() : ''

  // totTrib — obrigatório dentro de <trib>. XSD define choice entre 4 variantes;
  // quando nenhum dado é fornecido, cai no indTotTrib=0 (fixo por regra do schema).
  let totTribXml: string
  if (trib?.percentualTotalTributosSN !== undefined) {
    totTribXml = `<totTrib>${tag('pTotTribSN', fmt(trib.percentualTotalTributosSN))}</totTrib>`
  } else if (trib?.valorTotalTributosFederais !== undefined || trib?.valorTotalTributosEstaduais !== undefined || trib?.valorTotalTributosMunicipais !== undefined) {
    totTribXml = `<totTrib><vTotTrib>${tag('vTotTribFed', trib.valorTotalTributosFederais !== undefined ? fmt(trib.valorTotalTributosFederais) : undefined)}${tag('vTotTribEst', trib.valorTotalTributosEstaduais !== undefined ? fmt(trib.valorTotalTributosEstaduais) : undefined)}${tag('vTotTribMun', trib.valorTotalTributosMunicipais !== undefined ? fmt(trib.valorTotalTributosMunicipais) : undefined)}</vTotTrib></totTrib>`
  } else if (trib?.percentualTotalTributosFederais !== undefined || trib?.percentualTotalTributosEstaduais !== undefined || trib?.percentualTotalTributosMunicipais !== undefined) {
    totTribXml = `<totTrib><pTotTrib>${tag('pTotTribFed', fmt(trib.percentualTotalTributosFederais ?? 0))}${tag('pTotTribEst', fmt(trib.percentualTotalTributosEstaduais ?? 0))}${tag('pTotTribMun', fmt(trib.percentualTotalTributosMunicipais ?? 0))}</pTotTrib></totTrib>`
  } else {
    totTribXml = `<totTrib>${tag('indTotTrib', trib?.indicadorTotalTributos ?? 0)}</totTrib>`
  }

  const tribXml = `<trib>${tribMunXml}${tribFedXml}${totTribXml}</trib>`

  return `<valores><vServPrest>${val.vReceb !== undefined ? tag('vReceb', fmt(val.vReceb)) : ''}${tag('vServ', fmt(val.vServico))}</vServPrest>${descXml}${grupo('vAjusteBC', val.vAjusteBC, CAMPOS_AJUSTE_BC)}${tribXml}</valores>`
}

/**
 * Constrói o XML do DPS (sem assinatura) conforme XSD v1.02.
 * O resultado deve ser assinado pelo XmlSigner antes de ser enviado.
 */
export function buildDpsXml(dps: DpsData): string {
  const inf = dps.infDps
  const versao = dps.versao ?? VERSAO

  // Ordem dos elementos conforme TCInfDPS no XSD v1.02:
  // tpAmb, dhEmi, verAplic, serie, nDPS, dCompet, tpEmit,
  // cMotivoEmisTI?, finNFSe, chNFSeRej?, cLocEmi, subst?, prest, toma?,
  // indDest, dest?, interm?, serv, valores, IBSCBS?
  return `<?xml version="1.0" encoding="UTF-8"?><DPS xmlns="${NAMESPACE}" versao="${versao}"><infDPS Id="${inf.id}">${
    tag('tpAmb', inf.tipoAmbiente)
  }${tag('dhEmi', inf.dataEmissao)
  }${tag('verAplic', inf.versaoAplicativo ?? '1.01')
  }${tag('serie', inf.serie)
  }${tag('nDPS', inf.numeroDps)
  }${tag('dCompet', inf.dataCompetencia)
  }${tag('tpEmit', inf.tipoEmitente)
  }${inf.motivoEmissao !== undefined ? tag('cMotivoEmisTI', inf.motivoEmissao) : ''
  }${tag('finNFSe', inf.finNFSe ?? '0')
  }${inf.chaveNfseRejeitada ? tag('chNFSeRej', inf.chaveNfseRejeitada) : ''
  }${tag('cLocEmi', inf.codigoLocalEmissao)
  }${grupo('subst', inf.substituicao, ['chSubstda', 'cMotivo', 'xMotivo'])
  }${buildPrestador(inf.prestador)
  }${inf.tomador ? buildPessoa('toma', inf.tomador) : ''
  }${tag('indDest', inf.indDest ?? (inf.destinatario ? '1' : '0'))
  }${inf.destinatario ? buildPessoa('dest', inf.destinatario) : ''
  }${inf.intermediario ? buildPessoa('interm', inf.intermediario) : ''
  }${buildServico(inf.servico)
  }${buildValores(inf.valores, inf.tributacao)
  }${grupo('IBSCBS', inf.ibsCbs, CAMPOS_IBSCBS)
  }</infDPS></DPS>`
}
