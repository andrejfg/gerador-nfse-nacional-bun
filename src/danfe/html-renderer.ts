/**
 * Renderizador HTML do DANFSe v2.1 e do DANFSe Especial v1.0 (NT SE/CGNFS-e nº 008, v1.03.01)
 */

import { readFileSync, existsSync } from 'node:fs'
import { extname, join } from 'node:path'
import QRCode from 'qrcode'
import type { NfseSchema, EnderNacSchema, TomadorSchema } from '../xml/nfse-parser.js'
import { isCnpj, formatCnpj, formatCpf, formatTelefone } from '../utils/cpf-cnpj.js'
import { DanfeEnvironment } from '../types/enums.js'

const EMITENTE: Record<number, string> = { 1: 'Prestador', 2: 'Tomador', 3: 'Intermediário' }

const SITUACAO: Record<string, string> = {
  '100': 'NFS-e Gerada', '101': 'NFS-e de Substituição Gerada',
  '102': 'NFS-e de Decisão Judicial', '103': 'NFS-e Avulsa', '107': 'NFS-e MEI',
}

const SIMPLES_NACIONAL: Record<number, string> = {
  1: 'Não Optante',
  2: 'Optante - Microempreendedor Individual (MEI)',
  3: 'Optante - Microempresa ou Empresa de Pequeno Porte (ME/EPP)',
}

const REGIME_APUR_SN: Record<number, string> = {
  1: 'Regime de apuração dos tributos federais e municipal pelo SN',
  2: 'Regime de apuração dos tributos federais pelo SN e ISSQN por fora do SN',
  3: 'Regime de apuração dos tributos federais e municipal por fora do SN',
}

const REGIME_ESP_TRIB: Record<number, string> = {
  0: 'Nenhum', 1: 'Cooperativa', 2: 'Estimativa',
  3: 'Microempresa Municipal', 4: 'Notário ou Registrador',
  5: 'Profissional Autônomo', 6: 'Sociedade de Profissionais', 9: 'Outros',
}

const TRIB_ISSQN: Record<string, string> = {
  '1': 'Operação Tributável', '2': 'Imunidade', '3': 'Exportação de Serviço', '4': 'Não Incidência',
}

const RET_ISSQN: Record<string, string> = {
  '1': 'Não Retido', '2': 'Retido pelo Tomador', '3': 'Retido pelo Intermediário',
}

const MOTIVO_NAO_NIF: Record<string, string> = {
  '0': 'Sem NIF (não informado na nota de origem)',
  '1': 'Sem NIF (dispensado)',
  '2': 'Sem NIF (não exigido)',
}

const TP_IMUNIDADE: Record<string, string> = {
  '0': 'Imunidade (tipo não informado)', '1': 'Patrimônio, renda ou serviços, uns dos outros',
  '2': 'Templos de qualquer culto', '3': 'Partidos políticos, entidades sindicais, educação e assistência',
  '4': 'Livros, jornais, periódicos e o papel destinado a sua impressão', '5': 'Fonogramas e videofonogramas musicais',
}

const SUSPENSAO: Record<string, string> = {
  '1': 'Exigibilidade Suspensa por Decisão Judicial', '2': 'Exigibilidade Suspensa por Processo Administrativo',
}

const TIPO_BM: Record<string, string> = {
  '1': 'Isenção', '2': 'Redução da BC em %', '3': 'Redução da BC em R$', '4': 'Alíquota Diferenciada',
}

const TIPO_COBRANCA: Record<string, string> = {
  '01': 'Condomínio Ordinário', '02': 'Condomínio Privativo', '03': 'Fundo de Promoção e Propaganda (FPP)',
  '04': 'Impostos e Taxas', '05': 'Fundo de Reserva', '99': 'Outra Cobrança',
}

const TIPO_DESCONTO: Record<string, string> = { '1': 'Desconto Incondicionado', '2': 'Desconto Condicionado' }

const RET_PIS_COFINS = [
  'PIS/COFINS/CSLL Não Retidos', 'PIS/COFINS Retido', 'PIS/COFINS Não Retido', 'PIS/COFINS/CSLL Retidos',
  'PIS/COFINS Retidos, CSLL Não Retido', 'PIS Retido, COFINS/CSLL Não Retido', 'COFINS Retido, PIS/CSLL Não Retido',
  'PIS Não Retido, COFINS/CSLL Retidos', 'PIS/COFINS Não Retidos, CSLL Retido', 'COFINS Não Retido, PIS/CSLL Retidos',
]

