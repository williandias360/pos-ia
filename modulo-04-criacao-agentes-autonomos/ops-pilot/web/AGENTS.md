---
applyTo: "web/**"
---

# UI (`web/**`)

Regras para qualquer código de interface em `web/**`. No OpenCode, o escopo é aplicado por este arquivo estar em `web/AGENTS.md` (carregado ao explorar `web/**`); o frontmatter `applyTo` mantém compatibilidade com ferramentas que o reconhecem.

## Hierarquia

- Cada tela ou seção tem uma única ação primária; ações secundárias têm peso visual menor.
- Use no máximo 3 níveis tipográficos visíveis por bloco (título, corpo, apoio), sempre a partir dos tokens/componentes do design system.
- A hierarquia vem de tamanho, peso, espaçamento e posição — nunca apenas de cor.
- Agrupe o que é relacionado e separe grupos com espaço, não com bordas ou divisores desnecessários.
- A ordem do DOM segue a ordem visual e de leitura.

## Espaçamento em escala

- Use somente os tokens da escala de espaçamento (ex.: `--space-1..8` / 4, 8, 12, 16, 24, 32, 48, 64 px). Não use valores mágicos fora da escala.
- Prefira `gap` em flex/grid a margens individuais; evite margens negativas.
- Padding interno e espaçamento externo vêm do componente/token, não de overrides pontuais na tela.
- Mantenha alinhamento consistente em um grid; não compense desalinhamento com margens manuais.

## Estados vazios e de erro

- Componentes que carregam dados devem prever: loading (skeleton), vazio, erro e sucesso.
- Estado vazio: explicar o que está vazio e oferecer uma ação útil (ex.: recriar, limpar filtros, adicionar o primeiro item). Não parecer erro nem deixar a área em branco.
- Estado de erro: mensagem clara sobre o que falhou e o que fazer; nunca exibir stack trace, detalhes internos ou segredos. Oferecer retry quando a falha for transitória.
- Loading: skeleton/spinner com `aria-busy="true"`; preservar o layout (sem salto/CLS); nunca tela em branco.
- Erros de formulário: exibir junto ao campo, com `aria-invalid="true"` e `aria-describedby` apontando para a mensagem.

## Dark mode

- Suporte a `prefers-color-scheme` e, quando houver alternância manual, persistir a preferência. Nunca fixar `hex`/`rgb` direto em componentes.
- Use tokens semânticos (`surface`, `text`, `border`, `accent`, `danger`, ...) definidos para claro e escuro.
- Garantir contraste AA nos dois temas: 4.5:1 para texto normal e 3:1 para texto grande, ícones e controles.
- Revisar imagens, ícones, gráficos e estados em ambos os temas.

## Acessibilidade

- Priorizar HTML semântico (`button`, `a`, `label`, `nav`, `main`, headings); `div`/`span` clicável não substitui `button`.
- Foco visível em todos os elementos interativos (`:focus-visible`); nunca remover `outline` sem substituto equivalente.
- Navegação completa por teclado, sem armadilha de foco. Modais/drawers devem mover o foco para dentro, prendê-lo enquanto abertos e devolvê-lo ao gatilho ao fechar.
- Todo controle tem nome acessível; ícones decorativos levam `aria-hidden="true"` e ícones clicáveis têm `aria-label`.
- Imagens com `alt` significativo ou `alt=""` quando decorativas.
- Cor nunca é o único indicador de estado; combine com texto e/ou ícone.
- Animações e transições respeitam `prefers-reduced-motion`.
- Status e erros usam regiões vivas (`role="status"`/`aria-live="polite"`; `role="alert"` para urgente).
- Alvos de toque com pelo menos 44x44 px (mínimo WCAG 2.2: 24x24 px) e espaçamento suficiente.
- Formulários: `<label>` associado a cada campo, erros anunciados e ordem de foco coerente.

## Verificação

- Todo componente novo ou alterado deve cobrir os estados loading/vazio/erro/sucesso e os temas claro/escuro.
- Validar a interação apenas por teclado e conferir foco, rótulos e contraste antes de concluir.
