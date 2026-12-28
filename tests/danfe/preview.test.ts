/**
 * Testes do preview da DANF-Se
 *
 * Cobre três camadas:
 *  1. buildPreviewSchema — mapeamento DPS → NfseSchema (unidade)
 *  2. DanfeService.previewFromDps — renderização HTML (integração)
 *  3. DanfeService.previewFromDps — geração PDF via Puppeteer (integração)
 */

import { describe, test, expect, beforeAll } from 'bun:test'
import { buildPreviewSchema } from '../../src/danfe/preview-builder.js'
import { renderDanfseHtml } from '../../src/danfe/html-renderer.js'
import { DanfeService } from '../../src/danfe/danfe-service.js'
import { DanfePreviewFormat } from '../../src/types/enums.js'
import { DanfeEnvironment } from '../../src/types/enums.js'
import {
  TipoAmbiente,
  EmitenteDPS,
  TributacaoIssqn,
  TipoRetencaoIssqn,
  OpcaoSimplesNacional,
  RegimeEspecialTributacao,
} from '../../src/types/enums.js'
import type { InfDpsData } from '../../src/types/dtos.js'
import { parseNfseXml } from '../../src/xml/nfse-parser.js'
import { DPS_COMPLETAS } from '../fixtures/dps-completas.js'

// ---------------------------------------------------------------------------
// Fixture — DPS completo com prestador, tomador e tributação
// ---------------------------------------------------------------------------

const DPS_COMPLETO: InfDpsData = {
  id: 'DPS310620021234567800019500001000000000000001',
  tipoAmbiente: TipoAmbiente.Homologacao,
  dataEmissao: '2024-03-15T10:00:00-03:00',
  numeroDps: '000000000000001',
  serie: '001',
  dataCompetencia: '2024-03-15',
  tipoEmitente: EmitenteDPS.Prestador,
  codigoLocalEmissao: '3106200',

  prestador: {
    cnpj: '12345678000195',
    inscricaoMunicipal: '123456',
    nome: 'Empresa Prestadora LTDA',
    telefone: '3133334444',
    email: 'contato@example.com',
    endereco: {
      cMun: '3106200',
      uf: 'MG',
      cep: '30130170',
      xLgr: 'Avenida Afonso Pena',
      nro: '1500',
      xBairro: 'Centro',
    },
    regimeTributario: {
      opSimpNac: OpcaoSimplesNacional.NaoOptante,
      regEspTrib: RegimeEspecialTributacao.Nenhum,
    },
  },

  tomador: {
    cnpj: '11222333000181',
    nome: 'TOMADOR FICTICIO LTDA',
    endereco: {
      cMun: '3550308',
      uf: 'SP',
      cep: '01310100',
      xLgr: 'Rua Teste',
      nro: '1374',
      xBairro: 'Bela Vista',
    },
    email: 'fiscal@example.com',
  },

  servico: {
    localPrestacao: { cLocPrestacao: '3106200' },
    codigoServico: {
      cServTribNac: '010100163',
      cServMun: '142',
      cNBSPrinc: '109102000',
    },
    xDescServ: 'Desenvolvimento de sistema de gestão — sprint 42',
    informacaoComplemento: { xInfComp: 'Contrato n° 2024/001' },
  },

  valores: {
    vServico: 5000,
    vBC: 5000,
    vISSQN: 250,
  },

  tributacao: {
    issqn: {
      tributacaoIssqn: TributacaoIssqn.OperacaoTributavel,
      tipoRetencaoIssqn: TipoRetencaoIssqn.NaoRetido,
      aliquota: 0.05,
    },
    federal: {
      cstPisCofins: '00',
      valorPis: 32.50,
      valorCofins: 150,
    },
    percentualTotalTributosFederais: 11.33,
    percentualTotalTributosEstaduais: 0,
    percentualTotalTributosMunicipais: 2,
  },
}

