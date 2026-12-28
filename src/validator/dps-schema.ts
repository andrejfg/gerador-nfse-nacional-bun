/**
 * Schema Zod do DPS — baseado no XSD v1.02 da NFS-e Nacional (NT 009)
 * https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica
 *
 * Cada campo inclui mensagem de erro em português descrevendo o motivo da falha.
 * Compatível com Zod v4.
 */

import { z } from 'zod'
import { isValidCpf, isValidCnpj } from '../utils/cpf-cnpj.js'
import {
  TS_LOGRADOURO_MAX,
  TS_NUMERO_ENDERECO_MAX,
  TS_COMPLEMENTO_ENDERECO_MAX,
  TS_BAIRRO_MAX,
  TS_EMAIL_MAX,
  TS_CIDADE_MAX,
  TS_ESTADO_PROV_REGIAO_MAX,
  TS_CODIGO_END_POSTAL_MAX,
  TS_NOME_RAZAO_SOCIAL_MAX,
  TS_NIF_MAX,
  TS_INSC_MUN_MAX,
  TS_DESC_INF_COMPL_MAX,
  TS_DESC_255_MAX,
  TS_IDE_EVENTO_MAX,
} from '../utils/xsd-string.js'
import {
  ModoPrestacaoComExt,
  VinculoPrestacao,
  MecAFComexPrestador,
  MecAFComexTomador,
  MovimentacaoTemporariaBens,
  EnvioMDIC,
  MotivoNaoNif,
  TipoRetencaoPisCofins,
  MotivoEmissaoTomadorIntermediario,
  MotivoSubstituicao,
  TipoAjusteBC,
  TipoAjusteBCLocacaoImovel,
  TipoChaveDFe,
  TipoCobrancaCondominio,
  TipoDescontoCondominio,
  TipoEnteGovernamental,
} from '../types/enums.js'

// ---------------------------------------------------------------------------
// Padrões de regex do XSD
// ---------------------------------------------------------------------------

// TSIdDPS v1.02: inscrição alfanumérica só quando o tipo é CNPJ (2).
const RE_ID_DPS = /^DPS[0-9]{7}(1[0-9]{14}|2[0-9A-Z]{14})[0-9]{20}$/
const RE_NUM_DPS = /^[1-9][0-9]{0,14}$/
const RE_SERIE_DPS = /^([0-9]{1,4}|[0-8][0-9]{4})$/
// TSChaveNFSe v1.02: CNPJ e código aleatório (4) alfanuméricos.
const RE_CHAVE_NFSE = /^[0-9]{9}[0-9A-Z]{14}[0-9]{22}[0-9A-Z]{4}[0-9]$/

// CNPJ alfanumérico (IN RFB 2.229/2024): 12 posições alfanuméricas + 2 dígitos verificadores.
const RE_CNPJ_ALFANUM = /^[0-9A-Z]{12}[0-9]{2}$/
const RE_CPF = /^[0-9]{11}$/
const RE_CEP = /^[0-9]{8}$/
const RE_COD_MUN = /^[0-9]{7}$/
const RE_COD_TRIB_NAC = /^[0-9]{6}$/
const RE_FONE = /^[0-9]{6,20}$/
const RE_COD_PAIS_ISO = /^[A-Z]{2}$/
const RE_CST_PIS_COFINS = /^(0[0-9]|49|5[0-6]|6[0-7]|7[0-5]|98|99)$/
const RE_IBSCBS_IND_OP = /^[0-9]{6}$/
const RE_IBSCBS_CST = /^[0-9]{3}$/
const RE_IBSCBS_CLASS_TRIB = /^[0-9]{6}$/
const RE_IBSCBS_CRED_PRES = /^[0-9]{2}$/

// TSData: YYYY-MM-DD
const RE_DATA = /^(20\d{2})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/

// TSDateTimeUTC: YYYY-MM-DDThh:mm:ss+/-HH:00
const RE_DATETIME_UTC =
  /^(20\d{2})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T([01]\d|2[0-3]):[0-5]\d:[0-5]\d([+-](0\d|1[0-2]):00|\+12:00)$/

// ---------------------------------------------------------------------------
// Tipos simples
// ---------------------------------------------------------------------------

export const IdDPSSchema = z
  .string()
  .regex(RE_ID_DPS, 'Id do DPS inválido — formato: "DPS" + 7 dígitos município + 1 tipo inscrição + 14 CNPJ/CPF + 5 série + 15 número = 45 chars (TSIdDPS v1.02)')

export const NumeroDpsSchema = z
  .string()
  .regex(RE_NUM_DPS, 'Número do DPS inválido — não pode ter zeros à esquerda; use generateNumDps() (TSNumDPS: [1-9][0-9]{0,14})')

export const SerieDpsSchema = z
  .string()
  .regex(RE_SERIE_DPS, 'Série do DPS inválida — até 4 dígitos, ou 5 dígitos começando de 0 a 8 (TSSerieDPS v1.02)')

/**
 * CNPJ — 14 posições, com dígitos verificadores conferidos.
 *
 * Aceita também o **CNPJ alfanumérico** (IN RFB 2.229/2024): 12 posições
 * alfanuméricas + 2 dígitos verificadores. O XSD v1.02 já aceita
 * (`TSCNPJ = [0-9A-Z]{14}`).
 */
export const CnpjSchema = z
  .string()
  .regex(RE_CNPJ_ALFANUM, 'CNPJ deve ter 14 posições sem formatação (14 dígitos, ou 12 alfanuméricas + 2 dígitos no CNPJ alfanumérico)')
  .refine(isValidCnpj, 'CNPJ inválido — dígitos verificadores não conferem')

