/**
 * Exemplo 10 — Round-trip: extrair DPS de um XML, reemitir e comparar
 *
 * Pega um XML (NFS-e completa ou DPS avulso), extrai os dados do `<infDPS>`
 * para uma estrutura `DpsData`, valida com o Zod/regras de negócio, reemite
 * o XML via `buildDpsXml` (exportado do pacote) e compara byte a byte
 * (após normalização) com o original. O objetivo é provar que o builder
 * reconstrói o DPS fielmente.
 *
 * Uso:
 *   bun run example 10 <caminho-do-xml>
 *   bun examples/10-extrair-emitir-comparar.ts <caminho-do-xml>
 *
 * O caminho é obrigatório — não há default versionado porque XMLs reais de
 * NFS-e contêm dados sensíveis. Para iteração rápida contra um XML fixo,
 * crie `examples/10-extrair-emitir-comparar.local.ts` (arquivos `.local.ts`
 * são ignorados pelo git).
 */

import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve, basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  buildDpsXml,
  validateDps,
  parseDpsData,
  parseNfseXml,
  buildPreviewSchema,
  DanfeService,
  DanfePreviewFormat,
  type DpsData,
} from 'nfse-nacional'

const __dirname = dirname(fileURLToPath(import.meta.url))

const xmlPath = process.argv[2]
if (!xmlPath) {
  console.error('Uso: bun examples/10-extrair-emitir-comparar.ts <caminho-do-xml>')
  console.error('  Ex: bun examples/10-extrair-emitir-comparar.ts ./meu-teste.xml')
  console.error()
  console.error('Para um XML fixo de referência local, crie examples/10-extrair-emitir-comparar.local.ts')
  console.error('(arquivos *.local.ts são ignorados pelo git).')
  process.exit(1)
}

const fullPath = resolve(xmlPath)
console.log(`📄 Lendo: ${basename(fullPath)}\n`)
const originalXml = readFileSync(fullPath, 'utf-8')

// ---------------------------------------------------------------------------
// 1. Extrai o bloco <DPS>…</DPS> do XML
// ---------------------------------------------------------------------------

const dpsXml = extractDpsXml(originalXml)
if (!dpsXml) {
  console.error('❌ Não foi possível localizar o bloco <DPS> no XML informado.')
  process.exit(1)
}

// ---------------------------------------------------------------------------
// 2. Converte o XML de DPS em DpsData (parseDpsData)
// ---------------------------------------------------------------------------

const dps = parseDpsData(dpsXml)

console.log('✅ DPS extraído:')
console.log('  id             :', dps.infDps.id)
console.log('  nDPS           :', dps.infDps.numeroDps, '/ série', dps.infDps.serie ?? '-')
console.log('  prestador CNPJ :', dps.infDps.prestador.cnpj ?? '-')
console.log('  tomador        :', dps.infDps.tomador?.nome ?? '-')
console.log('  serviço        :', dps.infDps.servico.codigoServico.cServTribNac,
                                  '—', dps.infDps.servico.xDescServ)
console.log('  vServico       : R$', dps.infDps.valores.vServico.toFixed(2))
console.log()

// ---------------------------------------------------------------------------
// 3. Valida (Zod + regras de negócio)
// ---------------------------------------------------------------------------

const validation = validateDps(dps)
if (!validation.isValid) {
  console.error('❌ DPS inválido:')
  validation.errors.forEach(e => console.error('  •', e))
  process.exit(1)
}
console.log('✅ DpsData válido pelo validador.\n')

// ---------------------------------------------------------------------------
// 4. Reemite o XML usando o builder exportado do pacote
// ---------------------------------------------------------------------------

const rebuiltXml = buildDpsXml(dps)

// ---------------------------------------------------------------------------
// 5. Compara original vs reemitido (após normalização)
// ---------------------------------------------------------------------------

const normOriginal = normalizeXml(dpsXml)
const normRebuilt  = normalizeXml(rebuiltXml)
const prettyOriginal = prettyPrintXml(normOriginal)
const prettyRebuilt  = prettyPrintXml(normRebuilt)
const equal = normOriginal === normRebuilt

// ---------------------------------------------------------------------------
// 6. Comparação Preview × NFS-e (apenas para XMLs de NFS-e completa)
// ---------------------------------------------------------------------------

type PreviewCheck = { campo: string; sefin: number; preview: number; ok: boolean }
let previewChecks: PreviewCheck[] = []
let previewHtmlPath: string | null = null
let previewError: string | null = null