// bun build gera dist/index.js (bundle único) — __dirname aponta para dist/ → ../assets
// em testes (src/danfe/) → ../../assets; tenta o mais próximo, cai no outro se não existir
const _distAssets = join(__dirname, '../assets')
const ASSETS_DIR = existsSync(_distAssets) ? _distAssets : join(__dirname, '../../assets')
const TEMPLATE_PATH = join(ASSETS_DIR, 'templates/danfe.html')
const TEMPLATE_ESPECIAL_PATH = join(ASSETS_DIR, 'templates/danfe-especial.html')
const LOGO_PATH = join(ASSETS_DIR, 'nfse-logo.png')
const MUNICIPIOS_CSV = join(ASSETS_DIR, 'municipios.csv')

export interface DanfeOptions {
  /** Template HTML próprio, no lugar dos dois modelos oficiais (DANFSe e DANFSe Especial). */
  templatePath?: string
  /** Imagem do cabeçalho (PNG, JPG ou SVG). Padrão: logomarca da NFS-e, exigida pela NT 008. */
  logoPath?: string
  /** Marca d'água "SUBSTITUÍDA" (NT 008, item 2.5.2). */
  isSubstituted?: boolean
  /** Texto exibido na marca d'água quando isPreview=true. Padrão: 'SEM VALOR FISCAL'. */
  watermarkText?: string
  /** Quando true, sobrepõe uma marca d'água no documento renderizado. */
  isPreview?: boolean
}

export interface DanfeWarning {
  code: string
  message: string
  field?: string
}

export interface DanfeRenderResult {
  html: string
  warnings: DanfeWarning[]
  environment: DanfeEnvironment
}

let municipioCache: Map<string, { nome: string; uf: string }> | null = null

function loadMunicipios(): Map<string, { nome: string; uf: string }> {
  if (municipioCache) return municipioCache
  municipioCache = new Map()
  try {
    const lines = readFileSync(MUNICIPIOS_CSV, 'utf-8').split('\n').slice(1)
    for (const line of lines) {
      const [cod, nome, uf] = line.split(';')
      if (cod && nome) municipioCache.set(cod.trim(), { nome: nome.trim(), uf: (uf ?? '').trim() })
    }
  } catch { /* CSV não obrigatório */ }
  return municipioCache
}

function getMunicipio(codIbge: string) {
  return loadMunicipios().get(codIbge.padStart(7, '0'))
}

function fmt(value: number): string {
  return value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

/** Campo ausente vira "-" (NT 008, nota 14). */
const dinheiro = (v?: number): string => v === undefined ? '-' : `R$ ${fmt(v)}`
const pct = (v?: number): string => v === undefined ? '-' : `${fmt(v)} %`
const juntar = (...partes: (string | undefined)[]): string => partes.map(p => p || '-').join(' / ')
const cortar = (texto: string, max: number): string => texto.length > max ? `${texto.slice(0, max)}...` : texto

/** Data e hora como estão no XML: converter para o fuso da máquina mudaria o documento. */
function fmtData(iso?: string): string {
  const [, ano, mes, dia, hora] = iso?.match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}:\d{2}:\d{2}))?/) ?? []
  return ano ? `${dia}/${mes}/${ano}${hora ? ` ${hora}` : ''}` : '-'
}

