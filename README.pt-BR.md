# dsh-redline

[English](README.md) · Português (Brasil) · [简体中文](README.zh-CN.md) · [Русский](README.ru.md)

[![npm](https://img.shields.io/npm/v/dsh-redline)](https://www.npmjs.com/package/dsh-redline) [![downloads](https://img.shields.io/npm/dm/dsh-redline)](https://www.npmjs.com/package/dsh-redline) [![license](https://img.shields.io/github/license/klaus-2/dsh-redline)](LICENSE) [![release](https://img.shields.io/github/v/release/klaus-2/dsh-redline)](https://github.com/klaus-2/dsh-redline/releases) [![discussions](https://img.shields.io/github/discussions/klaus-2/dsh-redline)](https://github.com/klaus-2/dsh-redline/discussions)

**Aponte para qualquer elemento da página. Seu agente corrige o código.**

`dsh-redline` é um plugin de feedback visual e design review para o [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) — pense nos comentários do Figma / na Vercel Toolbar, mas o feedback vai direto para o seu agente de código. Selecione um elemento, escreva um comentário, ajuste estilos ao vivo e confirme — as anotações chegam ao agente como contexto estruturado anexado à sua próxima mensagem, com um recorte de screenshot exatamente da região marcada.

```
dsh plugin --profile web add dsh-redline
```

## Por que existe

Descrever um problema de UI em palavras perde o ponteiro. "O botão da seção do meio parece errado" faz o seu agente adivinhar. O Redline mantém o feedback ligado ao elemento: seletor, role, texto, seu comentário, uma screenshot recortada e cada ajuste de estilo que você tentou — entregues em um único bloco estruturado que o agente pode acionar.

## Como usar

<a href="docs/assets/promo.mp4">
  <img src="docs/assets/demo.gif" alt="dsh-redline — Demonstração do Produto" width="840" />
</a>

<sub>[Assistir ao vídeo promocional em 1080p 60fps Full HD (MP4)](docs/assets/promo.mp4) · [Demo interativa ao vivo (`docs/demo/promo.html`)](docs/demo/promo.html)</sub>

1. Em qualquer página aberta no navegador do harness, pressione **C** (comentário) ou **V** (ajuste).
2. Clique em um elemento. Um popover abre ancorado nele.
3. Escreva o comentário ou abra o inspetor e ajuste texto, cores, tipografia, tamanho, espaçamento, bordas e efeitos — cada mudança faz preview ao vivo na página.
4. Confirme. O card acima do composer coleta seus pins. Envie e as anotações chegam ao agente como snapshot junto da sua mensagem — renderizadas como a linha de chat do Redline.
5. Pressione **D** para o canvas livre de anotações: pincel, linhas, setas, retângulos, elipses, marcadores de etapas numeradas e texto — envie a página inteira ao chat com cada desenho composto na captura.

## O que o agente recebe

Para cada pin, um bloco em um único snapshot:

- `Target` — tag, role, rótulo acessível
- `Target selector` — um caminho CSS de volta ao elemento
- `Target text` / `Component` — conteúdo e dicas de framework
- `Screenshot (cropped around the target)` — um JPEG da região marcada com o contexto ao redor
- `Comment` — o que você pediu
- `Requested visual changes` — cada ajuste ao vivo como `prop: before -> after`
- `Requested text change` — quando você editou o texto do elemento

## Funcionalidades

- Picking de elementos com highlight de hover em qualquer página que o navegador do harness renderiza
- Comentários por pin, editáveis no lugar, com resolver/reabrir/excluir
- Inspetor de estilos ao vivo com rollback: números por arraste, color picker, predefinições, box model e raio com link, sombra e transformação, reset por linha
- Sugestões de design tokens no inspetor: o próprio `var(--token)` da página é oferecido quando o valor resolvido corresponde ao valor em edição
- Exportação de patch CSS: os ajustes confirmados viram uma regra `selector { prop: value; }` copiável no overlay e um bloco `Requested CSS:` no contexto do agente
- Botão de copiar seletor no popover do pin: coloca o seletor CSS do pin na área de transferência verbatim
- Reancoragem de pins obsoletos: quando o elemento alvo sai do DOM, o pin é marcado e o popover avisa; arrastar o marcador religa o pin
- Trilha de ancestrais no popover do pin: o popover lista os ancestrais do alvo até `<body>` como chips clicáveis — clicar em um reancora o pin (marcador e painel) naquele contêiner
- O popover do pin mostra as dimensões em tempo real do alvo (L×A px), recaindo para o snapshot fixado quando o elemento não existe mais
- O balão do pin avisa quando um seletor corresponde a mais de um elemento, com a contagem.
- Duplique um pin para reaproveitar o comentário e os ajustes em outro elemento.
- O modo de foco escurece a página e mantém o elemento selecionado interativo; Esc sai.
- Temas do overlay: escuro (padrão), claro e uma variante de alto contraste, escolhidos nas configurações do plugin e persistidos
- Desfazer/refazer no inspetor: Ctrl+Z / Ctrl+Shift+Z (ou os botões do painel) retrocedem e avançam os ajustes e o texto não confirmados enquanto o painel está aberto
- Apagador e desfazer por teclado no canvas: a barra de desenho ganha uma ferramenta de apagar que remove o desenho sob o cursor (clique ou arraste por vários), e Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y desfazem e refazem os desenhos enquanto o canvas está aberto (quando o foco não está em um campo de texto)
- Clicar em um pin no card do chat rola a página até o elemento e o destaca por alguns instantes
- Cole uma imagem no composer do comentário: ela é reduzida (máx. 1600px, JPEG), mostrada como um chip removível e entregue junto do pin para o agente ler
- Screenshots antes/depois por pin ajustado: o recorte "depois" é capturado ao vivo e, então, a página é restaurada para capturar o recorte "antes" do mesmo enquadramento
- Comentários em grupo: o modo de grupo da toolbar reúne N elementos e publica um comentário copiado para cada pin do grupo (escopo da página — grupos não atravessam páginas)
- Modelos de comentário inserem uma frase reutilizável no compositor com um clique.
- Predefinições de preview responsivo: restringe a página a 375/768/1280 px ou volta à largura total; pins criados sob uma predefinição registram a largura (nota: unidades `100vw` e navbars `position: fixed` não respeitam a restrição)
- Grade de layout na toolbar: um botão alterna faixas de colunas não interativas sobre a página (margens de 32 px, calhas de 24 px); um segundo clique abre o seletor de colunas (1–24), clique fora ou Esc fecha o seletor com a grade ligada, e o resize reflui as faixas
- Medidor de distância com Alt: segure Alt com o painel de ajuste ou um pin aberto e a página mostra guias tracejadas com a distância em px da referência até o elemento sob o cursor, contornando ambos; soltar Alt limpa tudo
- Estados no inspetor (apenas preview): chips :hover / :focus / :active no painel de ajuste forçam esses estados no alvo da página por emulação — uma classe marcadora e uma folha de estilo com regras reescritas, nunca um focus() real — para prever estilos de hover, focus e active antes de confirmar; apenas regras cujo último composto do seletor carrega o pseudo são reescritas (regras ancestrais como `.menu:hover .item` e :focus-within são ignoradas) e a classe marcadora pode aumentar levemente a especificidade
- Auditoria de acessibilidade no balão do pin e em toda a página, agrupada por tipo de verificação.
- Correções rápidas aumentam o contraste do texto e adicionam texto alternativo, com pré-visualização antes de confirmar.
- Um toast dispensável na página confirma copiar e resolver/excluir; o card do chat mostra um aviso inline para exportar o relatório e para ações em lote.
- Exportação de relatório de pendências: baixe as anotações pendentes como Markdown ou JSON no card de pendentes (protegido por secret, escopo somente pendentes)
- Pré-visualize o contexto, as imagens e os comentários exatos que serão enviados ao agente.
- Screenshots recortadas por pin (não a viewport inteira)
- Selecione vários pins no cartão e resolva ou exclua de uma vez.
- Anotações anexam à próxima mensagem da sessão que você está visualizando, renderizadas como uma única linha de chat do Redline que reivindica a mensagem (a divulgação genérica de contexto é substituída, não duplicada), e a linha sobrevive a um reload da sessão
- Remover um pin do cartão também o remove da sobreposição da página; um pin resolvido é mantido e marcado como resolvido.
- Interface em English / Português (Brasil) / 简体中文 / Русский, escolhida pelo idioma do navegador

## Instalação

```bash
dsh plugin --profile web add dsh-redline
dsh web
```

Para um build privado ou não publicado, instale de uma URL git ou de um caminho local:

```bash
dsh plugin --profile web add git+https://github.com/klaus-2/dsh-redline.git
dsh plugin --profile web add ./dsh-redline
```

## Uso

| Tecla | Ação |
| --- | --- |
| `C` | Modo comentário — escolha um elemento, escreva o que deve mudar |
| `V` | Modo ajuste — escolha um elemento, abra o inspetor de estilos ao vivo |
| `D` | Canvas livre — desenhe sobre a página e envie junto com a captura |
| `H` | Mostra ou oculta os pins — marcadores, popovers e o composer de comentários somem, a toolbar fica |
| `Esc` | Cancela o modo atual, o popover ou o preview |
| `Enter` | Salva a anotação do popover |
| `Ctrl/Cmd+Enter` | Salva o comentário no popover de um pin aberto |

Qualquer uma das três teclas de modo pode ser trocada nas configurações do plugin, e um atalho pode ter
modificadores: `Ctrl+Shift+A` também é um atalho. Os modificadores precisam bater exatamente —
`Ctrl+A` não dispara um atalho configurado como `Ctrl+Shift+A`, e uma tecla simples não
dispara enquanto um modificador estiver pressionado. Dois modos não podem usar o mesmo atalho:
as configurações recusam o segundo.

Como os modificadores precisam bater exatamente, `Shift+C` não entra mais no modo comentário:
`Shift` é um modificador como qualquer outro, então o atalho que dispara com o Shift pressionado
é `Shift+C`.

Os atalhos são comparados com a tecla que o teclado informa, e num layout não latino a tecla física
também funciona: no layout russo, a tecla `С` (física `C`) entra no modo comentário.

Os pins se acumulam no card acima do composer. **Enviar** os despacha junto da sua próxima mensagem; o ✕ os descarta, e o overlay da página se atualiza sozinho.

## Notas de segurança

O servidor loopback escuta apenas em 127.0.0.1, responde apenas pelos próprios nomes de host (então um nome que resolve para 127.0.0.1 não consegue alcançá-lo) e valida o cabeçalho Host, então origens remotas não conseguem alcançá-lo. Toda rota privada exige um segredo de instância que o host guarda no perfil (`~/.dsh/profiles/<profile>/dsh-redline/instance.secret`, modo 0600) e que nunca chega à página: o overlay não carrega segredo, nem cabeçalho, nem segredo em URL.

A página conversa com o host por uma ponte de mensagens limitada. Ela pode enviar as anotações, salvar os desenhos, ler o estado restrito que o overlay desenha (idioma, entrega, ids pendentes, configurações) e relatar um diagnóstico — toda outra rota responde `401`. A metade do host chama a ponte com o segredo; a página a chama de uma requisição do navegador que carrega esta origem, e o cabeçalho `Origin` não pode ser forjado por um script. Essa origem também carrega as páginas que o plugin serve via proxy, então a ponte é um canal de anotações e nunca um canal de dados.

A página não recebe mais texto de revisão na configuração inline e não guarda mais desenhos no Web Storage; o armazenamento de desenhos do host, protegido por segredo, é o único repositório de desenhos salvos. Desenhos não enviados ficam apenas em memória e não sobrevivem a um reload, os pins ficam restritos à aba, e uma guarda inline limpa as chaves de revisão legadas do Web Storage antes do overlay carregar.

Páginas rodando no navegador do harness podem enviar anotações por design — é o plugin funcionando como planejado, então trate os comentários que chegam pelo Redline como qualquer outra entrada escrita pelo usuário: um comentário é o texto que o overlay do Redline capturou na página, e as anotações pendentes aparecem no card acima do composer antes de se anexarem à sua próxima mensagem. O ticker do agente (argumentos de tool, texto do agente) fica no host; a página só enxerga a projeção restrita acima. Nenhum cookie é repassado pelo proxy.

## Configuração

O plugin inicia um servidor loopback (`127.0.0.1:47477`, caindo para as próximas 20 portas) que serve o overlay, os anexos de screenshot e a coleta de anotações.

As quatro teclas de modo (comentário, ajuste, canvas, ocultar pins) são a única configuração de atalho: abra as configurações do plugin e troque a tecla de comentário, de ajuste ou de canvas — a tecla de ocultar pins é preservada a cada salvamento e pode ser editada diretamente em `~/.dsh/redline/settings.json`. Um atalho pode ter modificadores (`Ctrl+Shift+A`), os modificadores precisam bater exatamente, e dois modos não podem compartilhar um atalho.

O tema do overlay também é uma configuração: escuro (o padrão), claro ou uma variante de alto contraste da paleta escura. Ele se aplica na página imediatamente e sobrevive a reloads e reinícios.

## Como funciona

A face de cliente injeta o overlay em toda página que o navegador do harness renderiza. O overlay envia as anotações pela ponte de mensagens, e o servidor loopback guarda um snapshot pendente chaveado pela sessão que você está visualizando. Quando você envia uma mensagem, o host anexa o snapshot à vez do agente como uma mensagem de contexto de propriedade do produtor, cujo `source` carrega os pins estruturados, e o chat a renderiza pela API de conversation nodes como uma única linha do Redline — com as seções retráteis incluídas — no lugar da divulgação genérica de contexto.

## Desenvolvimento

```bash
npm run build
npm test
npm run strip-comments
```

Sem dependências para instalar — o plugin é Node.js puro.

`overlay.template.js` + `tencil-overlay.css` são os fontes; `lib/overlay.js` é gerado — nunca edite direto. `npm run strip-comments` reporta o que o removedor de comentários mudaria nos fontes enviados; adicione `-- --write` para aplicar. Avisos de licença e copyright são preservados nos fontes JS e CSS; o modo write também remove as notas de contrato e segurança descritas em `CONTRIBUTING.md`, então é uma edição deliberada, não um formatador. `tools/smoke.mjs` exercita o proxy, a reescrita de HTML/CSS, a coleta de anotações, a persistência de screenshots recortadas, o formato de contexto e a integridade do overlay contra uma porta isolada e um home temporário; `tools/regression.mjs` adiciona as suítes de host, client e pacote, e é a que imprime a contagem de checks.

## Escopo

Uma instância do harness, páginas renderizadas pelo navegador embutido dele, recortes baseados em viewport. Navegadores remotos e captura de página inteira estão fora do escopo por enquanto.

## Créditos

### Contém código de

- **[tencil](https://tencil.dev/)** — o sistema de design do overlay em
  `tencil-overlay.css` é derivado dos fontes de overlay do tencil
  (Copyright 2026 Pixel Perfect Agency, licenciado sob Apache-2.0 e
  modificado: paleta de acentos, remoção de comentários, adições de inspetor).
  Aviso completo: [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

- **[html2canvas](https://html2canvas.hertzen.com/)** — `vendor/html2canvas.min.js`
  empacota a versão 1.4.1 (Copyright 2022 Niklas von Hertzen, MIT) para renderizar
  recortes de screenshot sem nenhuma dependência de instalação.
  Aviso completo: [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

### Inspirado por

- **[dsh-web-review](https://github.com/CanglongCl/dsh-web-review)** —
  o ciclo de entrega (anotações anexadas à próxima mensagem do agente).
- **[dsh-annotate](https://github.com/BrambleXu/dsh-annotate)** —
  o formato estruturado de browser-facts e o padrão de verificação de atualização.

## Licença

[MIT](LICENSE)
