/**
 * Inverso do `buildDpsXml`: lê a DPS de um XML e devolve o `DpsData`.
 * Serve de base para emitir uma nota nova a partir de uma existente.
 */

import type { DpsData } from '../types/dtos.js'
import { ModoPrestacaoComExt } from '../types/enums.js'
import { buildDpsXml } from './dps-builder.js'
import { arvore, xmlParser } from './nfse-parser.js'

// biome-ignore lint/suspicious/noExplicitAny: árvore crua do XML; o formato é garantido pelo validateDps
type No = any

const num = (v: No) => (v === undefined || v === '' ? undefined : Number(v))
/** O DTO usa fração (`0.05`) e o XML, percentual (`5.00`). */
const pct = (v: No) => (v === undefined || v === '' ? undefined : Number((Number(v) / 100).toFixed(6)))
const grupo = (v: No): No => arvore(v, '', pessoa)

const enderecoSimples = (e: No) => e && { cep: e.CEP, exterior: e.endExt, xLgr: e.xLgr, nro: e.nro, xCpl: e.xCpl, xBairro: e.xBairro }
const endereco = (e: No) => e && { ...enderecoSimples(e), cMun: e.endNac?.cMun, cep: e.endNac?.CEP }

function pessoa(p: No): No {
  return p && {
    cnpj: p.CNPJ, cpf: p.CPF, nif: p.NIF, codigoNaoNif: p.cNaoNIF, caepf: p.CAEPF, inscricaoMunicipal: p.IM,
    nome: p.xNome, endereco: endereco(p.end), telefone: p.fone, email: p.email,
  }
}

function lerDps(xml: string): No {
  const doc: No = xmlParser.parse(xml)
  const dps = doc.NFSe?.infNFSe?.DPS ?? doc.DPS
  if (!dps?.infDPS) throw new Error('O XML não tem o grupo DPS/infDPS de uma NFS-e nacional.')
  return dps
}

/** Campos preenchidos, como `campo=valor`, sem a posição, que mudou da 1.01 para a 1.02. */
function folhas(v: No, nome = ''): string[] {
  if (Array.isArray(v)) return v.flatMap(i => folhas(i, nome))
  if (v && typeof v === 'object') return Object.entries(v).filter(([k]) => !k.startsWith('@_')).flatMap(([k, f]) => folhas(f, k))
  return v === undefined || v === '' ? [] : [`${nome}=${/^[vp][A-Z]/.test(nome) ? Number(v) : v}`]
}

/**
 * Campos da DPS original que `parseDpsData` não leva para a nova, como `campo=valor`.
 * São os extintos ou alterados na 1.02 (ex.: `vServMoeda`, `vDR`). Confira antes de emitir
 * uma cópia: uma dedução perdida muda o imposto.
 *
 * @throws {Error} Nos mesmos casos de `parseDpsData`, inclusive `mdPrestacao` 3 da 1.01.
 */
export function camposPerdidos(xml: string): string[] {
  const novos = folhas(lerDps(buildDpsXml(parseDpsData(xml))).infDPS)
  return folhas(lerDps(xml).infDPS).filter(campo => {
    const posicao = novos.indexOf(campo)
    if (posicao >= 0) novos.splice(posicao, 1)
    return posicao < 0
  })
}

/**
 * Lê a DPS de uma NFS-e (ou de uma DPS avulsa) e devolve o `DpsData` correspondente.
 *
 * Aceita os layouts 1.01 e 1.02 e converte para o 1.02. Para emitir uma cópia, troque
 * `id`, `numeroDps`, `serie`, `dataEmissao`, `dataCompetencia` e `tipoAmbiente`, e remova
 * `substituicao` e `chaveNfseRejeitada`. Veja também `camposPerdidos`.
 *
 * @throws {Error} Se o XML não tiver DPS, ou se usar um `mdPrestacao` extinto na 1.02.
 */