export const CpfSchema = z
  .string()
  .regex(RE_CPF, 'CPF deve ter exatamente 11 dígitos numéricos sem formatação')
  .refine(isValidCpf, 'CPF inválido — dígitos verificadores não conferem')

export const CepSchema = z
  .string()
  .regex(RE_CEP, 'CEP deve ter 8 dígitos numéricos sem hífen')

export const CodMunIBGESchema = z
  .string()
  .regex(RE_COD_MUN, 'Código IBGE do município deve ter exatamente 7 dígitos')

export const CodTribNacSchema = z
  .string()
  .refine(v => RE_COD_TRIB_NAC.test(v.replace(/\D/g, '')), {
    message: 'Código de tributação nacional (cServTribNac) deve ter 6 dígitos após remover pontos/traços (ex: "100102" ou "10.01.02")',
  })

const ChaveNfseSchema = z.string().regex(RE_CHAVE_NFSE, 'Chave de NFS-e inválida — 50 posições (TSChaveNFSe v1.02)')

/** Texto não vazio com limite de tamanho. */
const texto = (max: number, min = 1) => z.string().min(min).max(max)
/** Valor monetário não negativo (TSDec15V2). */
const valor = z.number().nonnegative()
/** Percentual como no XML: 40 = 40% (TSDec3V2). */
const percentual = z.number().min(0).max(100)
/** Quantos dos campos foram preenchidos, para conferir os `<xs:choice>`. */
const preenchidos = (...v: unknown[]) => v.filter(x => x !== undefined && x !== '').length

/** A regex garante o formato; esta função garante que a data existe no calendário. */
function isDataReal(value: string): boolean {
  const [ano, mes, dia] = value.split('-').map(Number) as [number, number, number]
  const date = new Date(Date.UTC(ano, mes - 1, dia))
  return date.getUTCFullYear() === ano && date.getUTCMonth() === mes - 1 && date.getUTCDate() === dia
}

export const DataCompetenciaSchema = z
  .string()
  .regex(RE_DATA, 'Data de competência inválida — use formato YYYY-MM-DD (ex: "2024-03-15")')
  .refine(isDataReal, 'Data de competência inexistente no calendário (ex: 2025-02-30)')

/** Data simples (TSData) fora da competência. */
const DataSchema = z.string().regex(RE_DATA, 'Data inválida — use YYYY-MM-DD').refine(isDataReal, 'Data inexistente no calendário')

export const DhEmissaoSchema = z
  .string()
  .regex(RE_DATETIME_UTC, 'Data/hora de emissão inválida — use formato ISO 8601 com offset UTC (ex: "2024-03-15T10:00:00-03:00"); use formatDhEmissao()')

// ---------------------------------------------------------------------------
// Endereço
// ---------------------------------------------------------------------------

/**
 * `TCEnderExt` — os quatro campos são obrigatórios no XSD.
 *
 * Bloco incompleto é a causa do `E1235 — Falha no esquema XML do DF-e`, que a
 * SEFIN devolve sem dizer qual campo faltou. `end` inteiro é opcional; **parcial
 * é que é inválido**.
 */
export const EnderecoExteriorSchema = z.object({
  cPais: z
    .string()
    .regex(RE_COD_PAIS_ISO, 'endereco.exterior.cPais deve ser o código ISO de 2 letras maiúsculas (ex: "PT", "VG") — TSCodPaisISO'),
  cEndPost: z
    .string()
    .min(1, 'endereco.exterior.cEndPost (código postal) é obrigatório no endereço estrangeiro')
    .max(TS_CODIGO_END_POSTAL_MAX, `endereco.exterior.cEndPost deve ter no máximo ${TS_CODIGO_END_POSTAL_MAX} caracteres`),
  xCidade: z
    .string()
    .min(1, 'endereco.exterior.xCidade (cidade) é obrigatória no endereço estrangeiro')
    .max(TS_CIDADE_MAX, `endereco.exterior.xCidade deve ter no máximo ${TS_CIDADE_MAX} caracteres`),
  xEstProvReg: z
    .string()
    .min(1, 'endereco.exterior.xEstProvReg (estado/província/região) é obrigatório no endereço estrangeiro')
    .max(TS_ESTADO_PROV_REGIAO_MAX, `endereco.exterior.xEstProvReg deve ter no máximo ${TS_ESTADO_PROV_REGIAO_MAX} caracteres`),
})

/**
 * `TCEndereco` — `choice(endNac | endExt)` seguido de `xLgr`, `nro`, `xCpl?` e
 * `xBairro`. Só `xCpl` é opcional; `endNac` exige `cMun` **e** `CEP`.
 */
