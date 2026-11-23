# notas-api

Esqueleto de um projeto Node.js com TypeScript e módulos ES. A API e a interface de linha de comando ainda não foram implementadas.

## Pré-requisitos

- Node.js e npm. A configuração foi verificada com Node.js 24.20.0 e npm 12.0.2.

## Instalação

Na pasta do projeto, instale as dependências usando o arquivo de lock:

```sh
npm ci
```

O diretório `src` está vazio e não é versionado pelo Git enquanto não contiver arquivos. Se necessário, crie-o antes de começar a implementar:

```sh
mkdir -p src
```

## Comandos

Verifique os tipos da configuração atual:

```sh
npm run typecheck
```

Os comandos abaixo estão configurados, mas dependem de arquivos que ainda não existem:

| Comando | Finalidade | Arquivos necessários |
| --- | --- | --- |
| `npm run dev` | Executar a aplicação com `tsx` | `src/index.ts` |
| `npm run cli` | Executar a interface de linha de comando com `tsx` | `src/cli.ts` |
| `npm test` | Executar testes com o test runner do Node.js | Arquivos `*.test.ts` em `src` |

## Estrutura e tecnologias

```text
notas-api/
├── src/              # Código-fonte (ainda vazio)
├── node-env.d.ts     # Declaração dos tipos do Node.js
├── package.json      # Dependências e comandos npm
├── package-lock.json # Versões fixadas das dependências
└── tsconfig.json     # Configuração do TypeScript
```

O projeto usa Zod para validação, TypeScript para tipagem e `tsx` para executar arquivos TypeScript. O arquivo `node-env.d.ts` é incluído na configuração para permitir o typecheck mesmo enquanto `src` não contém arquivos.
