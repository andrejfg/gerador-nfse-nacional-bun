# nfse-nacional

[![npm](https://img.shields.io/npm/v/nfse-nacional.svg)](https://www.npmjs.com/package/nfse-nacional)
[![CI](https://github.com/andrejfg/gerador-nfse-nacional-bun/actions/workflows/ci.yml/badge.svg)](https://github.com/andrejfg/gerador-nfse-nacional-bun/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

SDK TypeScript para emitir **NFS-e Nacional** pela API SEFIN do governo federal.
Monta, valida, assina e envia a DPS, consulta, lista e cancela notas e gera a DANF-Se.

```
DpsData → XML da DPS → XMLDSig (RSA-SHA256) → GZip+Base64 → SEFIN → NFS-e → DANF-Se
```

- **Layout 1.02 (NT 009)**, com IBS/CBS da Reforma Tributária.
- **Validação antes do envio**, com o campo apontado, em vez de `E1235` sem detalhe.
- **Exportação de serviço**, tomador estrangeiro com ou sem NIF.
- **Todos os grupos do XSD 1.02**: obra, evento, substituição, destinatário, deduções,
  benefício municipal, imóveis, condomínio e bens móveis.
- **Listagem de notas** emitidas e recebidas, e parâmetros dos municípios, pelo ADN.
- **DANFSe v2.1** (NT 008) em HTML ou PDF, com prévia antes da emissão.
- **Node.js ≥ 18** e **Bun ≥ 1.0**, em ESM e CommonJS, com tipos incluídos.

> Vindo da 0.x? Veja [Migrando para a 1.0](#migrando-para-a-10): a versão muda o
> layout enviado e o endpoint de produção.

## Sumário

- [Instalação](#instalação)
- [Início rápido](#início-rápido)
- [Consultar e cancelar](#consultar-e-cancelar)
- [Listar notas](#listar-notas)
- [Copiar ou substituir uma nota](#copiar-ou-substituir-uma-nota)
- [Parâmetros municipais](#parâmetros-municipais)
- [DANF-Se](#danf-se)
- [IBS/CBS](#ibscbs)
- [Tomador no exterior](#tomador-no-exterior)
- [Validação](#validação)
- [Configuração](#configuração)
- [Referência da API](#referência-da-api)
- [Migrando para a 1.0](#migrando-para-a-10)
- [Exemplos](#exemplos)
- [Limitações](#limitações)
- [Desenvolvimento](#desenvolvimento)

## Instalação

```bash
npm install nfse-nacional
# ou: pnpm add nfse-nacional, yarn add nfse-nacional, bun add nfse-nacional
```

O [Puppeteer](https://pptr.dev) é dependência **opcional**, usada só para gerar
PDF. Se ele não tiver sido instalado, rode `npm install puppeteer`.

Para emitir você precisa de um **certificado digital A1** (`.pfx`) do prestador e
de um município aderente ao emissor nacional.

## Início rápido

Emissão em **homologação** (produção restrita, sem valor fiscal). Troque o CNPJ, o
município e os códigos de serviço pelos seus.

```typescript
import {
  ContribuinteService,
  DpsValidationError,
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

const cnpjPrestador = '12345678000195'
const codIbge = '3106200' // município do prestador
const serie = '001'
const numeroDps = generateNumDps()

const context: NfseContext = {
  ambiente: TipoAmbiente.Homologacao,
  certificatePath: './certificado.pfx',
  certificatePassword: process.env.CERT_PASSWORD!,
  codigoMunicipio: codIbge,
}

const dps: DpsData = {
  infDps: {
    id: generateDpsId(cnpjPrestador, codIbge, serie, numeroDps),
    tipoAmbiente: TipoAmbiente.Homologacao,
    dataEmissao: formatDhEmissao(),
    dataCompetencia: formatDataCompetencia(), // YYYY-MM-DD
    serie,
    numeroDps,
    tipoEmitente: EmitenteDPS.Prestador,
    codigoLocalEmissao: codIbge,

    prestador: {
      cnpj: cnpjPrestador,
      regimeTributario: {
        opSimpNac: OpcaoSimplesNacional.NaoOptante,
        regEspTrib: RegimeEspecialTributacao.Nenhum,
      },
    },

    tomador: {
      cnpj: '11222333000181',
      nome: 'Empresa Exemplo LTDA',
      endereco: {
        cMun: '3550308',
        cep: '01310100',
        xLgr: 'Rua Teste',
        nro: '1000',
        xBairro: 'Bela Vista',
      },
    },

    servico: {
      localPrestacao: { cLocPrestacao: codIbge },
      codigoServico: {
        cServTribNac: '100102', // código de tributação nacional (6 dígitos)
        cNBSPrinc: '109102000', // NBS (9 dígitos)
      },
      xDescServ: 'Descrição do serviço prestado',
    },

    valores: { vServico: 1000 },

    tributacao: {
      issqn: {
        tributacaoIssqn: TributacaoIssqn.OperacaoTributavel,
        tipoRetencaoIssqn: TipoRetencaoIssqn.NaoRetido,
      },
      federal: { cstPisCofins: '00' },
      percentualTotalTributosFederais: 11.33,
      percentualTotalTributosEstaduais: 0,
      percentualTotalTributosMunicipais: 2,
    },
  },
}

const service = new ContribuinteService(context)

try {
  const nota = await service.emitir(dps)
  console.log(nota.cStat, nota.xMotivo, nota.chaveAcesso)
} catch (err) {
  if (err instanceof DpsValidationError) console.error(err.errors) // nada foi enviado
  else throw err
}
```

O certificado também pode vir da memória, o que ajuda em ambientes serverless:

```typescript
const context: NfseContext = {
  ambiente: TipoAmbiente.Homologacao,
  certificateData: await readFile('./certificado.pfx'), // Buffer ou ArrayBuffer
  certificatePassword: process.env.CERT_PASSWORD!,
}
```

## Consultar e cancelar

```typescript
import {
  TipoEvento,
  MotivoEventoCancelamento,
  NfseNaoEncontradaError,
  NfseJaCanceladaError,
} from 'nfse-nacional'

const consulta = await service.consultar(chaveAcesso)

try {
  await service.cancelar({
    chNFSe: chaveAcesso, // 50 posições
    tipoEvento: TipoEvento.Cancelamento,
    tipoAmbiente: TipoAmbiente.Homologacao,
    cnpjAutor: cnpjPrestador,
    cMotivo: MotivoEventoCancelamento.ErroNaEmissao,
    xMotivo: 'Descrição do motivo do cancelamento',
  })
} catch (err) {
  if (err instanceof NfseNaoEncontradaError) console.error('Nota não encontrada')
  else if (err instanceof NfseJaCanceladaError) console.warn('Nota já cancelada')
  else throw err
}
```

`cancelar` consulta a nota antes de registrar o evento. Se ela não existir, nada é
enviado.

Os demais eventos do layout (substituição, análise fiscal, confirmação, rejeição e
eventos de ofício) usam `registrarEvento`:

```typescript
await service.registrarEvento({
  chNFSe: chaveAcesso,
  tipoEvento: TipoEvento.ConfirmacaoTomador,
  tipoAmbiente: TipoAmbiente.Homologacao,
  cnpjAutor: cnpjTomador,
})
```

## Listar notas

```typescript
const { notas, ultimoNsu } = await service.listarNotas()

const dezembro = notas.filter(n =>
  !n.cancelada && n.nfse?.infNFSe?.DPS?.infDPS.dCompet?.startsWith('2026-12'))
```

Traz as notas emitidas **e recebidas** pelo CNPJ do certificado, inclusive as feitas no
portal. Cada uma vem com `xml`, `nfse` (o XML lido) e `cancelada`. Se o ADN mandar um
arquivo ilegível, o documento vem sem `xml`, só com `nsu` e `chaveAcesso`.

- A API entrega os documentos em ordem de chegada (NSU), sem filtro de data. Guarde
  `ultimoNsu` e passe `listarNotas({ desdeNsu })` para buscar só as novidades.
- `cancelada` considera só os eventos lidos na mesma chamada. Em busca incremental,
  aplique também os `eventos` devolvidos às notas que você já guardou.
- Uma nota recém-emitida pode demorar a aparecer.
- Se a API falhar no meio, `ListagemInterrompidaError` traz em `.parcial` o que já foi lido.
  Retome com `desdeNsu: erro.parcial.ultimoNsu`.
- Para volume alto, use `distribuir(ultimoNsu)` e grave cada lote de até 50 documentos.
- Outro CNPJ (`cnpjConsulta`) só com a mesma raiz ou com procuração na Receita Federal.

## Copiar ou substituir uma nota

`parseDpsData` lê a DPS de uma nota, do layout 1.01 ou 1.02, no formato de `emitir`:

```typescript
const { nfse } = await service.consultar(chaveAcesso)
const dps = parseDpsData(nfse!.originalXml!)
const numeroDps = proximoNumero() // a sua numeração

Object.assign(dps.infDps, {
  id: generateDpsId(cnpjPrestador, dps.infDps.codigoLocalEmissao, '001', numeroDps),
  serie: '001',
  numeroDps,
  tipoAmbiente: TipoAmbiente.Homologacao,
  dataEmissao: formatDhEmissao(),
  dataCompetencia: formatDataCompetencia(),
  chaveNfseRejeitada: undefined,
  substituicao: undefined,
})
await service.emitir(dps)
```

Para **substituir**, preencha `substituicao`. A SEFIN cancela a nota antiga ao autorizar
a nova, sem evento separado, e devolve `cStat` `'101'` em vez de `'100'`:

```typescript
dps.infDps.substituicao = { chSubstda: chaveAcesso, cMotivo: MotivoSubstituicao.Outros, xMotivo: 'Descrição do motivo' }
```

Antes de enviar uma cópia, confira:

- `camposPerdidos(xml)`: lista o que a nota tinha e o layout 1.02 não aceita mais, como
  deduções (`vDR`). Uma dedução perdida muda o imposto.
- Descontos e retenções em reais não acompanham uma mudança de valor.

## Parâmetros municipais

```typescript
const { servicos } = await service.consultarServicos('3106200', '2026-12-01')
const { aliquotas, mensagem } = await service.consultarAliquota('3106200', '010201001', '2026-12-01')
```

O código do serviço tem 9 dígitos: `cTribNac` (6) e `cTribMun` (3), os dois devolvidos por
`consultarServicos`. Quando o município não cadastrou o dado, ele vem `null` e `mensagem`
explica.

## DANF-Se

```typescript
import { writeFile } from 'node:fs/promises'
import { DanfeService, DanfePreviewFormat } from 'nfse-nacional'

const danfe = new DanfeService()

// PDF da nota emitida (requer Puppeteer)
const { pdfBytes } = await danfe.generateFromXml(xmlNfse, { chaveAcesso })
await writeFile('nota.pdf', pdfBytes)

// Prévia antes de emitir: sem certificado, sem rede e com marca d'água
const previa = await danfe.previewFromDps(dps.infDps, { format: DanfePreviewFormat.Html })
await writeFile('previa.html', previa.html)
```

O governo suspendeu a API de PDF em 03/08/2026 (NT 008). Para ter o PDF a partir da
chave, consulte a nota e gere localmente:

```typescript
const { nfse } = await service.consultar(chaveAcesso)
const { pdfBytes } = await danfe.generateFromXml(nfse!.originalXml!, { chaveAcesso })
```

Para obter **só o HTML** de uma nota emitida, sem Puppeteer:

```typescript
import { parseNfseXml, renderDanfseHtml } from 'nfse-nacional'

const { html } = await renderDanfseHtml(parseNfseXml(xmlNfse))
```

O layout é o **DANFSe v2.1** da NT 008. Locação de imóveis ou de bens móveis,
condomínio e demais códigos 99.02 a 99.05 saem no **DANFSe Especial v1.0**. Para nota cancelada ou substituída, passe
`isCancelled: true` ou `isSubstituted: true`.

Template próprio, placeholders e marca d'água:
[docs/danfe-personalizada.md](docs/danfe-personalizada.md).

## IBS/CBS

O bloco é **opcional** no SDK. Você envia só a classificação: alíquotas, base e
totais são calculados pela SEFIN e voltam no XML da NFS-e.

```typescript
import { CodigoIndOp, CstIbsCbs, ClassTribIbsCbs, IndicadorConsumidorFinal } from 'nfse-nacional'

dps.infDps.ibsCbs = {
  indFinal: IndicadorConsumidorFinal.Nao,
  cIndOp: CodigoIndOp.DemaisServicosAdquirenteNoPais, // 100301
  valores: {
    trib: {
      CST: CstIbsCbs.TributacaoIntegral, // 000
      cClassTrib: ClassTribIbsCbs.TributacaoIntegral, // 000001
    },
  },
}
```

O `validateDps` confere o par `CST` × `cClassTrib` contra a tabela oficial. Para
consultar a correlação do Anexo VIII, use o subpath separado:

```typescript
import { sugerirIbsCbs } from 'nfse-nacional/tabelas'

sugerirIbsCbs({ cServTribNac: '150101', cNBS: '109052100' })
// { cIndOp: '100301', cClassTrib: '010002', CST: '010' }
```

É uma **sugestão para conferência**. A classificação correta da sua atividade é
decisão fiscal: confirme com a sua contabilidade.

## Tomador no exterior

Use `nif`, ou `codigoNaoNif` quando não houver NIF, com `endereco.exterior` e o
grupo `servico.comercioExterior`. Objetos completos em:

- [Tomador com NIF](docs/exemplo-dps-exterior.md)
- [Tomador sem NIF](docs/exemplo-dps-exterior-sem-nif.md)

## Validação

`emitir()` já valida. Para validar sem emitir:

```typescript
import { validateDps } from 'nfse-nacional'

const { isValid, errors } = validateDps(dps)
```

São duas camadas: estrutura (derivada do XSD 1.02) e regras de negócio.

| Regra | Detalhe |
|---|---|
| Endereço completo ou ausente | endereço parcial é causa comum de `E1235` |
| Um único identificador por pessoa | CNPJ, CPF, NIF **ou** `codigoNaoNif` |
| Dígitos verificadores | CPF e CNPJ, inclusive **CNPJ alfanumérico** |
| Limites de tamanho | nome 300, logradouro 255, bairro 60, descrição 2000 |
| `CST` × `cClassTrib` | só combinações válidas para NFS-e |
| Grupos condicionais | `atvEvento` no item 12, `obra` na construção civil |

O SDK valida, mas **não altera** seus dados. Para ajustar texto ao charset e ao
tamanho aceitos, normalize antes:

```typescript
import { normalizeTsString, TS_BAIRRO_MAX } from 'nfse-nacional'

normalizeTsString('Łódź', TS_BAIRRO_MAX) // 'Lódz'
```

## Configuração

| Campo de `NfseContext` | Descrição |
|---|---|
| `ambiente` | `TipoAmbiente.Homologacao` ou `TipoAmbiente.Producao` |
| `certificatePath` ou `certificateData` | `.pfx` em disco ou em memória |
| `certificatePassword` | senha do certificado |
| `codigoMunicipio` | código IBGE do prestador (opcional, não altera o endpoint) |
| `endpoint` | `{ producao, homologacao }`, substitui os endereços padrão |
| `endpointAdn` | idem, para o ADN (listagem e parâmetros municipais) |
| `timeoutMs` | limite de cada requisição em ms (padrão 60000) |
| `debug` | grava o XML enviado em `debug/` e registra respostas no console |

| Ambiente | SEFIN | ADN |
|---|---|---|
| Produção | `https://sefin.nfse.gov.br/v2` | `https://adn.nfse.gov.br` |
| Homologação | `https://sefin.producaorestrita.nfse.gov.br/sefinNacional` | `https://adn.producaorestrita.nfse.gov.br` |

O certificado do servidor é sempre verificado. Para CA privada ou proxy corporativo,
use a variável de ambiente `NODE_EXTRA_CA_CERTS`.

> Se `emitir` expirar, a nota **pode ter sido criada**. Consulte com `consultarDps`
> antes de reenviar, para não emitir em duplicidade.

> `debug: true` grava dados fiscais e pessoais em texto claro. Não use em produção
> e não versione a pasta `debug/`.

## Referência da API

### `ContribuinteService`

| Método | Descrição |
|---|---|
| `emitir(dps)` | Valida, assina e envia a DPS |
| `consultar(chave)` | Consulta a NFS-e pela chave de acesso |
| `consultarDps(idDps)` | Obtém a chave da NFS-e pelo Id da DPS |
| `verificarDps(idDps)` | `true` se existe, `false` em 404; lança erro nas demais falhas |
| `cancelar(evento)` | Registra o cancelamento, com consulta prévia |
| `registrarEvento(evento)` | Registra qualquer um dos 16 eventos do layout |
| `consultarEventos(chave, tipo?)` | Lista os eventos da nota, de todos os tipos ou de um |
| `consultarEvento(chave, tipo, seq?)` | Consulta um evento direto na SEFIN |
| `listarNotas({ desdeNsu?, cnpjConsulta?, cpfConsulta? }?)` | Notas emitidas e recebidas, com `cancelada` |
| `distribuir(ultimoNsu, filtro?)` | Um lote de até 50 notas e eventos |
| `primeiroNsu(data)` | Primeiro NSU do dia, ou `undefined` |
| `consultarConvenio(codMun)` | Adesão do município ao Sistema Nacional |
| `consultarServicos(codMun, competencia)` | Serviços do município, com código e alíquota |
| `consultarAliquota(codMun, codServ, competencia)` | Alíquota vigente do serviço |
| `consultarHistoricoAliquotas(codMun, codServ)` | Alíquotas anteriores |
| `consultarRegimesEspeciais(codMun, codServ, competencia)` | Regimes especiais do serviço |
| `consultarBeneficio(codMun, numero, competencia)` | Benefício municipal |
| `consultarRetencoes(codMun, competencia)` | Regras de retenção do ISSQN |
| `consultarExcecoesRetencao(codMun, competencia)` | Exceções às regras de retenção |

### `DanfeService`

| Método | Descrição |
|---|---|
| `generateFromXml(xml, opts?)` | HTML e PDF a partir do XML |
| `generateFromGzipB64(b64, opts?)` | Idem, a partir do retorno compactado da API |
| `generate(schema, opts?)` | Idem, a partir de `parseNfseXml` |
| `saveToFile(xml, path, isGzip?, opts?)` | Gera e grava o PDF |
| `previewFromDps(infDps, opts?)` | Prévia em HTML ou PDF |

### Erros

| Classe | Quando |
|---|---|
| `DpsValidationError` | DPS inválida; `.errors` lista os problemas |
| `NfseNaoEncontradaError` | Nota não localizada ao cancelar |
| `NfseJaCanceladaError` | Nota já cancelada (`E0840`) |
| `ListagemInterrompidaError` | `listarNotas` falhou no meio; `.parcial` traz o que já foi lido e `.cause`, o erro |
| `NfseApiError` | Erro HTTP da SEFIN ou do ADN; veja `.statusCode` e `.body` |

### Utilitários

| Função | Descrição |
|---|---|
| `generateDpsId(doc, codMun, serie, numero)` | Id da DPS (45 posições) |
| `generateNumDps()` | Número baseado em timestamp |
| `formatDhEmissao(date?, offset?)` | Data e hora ISO com fuso (padrão `-3`) |
| `formatDataCompetencia(date?)` | `YYYY-MM-DD` |
| `isValidCnpj`, `isValidCpf` | Conferem os dígitos verificadores |
| `formatCnpj`, `formatCpf`, `formatCep` | Aplicam máscara |
| `normalizeCnpj` | Remove a máscara e preserva letras |
| `parseNfseXml(xml)` | XML da NFS-e em objeto |
| `parseDpsXml(xml)` | XML da DPS em objeto |
| `parseDpsData(xml)` | XML da NFS-e ou DPS em `DpsData`, para reemitir |
| `camposPerdidos(xml)` | Campos do XML que não existem mais no layout 1.02 |
| `buildDpsXml(dps)` | XML da DPS sem assinatura |

> `generateNumDps()` serve para testes. Em produção, controle a numeração por
> série no seu banco, para não repetir nem perder números.

## Migrando para a 1.0

**A 1.0 emite somente no layout 1.02** e usa o endpoint `/v2` em produção. Se você
configura `endpoint` manualmente, atualize o endereço.

| 0.x | 1.0 |
|---|---|
| `ibsCbs.finNFSe` | `infDps.finNFSe` (opcional, padrão `'0'`) |
| `ibsCbs.indDest` | `infDps.indDest` (opcional, padrão `'0'`) |
| `ibsCbs.valores.trib.gIBSCBS.{CST, cClassTrib, cCredPres}` | `ibsCbs.valores.trib.{CST, cClassTrib, cCredPres}` |
| `comercioExterior.vServMoeda` | `comercioExterior.vFatura` e `nFatura` (opcionais) |
| `ModoPrestacaoComExt.PresencaComercialExterior` | removido do layout |
| `ModoPrestacaoComExt.MovimentoTemporarioPessoasFisicas` = `'4'` | agora `'3'` |

- **Revise valores de `mdPrestacao` salvos em banco.** O código `'4'` continua
  válido, mas passou a significar consumo no exterior, então a validação não acusa.
- **Confira os enums abaixo se você já os usa.** Nomes antigos geravam código errado:
  - `TipoImunidade`: `4` é livros e jornais, `5` é fonogramas.
  - `AmbienteGerador`: `1` é prefeitura, `2` é Sistema Nacional (estava invertido).
  - `MotivoEmissaoTomadorIntermediario`: os quatro motivos seguem o XSD.
  - `TipoDeducaoReducao` saiu do layout: use `valores.vAjusteBC`.
- `valorRetidoCp` agora vai para o XML. Antes era aceito e descartado.
- `issqn.paisResultado` é obrigatório na exportação de serviço, e só nela.
- `indDest: '1'` exige `destinatario`, e vice-versa.
- A DANF-Se passou da v1.0 para a **v2.1**. Se você tem template próprio, confira os
  placeholders em [docs/danfe-personalizada.md](docs/danfe-personalizada.md).
- `downloadDanfse` foi removido: a rota responde 404 em homologação e a API de PDF foi suspensa. Use `consultar` e `DanfeService`.
- As opções `fontFamily` e `fontSize`, que não tinham efeito, foram removidas.
- A prévia não desconta mais do líquido o PIS e a COFINS **não** retidos.
- Série com 5 dígitos não pode começar com 9.
- CNPJ alfanumérico agora é preservado no XML, no Id da DPS e na DANF-Se.
- `mecAFComexP`, `mecAFComexT`, `movTempBens` e `mdic` são obrigatórios em
  `comercioExterior`, como no XSD.
- `verificarDps` só devolve `false` em 404. Antes, falha de rede também dava `false`.
- O certificado TLS do servidor passa a ser verificado, e há timeout de 60 segundos.
- Catanduva/SP perdeu o endpoint embutido: configure `endpoint` se você o utiliza.
- `parseNfseXml` continua lendo notas 1.01.

Teste em homologação antes de atualizar a produção.

## Exemplos

Scripts executáveis em [`examples/`](https://github.com/andrejfg/gerador-nfse-nacional-bun/tree/main/examples):

| # | Cenário |
|---|---|
| 1, 2 | Emissão com certificado em arquivo ou em memória |
| 3 | Tomador pessoa física |
| 4, 5 | DANF-Se de um XML, ou logo após emitir |
| 6 | Prévia da DANF-Se |
| 7, 8 | Consulta e cancelamento |
| 9, 10 | Renderizar XML e comparar round-trip |
| 11, 12 | Tomador no exterior, com e sem NIF |
| 13, 14 | IBS/CBS, nacional e exportação |
| 15 | Competência retroativa |

```bash
cp examples/.env.example examples/.env   # preencha com seus dados
bun run example 1
```

`examples/.env` e `*.local.ts` são ignorados pelo git. Use-os para dados reais.

## Limitações

- Municípios que só atendem por sistema próprio não são cobertos. Confirme a adesão
  do seu com `consultarConvenio` ou no Portal da NFS-e.
- Campos da Reforma Tributária ainda fora do XSD publicado (como `regApIBSCBSSN`,
  `cAtvSN` e notas de débito e crédito) não são emitidos: a SEFIN os recusaria.
- O SDK não replica todas as regras da SEFIN. As que dependem de cadastro ou de
  parâmetro municipal só são conferidas no envio.
- A prévia não calcula IBS/CBS, porque os valores são apurados pela SEFIN.
- Só certificado **A1**. A3 (token ou cartão) não é suportado.
- PDF requer Chrome, instalado pelo Puppeteer. Em contêiner, inclua as dependências
  de sistema do Chrome.

## Desenvolvimento

```bash
git clone https://github.com/andrejfg/gerador-nfse-nacional-bun.git
cd gerador-nfse-nacional-bun
bun install

bun run typecheck
bun run lint
bun run test                            # sem certificado e sem rede
bun run build && bun run test:e2e       # contra o dist/
```

Ao abrir um PR, inclua testes e **use somente dados fictícios**: nada de CPF, CNPJ,
nomes, chaves ou XML de notas reais. A publicação no npm é feita pelo GitHub Actions
ao criar uma release `vX.Y.Z`.

## Referências

- [Documentação técnica da NFS-e](https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica)
- Swagger do ADN: [distribuição](https://adn.nfse.gov.br/contribuintes/docs/index.html) e
  [parâmetros municipais](https://adn.nfse.gov.br/parametrizacao/docs/index.html)
- [Swagger da SEFIN (homologação)](https://sefin.producaorestrita.nfse.gov.br/API/SefinNacional/docs/index)
- Projetos de referência: [nfse-php](https://github.com/nfse-nacional/nfse-php) e
  [direction-nfse-danfe](https://github.com/JairoMarques/direction-nfse-danfe)

## Licença

[MIT](LICENSE) © André Guimarães