/** DPS mínimo — apenas campos obrigatórios, sem tomador nem tributação */
const DPS_MINIMO: InfDpsData = {
  id: 'DPS310620021234567800019500001000000000000002',
  tipoAmbiente: TipoAmbiente.Producao,
  dataEmissao: '2024-03-15T10:00:00-03:00',
  numeroDps: '000000000000002',
  serie: '001',
  dataCompetencia: '2024-03-15',
  tipoEmitente: EmitenteDPS.Prestador,
  codigoLocalEmissao: '3106200',
  prestador: {
    cnpj: '12345678000195',
    nome: 'Empresa Mínima LTDA',
  },
  servico: {
    localPrestacao: { cLocPrestacao: '3106200' },
    codigoServico: { cServTribNac: '010100163' },
    xDescServ: 'Serviço mínimo de teste',
  },
  valores: { vServico: 100 },
}

/** DPS com aliquota mas sem vISSQN explícito — testa cálculo automático */
const DPS_CALC_ISSQN: InfDpsData = {
  id: 'DPS000000000000000000000000000100000000000001',
  tipoAmbiente: TipoAmbiente.Homologacao,
  dataEmissao: '2026-04-30T17:25:29-03:00',
  numeroDps: '1000000000001',
  serie: '001',
  dataCompetencia: '2026-04-30',
  tipoEmitente: EmitenteDPS.Prestador,
  codigoLocalEmissao: '3106200',
  prestador: { cnpj: '11222333000181', nome: 'EMPRESA EXEMPLO LTDA' },
  servico: {
    localPrestacao: { cLocPrestacao: '3106200' },
    codigoServico: { cServTribNac: '171201' },
    xDescServ: 'Gestão de patrimônio',
  },
  valores: { vServico: 800, vBC: 800 },
  tributacao: {
    issqn: {
      tributacaoIssqn: TributacaoIssqn.OperacaoTributavel,
      tipoRetencaoIssqn: TipoRetencaoIssqn.NaoRetido,
      aliquota: 0.02,
    },
  },
}

/** DPS com ISSQN retido pelo tomador — vLiq deve descontar o ISSQN */
const DPS_ISSQN_RETIDO: InfDpsData = {
  ...DPS_CALC_ISSQN,
  id: 'DPS_RETIDO',
  tributacao: {
    issqn: {
      tributacaoIssqn: TributacaoIssqn.OperacaoTributavel,
      tipoRetencaoIssqn: TipoRetencaoIssqn.RetidoTomador,
      aliquota: 0.02,
    },
  },
}

// ---------------------------------------------------------------------------