export const EnderecoSchema = z
  .object({
    cMun: CodMunIBGESchema.optional(),
    cep: CepSchema.optional(),
    xLgr: z
      .string()
      .min(1, 'endereco.xLgr (logradouro) é obrigatório')
      .max(TS_LOGRADOURO_MAX, `endereco.xLgr deve ter no máximo ${TS_LOGRADOURO_MAX} caracteres`),
    nro: z
      .string()
      .min(1, 'endereco.nro (número) é obrigatório — use "0" para imóvel sem número')
      .max(TS_NUMERO_ENDERECO_MAX, `endereco.nro deve ter no máximo ${TS_NUMERO_ENDERECO_MAX} caracteres`),
    xCpl: z
      .string()
      .max(TS_COMPLEMENTO_ENDERECO_MAX, `endereco.xCpl deve ter no máximo ${TS_COMPLEMENTO_ENDERECO_MAX} caracteres`)
      .optional(),
    xBairro: z
      .string()
      .min(1, 'endereco.xBairro (bairro) é obrigatório')
      .max(TS_BAIRRO_MAX, `endereco.xBairro deve ter no máximo ${TS_BAIRRO_MAX} caracteres`),
    exterior: EnderecoExteriorSchema.optional(),
  })
  .refine(e => Boolean(e.cMun) !== Boolean(e.exterior), {
    message:
      'Endereço deve ter exatamente um entre cMun (endereço nacional) e exterior (endExt) — ' +
      'são mutuamente exclusivos (XSD TCEndereco: choice endNac|endExt)',
    path: ['cMun'],
  })
  .refine(e => Boolean(e.exterior) || Boolean(e.cep), {
    message: 'endereco.cep é obrigatório no endereço nacional (XSD TCEnderNac exige cMun e CEP)',
    path: ['cep'],
  })

// ---------------------------------------------------------------------------
// Regime tributário (obrigatório no prestador)
// ---------------------------------------------------------------------------

// TSRegEspTrib: valores discretos 0,1,2,3,4,5,6,9 (7 e 8 não existem)
const REG_ESP_TRIB_VALUES = new Set([0, 1, 2, 3, 4, 5, 6, 9])

export const RegimeTributarioSchema = z.object({
  // TSOpSimpNac: 1=Não Optante, 2=MEI, 3=ME/EPP
  opSimpNac: z
    .number()
    .int()
    .min(1)
    .max(3, { error: 'opSimpNac inválido: 1=Não Optante, 2=MEI, 3=ME/EPP' }),
  // TSRegimeApuracaoSimpNac: 1,2,3
  regApurSN: z.number().int().min(1).max(3).optional(),
  // TSRegEspTrib: 0,1,2,3,4,5,6,9
  regEspTrib: z
    .number()
    .int()
    .refine(v => REG_ESP_TRIB_VALUES.has(v), {
      message:
        'regEspTrib inválido: 0=Nenhum, 1=Cooperativa, 2=Estimativa, 3=Microempresa Municipal, 4=Notário, 5=Autônomo, 6=Soc. Profissionais, 9=Outros',
    }),
})

// ---------------------------------------------------------------------------
// Prestador (TCInfoPrestador)
// ---------------------------------------------------------------------------

/**
 * Conta quantos identificadores de `TCInfoPessoa` foram preenchidos.
 * O XSD define `choice(CNPJ | CPF | NIF | cNaoNIF)`: exatamente um.
 */
function contarIdentificadores(p: {
  cnpj?: string
  cpf?: string
  nif?: string
  codigoNaoNif?: string
}): number {
  return [p.cnpj, p.cpf, p.nif, p.codigoNaoNif].filter(Boolean).length
}

const MSG_IDENTIFICADOR_UNICO =
  'deve ter exatamente um identificador: cnpj, cpf, nif ou codigoNaoNif — ' +
  'são mutuamente exclusivos (XSD TCInfoPessoa: choice CNPJ|CPF|NIF|cNaoNIF)'

export const PrestadorSchema = z
  .object({
    cnpj: CnpjSchema.optional(),
    cpf: CpfSchema.optional(),
    nif: z.string().max(TS_NIF_MAX, `NIF deve ter no máximo ${TS_NIF_MAX} caracteres`).optional(),
    codigoNaoNif: z.enum(MotivoNaoNif, { error: 'codigoNaoNif inválido (ver MotivoNaoNif)' }).optional(),
    caepf: z.string().regex(/^[0-9]{14}$/, 'CAEPF deve ter 14 dígitos').optional(),
    inscricaoMunicipal: z
      .string()
      .max(TS_INSC_MUN_MAX, `Inscrição municipal deve ter no máximo ${TS_INSC_MUN_MAX} caracteres`)
      .optional(),
    // xNome é obrigatório em TCInfoPessoa, mas o prestador emitente é
    // identificado pelo CNPJ na base da SEFIN — o nome pode ser omitido.
    nome: z
      .string()
      .max(TS_NOME_RAZAO_SOCIAL_MAX, `Prestador.nome (xNome) deve ter no máximo ${TS_NOME_RAZAO_SOCIAL_MAX} caracteres`)
      .optional(),
    endereco: EnderecoSchema.optional(),
    telefone: z.string().regex(RE_FONE, 'Telefone deve ter entre 6 e 20 dígitos').optional(),
    email: z.string().max(TS_EMAIL_MAX, `E-mail deve ter no máximo ${TS_EMAIL_MAX} caracteres`).optional(),
    regimeTributario: RegimeTributarioSchema,
  })
  .refine(p => contarIdentificadores(p) === 1, {
    message: `Prestador ${MSG_IDENTIFICADOR_UNICO}`,
    path: ['cnpj'],
  })

// ---------------------------------------------------------------------------
// Tomador / Intermediário (TCInfoPessoa)
// ---------------------------------------------------------------------------

