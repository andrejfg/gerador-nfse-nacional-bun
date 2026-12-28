/**
 * Exemplo 15 — Emissão com competência retroativa
 *
 * Cenário: hoje é 07/01 e a nota se refere a um serviço de 31/12 (mês anterior).
 *
 *   dhEmi   = agora (data/hora real da emissão — NÃO é retroagível)
 *   dCompet = 31/12 (data em que se iniciou a prestação — pode ser passada)
 *
 * O SDK não impõe janela entre as duas datas: só valida o formato de cada uma.
 * Quem decide é a SEFIN. O exemplo faz no cliente a única checagem óbvia
 * (competência não pode ser posterior à emissão) e manda o resto para a API.
 *
 * Uso:
 *   bun run example 15                 # competência = último dia do mês anterior
 *   bun run example 15 2026-12-31      # competência explícita (YYYY-MM-DD)
 */

import { env } from './env.ts'
import {
  ContribuinteService,
  validateDps,
  TipoAmbiente,
  EmitenteDPS,
  TributacaoIssqn,
  TipoRetencaoIssqn,
  OpcaoSimplesNacional,
  RegimeEspecialTributacao,
  generateDpsId,
  generateNumDps,
  formatDhEmissao,
  formatDataCompetencia,
  type DpsData,
  type NfseContext,
} from 'nfse-nacional'

// ---------------------------------------------------------------------------
// Datas do cenário
// ---------------------------------------------------------------------------

const agora = new Date()
const ultimoDiaMesAnterior = new Date(agora.getFullYear(), agora.getMonth(), 0)

const dataEmissao = formatDhEmissao(agora, -3)
const dataCompetencia = process.argv[2] ?? formatDataCompetencia(ultimoDiaMesAnterior)

// Comparação lexicográfica funciona porque os dois lados estão em YYYY-MM-DD.
if (dataCompetencia > dataEmissao.slice(0, 10)) {
  console.error(`❌ Competência ${dataCompetencia} é posterior à emissão ${dataEmissao.slice(0, 10)}.`)
  console.error('   Emissão adiantada não existe: emita no dia da prestação ou depois.')
  process.exit(1)
}

console.log('📅 Cenário de competência retroativa:')
console.log('  dhEmi   (emissão)    :', dataEmissao)
console.log('  dCompet (competência):', dataCompetencia)
console.log()

// ---------------------------------------------------------------------------
// Contexto e DPS (idêntico ao exemplo 1, exceto as datas)
// ---------------------------------------------------------------------------

const context: NfseContext = {
  ambiente: TipoAmbiente.Homologacao,
  certificatePath: env.certPath,
  certificatePassword: env.certPassword,
  codigoMunicipio: env.codIbgePrestador,
  debug: true,
}

const numeroDps = generateNumDps()

const dps: DpsData = {
  infDps: {
    id: generateDpsId(env.cnpjPrestador, env.codIbgePrestador, '001', numeroDps),
    tipoAmbiente: TipoAmbiente.Homologacao,
    dataEmissao,
    numeroDps,
    serie: '001',
    dataCompetencia,
    tipoEmitente: EmitenteDPS.Prestador,
    codigoLocalEmissao: env.codIbgePrestador,

    prestador: {
      cnpj: env.cnpjPrestador,
      telefone: env.prestadorTelefone || undefined,
      email: env.prestadorEmail || undefined,
      regimeTributario: {
        opSimpNac: OpcaoSimplesNacional.NaoOptante,
        regEspTrib: RegimeEspecialTributacao.Nenhum,
      },
    },

    tomador: {
      cnpj: env.cnpjTomadorPj,
      nome: env.nomeTomadorPj,
      endereco: {
        cMun: env.codIbgeTomadorPj,
        cep: env.cepTomadorPj,
        xLgr: env.logradouroTomadorPj,
        nro: env.numeroTomadorPj,
        xCpl: env.complementoTomadorPj || undefined,
        xBairro: env.bairroTomadorPj,
      },
    },

    servico: {
      localPrestacao: { cLocPrestacao: env.codIbgePrestador },
      codigoServico: {
        cServTribNac: '100102',
        cNBSPrinc: '109102000',
      },
      xDescServ: `${env.descricaoServico} (serviço prestado em ${dataCompetencia})`,
    },

    valores: {
      vServico: env.valorServico,
    },

    tributacao: {
      issqn: {
        tributacaoIssqn: TributacaoIssqn.OperacaoTributavel,
        tipoRetencaoIssqn: TipoRetencaoIssqn.NaoRetido,
      },
      federal: {
        cstPisCofins: '00',
      },
      percentualTotalTributosFederais: 11.33,
      percentualTotalTributosEstaduais: 0.00,
      percentualTotalTributosMunicipais: 2.00,
    },
  },
}

// ---------------------------------------------------------------------------
// Validação + emissão
// ---------------------------------------------------------------------------

const validation = validateDps(dps)

if (!validation.isValid) {
  console.error('❌ DPS inválido:')
  validation.errors.forEach(e => console.error('  •', e))
  process.exit(1)
}

console.log('✅ DPS válido. Enviando para homologação...\n')

const service = new ContribuinteService(context)
const response = await service.emitir(dps)

console.log('📨 Resposta da SEFIN:')
console.log('  cStat       :', response.cStat)
console.log('  xMotivo     :', response.xMotivo)
console.log('  chaveAcesso :', response.chaveAcesso ?? '-')
console.log('  nNFSe       :', response.nfse?.infNfse?.nNFSe ?? '-')
console.log('  dhProc      :', response.nfse?.infNfse?.dhProc ?? '-')
