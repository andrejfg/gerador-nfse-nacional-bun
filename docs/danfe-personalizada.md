# DANF-Se personalizada

Os modelos seguem a NT SE/CGNFS-e nº 008 (v1.03.01). O renderer escolhe pelo código de
tributação nacional:

| `cTribNac` | Modelo | Arquivo |
|---|---|---|
| 99.02 a 99.05 (locações, condomínio e demais novos fatos geradores) | DANFSe Especial v1.0 | `danfe-especial.html` |
| Demais | DANFSe v2.1 | `danfe.html` |

`templatePath` substitui os dois.

Como gerar uma DANF-Se com layout próprio (logotipo, cores, fontes, textos)
usando um **template HTML customizado**.

## Como funciona

A DANF-Se é renderizada a partir de um template HTML
(`assets/templates/danfe.html`) por **substituição de placeholders**. O fluxo:

1. O renderer lê o template (o padrão da lib ou o seu, via `templatePath`).
2. Remove os **blocos condicionais** cujas flags são falsas.
3. Substitui os placeholders `{{...}}` pelos valores da NFS-e.
4. (Opcional) injeta a marca d'água quando `isPreview = true`.

Personalizar = fornecer o seu próprio HTML. Você controla 100% do layout/CSS,
desde que mantenha os placeholders que quiser preencher.

## Passo a passo

1. **Copie o template base** `assets/templates/danfe.html` para o seu projeto,
   ex.: `./meu-template.html`.
2. **Edite** CSS, estrutura, logotipo e textos à vontade. Para trocar a fonte
   ou inserir uma logo, altere o CSS / markup do próprio template.
3. **Mantenha os placeholders** (`{{...}}`) das informações que deseja exibir.
   Placeholders que você remover simplesmente não aparecem.
4. **Aponte para o seu template** via `DanfeOptions.templatePath`.

### Exemplo — gerar PDF a partir do XML da NFS-e

```ts
import { DanfeService } from 'nfse-nacional'

// templatePath no construtor: vale para todas as chamadas deste service
const danfe = new DanfeService({ templatePath: './meu-template.html' })

const { pdfBytes, warnings } = await danfe.generateFromXml(xmlNfse)
// warnings lista placeholders não preenchidos (ver abaixo)
```

### Exemplo — prévia a partir do DPS (antes de emitir)

```ts
import { DanfeService, DanfePreviewFormat } from 'nfse-nacional'

const danfe = new DanfeService()

const { html } = await danfe.previewFromDps(dps, {
  format: DanfePreviewFormat.Html,
  danfe: { templatePath: './meu-template.html' },
})
```

> `previewFromDps` injeta automaticamente a marca d'água "SEM VALOR FISCAL".

## Placeholders disponíveis

Use `{{NOME}}` no template. Valores ausentes viram `-`. Valores monetários já vêm
com `R$` e percentuais com ` %`.

### Cabeçalho e identificação

| Placeholder | Conteúdo |
|---|---|
| `{{LOGO_IMG}}` | `<img>` da logomarca (veja `logoPath`) |
| `{{CHAVE_NFSE}}` | Chave de acesso |
| `{{QRCODE_IMG}}` | `<img>` do QR Code |
| `{{MUN_HEADER}}` | Município e UF do emissor |
| `{{NFSE_AMBGER}}` / `{{NFSE_TPAMB}}` | Ambiente gerador, tipo de ambiente |
| `{{NFSE_NUMERO}}` / `{{NFSE_NDFSE}}` | Número da NFS-e, número do DF-e |
| `{{NFSE_COMPETENCIA}}` | Competência |
| `{{NFSE_DH_PROC}}` / `{{NFSE_DH_EMI}}` | Data e hora de emissão da NFS-e, da DPS |
| `{{NFSE_EMITENTE}}` / `{{NFSE_SITUACAO}}` / `{{NFSE_FINALIDADE}}` | Quem emitiu, situação, finalidade |
| `{{DPS_NUMERO}}` / `{{DPS_SERIE}}` | Número e série da DPS |

### Pessoas

Mesmos campos para `PREST` (prestador), `TOMA` (tomador), `DEST` (destinatário) e
`INTERM` (intermediário). Exemplo: `{{TOMA_XNOME}}`.

| Sufixo | Conteúdo |
|---|---|
| `_CNPJ` | CNPJ, CPF, NIF ou motivo da falta de NIF |
| `_IM` | Inscrição municipal |
| `_XNOME` | Nome, até 77 caracteres |
| `_FONE`, `_EMAIL` | Contato |
| `_ENDERECO` | Logradouro, número, complemento e bairro |
| `_MUNICIPIO` | Município / UF, ou cidade no exterior |
| `_CEP` | Código IBGE / CEP, ou código postal seguido de `(ext)` |

