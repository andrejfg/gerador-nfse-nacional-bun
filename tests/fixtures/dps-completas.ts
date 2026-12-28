/**
 * DPS sintéticas que, juntas, usam todos os elementos do XSD v1.02 (`TCInfDPS`).
 * Dados fictícios. Ao mexer no builder, valide a saída contra o XSD oficial.
 */
import type { InfDpsData, TomadorData } from '../../src/types/dtos.js'
import * as E from '../../src/types/enums.js'
import { generateDpsId } from '../../src/utils/id-generator.js'

const CNPJ = '12345678000195'
const MUN = '3106200'
export const CHAVE = `${MUN}22${CNPJ}${'0'.repeat(21)}1AB121`

const endereco = { cMun: MUN, cep: '30100000', xLgr: 'Rua Teste', nro: '100', xCpl: 'Sala 1', xBairro: 'Centro' }
const exterior = { exterior: { cPais: 'US', cEndPost: '00000', xCidade: 'EXAMPLE CITY', xEstProvReg: 'EXAMPLE STATE' }, xLgr: 'EXAMPLE STREET', nro: '100', xBairro: 'EXAMPLE' }
const enderecoSimples = { cep: '30100000', xLgr: 'Rua Teste', nro: '100', xCpl: 'Lote 1', xBairro: 'Centro' }
const contato = { telefone: '3130000000', email: 'contato@example.com' }
const pessoa: TomadorData = { cpf: '12345678909', caepf: '12345678909001', inscricaoMunicipal: '123', nome: 'Pessoa Exemplo', endereco, ...contato }

function dps(numero: string, resto: Partial<InfDpsData>): InfDpsData {
  return {
    id: generateDpsId(CNPJ, MUN, '001', numero),
    tipoAmbiente: E.TipoAmbiente.Homologacao,
    dataEmissao: '2026-12-01T10:00:00-03:00',
    versaoAplicativo: 'teste-1.0',
    serie: '001',
    numeroDps: numero,
    dataCompetencia: '2026-12-01',
    tipoEmitente: E.EmitenteDPS.Prestador,
    codigoLocalEmissao: MUN,
    prestador: { cnpj: CNPJ, regimeTributario: { opSimpNac: 1, regEspTrib: 0 } },
    servico: { localPrestacao: { cLocPrestacao: MUN }, codigoServico: { cServTribNac: '010101' }, xDescServ: 'Serviço de teste' },
    valores: { vServico: 1000 },
    ...resto,
  }
}

const ibsCbs = (extra: Partial<NonNullable<InfDpsData['ibsCbs']>>): InfDpsData['ibsCbs'] => ({
  indFinal: E.IndicadorConsumidorFinal.Nao,
  cIndOp: '100301',
  valores: { trib: { CST: '000', cClassTrib: '000001' } },
  ...extra,
})