// TCInfoPessoa: xNome é obrigatório (sem minOccurs=0 no XSD) e deve ter de 1 a 300 caracteres.
function pessoaSchema(papel: string) {
  return z
    .object({
      cnpj: CnpjSchema.optional(),
      cpf: CpfSchema.optional(),
      nif: z.string().max(TS_NIF_MAX, `NIF deve ter no máximo ${TS_NIF_MAX} caracteres`).optional(),
      codigoNaoNif: z.enum(MotivoNaoNif, { error: 'codigoNaoNif inválido (ver MotivoNaoNif)' }).optional(),
      caepf: z.string().regex(/^[0-9]{14}$/, 'CAEPF deve ter 14 dígitos').optional(),
      inscricaoMunicipal: z
        .string()
        .max(TS_INSC_MUN_MAX, `Inscrição municipal deve ter no máximo ${TS_INSC_MUN_MAX} caracteres`)
        .optional(),
      nome: z
        .string()
        .min(1, `${papel}.nome (xNome) é obrigatório`)
        .max(TS_NOME_RAZAO_SOCIAL_MAX, `${papel}.nome (xNome) deve ter no máximo ${TS_NOME_RAZAO_SOCIAL_MAX} caracteres`),
      endereco: EnderecoSchema.optional(),
      telefone: z.string().regex(RE_FONE, 'Telefone deve ter entre 6 e 20 dígitos').optional(),
      email: z.string().max(TS_EMAIL_MAX, `E-mail deve ter no máximo ${TS_EMAIL_MAX} caracteres`).optional(),
    })
    .refine(p => contarIdentificadores(p) === 1, {
      message: `${papel} ${MSG_IDENTIFICADOR_UNICO}`,
      path: ['cnpj'],
    })
}

export const TomadorSchema = pessoaSchema('Tomador')
export const IntermediarioSchema = pessoaSchema('Intermediário')
/** `TCRTCInfoDest`: como a pessoa, mas sem CAEPF nem IM e com xNome até 150. */
export const DestinatarioSchema = pessoaSchema('Destinatário')
  .refine(d => !d.caepf && !d.inscricaoMunicipal, 'destinatario não aceita caepf nem inscricaoMunicipal (XSD TCRTCInfoDest)')
  .refine(d => d.nome.length <= 150, { message: 'Destinatário.nome (xNome) deve ter no máximo 150 caracteres', path: ['nome'] })

// ---------------------------------------------------------------------------
// Serviço (TCCServ / TCServ)
// ---------------------------------------------------------------------------

export const CodigoServicoSchema = z.object({
  cServTribNac: CodTribNacSchema,
  cServMun: z
    .union([z.string(), z.number()])
    .transform(v => String(v).replace(/\D/g, ''))
    .refine(v => /^[0-9]{3}$/.test(v), {
      message: 'Código de tributação municipal (cServMun) deve ter exatamente 3 dígitos numéricos (TCCodTribMun: [0-9]{3})',
    })
    .optional(),
  // TSCodNBS: 9 dígitos. A NBS "1.0905.21.00" vira "109052100".
  cNBSPrinc: z
    .string()
    .refine(v => /^[0-9]{9}$/.test(v.replace(/\D/g, '')), {
      message: 'Código NBS (cNBSPrinc) deve ter 9 dígitos após remover pontos (ex: "109052100" ou "1.0905.21.00")',
    })
    .optional(),
  cIntContrib: z.string().regex(/^[a-zA-Z0-9]{1,20}$/, 'cIntContrib deve ter de 1 a 20 letras ou números').optional(),
})

/**
 * `TCEnderecoSimples` — `choice(CEP | endExt)` + `xLgr`, `nro`, `xCpl?`,
 * `xBairro`. O `endExt` aqui (`TCEnderExtSimples`) **não tem `cPais`**.
 */
const EnderecoAtvEventoSchema = z
  .object({
    cep: CepSchema.optional(),
    exterior: z
      .object({
        cEndPost: z.string().min(1).max(TS_CODIGO_END_POSTAL_MAX),
        xCidade: z.string().min(1).max(TS_CIDADE_MAX),
        xEstProvReg: z.string().min(1).max(TS_ESTADO_PROV_REGIAO_MAX),
      })
      .optional(),
    xLgr: z.string().min(1).max(TS_LOGRADOURO_MAX),
    nro: z.string().min(1).max(TS_NUMERO_ENDERECO_MAX),
    xCpl: z.string().max(TS_COMPLEMENTO_ENDERECO_MAX).optional(),
    xBairro: z.string().min(1).max(TS_BAIRRO_MAX),
  })
  .refine(e => Boolean(e.cep) !== Boolean(e.exterior), {
    message: 'endereco do evento ou da obra deve ter exatamente um entre cep e exterior (XSD: choice CEP|endExt)',
    path: ['cep'],
  })

/** `TCAtvEvento` — atividade/evento, exigido nos serviços do item 12. */
export const AtvEventoSchema = z
  .object({
    xNome: z.string().min(1, 'atvEvento.xNome é obrigatório').max(TS_DESC_255_MAX, `atvEvento.xNome deve ter no máximo ${TS_DESC_255_MAX} caracteres`),
    dtIni: z.string().regex(RE_DATA, 'atvEvento.dtIni inválida — use YYYY-MM-DD'),
    dtFim: z.string().regex(RE_DATA, 'atvEvento.dtFim inválida — use YYYY-MM-DD'),
    cMun: CodMunIBGESchema.optional(),
    idAtvEvt: z.string().max(TS_IDE_EVENTO_MAX, `atvEvento.idAtvEvt deve ter no máximo ${TS_IDE_EVENTO_MAX} caracteres`).optional(),
    endereco: EnderecoAtvEventoSchema.optional(),
  })
  .refine(a => Boolean(a.idAtvEvt) !== Boolean(a.endereco), {
    message: 'atvEvento deve ter exatamente um entre idAtvEvt e endereco (XSD TCAtvEvento: choice idAtvEvt|end)',
    path: ['idAtvEvt'],
  })
  .refine(a => a.dtFim >= a.dtIni, {
    message: 'atvEvento.dtFim não pode ser anterior a dtIni',
    path: ['dtFim'],
  })