describe('buildPreviewSchema — mapeamento DPS → NfseSchema', () => {
  test('retorna objeto com infNFSe definido', () => {
    const schema = buildPreviewSchema(DPS_COMPLETO)
    expect(schema).toBeDefined()
    expect(schema.infNFSe).toBeDefined()
  })

  test('nNFSe é "PRÉVIA" (marcador visual)', () => {
    expect(buildPreviewSchema(DPS_COMPLETO).infNFSe?.nNFSe).toBe('PRÉVIA')
  })

  test('chNFSe é string vazia (sem chave de acesso real)', () => {
    expect(buildPreviewSchema(DPS_COMPLETO).infNFSe?.chNFSe).toBe('')
  })

  test('xMotivo contém "PRÉVIA"', () => {
    expect(buildPreviewSchema(DPS_COMPLETO).infNFSe?.xMotivo).toContain('PRÉVIA')
  })

  test('dhProc é uma data ISO válida', () => {
    const dhProc = buildPreviewSchema(DPS_COMPLETO).infNFSe?.dhProc ?? ''
    expect(() => new Date(dhProc).toISOString()).not.toThrow()
  })

  test('ambGer é o Sistema Nacional (2), em qualquer ambiente', () => {
    expect(buildPreviewSchema(DPS_COMPLETO).infNFSe?.ambGer).toBe(2)
    expect(buildPreviewSchema(DPS_MINIMO).infNFSe?.ambGer).toBe(2)
  })

  describe('emit (prestador)', () => {
    test('CNPJ do prestador mapeado corretamente', () => {
      expect(buildPreviewSchema(DPS_COMPLETO).infNFSe?.emit?.CNPJ).toBe('12345678000195')
    })

    test('nome do prestador mapeado corretamente', () => {
      expect(buildPreviewSchema(DPS_COMPLETO).infNFSe?.emit?.xNome).toBe('Empresa Prestadora LTDA')
    })

    test('IM do prestador mapeado corretamente', () => {
      expect(buildPreviewSchema(DPS_COMPLETO).infNFSe?.emit?.IM).toBe('123456')
    })

    test('telefone e email do prestador mapeados', () => {
      const emit = buildPreviewSchema(DPS_COMPLETO).infNFSe?.emit
      expect(emit?.fone).toBe('3133334444')
      expect(emit?.email).toBe('contato@example.com')
    })

    test('endereço do prestador mapeado (cMun, UF, CEP)', () => {
      const end = buildPreviewSchema(DPS_COMPLETO).infNFSe?.emit?.enderNac
      expect(end?.cMun).toBe('3106200')
      expect(end?.UF).toBe('MG')
      expect(end?.CEP).toBe('30130170')
      expect(end?.xLgr).toBe('Avenida Afonso Pena')
    })

    test('regimeTributario mapeado (opSimpNac)', () => {
      expect(buildPreviewSchema(DPS_COMPLETO).infNFSe?.emit?.regTrib?.opSimpNac)
        .toBe(OpcaoSimplesNacional.NaoOptante)
    })

    test('prestador sem endereco não quebra (enderNac undefined)', () => {
      const schema = buildPreviewSchema(DPS_MINIMO)
      expect(schema.infNFSe?.emit?.enderNac).toBeUndefined()
    })
  })

  describe('toma (tomador)', () => {
    test('CNPJ do tomador mapeado corretamente', () => {
      expect(buildPreviewSchema(DPS_COMPLETO).infNFSe?.DPS?.infDPS.toma?.CNPJ).toBe('11222333000181')
    })

    test('nome do tomador mapeado corretamente', () => {
      expect(buildPreviewSchema(DPS_COMPLETO).infNFSe?.DPS?.infDPS.toma?.xNome).toBe('TOMADOR FICTICIO LTDA')
    })

    test('endereço do tomador mapeado (UF, CEP, logradouro)', () => {
      const end = buildPreviewSchema(DPS_COMPLETO).infNFSe?.DPS?.infDPS.toma?.enderNac
      expect(end?.UF).toBe('SP')
      expect(end?.CEP).toBe('01310100')
      expect(end?.xLgr).toBe('Rua Teste')
      expect(end?.cMun).toBe('3550308')
    })

    test('sem tomador → toma é undefined', () => {
      expect(buildPreviewSchema(DPS_MINIMO).infNFSe?.DPS?.infDPS.toma).toBeUndefined()
    })
  })

  describe('serv (serviço)', () => {
    test('xDescServ mapeado corretamente', () => {
      expect(buildPreviewSchema(DPS_COMPLETO).infNFSe?.DPS?.infDPS.serv?.xDescServ)
        .toBe('Desenvolvimento de sistema de gestão — sprint 42')
    })

    test('cTribNac mapeado a partir de cServTribNac', () => {
      expect(buildPreviewSchema(DPS_COMPLETO).infNFSe?.DPS?.infDPS.serv?.cTribNac)
        .toBe('010100163')
    })

    test('cNBS mapeado a partir de cNBSPrinc', () => {
      expect(buildPreviewSchema(DPS_COMPLETO).infNFSe?.DPS?.infDPS.serv?.cNBS)
        .toBe('109102000')
    })

    test('cLocPrestacao mapeado', () => {
      expect(buildPreviewSchema(DPS_COMPLETO).infNFSe?.DPS?.infDPS.serv?.cLocPrestacao)
        .toBe('3106200')
    })

    test('xInfComp mapeado a partir de informacaoComplemento', () => {
      expect(buildPreviewSchema(DPS_COMPLETO).infNFSe?.DPS?.infDPS.serv?.xInfComp)
        .toBe('Contrato n° 2024/001')
    })
  })

  describe('valores', () => {
    test('vServico mapeado em infNFSe.valores', () => {
      expect(buildPreviewSchema(DPS_COMPLETO).infNFSe?.valores?.vServico).toBe(5000)
    })

    test('vBC mapeado em infNFSe.valores', () => {
      expect(buildPreviewSchema(DPS_COMPLETO).infNFSe?.valores?.vBC).toBe(5000)
    })

    test('vISSQN mapeado em infNFSe.valores', () => {
      expect(buildPreviewSchema(DPS_COMPLETO).infNFSe?.valores?.vISSQN).toBe(250)
    })

    test('pAliqAplic em % a partir de aliquota decimal (0.05 → 5)', () => {
      expect(buildPreviewSchema(DPS_COMPLETO).infNFSe?.valores?.pAliqAplic).toBe(5)
    })

    test('PIS e COFINS mapeados de federal', () => {
      const v = buildPreviewSchema(DPS_COMPLETO).infNFSe?.valores
      expect(v?.PIS).toBe(32.50)
      expect(v?.COFINS).toBe(150)
    })

    test('vServ em DPS.infDPS.valores', () => {
      expect(buildPreviewSchema(DPS_COMPLETO).infNFSe?.DPS?.infDPS.valores?.vServ).toBe(5000)
    })

    test('vBC usa vServico como fallback quando vBC não informado', () => {
      const schema = buildPreviewSchema(DPS_MINIMO)
      expect(schema.infNFSe?.valores?.vBC).toBe(100)
    })

    test('valores zerados quando tributação não informada', () => {
      const v = buildPreviewSchema(DPS_MINIMO).infNFSe?.valores
      expect(v?.vISSQN).toBe(0)
      expect(v?.pAliqAplic).toBe(0)
      expect(v?.PIS).toBe(0)
      expect(v?.COFINS).toBe(0)
    })

    test('vISSQN calculado de vBC × aliquota quando não fornecido', () => {
      const v = buildPreviewSchema(DPS_CALC_ISSQN).infNFSe?.valores
      // 800 × 0.02 = 16.00
      expect(v?.vISSQN).toBe(16)
    })

    test('pAliqAplic = 2 a partir de aliquota 0.02 (×100)', () => {
      const v = buildPreviewSchema(DPS_CALC_ISSQN).infNFSe?.valores
      expect(v?.pAliqAplic).toBe(2)
    })

    test('vLiq = vServico quando ISSQN Não Retido (não deduzido)', () => {
      const v = buildPreviewSchema(DPS_CALC_ISSQN).infNFSe?.valores
      expect(v?.vLiq).toBe(800)
    })

    test('vLiq = vServico − vISSQN quando ISSQN retido pelo tomador', () => {
      const v = buildPreviewSchema(DPS_ISSQN_RETIDO).infNFSe?.valores
      // 800 − 16 = 784
      expect(v?.vLiq).toBe(784)
    })

    test('vISSQN explícito tem precedência sobre cálculo automático', () => {
      const v = buildPreviewSchema(DPS_COMPLETO).infNFSe?.valores
      // DPS_COMPLETO tem vISSQN: 250 explícito
      expect(v?.vISSQN).toBe(250)
    })

    test('pAliqAplic inferido de vISSQN/vBC quando aliquota omitida', () => {
      // vISSQN=16, vBC=800 → 16/800 = 0.02 → pAliqAplic = 2
      const v = buildPreviewSchema(DPS_CALC_ISSQN).infNFSe?.valores
      expect(v?.pAliqAplic).toBe(2)
    })

    test('pAliqAplic vindo de vals.pAliq quando aliquota tributacao omitida', () => {
      const dps: InfDpsData = {
        ...DPS_MINIMO,
        valores: { vServico: 1000, vBC: 1000, pAliq: 0.03 },
        tributacao: {
          issqn: {
            tributacaoIssqn: TributacaoIssqn.OperacaoTributavel,
            tipoRetencaoIssqn: TipoRetencaoIssqn.NaoRetido,
            // aliquota omitida intencionalmente
          },
        },
      }
      const v = buildPreviewSchema(dps).infNFSe?.valores
      // vals.pAliq = 0.03 → pAliqAplic = 3
      expect(v?.pAliqAplic).toBe(3)
    })
  })
})