export const DPS_COMPLETAS: Record<string, InfDpsData> = {
  /** Substituição, destinatário, intermediário, deduções por documento, benefício municipal, obra. */
  construcao: dps('1', {
    finNFSe: E.FinalidadeNFSe.Normal,
    substituicao: { chSubstda: CHAVE, cMotivo: E.MotivoSubstituicao.Outros, xMotivo: 'Correção dos valores da nota' },
    prestador: { cnpj: CNPJ, inscricaoMunicipal: '123', nome: 'Empresa Exemplo LTDA', endereco, ...contato, regimeTributario: { opSimpNac: 3, regApurSN: 1, regEspTrib: 0 } },
    tomador: pessoa,
    destinatario: { cnpj: '11222333000181', nome: 'Destinatário Exemplo LTDA', endereco, ...contato },
    intermediario: { ...pessoa, cpf: undefined, caepf: undefined, cnpj: '11222333000181' },
    servico: {
      localPrestacao: { cLocPrestacao: MUN },
      codigoServico: { cServTribNac: '070201', cServMun: '001', cNBSPrinc: '1.0101.11.00', cIntContrib: 'ABC123' },
      xDescServ: 'Obra de teste',
      obra: { inscImobFisc: '123', cObra: '123456789012' },
      informacaoComplemento: { idDocTec: 'ART123', docRef: 'DOC1', xPed: 'PED1', gItemPed: { xItemPed: ['1', '2'] }, xInfComp: 'Informação complementar' },
    },
    valores: {
      vServico: 1000,
      vDescIncondicionado: 10,
      vDescCondicionado: 5,
      vAjusteBC: {
        pAjusteBCISSQN: 40,
        documentos: {
          docAjusteBC: [
            { tpAjusteBC: E.TipoAjusteBC.Materiais, vTotDoc: 100, vAjusteAplic: 50, dtEmiDoc: '2026-11-01', dtCompDoc: '2026-11-01', dFeNacional: { tipoChaveDFe: E.TipoChaveDFe.Outro, xTipoChaveDFe: 'BP-e', chaveDFe: '123' }, fornec: pessoa },
            { tpAjusteBC: E.TipoAjusteBC.OutrasDeducoesIssqn, xTpAjusteBC: 'Outra dedução', vTotDoc: 100, vAjusteAplic: 50, docFiscalOutro: { cMunDocFiscal: MUN, nDocFiscal: '1', xDocFiscal: 'Nota municipal' } },
            { tpAjusteBC: E.TipoAjusteBC.Servicos, vTotDoc: 100, vAjusteAplic: 50, docOutro: { nDoc: '1', xDoc: 'Recibo' } },
          ],
        },
      },
    },
    tributacao: {
      issqn: {
        tributacaoIssqn: E.TributacaoIssqn.OperacaoTributavel,
        tipoSuspensao: E.TipoSuspensao.SuspensaoJudicial,
        numeroProcessoSuspensao: '1'.repeat(30),
        beneficioMunicipal: { nBM: `${MUN}0400001`, pRedBCBM: 20 },
        tipoRetencaoIssqn: E.TipoRetencaoIssqn.NaoRetido,
        aliquota: 0.02,
      },
      federal: { cstPisCofins: '01', baseCalculoPisCofins: 1000, aliquotaPis: 0.0065, aliquotaCofins: 0.03, valorPis: 6.5, valorCofins: 30, tipoRetencaoPisCofins: E.TipoRetencaoPisCofins.PisCofinsCsllRetidos, valorRetidoCp: 110, valorRetidoIrrf: 15, valorRetidoCsll: 10 },
      percentualTotalTributosSN: 6,
    },
    ibsCbs: ibsCbs({
      tpOper: E.TipoOperacaoEnteGov.FornecimentoERecebimentoConcomitantes,
      gRefNFSe: { refNFSe: [CHAVE, CHAVE] },
      tpEnteGov: E.TipoEnteGovernamental.Municipio,
      bensMoveis: [{ cNCMBemMovel: '84713012', xNCMBemMovel: 'Notebook', qtdNCMBemMovel: 2 }],
      valores: { trib: { CST: '000', cClassTrib: '000001', cCredPres: '01', gTribRegular: { CSTReg: '000', cClassTribReg: '000001' }, gDif: { pDifUF: 10, pDifMun: 10, pDifCBS: 10 } } },
    }),
  }),

  /** Exportação: resultado no exterior, comércio exterior completo, obra por CIB. */
  exportacao: dps('2', {
    tomador: { nif: '1234567890', nome: 'TOMADOR EXTERIOR FICTICIO', endereco: exterior },
    destinatario: { codigoNaoNif: E.MotivoNaoNif.NaoExigenciaDoNif, nome: 'DESTINATARIO EXTERIOR FICTICIO', endereco: exterior },
    intermediario: { nif: '1234567890', nome: 'INTERMEDIARIO EXTERIOR FICTICIO' },
    servico: {
      localPrestacao: { cPaisPrestacao: 'US' },
      codigoServico: { cServTribNac: '070201' },
      xDescServ: 'Serviço exportado',
      comercioExterior: {
        mdPrestacao: E.ModoPrestacaoComExt.Transfronteirico, vincPrest: E.VinculoPrestacao.SemVinculo, tpMoeda: E.CodigoMoeda.DolarEUA,
        nFatura: '1', vFatura: 200, mecAFComexP: E.MecAFComexPrestador.Nenhum, mecAFComexT: E.MecAFComexTomador.Nenhum,
        movTempBens: E.MovimentacaoTemporariaBens.Nao, nDUIMP: '26BR00000000001', nDUE: '26BR0000000001', mdic: E.EnvioMDIC.NaoEnviar, nContCambio: '1',
      },
      obra: { cCIB: 'ABCD1234' },
    },
    valores: { vServico: 1000, vAjusteBC: { vAjusteBCISSQN: 100, vAjusteBCIBSCBSComExt: -36.5 } },
    tributacao: {
      issqn: { tributacaoIssqn: E.TributacaoIssqn.ExportacaoServico, paisResultado: 'US', beneficioMunicipal: { nBM: `${MUN}0400001`, vRedBCBM: 10 }, tipoRetencaoIssqn: E.TipoRetencaoIssqn.NaoRetido },
      valorTotalTributosFederais: 10, valorTotalTributosEstaduais: 0, valorTotalTributosMunicipais: 0,
    },
    ibsCbs: { valores: { trib: { CST: '410', cClassTrib: '410004' } } },
  }),

  /** Locação de imóvel com unidades por CIB e por endereço, evento por identificador. */
  locacao: dps('3', {
    prestador: { cpf: '12345678909', caepf: '12345678909001', regimeTributario: { opSimpNac: 1, regEspTrib: 0 } },
    tomador: { codigoNaoNif: E.MotivoNaoNif.DispensadoDoNif, nome: 'TOMADOR EXTERIOR FICTICIO', endereco: exterior },
    intermediario: { codigoNaoNif: E.MotivoNaoNif.DispensadoDoNif, nome: 'INTERMEDIARIO EXTERIOR FICTICIO', endereco: exterior },
    servico: {
      localPrestacao: { cLocPrestacao: MUN }, codigoServico: { cServTribNac: '120101' }, xDescServ: 'Locação de teste',
      obra: { endereco: { ...enderecoSimples, cep: undefined, exterior: { cEndPost: '00000', xCidade: 'EXAMPLE CITY', xEstProvReg: 'EXAMPLE STATE' } } },
      atvEvento: { xNome: 'Evento Exemplo', dtIni: '2026-12-01', dtFim: '2026-12-02', cMun: MUN, idAtvEvt: 'EVT1' },
    },
    tributacao: {
      issqn: { tributacaoIssqn: E.TributacaoIssqn.Imunidade, tipoImunidade: E.TipoImunidade.LivrosJornaisPeriodicos, tipoRetencaoIssqn: E.TipoRetencaoIssqn.NaoRetido },
      percentualTotalTributosFederais: 10, percentualTotalTributosEstaduais: 0, percentualTotalTributosMunicipais: 2,
    },
    ibsCbs: ibsCbs({
      imovel: {
        cMun: MUN,
        gLocacao: { pCopropriedade: 50, vTotOper: 2000, vDescIncondTot: 10, vDescCondTot: 5, dVencOrig: '2026-12-10' },
        gUnidImob: [
          { inscImobFisc: '123', cCIB: 'ABCD1234', gAjusteBCLocImoveis: [{ tpAjusteBCLocImoveis: E.TipoAjusteBCLocacaoImovel.Outras, xTpAjusteBCLocImoveis: 'Taxa de teste', vAjusteBCLocImoveis: 100 }] },
          { end: { CEP: '30100000', xLgr: 'Rua Teste', nro: '100', xCpl: 'Apto 1', xBairro: 'Centro' } },
        ],
      },
    }),
  }),

  /** Emissão pelo intermediário, condomínio, obra e evento por endereço. */
  condominio: dps('4', {
    tipoEmitente: E.EmitenteDPS.Intermediario,
    motivoEmissao: E.MotivoEmissaoTomadorIntermediario.RejeicaoDaNfse,
    chaveNfseRejeitada: CHAVE,
    prestador: { nif: '1234567890', nome: 'PRESTADOR EXTERIOR FICTICIO', endereco: exterior, regimeTributario: { opSimpNac: 3, regEspTrib: 0 } },
    destinatario: { cpf: '12345678909', nome: 'Pessoa Exemplo' },
    intermediario: pessoa,
    servico: {
      localPrestacao: { cLocPrestacao: MUN }, codigoServico: { cServTribNac: '120101' }, xDescServ: 'Condomínio de teste',
      obra: { endereco: enderecoSimples },
      atvEvento: { xNome: 'Evento Exemplo', dtIni: '2026-12-01', dtFim: '2026-12-02', endereco: enderecoSimples },
    },
    valores: { vServico: 1000, vReceb: 900 },
    tributacao: { indicadorTotalTributos: 0 },
    ibsCbs: ibsCbs({
      condominios: {
        dVencOrig: '2026-12-10',
        gCobranca: [{ tpCobranca: E.TipoCobrancaCondominio.Outra, xTpCobranca: 'Taxa de teste', vCobranca: 100, gDetCobranca: [{ tpDetCobranca: '999', xTpDetCobranca: 'Detalhe', vDetCobranca: 100 }] }],
        gDesconto: [{ tpDesconto: E.TipoDescontoCondominio.Incondicionado, xTpDesconto: 'Pontualidade', vDesconto: 10 }],
      },
    }),
  }),

  /** Prestador sem NIF e evento no exterior. */
  eventoExterior: dps('5', {
    tipoEmitente: E.EmitenteDPS.Tomador,
    motivoEmissao: E.MotivoEmissaoTomadorIntermediario.ImportacaoServico,
    prestador: { codigoNaoNif: E.MotivoNaoNif.NaoExigenciaDoNif, nome: 'PRESTADOR EXTERIOR FICTICIO', endereco: exterior, regimeTributario: { opSimpNac: 1, regEspTrib: 0 } },
    tomador: { cnpj: CNPJ, nome: 'Empresa Exemplo LTDA', endereco },
    destinatario: { nif: '1234567890', nome: 'DESTINATARIO EXTERIOR FICTICIO' },
    servico: {
      localPrestacao: { cLocPrestacao: MUN }, codigoServico: { cServTribNac: '120101' }, xDescServ: 'Evento de teste',
      atvEvento: { xNome: 'Evento Exemplo', dtIni: '2026-12-01', dtFim: '2026-12-02', endereco: { xLgr: 'EXAMPLE STREET', nro: '100', xBairro: 'EXAMPLE', exterior: { cEndPost: '00000', xCidade: 'EXAMPLE CITY', xEstProvReg: 'EXAMPLE STATE' } } },
    },
    tributacao: { percentualTotalTributosFederais: 10, percentualTotalTributosEstaduais: 0, percentualTotalTributosMunicipais: 2 },
  }),
}
