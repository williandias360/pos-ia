# Research — War room web do OpsPilot

**Feature**: `018-war-room-web`
**Data**: 2026-12-17

## Decisões Técnicas

### 1. Pacote frontend próprio em `web/` com Vite + Vue 3 + TypeScript e base `/opspilot/`

**Decisão**: Criar um pacote independente em `web/` com `package.json`, `vite.config.ts` (`base: "/opspilot/"`), `tsconfig.json` strict e Vue 3 SFC com `<script setup lang="ts">`. O servidor Node existente continua em `src/` sem bundling de frontend. O build gera `web/dist` referenciando assets em `/opspilot/assets/...`; o preview do Vite também é servido sob `/opspilot/`. Adicionar scripts de conveniência na raiz (`dev:web`, `build:web`, `test:web`, `typecheck:web`).

**Rationale**: Isola dependências de navegador (Vue/Vite/Vitest) das dependências do servidor (Express/LangChain), evita conflito com o `tsconfig` ESM do backend e atende diretamente às restrições explícitas do usuário (`web/`, Vite+Vue3+TS, base `/opspilot/`).

**Alternativas consideradas**:
- Adicionar Vue/Vite às dependências da raiz e misturar fontes em `src/`: confunde builds (Node x navegador), scripts e o teste `node --test "src/**/*.test.ts"`.
- Servir o app a partir de `/`: viola o prefixo base solicitado e quebra assets em subpath.
- Usar roteador com history: a war room é uma tela única; não há necessidade de rotas adicionais além de `/opspilot/`.

### 2. Estado de chat sem Pinia: transições puras + composables

**Decisão**: Modelar o estado da conversa (`mensagens`, `conversationId`, `sending`, `erro`, cartões de aprovação) com funções puras em `web/src/lib/chat-state.ts` e orquestrar efeitos em `web/src/composables/useChat.ts`. A UI recebe um cliente HTTP injetável, permitindo testes determinísticos sem rede.

**Rationale**: A constituição pede funções puras e testes de lógica; a tela é única e o estado é pequeno, então uma store global (Pinia) adiciona dependência e cerimônia sem benefício. Funções puras de transição tornam testáveis os cenários críticos: envio, erro com preservação do rascunho, `202`, envio único de decisão e nova conversa.

**Alternativas consideradas**:
- Pinia: dependência extra e estado global desnecessário para uma única tela.
- Estado espalhado nos componentes: difícil de testar e sujeito a duplicar regras de `202`/retry.

### 3. Cliente HTTP com `fetch` injetável e validação por `zod`

**Decisão**: `web/src/lib/api-client.ts` recebe `fetch` e `getBaseUrl` injetados; monta `POST <apiUrl>/chat` com `{ message, conversationId? }` e `POST <apiUrl>/approvals/:id` com `{ decision }`. As respostas (200, 202, sucesso da decisão e payloads de erro) são validadas em `web/src/lib/api-schemas.ts` com `zod`, usando o mesmo `zod` já adotado no projeto. JSON inválido, payload malformado, falha de rede e status de erro viram erros de domínio da UI (`web/src/lib/errors.ts`) traduzidos para mensagens em pt-BR.

**Rationale**: Cumpre o princípio de validação na fronteira com `zod` e mantém o cliente substituível em testes. Erros de domínio explícitos evitam expor stack trace e centralizam o mapeamento de status (`400`, `404`, `422`, `503`, `504`, `500`) para mensagens compreensíveis.

**Alternativas consideradas**:
- Axios ou wrapper adicional: desnecessário; `fetch` nativo cobre JSON, status e cancelamento.
- Confiar no tipo TypeScript sem validar JSON externo: viola a validação de fronteira e quebra com backend divergente.

### 4. Trace tipado com união de eventos e fallback tolerante

**Decisão**: Espelhar a união `TraceEvent` do backend em `web/src/lib/trace.ts` (eventos `thought`, `action`, `observation`, `plan`, `critique`, `route`, `fallback`, `answer`, com `node`) e formatar cada evento em um modelo de exibição com rótulo, tipo e lista de campos. Eventos de tipo desconhecido são preservados e exibidos genericamente (tipo/node + camposTextuais/JSON seguro). O painel usa `<ol>` na ordem original, estado vazio explícito e controle "Ver raciocínio" com `aria-expanded`/`aria-controls`.