if (originalXml.includes('<NFSe')) {
  try {
    const nfseSchema  = parseNfseXml(originalXml)
    const sefinVal    = nfseSchema.infNFSe?.valores
    if (sefinVal) {
      // Para NaoOptante SN: DPS não carrega vISSQN/vBC — SEFIN os calcula.
      // Augmenta o DPS com os valores reais para que o preview possa inferir
      // alíquota e ISSQN apurado corretamente.
      const augDps: DpsData = {
        ...dps,
        infDps: {
          ...dps.infDps,
          valores: {
            ...dps.infDps.valores,
            vBC:    dps.infDps.valores.vBC    ?? sefinVal.vBC,
            vISSQN: dps.infDps.valores.vISSQN ?? (sefinVal.vISSQN > 0 ? sefinVal.vISSQN : undefined),
          },
        },
      }

      const pv = buildPreviewSchema(augDps.infDps).infNFSe?.valores
      const near = (a: number, b: number | undefined) => b != null && Math.abs(a - b) < 0.005

      previewChecks = [
        { campo: 'vBC',        sefin: sefinVal.vBC,        preview: pv?.vBC        ?? 0, ok: near(sefinVal.vBC,        pv?.vBC)        },
        { campo: 'pAliqAplic', sefin: sefinVal.pAliqAplic, preview: pv?.pAliqAplic ?? 0, ok: near(sefinVal.pAliqAplic, pv?.pAliqAplic) },
        { campo: 'vISSQN',     sefin: sefinVal.vISSQN,     preview: pv?.vISSQN     ?? 0, ok: near(sefinVal.vISSQN,     pv?.vISSQN)     },
        { campo: 'vLiq',       sefin: sefinVal.vLiq,        preview: pv?.vLiq       ?? 0, ok: near(sefinVal.vLiq,       pv?.vLiq)       },
      ]

      const danfe = new DanfeService()
      const previewResult = await danfe.previewFromDps(augDps.infDps, { format: DanfePreviewFormat.Html })
      previewHtmlPath = join(__dirname, `render-preview-${basename(fullPath, '.xml')}.html`)
      writeFileSync(previewHtmlPath, previewResult.html, 'utf-8')
    }
  } catch (e) {
    previewError = String(e)
  }
}

// ---------------------------------------------------------------------------
// 7. Grava relatório em arquivo para análise
// ---------------------------------------------------------------------------

const xmlBaseName = basename(fullPath, '.xml')
const reportPath = join(__dirname, `compare-${xmlBaseName}.report.md`)
const diff = equal ? null : firstDiff(normOriginal, normRebuilt)

const allPreviewMatch = previewChecks.length > 0 && previewChecks.every(c => c.ok)

const previewSection = previewChecks.length > 0 ? [
  `## Comparação Preview × NFS-e Emitida`,
  ``,
  `**Resultado:** ${allPreviewMatch ? '✅ Preview bate com a NFS-e' : '❌ Preview diverge da NFS-e'}`,
  ``,
  `| Campo | NFS-e (SEFIN) | Preview (biblioteca) | Match? |`,
  `|---|---|---|---|`,
  ...previewChecks.map(c => `| \`${c.campo}\` | \`${Math.round(c.sefin * 100) / 100}\` | \`${Math.round(c.preview * 100) / 100}\` | ${c.ok ? '✅' : '❌'} |`),
  ``,
  previewHtmlPath ? `Preview HTML: \`${basename(previewHtmlPath)}\`` : '',
  ``,
] : previewError ? [
  `## Comparação Preview × NFS-e Emitida`,
  ``,
  `⚠️ Erro na comparação: ${previewError}`,
  ``,
] : []

const report = [
  `# Comparação DPS round-trip`,
  ``,
  `- **Arquivo de origem:** ${basename(fullPath)}`,
  `- **Resultado:** ${equal ? '✅ XMLs idênticos após normalização' : '⚠️ XMLs divergem'}`,
  `- **Tamanho normalizado (original):** ${normOriginal.length} bytes`,
  `- **Tamanho normalizado (reemitido):** ${normRebuilt.length} bytes`,
  ``,
  `## Validação (validateDps)`,
  ``,
  validation.errors.length === 0
    ? `- ✅ Sem erros`
    : `- ❌ ${validation.errors.length} erros`,
  ...validation.errors.map(e => `  - ${e}`),
  ``,
  `## DpsData extraído`,
  ``,
  '```json',
  JSON.stringify(dps, null, 2),
  '```',
  ``,
  `## XML original (normalizado e indentado)`,
  ``,
  '```xml',
  prettyOriginal,
  '```',
  ``,
  `## XML reemitido (normalizado e indentado)`,
  ``,
  '```xml',
  prettyRebuilt,
  '```',
  ``,
  ...(diff ? [
    `## Primeira divergência`,
    ``,
    `- **Posição:** ${diff.position}`,
    ``,
    '```diff',
    `- ${JSON.stringify(diff.original)}`,
    `+ ${JSON.stringify(diff.rebuilt)}`,
    '```',
    ``,
  ] : []),
  ...previewSection,
].join('\n')