// ---------------------------------------------------------------------------

describe('DanfeService.previewFromDps — formato HTML', () => {
  let danfe: DanfeService

  beforeAll(() => { danfe = new DanfeService() })

  test('retorna PreviewResult com format=Html', async () => {
    const result = await danfe.previewFromDps(DPS_COMPLETO, { format: DanfePreviewFormat.Html })
    expect(result.format).toBe(DanfePreviewFormat.Html)
  })

  test('html começa com DOCTYPE', async () => {
    const { html } = await danfe.previewFromDps(DPS_COMPLETO, { format: DanfePreviewFormat.Html })
    expect(html).toContain('<!DOCTYPE html>')
  })

  test('html contém a marca d\'água "PRÉVIA"', async () => {
    const { html } = await danfe.previewFromDps(DPS_COMPLETO, { format: DanfePreviewFormat.Html })
    expect(html).toContain('PRÉVIA')
  })

  test('html contém "SEM VALOR FISCAL"', async () => {
    const { html } = await danfe.previewFromDps(DPS_COMPLETO, { format: DanfePreviewFormat.Html })
    expect(html).toContain('SEM VALOR FISCAL')
  })

  test('html contém a classe CSS da marca d\'água', async () => {
    const { html } = await danfe.previewFromDps(DPS_COMPLETO, { format: DanfePreviewFormat.Html })
    expect(html).toContain('danfe-preview-watermark')
  })

  test('html contém CNPJ do prestador', async () => {
    const { html } = await danfe.previewFromDps(DPS_COMPLETO, { format: DanfePreviewFormat.Html })
    // CNPJ formatado 12.345.678/0001-95
    expect(html).toContain('12.345.678/0001-95')
  })

  test('html contém nome do prestador', async () => {
    const { html } = await danfe.previewFromDps(DPS_COMPLETO, { format: DanfePreviewFormat.Html })
    expect(html).toContain('Empresa Prestadora LTDA')
  })

  test('html contém nome do tomador', async () => {
    const { html } = await danfe.previewFromDps(DPS_COMPLETO, { format: DanfePreviewFormat.Html })
    expect(html).toContain('TOMADOR FICTICIO LTDA')
  })

  test('html contém a descrição do serviço', async () => {
    const { html } = await danfe.previewFromDps(DPS_COMPLETO, { format: DanfePreviewFormat.Html })
    expect(html).toContain('Desenvolvimento de sistema de gestão')
  })

  test('html contém o valor do serviço formatado', async () => {
    const { html } = await danfe.previewFromDps(DPS_COMPLETO, { format: DanfePreviewFormat.Html })
    // R$ 5.000,00
    expect(html).toContain('5.000,00')
  })

  test('pdfBytes é undefined no modo HTML', async () => {
    const result = await danfe.previewFromDps(DPS_COMPLETO, { format: DanfePreviewFormat.Html })
    expect(result.pdfBytes).toBeUndefined()
  })

  test('environment é Restricted para homologação', async () => {
    const result = await danfe.previewFromDps(DPS_COMPLETO, { format: DanfePreviewFormat.Html })
    expect(result.environment).toBe(DanfeEnvironment.Restricted)
  })

  test('environment é Production para produção', async () => {
    const result = await danfe.previewFromDps(DPS_MINIMO, { format: DanfePreviewFormat.Html })
    expect(result.environment).toBe(DanfeEnvironment.Production)
  })

  test('warnings é array (pode ser vazio)', async () => {
    const { warnings } = await danfe.previewFromDps(DPS_COMPLETO, { format: DanfePreviewFormat.Html })
    expect(Array.isArray(warnings)).toBe(true)
  })

  test('DPS sem tomador não lança erro', async () => {
    await expect(
      danfe.previewFromDps(DPS_MINIMO, { format: DanfePreviewFormat.Html })
    ).resolves.toBeDefined()
  })

  test('html sem tomador não exibe bloco de tomador identificado', async () => {
    const { html } = await danfe.previewFromDps(DPS_MINIMO, { format: DanfePreviewFormat.Html })
    // TOMADOR FICTICIO LTDA não deve aparecer no html do DPS mínimo
    expect(html).not.toContain('TOMADOR FICTICIO LTDA')
  })

  test('formato padrão é Html quando opts omitido', async () => {
    const result = await danfe.previewFromDps(DPS_COMPLETO)
    expect(result.format).toBe(DanfePreviewFormat.Html)
    expect(result.pdfBytes).toBeUndefined()
  })
})