**Rationale**: "Trace tipado" exige tipos distintos por evento, não um dump cru; ainda assim o backend pode evoluir, então o fallback desconhecido evita quebra. Renderizar tudo como texto (`textContent`/interpolação Vue sem `v-html`) elimina execução de HTML/script vindo da API.

**Alternativas consideradas**:
- Renderizar apenas `JSON.stringify(trace)`: simples, mas não atende "trace tipado" nem hierarquia/legibilidade.
- Validar apenas os tipos atuais e descartar desconhecidos: perde informação e quebra com evolução do backend.

### 5. Contrato `202` e decisão de aprovação

**Decisão**: A UI trata `POST /chat` com status `202` como ação pendente de aprovação contendo `requestId` e `approval: { id, description }` (opcionalmente `trace`/`metrics`). O cartão exibe a descrição e os botões "Aprovar"/"Negar"; a decisão é enviada em `POST <apiUrl>/approvals/:id` com `{ "decision": "approve" | "deny" }`, tratando resposta 2xx como sucesso (com `answer`/`trace`/`metrics` opcionais) e falhas como erro com nova tentativa. O envio fica bloqueado durante a requisição e o cartão resolvido não reenvia. O gatilho de negócio que gera `202`, a persistência da aprovação e a continuidade da ação no backend ficam fora desta feature (documentado na spec e nos contratos).

**Rationale**: A war room precisa ser implementável e testável sem antecipar um fluxo de aprovação de backend ainda inexistente. Isolar o contrato no cliente HTTP e documentá-lo em `contracts/http-war-room-api.md` permite validar toda a experiência com servidor stub e trocar o contrato depois sem reescrever componentes.

**Alternativas consideradas**:
- Implementar o fluxo completo de aprovação no backend (HITL/interrupt): aumenta muito o escopo e não foi pedido; o usuário pediu a war room e como o `202` aparece nela.
- Não definir contrato e deixar o cartão sem endpoint: impediria testar o envio único e o estado final.

### 6. URL da API: padrão de build + engrenagem persistida no navegador

**Decisão**: URL padrão lida de `import.meta.env.VITE_API_URL`, com fallback `http://localhost:3000`. A função `normalizeApiUrl(raw)` faz trim, valida URL absoluta `http`/`https`, rejeita credenciais/entrada vazia, remove barras finais excedentes e preserva caminho base (ex.: `https://host/api` → `https://host/api`). A engrenagem abre diálogo acessível para ver/editar/salvar/cancelar/restaurar padrão; o valor salvo persiste em `localStorage` na chave `opspilot.war-room.api-url` e passa a valer nas próximas chamadas sem recarregar. Storage é acessado por funções com fallback seguro (modo privado/indisponível não quebra o app).

**Rationale**: Atende ao requisito de trocar o ambiente da API sem rebuild, mantém o build configurável por ambiente e limita o armazenamento a uma preferência não sensível. Validação centralizada garante que nenhuma URL inválida chegue ao cliente HTTP.

**Alternativas consideradas**:
- Guardar a URL apenas em memória: perde a preferência a cada recarga.
- Guardar em cookie/servidor: complexidade e persistência sem necessidade; não há autenticação.
- Exigir recompilação para trocar a URL: piora a operação em plantão.

### 7. CORS no backend sem dependência nova

**Decisão**: Implementar `src/http/cors.ts` com funções puras `parseCorsOrigins(raw)` e `resolveCorsHeaders(origin, allowedOrigins)` e um middleware Express criado por `createCorsMiddleware(allowedOrigins)`. A allowlist vem de `OPSPILOT_CORS_ORIGINS` (lista separada por vírgulas); quando ausente, usa padrões locais de desenvolvimento (`http://localhost:5173`, `http://127.0.0.1:5173`, `http://localhost:4173`, `http://127.0.0.1:4173`); string vazia explícita resulta em nenhuma origem permitida. Para origem permitida, echo da origem em `Access-Control-Allow-Origin`, `Vary: Origin`, métodos `GET, POST, DELETE, OPTIONS`, cabeçalhos `Content-Type, X-Request-Id`, exposição de `X-Request-Id` e `Max-Age`. Preflight `OPTIONS` responde `204`; origem fora da lista não recebe `Access-Control-Allow-Origin` (preflight continua `204` sem cabeçalhos CORS, e o navegador bloqueia). O middleware é registrado em `createApp` antes de `express.json()` e das rotas, garantindo cabeçalhos também em respostas de erro; `startServer` passa `env: process.env` para `createApp`. Sem `Access-Control-Allow-Credentials` e sem wildcard por padrão; `*` só se configurado explicitamente.