writeFileSync(reportPath, report, 'utf-8')
console.log('📝 Relatório gerado:', reportPath)

if (equal) {
  console.log('🎉 XML reemitido é idêntico ao original (após normalização).')
  console.log(`   ${normOriginal.length} bytes normalizados`)
} else {
  console.log('⚠️  XMLs diferem após normalização. Primeira divergência:')
  console.log(`   posição ${diff!.position}:`)
  console.log('   original :', JSON.stringify(diff!.original.slice(0, 120)))
  console.log('   reemitido:', JSON.stringify(diff!.rebuilt.slice(0, 120)))
  process.exit(2)
}

if (previewChecks.length > 0) {
  const r2 = (n: number) => Math.round(n * 100) / 100
  console.log('\n📊 Comparação Preview × NFS-e emitida:')
  for (const c of previewChecks) {
    const icon = c.ok ? '✅' : '❌'
    console.log(`  ${icon} ${c.campo.padEnd(14)} sefin=${r2(c.sefin)}  preview=${r2(c.preview)}`)
  }
  if (allPreviewMatch) {
    console.log('  🎉 Preview bate com a NFS-e emitida.')
  } else {
    console.log('  ⚠️  Preview diverge da NFS-e emitida.')
    process.exit(3)
  }
  if (previewHtmlPath) console.log(`  📄 Preview HTML: ${previewHtmlPath}`)
} else if (previewError) {
  console.warn('\n⚠️  Comparação preview falhou:', previewError)
}

// ===========================================================================
// Helpers
// ===========================================================================

/** Extrai o primeiro `<DPS …>…</DPS>` do XML (NFS-e completa ou DPS avulso). */
function extractDpsXml(xml: string): string | undefined {
  const m = xml.match(/<DPS[\s>][\s\S]*?<\/DPS>/)
  return m?.[0]
}

/** Normaliza um XML para comparação estrutural. */
function normalizeXml(xml: string): string {
  return xml
    .replace(/\r\n/g, '\n')                       // line endings uniformes
    .replace(/\r/g, '\n')
    .replace(/<\?xml[^?]*\?>/g, '')               // remove declaração
    .replace(/\sxmlns="[^"]*"/g, '')              // remove namespace default
    .replace(/>\s+</g, '><')                      // remove whitespace entre tags
    .replace(/<([a-zA-Z0-9:]+)([^>]*)\/>/g,       // normaliza tags self-closing
             '<$1$2></$1>')
    .trim()
}

/** Retorna a primeira posição de divergência entre dois strings com contexto. */
function firstDiff(a: string, b: string): { position: number; original: string; rebuilt: string } {
  const len = Math.min(a.length, b.length)
  let i = 0
  while (i < len && a[i] === b[i]) i++
  const start = Math.max(0, i - 40)
  return {
    position: i,
    original: a.slice(start, Math.min(a.length, i + 200)),
    rebuilt:  b.slice(start, Math.min(b.length, i + 200)),
  }
}

/**
 * Indenta um XML sem whitespace para facilitar a leitura no relatório.
 * Funciona na forma normalizada (sem quebras entre tags).
 */
function prettyPrintXml(xml: string): string {
  const out: string[] = []
  let depth = 0
  const pad = () => '  '.repeat(depth)
  // Quebra o XML em tokens: tags e texto
  const tokens = xml.split(/(<[^>]+>)/).filter(t => t.length > 0)
  for (const tok of tokens) {
    if (tok.startsWith('</')) {
      depth = Math.max(0, depth - 1)
      out.push(pad() + tok)
    } else if (tok.startsWith('<') && !tok.endsWith('/>') && !tok.startsWith('<?') && !tok.startsWith('<!')) {
      // Verifica se é tag vazia (ex: <foo></foo>) — mantém na mesma linha
      out.push(pad() + tok)
      depth++
    } else if (tok.startsWith('<')) {
      out.push(pad() + tok)
    } else {
      // Texto — anexa à última linha se for conteúdo de tag aberta
      if (out.length > 0) out[out.length - 1] += tok
    }
  }
  // Pós-processamento: se uma tag de abertura for seguida direto do fechamento, une as linhas
  const joined: string[] = []
  for (let i = 0; i < out.length; i++) {
    const line = out[i] ?? ''
    const next = out[i + 1] ?? ''
    const openMatch = line.match(/^(\s*)<([a-zA-Z0-9:]+)(?:\s[^>]*)?>(.*)$/)
    const closeMatch = next.match(/^\s*<\/([a-zA-Z0-9:]+)>\s*$/)
    if (openMatch && closeMatch && openMatch[2] === closeMatch[1]) {
      joined.push(line + next.trim())
      i++
    } else {
      joined.push(line)
    }
  }
  return joined.join('\n')
}