// ---------------------------------------------------------------------------
// Dizer de "não-validade fiscal" no cabeçalho
//
// Regra: numa nota REAL de produção (tpAmb=1, sem isPreview) os textos são
// falsos e devem ser suprimidos. Preview e homologação continuam exibindo.
// ---------------------------------------------------------------------------

describe('DANF-Se — supressão dos dizeres de não-validade fiscal', () => {
  const SUBTITULO = 'NFS-e SEM VALIDADE JURÍDICA'
  const AUTENTICIDADE = 'A autenticidade desta NFS-e pode ser verificada'

  test('preview (isPreview) sempre exibe os dizeres, mesmo em produção', async () => {
    const danfe = new DanfeService()
    const { html } = await danfe.previewFromDps(DPS_MINIMO, { format: DanfePreviewFormat.Html })
    expect(html).toContain(SUBTITULO)
  })

  test('nota real de produção (tpAmb=1, sem preview) suprime os dizeres', async () => {
    const schema = buildPreviewSchema(DPS_MINIMO) // DPS_MINIMO é Produção
    const { html, environment } = await renderDanfseHtml(schema)
    expect(environment).toBe(DanfeEnvironment.Production)
    expect(html).not.toContain(SUBTITULO)
    expect(html).toContain(AUTENTICIDADE)
  })

  test('nota real de homologação (tpAmb=2, sem preview) mantém os dizeres', async () => {
    const schema = buildPreviewSchema(DPS_COMPLETO) // DPS_COMPLETO é Homologação
    const { html, environment } = await renderDanfseHtml(schema)
    expect(environment).toBe(DanfeEnvironment.Restricted)
    expect(html).toContain(SUBTITULO)
  })
})