export const ServicoSchema = z.object({
  localPrestacao: z
    .object({
      cLocPrestacao: CodMunIBGESchema.optional(),
      cPaisPrestacao: z.string().regex(RE_COD_PAIS_ISO, 'cPaisPrestacao deve ser o código ISO de 2 letras maiúsculas (ex: "PT")').optional(),
    })
    .refine(v => preenchidos(v.cLocPrestacao, v.cPaisPrestacao) === 1, {
      message: 'localPrestacao deve ter exatamente um: cLocPrestacao (código IBGE do município) ou cPaisPrestacao (código ISO do país)',
    }),
  codigoServico: CodigoServicoSchema,
  xDescServ: z
    .string()
    .min(1, 'Descrição do serviço (xDescServ) não pode ser vazia')
    .max(TS_DESC_INF_COMPL_MAX, `Descrição do serviço (xDescServ) deve ter no máximo ${TS_DESC_INF_COMPL_MAX} caracteres`),
  comercioExterior: z
    .object({
      mdPrestacao: z.enum(ModoPrestacaoComExt, { error: 'comercioExterior.mdPrestacao inválido (ver ModoPrestacaoComExt)' }),
      vincPrest: z.enum(VinculoPrestacao, { error: 'comercioExterior.vincPrest inválido (ver VinculoPrestacao)' }),
      tpMoeda: z.string().regex(/^[0-9]{3}$/, 'comercioExterior.tpMoeda deve ter 3 dígitos (tabela de moedas do BACEN)'),
      nFatura: z.string().regex(/^[0-9]{1,20}$/, 'comercioExterior.nFatura deve ter de 1 a 20 dígitos').optional(),
      vFatura: z.number().positive('comercioExterior.vFatura deve ser positivo').optional(),
      mecAFComexP: z.enum(MecAFComexPrestador, { error: 'comercioExterior.mecAFComexP inválido (ver MecAFComexPrestador)' }),
      mecAFComexT: z.enum(MecAFComexTomador, { error: 'comercioExterior.mecAFComexT inválido (ver MecAFComexTomador)' }),
      movTempBens: z.enum(MovimentacaoTemporariaBens, { error: 'comercioExterior.movTempBens inválido (ver MovimentacaoTemporariaBens)' }),
      nDUIMP: z.string().length(15, 'comercioExterior.nDUIMP deve ter 15 posições').optional(),
      nDUE: z.string().length(14, 'comercioExterior.nDUE deve ter 14 posições').optional(),
      mdic: z.enum(EnvioMDIC, { error: 'comercioExterior.mdic inválido (ver EnvioMDIC)' }),
      nContCambio: z.string().regex(/^[0-9]{1,20}$/, 'comercioExterior.nContCambio deve ter de 1 a 20 dígitos').optional(),
    })
    .optional(),
  obra: z
    .object({
      inscImobFisc: texto(30).optional(),
      cObra: texto(30).optional(),
      cCIB: z.string().length(8, 'servico.obra.cCIB deve ter 8 posições').optional(),
      endereco: EnderecoAtvEventoSchema.optional(),
    })
    // TCInfoObra: inscImobFisc? seguido de choice(cObra | cCIB | end) obrigatório.
    .refine(o => preenchidos(o.cObra, o.cCIB, o.endereco) === 1, {
      message: 'servico.obra deve ter exatamente um: cObra, cCIB ou endereco (XSD TCInfoObra)',
      path: ['cObra'],
    })
    .optional(),
  atvEvento: AtvEventoSchema.optional(),
  informacaoComplemento: z
    .object({
      idDocTec: texto(40).optional(),
      docRef: texto(TS_DESC_255_MAX).optional(),
      xPed: texto(60).optional(),
      gItemPed: z.object({ xItemPed: z.array(texto(60)).min(1).max(99) }).optional(),
      xInfComp: z
        .string()
        .max(TS_DESC_INF_COMPL_MAX, `informacaoComplemento.xInfComp deve ter no máximo ${TS_DESC_INF_COMPL_MAX} caracteres`)
        .optional(),
    })
    .optional(),
})

// ---------------------------------------------------------------------------
// Valores
// ---------------------------------------------------------------------------

/** `TCDocAjusteBC` */
const DocumentoAjusteBCSchema = z
  .object({
    tpAjusteBC: z.enum(TipoAjusteBC, { error: 'tpAjusteBC inválido (ver TipoAjusteBC)' }),
    xTpAjusteBC: texto(150).optional(),
    vTotDoc: valor,
    vAjusteAplic: valor,
    dtEmiDoc: DataSchema.optional(),
    dtCompDoc: DataSchema.optional(),
    dFeNacional: z
      .object({
        tipoChaveDFe: z.enum(TipoChaveDFe, { error: 'tipoChaveDFe inválido (ver TipoChaveDFe)' }),
        xTipoChaveDFe: texto(255).optional(),
        chaveDFe: texto(50),
      })
      .refine(d => d.tipoChaveDFe !== TipoChaveDFe.Outro || d.xTipoChaveDFe, 'xTipoChaveDFe é obrigatório quando tipoChaveDFe = 9 (Outro)')
      .optional(),
    docFiscalOutro: z.object({ cMunDocFiscal: CodMunIBGESchema, nDocFiscal: texto(255), xDocFiscal: texto(255) }).optional(),
    docOutro: z.object({ nDoc: texto(255), xDoc: texto(255) }).optional(),
    fornec: pessoaSchema('Fornecedor').optional(),
  })
  .refine(d => preenchidos(d.dFeNacional, d.docFiscalOutro, d.docOutro) === 1,
    'docAjusteBC deve ter exatamente um: dFeNacional, docFiscalOutro ou docOutro (XSD TCDocAjusteBC)')
  .refine(d => d.vAjusteAplic <= d.vTotDoc, 'docAjusteBC.vAjusteAplic não pode passar de vTotDoc')
  .refine(d => (d.tpAjusteBC !== TipoAjusteBC.OutrasDeducoesIssqn && d.tpAjusteBC !== TipoAjusteBC.OutrosReembolsos) || d.xTpAjusteBC,
    'docAjusteBC.xTpAjusteBC é obrigatório nos tipos 99 e 199')

