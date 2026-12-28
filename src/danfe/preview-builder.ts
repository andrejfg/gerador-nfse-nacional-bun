/**
 * Constrói um NfseSchema de prévia a partir de dados DPS (antes da emissão).
 * Os campos exclusivos da NFS-e (chave, número, situação) recebem marcadores
 * de prévia — o documento gerado não tem valor fiscal.
 */

import type { InfDpsData, EnderecoData, TomadorData } from '../types/dtos.js'
import { parseDpsXml, type NfseSchema, type EnderNacSchema, type TomadorSchema } from '../xml/nfse-parser.js'
import { buildDpsXml } from '../xml/dps-builder.js'
import { AmbienteGerador, TipoRetencaoIssqn, TributacaoIssqn } from '../types/enums.js'

function mapEndereco(e?: EnderecoData): EnderNacSchema | undefined {
  if (!e) return undefined
  const ext = e.exterior
  return {
    xLgr:        e.xLgr    ?? '',
    nro:         e.nro     ?? '',
    xCpl:        e.xCpl    ?? '',
    xBairro:     e.xBairro ?? '',
    cMun:        e.cMun    ?? '',
    UF:          e.uf      ?? '',
    CEP:         e.cep     ?? '',
    cPais:       ext?.cPais ?? e.cPais ?? '1058',
    cEndPost:    ext?.cEndPost    ?? '',
    xCidade:     ext?.xCidade     ?? '',
    xEstProvReg: ext?.xEstProvReg ?? '',
  }
}

const centavos = (v: number) => Math.round(v * 100) / 100

export function buildPreviewSchema(dps: InfDpsData): NfseSchema {
  // A DPS da prévia é a mesma que seria transmitida: campo novo no builder aparece aqui sozinho.
  const DPS = parseDpsXml(buildDpsXml({ infDps: dps }))
  // O XML não leva a UF nem endereço incompleto; na prévia eles ainda interessam.
  const completar = (p?: TomadorSchema, dados?: Partial<TomadorData>) => {
    if (p && dados?.endereco) p.enderNac = mapEndereco(dados.endereco)
  }
  completar(DPS?.infDPS.toma, dps.tomador)
  completar(DPS?.infDPS.dest, dps.destinatario)
  completar(DPS?.infDPS.interm, dps.intermediario)

  const prest = dps.prestador
  const serv  = dps.servico
  const vals  = dps.valores
  const issqn = dps.tributacao?.issqn
  const fed   = dps.tributacao?.federal

  const incide    = !issqn || issqn.tributacaoIssqn === TributacaoIssqn.OperacaoTributavel
  const descIncond = vals.vDescIncondicionado ?? 0
  const vBM       = issqn?.beneficioMunicipal?.vRedBCBM ?? vals.vServico * (issqn?.beneficioMunicipal?.pRedBCBM ?? 0) / 100
  const vAjuste   = vals.vAjusteBC?.vAjusteBCISSQN ?? vals.vServico * (vals.vAjusteBC?.pAjusteBCISSQN ?? 0) / 100
  const vBC       = vals.vBC ?? (incide ? centavos(vals.vServico - descIncond - vAjuste - vBM) : 0)
  const aliquota  = issqn?.aliquota ?? vals.pAliq ?? (vals.vISSQN && vBC > 0 ? vals.vISSQN / vBC : 0)
  const vISSQN    = vals.vISSQN ?? (incide ? centavos(vBC * aliquota) : 0)
  const retido    = issqn?.tipoRetencaoIssqn != null && issqn.tipoRetencaoIssqn !== TipoRetencaoIssqn.NaoRetido
  // Anexo I, RN E1506: PIS/COFINS retidos já vêm somados em vRetCSLL; os não retidos não reduzem o líquido.
  const vTotalRet = vals.vTotalRet ?? centavos(
    (fed?.valorRetidoCp ?? 0) + (fed?.valorRetidoIrrf ?? 0) + (fed?.valorRetidoCsll ?? 0) + (retido ? vISSQN : 0),
  )

  return {
    versao: '1.02',
    infNFSe: {
      id:            undefined,
      cStat:         '000',
      xMotivo:       'PRÉVIA — documento sem valor fiscal',
      chNFSe:        '',
      nNFSe:         'PRÉVIA',
      nDFSe:         '',
      dhProc:        dps.dataEmissao,
      xLocEmi:       '',
      xLocPrestacao: '',
      // Aproximação: a SEFIN define a incidência pela LC 116/03 (local da prestação ou do estabelecimento).
      cLocIncid:     incide ? serv.localPrestacao.cLocPrestacao ?? '' : '',
      xLocIncid:     '',
      xTribNac:      '',
      xTribMun:      '',
      xNBS:          '',
      verAplic:      dps.versaoAplicativo ?? '',
      ambGer:        AmbienteGerador.SistemaNacional,
      tpEmis:        1,
      procEmi:       1,
      xOutInf:       '',
      emit: {
        CNPJ:    prest.cnpj  ?? '',
        CPF:     prest.cpf   ?? '',
        IM:      prest.inscricaoMunicipal ?? '',
        xNome:   prest.nome  ?? '',
        xFant:   '',
        enderNac: mapEndereco(prest.endereco),
        fone:    prest.telefone ?? '',
        email:   prest.email    ?? '',
        regTrib: DPS?.infDPS.prest?.regTrib,
      },
      DPS,
      valores: {
        vServico:            vals.vServico,
        vBC,
        pAliqAplic:          aliquota * 100,
        vISSQN,
        vLiq:                vals.vLiq ?? centavos(vals.vServico - descIncond - (vals.vDescCondicionado ?? 0) - vTotalRet),
        vCalcBM:             issqn?.beneficioMunicipal ? centavos(vBM) : 0,
        vCalcDR:             vals.vAjusteBC?.pAjusteBCISSQN ? centavos(vAjuste) : 0,
        vTotalRet,
        vDescCondicionado:   vals.vDescCondicionado ?? 0,
        vDescIncondicionado: descIncond,
        IRRF:                fed?.valorRetidoIrrf ?? 0,
        CP:                  fed?.valorRetidoCp   ?? 0,
        CSLL:                fed?.valorRetidoCsll ?? 0,
        PIS:                 fed?.valorPis        ?? 0,
        COFINS:              fed?.valorCofins     ?? 0,
      },
    },
  }
}