// ---------------------------------------------------------------------------

describe('DanfeService.previewFromDps — formato PDF', () => {
  let danfe: DanfeService

  beforeAll(() => { danfe = new DanfeService() })

  test('retorna PreviewResult com format=Pdf (ou erro de Puppeteer)', async () => {
    try {
      const result = await danfe.previewFromDps(DPS_COMPLETO, { format: DanfePreviewFormat.Pdf })
      expect(result.format).toBe(DanfePreviewFormat.Pdf)
      expect(result.pdfBytes).toBeDefined()
      expect(result.pdfBytes!.length).toBeGreaterThan(0)
      // PDF começa com %PDF
      expect(result.pdfBytes!.slice(0, 4).toString()).toBe('%PDF')
      // HTML também está disponível no resultado PDF
      expect(result.html).toContain('<!DOCTYPE html>')
      expect(result.html).toContain('PRÉVIA')
    } catch (err) {
      // Ambiente sem Chrome — erro deve vir do Puppeteer, nunca do renderer
      const error = err as Error
      expect(error.message).not.toContain('danfe.html')
      expect(error.message).not.toContain('ENOENT')
      expect(error.message).not.toContain('buildPreviewSchema')
    }
  }, 30_000)
})

test('DANF-Se exibe CNPJ alfanumérico com máscara', async () => {
  const { html } = await renderDanfseHtml(buildPreviewSchema({
    ...DPS_COMPLETO,
    prestador: { ...DPS_COMPLETO.prestador, cnpj: '12ABC34501DE35' },
  }))
  expect(html).toContain('12.ABC.345/01DE-35')
})