export const ValoresSchema = z.object({
  vAjusteBC: z
    .object({
      pAjusteBCISSQN: percentual.optional(),
      vAjusteBCISSQN: valor.optional(),
      documentos: z.object({ docAjusteBC: z.array(DocumentoAjusteBCSchema).min(1).max(1000) }).optional(),
      vAjusteBCIBSCBSComExt: z.number().optional(),
    })
    .refine(a => preenchidos(a.pAjusteBCISSQN, a.vAjusteBCISSQN) <= 1, 'vAjusteBC aceita só um: pAjusteBCISSQN ou vAjusteBCISSQN (XSD TCInfoAjusteBC)')
    .optional(),
  vServico: z
    .number()
    .positive('Valor do serviço (valores.vServico) deve ser positivo'),
  vReceb: z.number().positive().optional(),
  vLiq: z.number().optional(),
  vDescCondicionado: z.number().optional(),
  vDescIncondicionado: z.number().optional(),
  vBC: z.number().optional(),
  vISSQN: z.number().optional(),
  pAliq: z.number().optional(),
  vTotalRet: z.number().optional(),
})

// ---------------------------------------------------------------------------
// Tributação
// ---------------------------------------------------------------------------

export const TributacaoSchema = z
  .object({
    issqn: z
      .object({
        // TSTribISSQN: 1=Tributável, 2=Imunidade, 3=Exportação, 4=Não Incidência
        tributacaoIssqn: z
          .number()
          .int()
          .min(1)
          .max(4, { error: 'tributacaoIssqn inválido: 1=Tributável, 2=Imunidade, 3=Exportação, 4=Não Incidência' })
          .optional(),
        aliquota: z.number().min(0).max(1, { error: 'Alíquota ISSQN deve ser decimal entre 0 e 1 (ex: 0.05 = 5%)' }).optional(),
        // TSTipoRetISSQN: 1=Não retido, 2=Retido pelo Tomador, 3=Retido pelo Intermediário
        tipoRetencaoIssqn: z.number().int().min(1).max(3).optional(),
        paisResultado: z
          .string()
          .regex(RE_COD_PAIS_ISO, 'issqn.paisResultado deve ser o código ISO de 2 letras maiúsculas (ex: "PT")')
          .optional(),
        // TSTipoImunidadeISSQN: 0..5
        tipoImunidade: z
          .number()
          .int()
          .min(0)
          .max(5, { error: 'tipoImunidade inválido: 0..5 (ver TSTipoImunidadeISSQN)' })
          .optional(),
        // TSOpExigSuspensa: 1=Judicial, 2=Administrativo
        tipoSuspensao: z.number().int().min(1).max(2).optional(),
        numeroProcessoSuspensao: z.string().regex(/^[0-9]{30}$/, 'numeroProcessoSuspensao deve ter 30 dígitos (TSNumProcExigSuspensa)').optional(),
        beneficioMunicipal: z
          .object({
            nBM: z.string().regex(/^[0-9]{14}$/, 'beneficioMunicipal.nBM deve ter 14 dígitos'),
            vRedBCBM: valor.optional(),
            pRedBCBM: percentual.optional(),
          })
          .refine(b => preenchidos(b.vRedBCBM, b.pRedBCBM) <= 1, 'beneficioMunicipal aceita só um: vRedBCBM ou pRedBCBM (XSD TCBeneficioMunicipal)')
          .optional(),
        exigibilidadeISS: z.number().optional(),
        cMunFG: CodMunIBGESchema.optional(),
      })
      // XSD TCTribMunicipal/exigSusp: tpSusp e nProcesso são irmãos obrigatórios
      // dentro do grupo — o builder emite <exigSusp> assim que tipoSuspensao
      // aparece, então sem o processo o grupo sai incompleto.
      .refine(i => i.tipoSuspensao === undefined || Boolean(i.numeroProcessoSuspensao), {
        message: 'tributacao.issqn.numeroProcessoSuspensao é obrigatório quando tipoSuspensao é informado (grupo exigSusp)',
        path: ['numeroProcessoSuspensao'],
      })
      .optional(),
    federal: z
      .object({
        valorRetidoCp: z.number().optional(),
        valorRetidoIrrf: z.number().optional(),
        valorRetidoCsll: z.number().optional(),
        cstPisCofins: z.string().regex(RE_CST_PIS_COFINS, 'cstPisCofins inválido (tabela de CST do PIS/COFINS, TSTipoCST)').optional(),
        baseCalculoPisCofins: z.number().optional(),
        // Decimais, como a alíquota do ISS: o builder multiplica por 100 ao
        // emitir (0.0065 → <pAliqPis>0.65</pAliqPis>). Sem o teto, passar 5
        // emitiria 500,00%.
        aliquotaPis: z.number().min(0).max(1, { error: 'aliquotaPis deve ser decimal entre 0 e 1 (ex: 0.0065 = 0,65%)' }).optional(),
        aliquotaCofins: z.number().min(0).max(1, { error: 'aliquotaCofins deve ser decimal entre 0 e 1 (ex: 0.03 = 3%)' }).optional(),
        valorPis: z.number().optional(),
        valorCofins: z.number().optional(),
        tipoRetencaoPisCofins: z.enum(TipoRetencaoPisCofins, { error: 'tipoRetencaoPisCofins inválido: 0..9 (ver TipoRetencaoPisCofins)' }).optional(),
      })
      .optional(),
    percentualTotalTributosSN: z.number().optional(),
    valorTotalTributosFederais: z.number().optional(),
    valorTotalTributosEstaduais: z.number().optional(),
    valorTotalTributosMunicipais: z.number().optional(),
    percentualTotalTributosFederais: z.number().optional(),
    percentualTotalTributosEstaduais: z.number().optional(),
    percentualTotalTributosMunicipais: z.number().optional(),
    indicadorTotalTributos: z.number().optional(),
  })
  .optional()

