# Quickstart — Validação da War room web

**Feature**: `018-war-room-web`
**Data**: 2026-12-17

Guia para validar a entrega sem duplicar os contratos. Consulte `data-model.md` e `contracts/` para os detalhes de payloads, estados e acessibilidade.

## Pré-requisitos

- Node.js 24 LTS e npm.
- Dependências da raiz instaladas (`npm install`).
- Dependências do frontend instaladas (`npm --prefix web install`), após a criação do pacote `web/`.
- Nenhuma chave da OpenRouter é necessária para os testes automatizados (tudo offline com fakes). Para o chat manual contra a API real, configure o `.env` local conforme o projeto (nunca commitar segredos).

## 1. Verificação automatizada (obrigatória)

```bash
npm run typecheck
npm test
npm --prefix web run typecheck
npm --prefix web run test
```

**Esperado**:
- Todos os comandos saem com código 0.
- Backend: `src/tests/cors.test.ts` (parse/headers puros) e `src/tests/http-cors.test.ts` (preflight permitido/negado, cabeçalhos em `POST /chat` 200/400, allowlist via env) passam; suíte existente continua verde.
- Frontend: testes de URL/normalização/persistência, trace tipado (todos os tipos, desconhecido, vazio, ordem), parsers `200`/`202`/erro, transições de estado, cliente HTTP fake, fluxo de chat com erro/retry, painel "Ver raciocínio", cartão de aprovação `202` (aprovar, negar, envio único, falha/retry, `202` malformado) e diálogo de configurações (validação, persistência, foco/teclado).

## 2. Build e base `/opspilot/`

```bash
npm --prefix web run build
npm --prefix web run preview
```

**Esperado**:
- Build gera `web/dist/index.html` referenciando assets em `/opspilot/assets/...` (nenhum asset na raiz `/`).
- Abrir `http://localhost:4173/opspilot/` mostra a war room; o inspetor de rede não registra 404 para recursos do app.
- Recarregar a página em `/opspilot/` mantém o app carregado.
- A URL da API padrão é `http://localhost:3000` (ou o valor de `VITE_API_URL` no build).
- Pela engrenagem, salvar uma URL válida (ex.: `http://localhost:3000/`) normaliza para `http://localhost:3000`, persiste em `localStorage` (`opspilot.war-room.api-url`) e continua ativa após recarga. URL inválida (ex.: `ftp://x`, vazia ou `javascript:alert(1)`) exibe erro no campo e não é salva.

## 3. CORS no backend

Suba a API (`npm run dev` ou `createApp` em teste) com `OPSPILOT_CORS_ORIGINS` definido se quiser testar uma allowlist customizada. Exemplos com o padrão local:

```bash
curl -i -X OPTIONS http://localhost:3000/chat \
  -H 'Origin: http://localhost:5173' \
  -H 'Access-Control-Request-Method: POST' \
  -H 'Access-Control-Request-Headers: content-type'
# Esperado: 204 + Access-Control-Allow-Origin: http://localhost:5173
#           + Access-Control-Allow-Methods + Access-Control-Allow-Headers + Vary: Origin

curl -i -X OPTIONS http://localhost:3000/chat \
  -H 'Origin: https://origem.nao-permitida.example' \
  -H 'Access-Control-Request-Method: POST'
# Esperado: 204 sem Access-Control-Allow-Origin

curl -i -X POST http://localhost:3000/chat \
  -H 'Origin: http://localhost:5173' \
  -H 'Content-Type: application/json' \
  -d '{}'
# Esperado: 400 com payload de validação E com Access-Control-Allow-Origin
#           + Access-Control-Expose-Headers: X-Request-Id + Vary: Origin
```

Com `OPSPILOT_CORS_ORIGINS=http://localhost:5173` apenas essa origem recebe `Access-Control-Allow-Origin`; com `OPSPILOT_CORS_ORIGINS=""` nenhuma origem recebe.

## 4. Chat e "Ver raciocínio" (manual com API real)

Com a API local rodando e a war room em `http://localhost:5173/opspilot/` ou `http://localhost:4173/opspilot/`:

1. Enviar uma mensagem no chat: a requisição vai para `POST <url-da-api>/chat` com `{ "message": "..." }`; aparece estado de carregamento, depois a resposta do copiloto.
2. Enviar um segundo turno na mesma conversa: o corpo inclui o `conversationId` retornado no primeiro turno.
3. Acionar "Ver raciocínio": o trace é exibido em ordem, com tipo, `node` e campos de cada evento; acionar novamente recolhe o painel sem perder a conversa.
4. Clicar em "Nova conversa" e enviar nova mensagem: o corpo não inclui o `conversationId` anterior e o histórico é limpo.
5. Parar a API (ou configurar URL errada na engrenagem) e tentar enviar: mensagem de erro amigável (sem stack trace) + botão "Tentar novamente"; o texto digitado permanece no campo.

## 5. Aprovação `202` (validação via testes com stub)

O backend atual não emite `202`; a experiência é validada pelos testes de componente/cliente com resposta stub e pelo contrato `contracts/http-war-room-api.md`:

- `202` com `approval: { id, description }` → cartão com descrição e botões "Aprovar"/"Negar".
- Clicar em Aprovar/Negar → uma única requisição `POST /approvals/:id` com `{ decision }`; botões desabilitados durante o envio.
- Sucesso 2xx → estado final "Aprovado"/"Negado"; se houver `answer`, aparece resposta no histórico com "Ver raciocínio".
- Falha → erro claro + "Tentar novamente" reenviando a mesma decisão; cartão não é marcado como concluído.
- `202` sem `approval` válido → erro tratado na conversa, sem cartão acionável.

## 6. Acessibilidade e design

- Navegar por todas as funções apenas com teclado (Tab/Shift+Tab/Enter/Space/Escape): foco visível, ordem coerente, diálogo prende o foco e o devolve à engrenagem, Escape fecha.
- Alternar o tema claro/escuro do sistema: todos os componentes legíveis, contraste AA, sem cores fixas que quebrem o tema.
- Verificar largura de 360 px sem rolagem horizontal e alvos de toque adequados.
- Conferir com leitor de tela (ou inspeção de atributos): nomes acessíveis na engrenagem, "Ver raciocínio" (`aria-expanded`), regiões vivas para status/erro, erros de formulário com `aria-invalid`/`aria-describedby`.
- Com `prefers-reduced-motion` ativo, animações/transições são reduzidas.
- Enviar (ou simular em teste) resposta/trace contendo `<script>` ou tags HTML: o texto aparece literalmente, sem execução.