export function parseDpsData(xml: string): DpsData {
  const dps = lerDps(xml)
  const i = dps.infDPS
  const { serv: s, valores: v, prest } = i
  const rtc = i.IBSCBS

  return {
    infDps: {
      id: i['@_Id'], tipoAmbiente: num(i.tpAmb), dataEmissao: i.dhEmi, versaoAplicativo: i.verAplic,
      serie: i.serie, numeroDps: i.nDPS, dataCompetencia: i.dCompet, tipoEmitente: num(i.tpEmit),
      codigoLocalEmissao: i.cLocEmi, motivoEmissao: num(i.cMotivoEmisTI), chaveNfseRejeitada: i.chNFSeRej,
      // Na 1.01, finNFSe, indDest e dest ficavam dentro de IBSCBS.
      finNFSe: i.finNFSe ?? rtc?.finNFSe,
      indDest: i.indDest ?? rtc?.indDest,
      destinatario: pessoa(i.dest ?? rtc?.dest),
      substituicao: i.subst,
      prestador: {
        ...pessoa(prest),
        regimeTributario: {
          opSimpNac: num(prest.regTrib?.opSimpNac), regApurSN: num(prest.regTrib?.regApTribSN), regEspTrib: num(prest.regTrib?.regEspTrib),
        },
      },
      tomador: pessoa(i.toma),
      intermediario: pessoa(i.interm),
      servico: {
        localPrestacao: { cLocPrestacao: s.locPrest?.cLocPrestacao, cPaisPrestacao: s.locPrest?.cPaisPrestacao },
        codigoServico: { cServTribNac: s.cServ.cTribNac, cServMun: s.cServ.cTribMun, cNBSPrinc: s.cServ.cNBS, cIntContrib: s.cServ.cIntContrib },
        xDescServ: s.cServ.xDescServ,
        comercioExterior: comercioExterior(s.comExt, dps['@_versao']),
        obra: s.obra && { inscImobFisc: s.obra.inscImobFisc, cObra: s.obra.cObra, cCIB: s.obra.cCIB, endereco: enderecoSimples(s.obra.end) },
        atvEvento: atividadeEvento(s.atvEvento),
        informacaoComplemento: grupo(s.infoCompl),
      },
      valores: {
        vServico: num(v.vServPrest.vServ), vReceb: num(v.vServPrest.vReceb),
        vDescIncondicionado: num(v.vDescCondIncond?.vDescIncond), vDescCondicionado: num(v.vDescCondIncond?.vDescCond),
        vAjusteBC: grupo(v.vAjusteBC),
      },
      tributacao: tributacao(v.trib),
      ibsCbs: ibsCbs(rtc),
    },
  } as DpsData
}

function atividadeEvento(a: No): No {
  if (!a) return undefined
  const { end, ...resto } = a
  return { ...resto, endereco: enderecoSimples(end) }
}

/** A 1.02 extinguiu o modo 3 (presença comercial) e renumerou o 4 (movimento temporário) para 3. */
function comercioExterior(c: No, versao: string | undefined): No {
  const novo = grupo(c)
  if (!novo || versao !== '1.01') return novo
  if (c.mdPrestacao === '3') throw new Error('mdPrestacao 3 (presença comercial no exterior) não existe mais no layout 1.02.')
  if (c.mdPrestacao === '4') novo.mdPrestacao = ModoPrestacaoComExt.MovimentoTemporarioPessoasFisicas
  return novo
}

function tributacao(trib: No = {}): No {
  const { tribMun: m = {}, tribFed: f, totTrib: t = {} } = trib
  const pc = f?.piscofins ?? {}
  return {
    issqn: {
      tributacaoIssqn: num(m.tribISSQN), paisResultado: m.cPaisResult, tipoImunidade: num(m.tpImunidade),
      tipoSuspensao: num(m.exigSusp?.tpSusp), numeroProcessoSuspensao: m.exigSusp?.nProcesso,
      beneficioMunicipal: grupo(m.BM), tipoRetencaoIssqn: num(m.tpRetISSQN), aliquota: pct(m.pAliq),
    },
    federal: f && {
      cstPisCofins: pc.CST, baseCalculoPisCofins: num(pc.vBCPisCofins), aliquotaPis: pct(pc.pAliqPis), aliquotaCofins: pct(pc.pAliqCofins),
      valorPis: num(pc.vPis), valorCofins: num(pc.vCofins), tipoRetencaoPisCofins: num(pc.tpRetPisCofins),
      valorRetidoCp: num(f.vRetCP), valorRetidoIrrf: num(f.vRetIRRF), valorRetidoCsll: num(f.vRetCSLL),
    },
    percentualTotalTributosSN: num(t.pTotTribSN),
    valorTotalTributosFederais: num(t.vTotTrib?.vTotTribFed), valorTotalTributosEstaduais: num(t.vTotTrib?.vTotTribEst), valorTotalTributosMunicipais: num(t.vTotTrib?.vTotTribMun),
    percentualTotalTributosFederais: num(t.pTotTrib?.pTotTribFed), percentualTotalTributosEstaduais: num(t.pTotTrib?.pTotTribEst), percentualTotalTributosMunicipais: num(t.pTotTrib?.pTotTribMun),
    indicadorTotalTributos: num(t.indTotTrib),
  }
}

function ibsCbs(i: No): No {
  if (!i) return undefined
  const { finNFSe, indDest, dest, valores, ...resto } = i
  // Na 1.01, CST e cClassTrib ficavam dentro de gIBSCBS.
  const { gIBSCBS, ...trib } = valores?.trib ?? {}
  return { ...grupo(resto), valores: { trib: grupo({ ...gIBSCBS, ...trib }) } }
}