**Rationale**: Evita adicionar dependência só para ~40 linhas de lógica, mantém a borda testável com funções puras e atende ao requisito de CORS inclusive em erros e preflight. Allowlist configurável é mais segura que liberar tudo por padrão.

**Alternativas consideradas**:
- Adicionar pacote `cors`: dependência extra e menos controle sobre o formato de teste/allowlist; o comportamento necessário é simples.
- `Access-Control-Allow-Origin: *`: simples, mas amplo demais por padrão; inadequado quando credenciais forem adicionadas no futuro.
- Proxy no Vite: contornaria CORS em desenvolvimento, mas não resolve produção e o usuário pediu explicitamente CORS no backend.

### 8. Design system em CSS tokens e acessibilidade desde os componentes

**Decisão**: Criar `web/src/styles/tokens.css` com escala de espaçamento (`--space-1` = 4 px até `--space-8` = 64 px), tokens semânticos de cor para claro/escuro (`prefers-color-scheme`), tipografia contida em 3 níveis por bloco, raio e foco. `base.css` define `:focus-visible`, alvos mínimo de 44 px, `prefers-reduced-motion`, classes `sr-only` e estilos de estados vazios/erro/loading. Componentes usam HTML semântico (`header`, `main`, `form`, `label`, `button`, `ol`), regiões vivas (`role="status"`/`role="alert"`), `aria-expanded` no "Ver raciocínio", `aria-invalid`/`aria-describedby` na URL e um diálogo de configurações com `role="dialog" aria-modal="true"`, foco inicial, armadilha de foco, `Escape` e devolução do foco ao botão da engrenagem.

**Rationale**: Cumpre diretamente `web/AGENTS.md` sem biblioteca de UI externa. Tokens tornam o contraste e a escala verificáveis e testáveis nos dois temas.

**Alternativas consideradas**:
- Biblioteca de componentes (Vuetify/PrimeVue): peso e estilos difíceis de auditar contra as regras de hierarquia/espaçamento.
- CSS ad hoc por componente: facilita valores mágicos e inconsistência de contraste/dark mode.

### 9. Estratégia de testes e validação

**Decisão**: Backend: testes puros de CORS em `src/tests/cors.test.ts` e integração HTTP em `src/tests/http-cors.test.ts` usando `createApp` + servidor de teste existente (origem permitida, negada, preflight, rota de erro `400`). Frontend: Vitest + `@vue/test-utils` + `happy-dom` em `web/src/tests/**` cobrindo funções puras (URL, trace, parsers, transições), cliente HTTP com `fetch` fake (200/202/erros/JSON inválido) e componentes (chat/erro/retry, trace aberto/fechado/vazio/tipos, cartão `202` com aprovação/negação/duplo clique/falha/retry, diálogo com validação/persistência/foco/teclado). O build verifica a base `/opspilot/` via preview. Scripts raiz documentam os comandos web; `.env.example` recebe `OPSPILOT_CORS_ORIGINS`.

**Rationale**: Mantém o backend no runner já adotado (`node:test`) e usa ferramentas padrão do ecossistema Vite/Vue para componentes SFC. Testes offline e determinísticos cumprem a constituição e permitem validar `202` sem backend de aprovação.

**Alternativas consideradas**:
- Testar SFCs com `node:test` + compilação manual: frágil e trabalhoso; Vitest já integra Vue/Vite.
- Testes E2E com navegador (Playwright): mais pesados para o escopo atual; os fluxos críticos ficam cobertos por testes de componente e validação manual no quickstart.

## Ações para Fase 1 (design)

- `data-model.md`: tipos de trace, resposta de `/chat` (200/202/erro), estados de mensagem/aprovação/conversa, configuração de URL e modelo de CORS.
- `contracts/http-war-room-api.md`: contrato HTTP consumido pela UI (`POST /chat`, `202`, decisão de aprovação, erros).
- `contracts/http-cors.md`: contrato CORS do backend (env, headers, preflight, origens permitidas/negadas, respostas de erro).
- `contracts/ui-war-room.md`: estrutura da tela, interações, estados e requisitos de acessibilidade/design.
- `quickstart.md`: cenários de validação automatizados e manuais (base `/opspilot/`, chat, trace, `202`, engrenagem, CORS).