// ---------------------------------------------------------------------------
// IBSCBS — opcional na DPS v1.02 (finNFSe e indDest foram para o infDPS)
// ---------------------------------------------------------------------------

/** `TCRTCInfoImovel` */
const ImovelSchema = z.object({
  cMun: CodMunIBGESchema,
  gLocacao: z
    .object({
      pCopropriedade: percentual,
      vTotOper: valor,
      vDescIncondTot: valor.optional(),
      vDescCondTot: valor.optional(),
      dVencOrig: DataSchema.optional(),
    })
    .optional(),
  gUnidImob: z
    .array(
      z
        .object({
          inscImobFisc: texto(30).optional(),
          cCIB: z.string().length(8, 'gUnidImob.cCIB deve ter 8 posições').optional(),
          end: z
            .object({
              CEP: CepSchema,
              xLgr: texto(TS_LOGRADOURO_MAX),
              nro: texto(TS_NUMERO_ENDERECO_MAX),
              xCpl: texto(TS_COMPLEMENTO_ENDERECO_MAX).optional(),
              xBairro: texto(TS_BAIRRO_MAX).optional(),
            })
            .optional(),
          gAjusteBCLocImoveis: z
            .array(
              z
                .object({
                  tpAjusteBCLocImoveis: z.enum(TipoAjusteBCLocacaoImovel, { error: 'tpAjusteBCLocImoveis inválido (ver TipoAjusteBCLocacaoImovel)' }),
                  xTpAjusteBCLocImoveis: texto(150).optional(),
                  vAjusteBCLocImoveis: valor,
                })
                .refine(a => a.tpAjusteBCLocImoveis !== TipoAjusteBCLocacaoImovel.Outras || a.xTpAjusteBCLocImoveis,
                  'xTpAjusteBCLocImoveis é obrigatório no tipo 99'),
            )
            .min(1)
            .max(10)
            .optional(),
        })
        .refine(u => preenchidos(u.cCIB, u.end) === 1, 'gUnidImob deve ter exatamente um: cCIB ou end (XSD TCRTCUnidadesImobiliarias)'),
    )
    .min(1)
    .max(99)
    .optional(),
})

/** `TCRTCInfoCondominios` */
const CondominioSchema = z.object({
  dVencOrig: DataSchema,
  gCobranca: z
    .array(
      z.object({
        tpCobranca: z.enum(TipoCobrancaCondominio, { error: 'tpCobranca inválido (ver TipoCobrancaCondominio)' }),
        xTpCobranca: texto(150).optional(),
        vCobranca: valor,
        gDetCobranca: z
          .array(
            z.object({
              tpDetCobranca: z.string().regex(/^(0(0[1-9]|[12][0-9]|3[0-6])|999)$/, 'tpDetCobranca deve ser de "001" a "036", ou "999"'),
              xTpDetCobranca: texto(150).optional(),
              vDetCobranca: valor,
            }),
          )
          .max(20)
          .optional(),
      }),
    )
    .min(1)
    .max(20),
  gDesconto: z
    .array(
      z.object({
        tpDesconto: z.enum(TipoDescontoCondominio, { error: 'tpDesconto inválido (ver TipoDescontoCondominio)' }),
        xTpDesconto: texto(150),
        vDesconto: valor,
      }),
    )
    .max(10)
    .optional(),
})