function h(value: string | undefined | null): string {
  return (value || '-')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

// Endereço sem município e CEP (exibidos como campos separados no template)
function fmtEnderecoSemMunCep(end?: EnderNacSchema): string {
  if (!end) return '-'
  const parts: string[] = []
  if (end.xLgr) parts.push(end.xLgr)
  if (end.nro) parts.push(end.nro)
  if (end.xCpl) parts.push(end.xCpl)
  if (end.xBairro) parts.push(end.xBairro)
  return parts.join(', ') || '-'
}

function fmtDoc(cnpj: string, cpf: string, nif = '', cNaoNIF = ''): string {
  if (isCnpj(cnpj)) return formatCnpj(cnpj)
  if (cpf.replace(/\D/g, '').length === 11) return formatCpf(cpf)
  // Tomador estrangeiro: NIF não tem máscara fixa — exibe como veio
  if (nif) return nif
  // Tomador estrangeiro sem NIF: exibe o motivo (cNaoNIF)
  if (cNaoNIF) return MOTIVO_NAO_NIF[cNaoNIF] ?? cNaoNIF
  return '-'
}

const MASCARA_CEP = [/^(\d{2})(\d{3})(\d{3})$/, '$1.$2-$3'] as const

function nomeMunicipio(cMun?: string): string | undefined {
  const m = cMun ? getMunicipio(cMun) : undefined
  return m && `${m.nome} / ${m.uf}`
}

/** Campos `<PREFIXO>_*` de prestador, tomador, destinatário e intermediário. */
function camposPessoa(prefixo: string, p?: TomadorSchema): Record<string, string> {
  const end = p?.enderNac
  return Object.fromEntries(Object.entries({
    CNPJ: fmtDoc(p?.CNPJ ?? '', p?.CPF ?? '', p?.NIF, p?.cNaoNIF),
    IM: p?.IM,
    FONE: p?.fone && formatTelefone(p.fone),
    XNOME: p?.xNome && cortar(p.xNome, 77),
    MUNICIPIO: nomeMunicipio(end?.cMun) ?? end?.xCidade,
    CEP: end?.cEndPost ? `${end.cEndPost} (ext)` : juntar(end?.cMun, end?.CEP.replace(...MASCARA_CEP)),
    ENDERECO: cortar(fmtEnderecoSemMunCep(end), 77),
    EMAIL: p?.email,
  }).map(([k, v]) => [`${prefixo}_${k}`, h(v)]))
}

function buildWatermarkHtml(text: string): string {
  return `
<style>
  .danfe-preview-watermark {
    position: fixed; top: 0; left: 0; width: 100%; height: 100%;
    display: flex; align-items: center; justify-content: center;
    pointer-events: none; z-index: 9999; overflow: hidden;
  }
  .danfe-preview-watermark span {
    display: block;
    font-size: 60px; font-weight: 900; letter-spacing: 0.05em;
    color: rgba(200, 0, 0, 0.13);
    transform: rotate(-40deg);
    white-space: nowrap; text-transform: uppercase;
    font-family: Arial, sans-serif;
    line-height: 1;
  }
  @media print {
    .danfe-preview-watermark { position: fixed; }
  }
</style>
<div class="danfe-preview-watermark"><span>${text}</span></div>`
}

function injectWatermark(html: string, text: string): string {
  const watermark = buildWatermarkHtml(text)
  const closeBody = html.lastIndexOf('</body>')
  if (closeBody !== -1) return html.slice(0, closeBody) + watermark + html.slice(closeBody)
  return html + watermark
}

function applyConditionals(html: string, flags: Record<string, boolean>): string {
  let result = html
  for (const [key, show] of Object.entries(flags)) {
    const begin = `{{${key}:BEGIN}}`
    const end = `{{${key}:END}}`
    const bi = result.indexOf(begin)
    const ei = result.indexOf(end)
    if (bi === -1 || ei === -1) continue
    if (show) { result = result.replace(begin, '').replace(end, '') }
    else { result = result.slice(0, bi) + result.slice(ei + end.length) }
  }
  return result
}

/**
 * Monta a URL de consulta pública embutida no QR Code da DANF-Se.
 * O host varia por ambiente: produção (`tpAmb === 1`) usa nfse.gov.br;
 * homologação (produção restrita) usa producaorestrita.nfse.gov.br.
 */
export function buildQrUrl(chNFSe: string, tpAmb?: number | string): string {
  const isProd = String(tpAmb ?? 1) === '1'
  const host = isProd ? 'https://www.nfse.gov.br' : 'https://www.producaorestrita.nfse.gov.br'
  return chNFSe ? `${host}/ConsultaPublica/?tpc=1&chave=${chNFSe}` : host
}

/** Um registro por linha; passando do limite, a linha seguinte traz "(...)" (NT 008, item 3.4.1, notas 5 e 6). */
function linhas<T>(itens: T[] | undefined, max: number, campo: (item: T) => string | undefined): string {
  const visiveis = (itens ?? []).slice(0, max).map(item => h(cortar(campo(item) ?? '', 77)))
  return [...visiveis, ...(itens && itens.length > max ? ['(...)'] : [])].join('<br>') || '-'
}

type InfDps = NonNullable<NonNullable<NfseSchema['infNFSe']>['DPS']>['infDPS']

/** Imóvel tem bloco próprio no DANFSe Especial; obra, evento e uso municipal não se aplicam a ele. */
const FORA_DO_ESPECIAL = /^(Inf\.|Insc\.|Cod\.)/

/** Informações complementares na ordem da NT 008; só `xInfComp` é cortado para caber em 2000 caracteres. */
function infComplementares(dps: InfDps | undefined, xOutInf: string, especial: boolean): string {
  const { serv, subst, IBSCBS } = dps ?? {}
  const obra = serv?.obra
  const unidades = IBSCBS?.imovel?.gUnidImob ?? []
  const lista = (valores: (string | undefined)[]) => valores.filter(Boolean).join(', ')
  const demais = ([
    ['NFS-e Subst.', subst?.chSubstda],
    ['Doc. Ref.', serv?.docRef],
    ['Inf. Obra - Cód. Obra', obra?.cObra],
    ['Inf. Obra - CIB', obra?.cCIB],
    ['Inf. Obra - CEP', obra?.end?.CEP],
    ['Inf. Obra - CEP Ext.', obra?.end?.endExt?.cEndPost],
    ['Inf. Imóvel - CIB', lista(unidades.map(u => u.cCIB))],
    ['Inf. Imóvel - CEP', lista(unidades.map(u => u.end?.CEP))],
    ['Insc. Imob.', lista([obra?.inscImobFisc, ...unidades.map(u => u.inscImobFisc)])],
    ['Cod. Evt.', serv?.atvEvento?.idAtvEvt],
    ['Doc. Tec.', serv?.idDocTec],
    ['Núm. Ped.', serv?.xPed],
    ['Item Ped.', lista(serv?.gItemPed?.xItemPed ?? [])],
    ['Inf. A. T. Mun.', xOutInf],
  ] as const).filter(([k, v]) => v && !(especial && FORA_DO_ESPECIAL.test(k))).map(([k, v]) => `${k}: ${v}`).join(' | ')
  const livre = serv?.xInfComp ? `Inf. Cont.: ${serv.xInfComp}` : ''
  const texto = [cortar(livre, Math.max(0, 1991 - demais.length)), demais].filter(Boolean).join(' | ')
  return cortar(texto, 1997)
}

function totaisTributos(v: InfDps['valores']): string {
  if (v?.pTotTribSN !== undefined) return `Alíquota no Simples Nacional: ${pct(v.pTotTribSN)}`
  const valores = v?.vTotTrib
    ? [v.vTotTrib.vTotTribFed, v.vTotTrib.vTotTribEst, v.vTotTrib.vTotTribMun].map(dinheiro)
    : [v?.pTotTribFed, v?.pTotTribEst, v?.pTotTribMun].map(p => pct(v?.indTotTrib ? undefined : p))
  return `Totais Aproximados dos Tributos cfe. Lei nº 12.741/2012: Federais: ${valores[0]}; Estaduais: ${valores[1]}; Municipais: ${valores[2]}`
}

export async function renderDanfseHtml(
  schema: NfseSchema,
  isCancelled = false,
  options: DanfeOptions = {}
): Promise<DanfeRenderResult> {
  const warnings: DanfeWarning[] = []
  const inf = schema.infNFSe
  if (!inf) throw new Error('NFS-e inválida: infNFSe não encontrado')

  const { emit, valores: val, IBSCBS: ibs } = inf
  const dps = inf.DPS?.infDPS
  const dpsVal = dps?.valores
  const serv = dps?.serv

  // Quem emite não repete nome e endereço na DPS: a SEFIN os devolve em `emit`.
  const tpEmit = dps?.tpEmit || 1
  const comEmit = (p: TomadorSchema | undefined, papel: number): TomadorSchema | undefined => {
    if (tpEmit !== papel || !emit) return p
    return {
      CNPJ: emit.CNPJ || p?.CNPJ || '', CPF: emit.CPF || p?.CPF || '', NIF: p?.NIF ?? '', cNaoNIF: p?.cNaoNIF ?? '',
      IM: emit.IM || p?.IM || '', xNome: emit.xNome || p?.xNome || '', enderNac: emit.enderNac ?? p?.enderNac,
      fone: emit.fone || p?.fone || '', email: emit.email || p?.email || '',
    }
  }
  const prest = comEmit(dps?.prest, 1)
  const toma = comEmit(dps?.toma, 2)
  const interm = comEmit(dps?.interm, 3)
  const identificado = (p?: TomadorSchema) => !!(p?.CNPJ || p?.CPF || p?.NIF || p?.cNaoNIF || p?.xNome)
  const regTrib = dps?.prest?.regTrib ?? emit?.regTrib

  const chNFSe = inf.chNFSe ?? ''
  const qrImg = await QRCode.toDataURL(buildQrUrl(chNFSe, dps?.tpAmb), { width: 240, margin: 0 }).catch(() => '')
  const logoPath = options.logoPath ?? LOGO_PATH
  const logoMime = { '.svg': 'svg+xml', '.jpg': 'jpeg', '.jpeg': 'jpeg' }[extname(logoPath).toLowerCase()] ?? 'png'

  const vServ = dpsVal?.vServ || val?.vServico || 0
  const vPis = dpsVal?.vPis || val?.PIS || 0
  const vCofins = dpsVal?.vCofins || val?.COFINS || 0
  const vRetCSLL = dpsVal?.vRetCSLL || val?.CSLL || 0
  const vDescIncond = dpsVal?.vDescIncond || val?.vDescIncondicionado || 0
  const ajuste = dpsVal?.vAjusteBC
  const vAjustesISSQN = (ajuste?.vAjusteBCISSQN ?? 0) + (val?.vCalcDR ?? 0) || dpsVal?.vDR || 0
  const pisCofinsRetido = dpsVal?.tpRetPisCofins === '1'
  const semZero = (v?: number) => dinheiro(v || undefined)

  const cTribNac = serv?.cTribNac ?? ''
  const cTribNacFmt = cTribNac.slice(0, 6).replace(/^(\d{2})(\d{2})(\d{2})$/, '$1.$2.$3')
  // Novos fatos geradores do IBS/CBS (RN E0309). O 99.01 segue no modelo padrão.
  const especial = /^990[2-5]/.test(cTribNac)

  const declarado = dps?.IBSCBS
  const { uf, mun, fed } = ibs?.valores ?? {}
  // O sinal some no DANFSe mesmo quando o ajuste do comércio exterior deixa a soma negativa.
  const vAjustesIBSCBS = Math.abs(
    vDescIncond + (ibs?.valores?.vCalcAjusteBCIBSCBS ?? 0) + (ibs?.valores?.vCalcAjusteBCLocImoveis ?? 0) + (val?.vISSQN ?? 0) + vPis + vCofins + (ajuste?.vAjusteBCIBSCBSComExt ?? 0),
  )

  const imovel = declarado?.imovel
  const unidades = imovel?.gUnidImob
  const bens = declarado?.bensMoveis
  const condominios = declarado?.condominios
  const municipioEmissor = nomeMunicipio(emit?.enderNac?.cMun || dps?.cLocEmi)?.replace(' / ', ' - ')
  const retPisCofins = RET_PIS_COFINS[Number(dpsVal?.tpRetPisCofins || Number.NaN)]

  const campos: Record<string, string> = {
    LOGO_IMG: `<img src="data:image/${logoMime};base64,${readFileSync(logoPath, 'base64')}" alt="NFS-e">`,
    CHAVE_NFSE: h(chNFSe),
    QRCODE_IMG: qrImg ? `<img src="${qrImg}" alt="QR Code">` : '',
    MUN_HEADER: h(municipioEmissor ?? inf.xLocEmi),
    NFSE_AMBGER: h(String(inf.ambGer || '')),
    NFSE_TPAMB: h(String(dps?.tpAmb || '')),
    NFSE_NUMERO: h(inf.nNFSe),
    NFSE_NDFSE: h(inf.nDFSe),
    NFSE_COMPETENCIA: h(fmtData(dps?.dCompet)),
    NFSE_DH_PROC: h(fmtData(inf.dhProc)),
    NFSE_DH_EMI: h(fmtData(dps?.dhEmi)),
    NFSE_EMITENTE: h(EMITENTE[tpEmit]),
    NFSE_SITUACAO: h(SITUACAO[inf.cStat]),
    NFSE_FINALIDADE: h(dps?.finNFSe === '0' ? 'NFS-e regular' : dps?.finNFSe),
    DPS_NUMERO: h(dps?.nDPS),
    DPS_SERIE: h(dps?.serie),

    ...camposPessoa('PREST', prest),
    ...camposPessoa('TOMA', toma),
    ...camposPessoa('DEST', dps?.dest),
    ...camposPessoa('INTERM', interm),
    PREST_XFANT: h(emit?.xFant),
    PREST_SIMPNAC: h(SIMPLES_NACIONAL[regTrib?.opSimpNac ?? 0]),
    PREST_REGAPUR: h(REGIME_APUR_SN[regTrib?.regApurSN ?? 0]),

    SERVICO_CTRIBNAC: h(juntar(cTribNacFmt, serv?.cServMun)),
    SERVICO_XTRIB: h(cortar(inf.xTribMun || inf.xTribNac || '', 167)),
    SERVICO_XNS: h((serv?.cNBS ?? '').replace(/^(\d)(\d{4})(\d{2})(\d{2})$/, '$1.$2.$3.$4')),
    SERVICO_LOCAL: h(`${nomeMunicipio(serv?.cLocPrestacao) ?? juntar(inf.xLocPrestacao, '')} / ${serv?.cPaisPrestacao || '-'}`),
    SERVICO_DESCRICAO: h(cortar(serv?.xDescServ ?? '', 1297)).replace(/\r?\n/g, '<br>'),

    OPERACAO_CTRIBNAC: h(cTribNacFmt),
    OPERACAO_XTRIBNAC: h(cortar(inf.xTribNac, 77)),
    OPERACAO_XNBS: h(cortar(inf.xNBS, 77)),
    IMOVEIS_MUNICIPIO: h(juntar(imovel?.cMun, nomeMunicipio(imovel?.cMun))),
    IMOVEIS_VENCIMENTO: h(fmtData(imovel?.gLocacao?.dVencOrig)),
    IMOVEIS_PCOPROPRIEDADE: h(pct(imovel?.gLocacao?.pCopropriedade)),
    IMOVEIS_VTOTAL: h(dinheiro(imovel?.gLocacao?.vTotOper)),
    IMOVEIS_VDESCINCOND: h(dinheiro(imovel?.gLocacao?.vDescIncondTot)),
    IMOVEIS_VDESCCOND: h(dinheiro(imovel?.gLocacao?.vDescCondTot)),
    IMOVEIS_CIB: linhas(unidades, 5, u => u.cCIB ?? (u.end && [
      u.end.xLgr, u.end.nro, u.end.xCpl, u.end.xBairro, `CEP ${u.end.CEP.replace(...MASCARA_CEP)}`,
    ].filter(Boolean).join(', '))),
    IMOVEIS_INSCRICAO: linhas(unidades, 5, u => u.inscImobFisc),
    BENS_NCM: linhas(bens, 10, b => b.cNCMBemMovel.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1.$2.$3')),
    BENS_DESCRICAO: linhas(bens, 10, b => b.xNCMBemMovel),
    BENS_QUANTIDADE: linhas(bens, 10, b => String(b.qtdNCMBemMovel)),
    COND_VENCIMENTO: h(fmtData(condominios?.dVencOrig)),
    COND_TPCOBRANCA: linhas(condominios?.gCobranca, 5, c => TIPO_COBRANCA[c.tpCobranca]),
    COND_XCOBRANCA: linhas(condominios?.gCobranca, 5, c => c.xTpCobranca),
    COND_VCOBRANCA: linhas(condominios?.gCobranca, 5, c => dinheiro(c.vCobranca)),
    COND_TPDESCONTO: linhas(condominios?.gDesconto, 5, d => TIPO_DESCONTO[d.tpDesconto]),
    COND_XDESCONTO: linhas(condominios?.gDesconto, 5, d => d.xTpDesconto),
    COND_VDESCONTO: linhas(condominios?.gDesconto, 5, d => dinheiro(d.vDesconto)),

    ISSQN_TIPO: h(TRIB_ISSQN[dpsVal?.tribISSQN ?? '']),
    ISSQN_INCIDENCIA: h(`${nomeMunicipio(inf.cLocIncid) ?? juntar(inf.xLocIncid, '')} / ${dpsVal?.cPaisResult || '-'}`),
    ISSQN_REGESPECIA: h(REGIME_ESP_TRIB[regTrib?.regEspTrib ?? 0]),
    ISSQN_TPIMUNIDADE: h(cortar(TP_IMUNIDADE[dpsVal?.tpImunidade ?? ''] ?? '', 37)),
    ISSQN_SUSPENSAO: h(cortar(SUSPENSAO[dpsVal?.tpSusp ?? ''] ?? '', 37)),
    ISSQN_NPROCESSO: h(dpsVal?.nProcesso),
    ISSQN_BM: h(TIPO_BM[val?.tpBM ?? ''] ?? dpsVal?.nBM),
    ISSQN_VCALCBM: h(semZero(val?.vCalcBM || dpsVal?.vRedBCBM)),
    ISSQN_VAJUSTES: h(semZero(vAjustesISSQN)),
    ISSQN_VDESCINCOND: h(semZero(vDescIncond)),
    ISSQN_VBASE: h(semZero(val?.vBC)),
    ISSQN_PALIQ: h(pct(val?.pAliqAplic)),
    ISSQN_RET: h(RET_ISSQN[dpsVal?.tpRetISSQN ?? '']),
    ISSQN_VISSQN: h(semZero(val?.vISSQN)),

    FED_IRRF: h(semZero(dpsVal?.vRetIRRF || val?.IRRF)),
    FED_CONTRIB_PREV: h(semZero(dpsVal?.vRetCP || val?.CP)),
    FED_CONTRIB_SOC: h(semZero(pisCofinsRetido ? vRetCSLL + vPis + vCofins : vRetCSLL)),
    FED_CONTRIB_SOC_DESC: h(retPisCofins && `${dpsVal?.tpRetPisCofins} - ${retPisCofins}`),
    FED_PIS_PROPRIO: h(pisCofinsRetido ? dinheiro(0) : semZero(vPis)),
    FED_COFINS_PROPRIO: h(pisCofinsRetido ? dinheiro(0) : semZero(vCofins)),

    IBSCBS_CST: h(juntar(declarado?.valores?.trib?.CST, declarado?.valores?.trib?.cClassTrib)),
    IBSCBS_INCIDENCIA: h(juntar(declarado?.cIndOp, ibs?.cLocalidadeIncid, nomeMunicipio(ibs?.cLocalidadeIncid) ?? juntar(ibs?.xLocalidadeIncid, ''))),
    IBSCBS_VAJUSTES: h(declarado || ibs ? semZero(vAjustesIBSCBS) : '-'),
    IBSCBS_VBC: h(dinheiro(ibs?.valores?.vBC)),
    IBSCBS_PRED: h(juntar(pct(uf?.pRedAliqUF), pct(mun?.pRedAliqMun), pct(fed?.pRedAliqCBS))),
    IBSCBS_PIBS: h(juntar(pct(uf?.pIBSUF), pct(mun?.pIBSMun))),
    IBSCBS_PEFETMUN: h(pct(mun?.pAliqEfetMun)),
    IBSCBS_VIBSMUN: h(dinheiro(ibs?.totCIBS?.gIBS?.gIBSMunTot?.vIBSMun)),
    IBSCBS_PEFETUF: h(pct(uf?.pAliqEfetUF)),
    IBSCBS_VIBSUF: h(dinheiro(ibs?.totCIBS?.gIBS?.gIBSUFTot?.vIBSUF)),
    IBSCBS_VIBSTOT: h(dinheiro(ibs?.totCIBS?.gIBS?.vIBSTot)),
    IBSCBS_PCBS: h(pct(fed?.pCBS)),
    IBSCBS_PEFETCBS: h(pct(fed?.pAliqEfetCBS)),
    IBSCBS_VCBS: h(dinheiro(ibs?.totCIBS?.gCBS?.vCBS)),

    TOTAL_VSERVICO: h(dinheiro(vServ)),
    TOTAL_VDESCINCOND: h(semZero(vDescIncond)),
    TOTAL_VDESCCOND: h(semZero(dpsVal?.vDescCond || val?.vDescCondicionado)),
    TOTAL_VRETENCOES: h(semZero(val?.vTotalRet)),
    TOTAL_VLIQ: h(dinheiro(val?.vLiq)),
    TOTAL_VIBSCBS: h(ibs ? dinheiro(ibs.vIBSTot + ibs.vCBS) : '-'),
    TOTAL_VTOTNF: h(dinheiro(ibs?.totCIBS?.vTotNF ?? val?.vLiq)),

    INF_COMPLEMENTARES: h(infComplementares(dps, inf.xOutInf, especial)).replace(/\r?\n/g, '<br>'),
    TOTAIS_TRIBUTOS: h(totaisTributos(dpsVal)),
  }

  const env = (dps?.tpAmb ?? 1) === 1 ? DanfeEnvironment.Production : DanfeEnvironment.Restricted
  // "Sem validade jurídica" seria falso numa nota real de produção.
  const semValidade = options.isPreview === true || env === DanfeEnvironment.Restricted
  const semISSQN = dpsVal?.tribISSQN === '4' || cTribNac.startsWith('99')
  const destProprioTomador = !identificado(dps?.dest) && dps?.indDest === '0' && identificado(toma)

  const html = applyConditionals(readFileSync(options.templatePath ?? (especial ? TEMPLATE_ESPECIAL_PATH : TEMPLATE_PATH), 'utf-8'), {
    SEM_VALIDADE_HEADER: semValidade,
    MUNICIPIO_HEADER: !cTribNac.startsWith('99'),
    TOMADOR_IDENTIFIED: identificado(toma),
    TOMADOR_NAO_IDENTIFICADO: !identificado(toma),
    DEST_IDENTIFIED: identificado(dps?.dest),
    DEST_TOMADOR: destProprioTomador,
    DEST_NAO_IDENTIFICADO: !identificado(dps?.dest) && !destProprioTomador,
    INTERM_DADOS_IDENTIFIED: identificado(interm),
    INTERM_NAO_IDENTIFICADO: !identificado(interm),
    IMOVEIS: !!imovel,
    IMOVEIS_LOCACAO: !!imovel?.gLocacao,
    IMOVEIS_UNIDADES: !!unidades?.length,
    BENS_MOVEIS: !!bens?.length,
    CONDOMINIOS: !!condominios,
    COND_DESCONTOS: !!condominios?.gDesconto?.length,
    ISSQN_SUJEITO: !semISSQN,
    ISSQN_NAO_SUJEITO: semISSQN,
    ISSQN_REGIME: !!(regTrib?.regEspTrib || dpsVal?.tpImunidade || dpsVal?.tpSusp || dpsVal?.nProcesso),
    ISSQN_REDUCOES: !!(val?.tpBM || dpsVal?.nBM || val?.vCalcBM || dpsVal?.vRedBCBM || vAjustesISSQN || vDescIncond),
    // Linha prevista só até o fim do ano-calendário de 2026 (NT 008, nota 7).
    PIS_COFINS: (dps?.dCompet ?? '') < '2027',
    SIMPLES_NACIONAL: (regTrib?.opSimpNac ?? 1) !== 1,
    SUBSTITUICAO_IDENTIFIED: !!dps?.subst,
    IBSCBS_IDENTIFIED: !!(declarado || ibs),
    IS_CANCELADA: isCancelled,
    IS_SUBSTITUIDA: options.isSubstituted === true && !isCancelled,
  }).replace(/\{\{([A-Z0-9_:]+)\}\}/g, (placeholder, nome: string) => {
    const valor = campos[nome]
    if (valor !== undefined) return valor
    warnings.push({ code: 'PLACEHOLDER_EMPTY', message: `Placeholder não substituído: ${placeholder}`, field: placeholder })
    return '-'
  })

  return {
    html: options.isPreview ? injectWatermark(html, options.watermarkText ?? 'SEM VALOR FISCAL') : html,
    warnings,
    environment: env,
  }
}