Só do prestador: `{{PREST_XFANT}}`, `{{PREST_SIMPNAC}}` e `{{PREST_REGAPUR}}` (regime de
apuração pelo Simples Nacional).

### Serviço

| Placeholder | Conteúdo |
|---|---|
| `{{SERVICO_CTRIBNAC}}` | Código de tributação nacional / municipal |
| `{{SERVICO_XTRIB}}` | Descrição do código |
| `{{SERVICO_XNS}}` | Código NBS |
| `{{SERVICO_LOCAL}}` | Local da prestação / UF / país |
| `{{SERVICO_DESCRICAO}}` | Descrição do serviço |

### Operações do DANFSe Especial

Listas trazem um registro por linha, com até 5 imóveis, cobranças ou descontos e até 10
bens móveis.

| Placeholder | Conteúdo |
|---|---|
| `{{OPERACAO_CTRIBNAC}}` | Código de tributação nacional |
| `{{OPERACAO_XTRIBNAC}}` / `{{OPERACAO_XNBS}}` | Descrição do código, da NBS |
| `{{IMOVEIS_MUNICIPIO}}` / `{{IMOVEIS_VENCIMENTO}}` | Município do imóvel, vencimento |
| `{{IMOVEIS_PCOPROPRIEDADE}}` / `{{IMOVEIS_VTOTAL}}` | Copropriedade, valor total |
| `{{IMOVEIS_VDESCINCOND}}` / `{{IMOVEIS_VDESCCOND}}` | Descontos totais |
| `{{IMOVEIS_CIB}}` / `{{IMOVEIS_INSCRICAO}}` | CIB ou endereço, inscrição imobiliária |
| `{{BENS_NCM}}` / `{{BENS_DESCRICAO}}` / `{{BENS_QUANTIDADE}}` | Bens móveis |
| `{{COND_VENCIMENTO}}` | Vencimento do condomínio |
| `{{COND_TPCOBRANCA}}` / `{{COND_XCOBRANCA}}` / `{{COND_VCOBRANCA}}` | Cobranças |
| `{{COND_TPDESCONTO}}` / `{{COND_XDESCONTO}}` / `{{COND_VDESCONTO}}` | Descontos |

### ISSQN

| Placeholder | Conteúdo |
|---|---|
| `{{ISSQN_TIPO}}` | Tipo de tributação |
| `{{ISSQN_INCIDENCIA}}` | Município / UF / país da incidência |
| `{{ISSQN_REGESPECIA}}` | Regime especial |
| `{{ISSQN_TPIMUNIDADE}}` | Tipo de imunidade |
| `{{ISSQN_SUSPENSAO}}` / `{{ISSQN_NPROCESSO}}` | Suspensão da exigibilidade e processo |
| `{{ISSQN_BM}}` / `{{ISSQN_VCALCBM}}` | Benefício municipal e valor |
| `{{ISSQN_VAJUSTES}}` | Total de deduções e reduções |
| `{{ISSQN_VDESCINCOND}}` | Desconto incondicionado |
| `{{ISSQN_VBASE}}` / `{{ISSQN_PALIQ}}` / `{{ISSQN_VISSQN}}` | Base, alíquota e ISSQN apurado |
| `{{ISSQN_RET}}` | Retenção |

### Tributos federais

| Placeholder | Conteúdo |
|---|---|
| `{{FED_IRRF}}` | IRRF |
| `{{FED_CONTRIB_PREV}}` | Contribuição previdenciária retida |
| `{{FED_CONTRIB_SOC}}` / `{{FED_CONTRIB_SOC_DESC}}` | Contribuições sociais retidas e quais são |
| `{{FED_PIS_PROPRIO}}` / `{{FED_COFINS_PROPRIO}}` | PIS e COFINS de apuração própria |

### IBS/CBS

| Placeholder | Conteúdo |
|---|---|
| `{{IBSCBS_CST}}` | CST / cClassTrib |
| `{{IBSCBS_INCIDENCIA}}` | Indicador de operação / IBGE / município / UF |
| `{{IBSCBS_VAJUSTES}}` / `{{IBSCBS_VBC}}` | Ajustes e base de cálculo |
| `{{IBSCBS_PRED}}` | Reduções de alíquota: UF / município / CBS |
| `{{IBSCBS_PIBS}}` | Alíquota do IBS: UF / município |
| `{{IBSCBS_PEFETUF}}` / `{{IBSCBS_VIBSUF}}` | Alíquota efetiva e valor da UF |
| `{{IBSCBS_PEFETMUN}}` / `{{IBSCBS_VIBSMUN}}` | Alíquota efetiva e valor do município |
| `{{IBSCBS_VIBSTOT}}` | Total do IBS |
| `{{IBSCBS_PCBS}}` / `{{IBSCBS_PEFETCBS}}` / `{{IBSCBS_VCBS}}` | Alíquota, alíquota efetiva e valor da CBS |