export const IbsCbsSchema = z.object({
  cIndOp: z.string().regex(RE_IBSCBS_IND_OP, {
    message: 'ibsCbs.cIndOp deve ter 6 dígitos numéricos (código indicador de operação — consulte tabela oficial)',
  }).optional(),
  indFinal: z.enum(['0', '1'], {
    error: 'ibsCbs.indFinal deve ser "0" (não) ou "1" (uso/consumo pessoal — art. 57)',
  }).optional(),
  tpOper: z.enum(['1', '2', '3', '4', '5']).optional(),
  gRefNFSe: z.object({ refNFSe: z.array(ChaveNfseSchema).min(1).max(99) }).optional(),
  tpEnteGov: z.enum(TipoEnteGovernamental, { error: 'tpEnteGov inválido (ver TipoEnteGovernamental)' }).optional(),
  imovel: ImovelSchema.optional(),
  bensMoveis: z
    .array(
      z.object({
        cNCMBemMovel: z.string().regex(/^[0-9]{8}$/, 'cNCMBemMovel deve ter 8 dígitos'),
        xNCMBemMovel: texto(150),
        qtdNCMBemMovel: z.number().int().min(0).max(999),
      }),
    )
    .max(1000)
    .optional(),
  condominios: CondominioSchema.optional(),
  valores: z.object({
    trib: z.object({
      CST: z.string().regex(RE_IBSCBS_CST, {
        message: 'ibsCbs.valores.trib.CST deve ter 3 dígitos (Código de Situação Tributária IBS/CBS)',
      }),
      cClassTrib: z.string().regex(RE_IBSCBS_CLASS_TRIB, {
        message: 'ibsCbs.valores.trib.cClassTrib deve ter 6 dígitos (Código de Classificação Tributária)',
      }),
      cCredPres: z
        .string()
        .regex(RE_IBSCBS_CRED_PRES, {
          message: 'ibsCbs.valores.trib.cCredPres deve ter 2 dígitos (Código de Crédito Presumido)',
        })
        .optional(),
      gTribRegular: z
        .object({
          CSTReg: z.string().regex(RE_IBSCBS_CST, 'gTribRegular.CSTReg deve ter 3 dígitos'),
          cClassTribReg: z.string().regex(RE_IBSCBS_CLASS_TRIB, 'gTribRegular.cClassTribReg deve ter 6 dígitos'),
        })
        .optional(),
      gDif: z.object({ pDifUF: percentual, pDifMun: percentual, pDifCBS: percentual }).optional(),
    }),
  }),
})

// ---------------------------------------------------------------------------
// infDPS
// ---------------------------------------------------------------------------

export const InfDpsSchema = z.object({
  id: IdDPSSchema,
  tipoAmbiente: z
    .number()
    .int()
    .min(1)
    .max(2, { error: 'tipoAmbiente deve ser 1 (Produção) ou 2 (Homologação)' }),
  dataEmissao: DhEmissaoSchema,
  versaoAplicativo: z.string().optional(),
  serie: SerieDpsSchema.optional(),
  numeroDps: NumeroDpsSchema,
  dataCompetencia: DataCompetenciaSchema,
  tipoEmitente: z
    .number()
    .int()
    .min(1)
    .max(3, { error: 'tipoEmitente deve ser 1=Prestador, 2=Tomador, 3=Intermediário' }),
  codigoLocalEmissao: CodMunIBGESchema,
  motivoEmissao: z.enum(MotivoEmissaoTomadorIntermediario, { error: 'motivoEmissao inválido (ver MotivoEmissaoTomadorIntermediario)' }).optional(),
  finNFSe: z.literal('0', { error: 'finNFSe deve ser "0" (NFS-e regular)' }).optional(),
  chaveNfseRejeitada: ChaveNfseSchema.optional(),
  substituicao: z
    .object({
      chSubstda: ChaveNfseSchema,
      cMotivo: z.enum(MotivoSubstituicao, { error: 'substituicao.cMotivo inválido (ver MotivoSubstituicao)' }),
      xMotivo: texto(255, 15).optional(),
    })
    .optional(),
  prestador: PrestadorSchema,
  tomador: TomadorSchema.optional(),
  indDest: z.enum(['0', '1'], { error: 'indDest deve ser "0" (destinatário = tomador) ou "1" (outro destinatário)' }).optional(),
  destinatario: DestinatarioSchema.optional(),
  intermediario: IntermediarioSchema.optional(),
  servico: ServicoSchema,
  valores: ValoresSchema,
  tributacao: TributacaoSchema,
  ibsCbs: IbsCbsSchema.optional(),
})
.refine(d => d.indDest === undefined || (d.indDest === '1') === Boolean(d.destinatario), {
  message: 'indDest = "1" exige destinatario, e destinatario exige indDest "1" (ou omitido)',
  path: ['destinatario'],
})
.refine(
  d => !(d.valores.vReceb !== undefined && d.tipoEmitente !== 3),
  {
    message: 'valores.vReceb só pode ser informado quando o emitente for o Intermediário (tipoEmitente=3) — E0424',
    path: ['valores', 'vReceb'],
  },
)
.refine(
  d => {
    const opSimpNac = d.prestador.regimeTributario?.opSimpNac
    const aliquota  = d.tributacao?.issqn?.aliquota
    return !(opSimpNac === 1 && aliquota !== undefined)
  },
  {
    message:
      'tributacao.issqn.aliquota (pAliq) não deve ser informada quando o prestador não é optante do Simples Nacional ' +
      '(opSimpNac=1) e o município está ativo no Sistema Nacional NFS-e — E0617',
    path: ['tributacao', 'issqn', 'aliquota'],
  },
)
.refine(
  d => {
    const opSimpNac = d.prestador.regimeTributario?.opSimpNac
    if (opSimpNac !== 1) return true
    const trib = d.tributacao
    const temIndTotTrib = trib?.indicadorTotalTributos !== undefined
    const temSN = trib?.percentualTotalTributosSN !== undefined
    return !temIndTotTrib && !temSN
  },
  {
    message:
      'Para Não Optante (opSimpNac=1) não é permitido informar indicadorTotalTributos nem ' +
      'percentualTotalTributosSN — use valorTotal* ou percentualTotal* — E0713',
    path: ['tributacao', 'indicadorTotalTributos'],
  },
)

// ---------------------------------------------------------------------------
// DPS (raiz)
// ---------------------------------------------------------------------------

export const DpsSchema = z.object({
  versao: z.string().optional(),
  infDps: InfDpsSchema,
})

export type DpsSchemaInput = z.input<typeof DpsSchema>
export type DpsSchemaOutput = z.output<typeof DpsSchema>