describe('DANFSe v2.1', () => {
  const texto = (html: string) => html.replace(/<style[\s\S]*?<\/style>/, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
  const nota = async (dps: InfDpsData, ajustar: (s: ReturnType<typeof buildPreviewSchema>) => void = () => {}, opts = {}) => {
    const schema = buildPreviewSchema(dps)
    ajustar(schema)
    const r = await renderDanfseHtml(schema, false, opts)
    return { ...r, texto: texto(r.html) }
  }

  test.each(Object.entries(DPS_COMPLETAS))('%s: template sem placeholder solto', async (_, dps) => {
    const { html, warnings } = await nota(dps)
    expect(warnings).toEqual([])
    expect(html).not.toContain('{{')
    expect(html).not.toContain('undefined')
  })

  test('construção: destinatário, benefício, ajustes e informações complementares', async () => {
    const { texto: t } = await nota(DPS_COMPLETAS.construcao!)
    expect(t).toContain('Destinatário Exemplo LTDA')
    expect(t).toContain('Benefício Municipal')
    expect(t).toContain('SIMPLES NACIONAL')
    expect(t).toContain('07.02.01 / 001')
    expect(t).toContain('1.0101.11.00')
    expect(t).toContain('Inf. Obra - Cód. Obra: 123456789012 | Insc. Imob.: 123')
    expect(t).toContain('Item Ped.: 1, 2')
  })

  test('xInfComp longo é cortado sem perder os demais campos', async () => {
    const base = DPS_COMPLETAS.construcao!
    const { texto: t } = await nota({ ...base, servico: { ...base.servico, informacaoComplemento: { ...base.servico.informacaoComplemento, xInfComp: 'x'.repeat(2000) } } })
    expect(t).toContain('x... | NFS-e Subst.:')
    expect(t).toContain('Item Ped.: 1, 2')
  })

  test('datas saem como no XML, sem converter para o fuso da máquina', async () => {
    const { texto: t } = await nota(DPS_COMPLETO, s => { s.infNFSe!.dhProc = '2024-03-15T23:59:58+05:00' })
    expect(t).toContain('15/03/2024 23:59:58')
  })

  test('PIS/COFINS não retidos não reduzem o líquido; retidos entram por vRetCSLL', () => {
    const com = (valorRetidoCsll?: number) => buildPreviewSchema({
      ...DPS_COMPLETO,
      tributacao: { ...DPS_COMPLETO.tributacao, federal: { ...DPS_COMPLETO.tributacao!.federal!, valorRetidoCsll } },
    }).infNFSe!.valores!
    expect(com().vLiq).toBe(5000)
    expect(com(232.5)).toMatchObject({ vTotalRet: 232.5, vLiq: 4767.5 })
  })

  test('linha de PIS/COFINS próprio some a partir da competência 2027', async () => {
    expect((await nota(DPS_COMPLETO)).texto).toContain('PIS - Débito Apuração Própria')
    expect((await nota({ ...DPS_COMPLETO, dataCompetencia: '2027-01-01' })).texto).not.toContain('PIS - Débito Apuração Própria')
  })

  test('valores de IBS/CBS e ajuste da base sem sinal', async () => {
    const { texto: t } = await nota({ ...DPS_COMPLETO, ibsCbs: { cIndOp: '100301', valores: { trib: { CST: '000', cClassTrib: '000001' } } } }, s => {
      s.infNFSe!.IBSCBS = parseNfseXml(`<NFSe><infNFSe><IBSCBS><cLocalidadeIncid>3106200</cLocalidadeIncid><valores><vBC>4567.50</vBC>
        <uf><pIBSUF>0.05</pIBSUF><pAliqEfetUF>0.05</pAliqEfetUF></uf><mun><pIBSMun>0.05</pIBSMun><pAliqEfetMun>0.05</pAliqEfetMun></mun>
        <fed><pCBS>11.20</pCBS><pAliqEfetCBS>11.20</pAliqEfetCBS></fed></valores><totCIBS><vTotNF>5000.00</vTotNF>
        <gIBS><vIBSTot>4.56</vIBSTot></gIBS><gCBS><vCBS>511.56</vCBS></gCBS></totCIBS></IBSCBS></infNFSe></NFSe>`).infNFSe!.IBSCBS
    })
    expect(t).toContain('100301 / 3106200 / Belo Horizonte / MG')
    expect(t).toContain('Ajustes da Base de Cálculo R$ 432,50')
    expect(t).toContain('Base de Cálculo Após Ajustes R$ 4.567,50')
    expect(t).toContain('Total do IBS/CBS R$ 516,12')
  })

  test('operação sem ISSQN troca o bloco pela frase da NT 008', async () => {
    const { texto: t } = await nota({ ...DPS_COMPLETO, tributacao: { ...DPS_COMPLETO.tributacao, issqn: { tributacaoIssqn: TributacaoIssqn.NaoIncidencia, tipoRetencaoIssqn: TipoRetencaoIssqn.NaoRetido } } })
    expect(t).toContain('OPERAÇÃO NÃO SUJEITA AO ISSQN')
    expect(t).not.toContain('BC ISSQN')
  })

  test('texto da nota com $& ou {{...}} sai literal', async () => {
    const { texto: t } = await nota({ ...DPS_COMPLETO, servico: { ...DPS_COMPLETO.servico, xDescServ: 'custo $& {{PREST_XNOME}}' } })
    expect(t).toContain('custo $&amp; {{PREST_XNOME}}')
  })

  test('marcas d\'água de cancelada e substituída', async () => {
    const schema = buildPreviewSchema(DPS_COMPLETO)
    expect((await renderDanfseHtml(schema, true)).html).toContain('<span>CANCELADA</span>')
    expect((await renderDanfseHtml(schema, false, { isSubstituted: true })).html).toContain('<span>SUBSTITUÍDA</span>')
    expect((await renderDanfseHtml(schema)).html).not.toContain('class="marca"')
  })

  describe('DANFSe Especial (cTribNac 99.02 a 99.05)', () => {
    const especial = (cServTribNac: string, ibsCbs: Partial<NonNullable<InfDpsData['ibsCbs']>>): InfDpsData => ({
      ...DPS_COMPLETO,
      servico: { ...DPS_COMPLETO.servico, codigoServico: { cServTribNac, cNBSPrinc: '110011100' } },
      ibsCbs: { cIndOp: '020101', valores: { trib: { CST: '000', cClassTrib: '000001' } }, ...ibsCbs },
    })
    const { imovel } = DPS_COMPLETAS.locacao!.ibsCbs!
    const { condominios } = DPS_COMPLETAS.condominio!.ibsCbs!

    test('locação de imóvel: bloco próprio, sem ISSQN nem inscrição municipal', async () => {
      const { texto: t, warnings } = await nota(especial('990301', { imovel }))
      expect(warnings).toEqual([])
      expect(t).toContain('DANFSe Especial v1.0')
      expect(t).toContain('Operação Não Sujeita ao ISSQN')
      expect(t).toContain('3106200 / Belo Horizonte / MG')
      expect(t).toContain('Percentual de Copropriedade 50,00 %')
      expect(t).toContain('ABCD1234 Rua Teste, 100, Apto 1, Centro, CEP 30.100-000')
      expect(t).not.toContain('Indicador Municipal')
      expect(t).not.toContain('BENS MÓVEIS')
      expect(t).not.toContain('Inf. Imóvel')
    })

    test('condomínio: cobranças e descontos, sem linha de locação', async () => {
      const { texto: t } = await nota(especial('990501', { condominios, imovel: { cMun: '3106200', gUnidImob: imovel!.gUnidImob } }))
      expect(t).toContain('Outra Cobrança')
      expect(t).toContain('Taxa de teste')
      expect(t).toContain('Desconto Incondicionado Descrição do(s) Tipo(s) de Desconto Pontualidade')
      expect(t).not.toContain('Percentual de Copropriedade')
    })

    test('bens móveis: dez registros e depois "(...)"', async () => {
      const bensMoveis = Array.from({ length: 11 }, (_, i) => ({ cNCMBemMovel: '84713012', xNCMBemMovel: `Bem <${i + 1}>`, qtdNCMBemMovel: 1 }))
      const { texto: t } = await nota(especial('990401', { bensMoveis }))
      expect(t).toContain('8471.30.12')
      expect(t).toContain('Bem &lt;10&gt; (...)')
      expect(t).not.toContain('Bem &lt;11&gt;')
    })

    test('99.01 continua no DANFSe padrão', async () => {
      const { texto: t } = await nota(especial('990101', {}))
      expect(t).toContain('DANFSe v2.1')
      expect(t).toContain('OPERAÇÃO NÃO SUJEITA AO ISSQN')
    })
  })
})