### Totais e complemento

| Placeholder | Conteúdo |
|---|---|
| `{{TOTAL_VSERVICO}}` | Valor da operação |
| `{{TOTAL_VDESCINCOND}}` / `{{TOTAL_VDESCCOND}}` | Descontos |
| `{{TOTAL_VRETENCOES}}` | Total das retenções |
| `{{TOTAL_VLIQ}}` | Valor líquido |
| `{{TOTAL_VIBSCBS}}` | Total de IBS e CBS |
| `{{TOTAL_VTOTNF}}` | Valor líquido + IBS/CBS |
| `{{INF_COMPLEMENTARES}}` | Informações complementares, nota substituída, obra, imóvel, evento e pedido |
| `{{TOTAIS_TRIBUTOS}}` | Totais aproximados dos tributos (Lei 12.741/2012) |

## Blocos condicionais

Trechos entre `{{CHAVE:BEGIN}}` e `{{CHAVE:END}}` são **removidos** quando a flag é
falsa. Cada flag pode aparecer **uma vez** no template.

```html
{{TOMADOR_IDENTIFIED:BEGIN}}
  <section>... dados do tomador ...</section>
{{TOMADOR_IDENTIFIED:END}}
```

| Flag | Verdadeira quando |
|---|---|
| `SEM_VALIDADE_HEADER` | Homologação ou prévia |
| `MUNICIPIO_HEADER` | O serviço não é do item 99 |
| `TOMADOR_IDENTIFIED`, `TOMADOR_NAO_IDENTIFICADO` | Há, ou não, tomador |
| `DEST_IDENTIFIED` | Há destinatário próprio |
| `DEST_TOMADOR` | O destinatário é o tomador |
| `DEST_NAO_IDENTIFICADO` | Nenhum dos dois casos |
| `INTERM_DADOS_IDENTIFIED`, `INTERM_NAO_IDENTIFICADO` | Há, ou não, intermediário |
| `IMOVEIS`, `IMOVEIS_LOCACAO`, `IMOVEIS_UNIDADES` | Há imóvel, dados da locação, unidades |
| `BENS_MOVEIS` | Há bens móveis |
| `CONDOMINIOS`, `COND_DESCONTOS` | Há cobrança condominial, descontos |
| `ISSQN_SUJEITO`, `ISSQN_NAO_SUJEITO` | A operação está, ou não, sujeita ao ISSQN |
| `ISSQN_REGIME` | Há regime especial, imunidade ou suspensão |
| `ISSQN_REDUCOES` | Há benefício municipal, ajuste ou desconto |
| `PIS_COFINS` | Competência até 2026 |
| `SIMPLES_NACIONAL` | Prestador optante |
| `IBSCBS_IDENTIFIED` | Há grupo IBS/CBS |
| `SUBSTITUICAO_IDENTIFIED` | A NFS-e substitui outra |
| `IS_CANCELADA`, `IS_SUBSTITUIDA` | `isCancelled`, `isSubstituted` |

## Marca d'água

Nota cancelada ou substituída, como pede a NT 008:

```ts
await danfe.generateFromXml(xml, { isCancelled: true })
await danfe.generateFromXml(xml, { isSubstituted: true })
```

O XML da nota não informa que ela foi cancelada: consulte os eventos com
`consultarEventos` e passe a opção.

Texto livre:

```ts
const danfe = new DanfeService({
  templatePath: './meu-template.html',
  isPreview: true,
  watermarkText: 'CÓPIA',
})
```

- `isPreview: true` injeta a marca d'água sobre o documento.
- `watermarkText` define o texto (padrão `SEM VALOR FISCAL`).

## Placeholders não preenchidos

Qualquer placeholder `{{...}}` que sobrar no template após a substituição é
trocado por `-` e gera um aviso em `result.warnings`:

```ts
const { warnings } = await danfe.generateFromXml(xml)
for (const w of warnings) {
  if (w.code === 'PLACEHOLDER_EMPTY') console.warn('Placeholder vazio:', w.field)
}
```

Útil para detectar erros de digitação nos nomes dos placeholders.

## Logomarca

`logoPath` troca a imagem do cabeçalho (PNG, JPG ou SVG). A NT 008 exige a logomarca
da NFS-e no DANFSe oficial, então use outra só em documento próprio.
