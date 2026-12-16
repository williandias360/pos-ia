# Contract: GET `/conversations/:conversationId/summary` — US2 (inspeção de resumo)

**Feature**: `012-history-summarizer` | **Date**: 2026-12-14

Endpoint aditivo para consultar o último resumo de uma conversa. Não altera nenhum endpoint existente (`POST /chat`, `POST /memories`, etc.).

## Request

```http
GET /conversations/{conversationId}/summary
```

| Parâmetro | Tipo | Obrigatório | Regra |
|-----------|------|-------------|-------|
| `conversationId` (path) | string | sim | UUID não-vazio; se não existir ou nunca teve sumarização, retorna 200 com null |

- Validação: ID vazio retorna 400; ID que corresponda a uma conversa inexistente retorna 200 com `{ null }` sem expor erros internos.
- Nenhum corpo na requisição.
- Nenhum header adicional além do padrão `Content-Type: application/json`.

## Response 200

Quando há resumo ativo:

```json
{
  "text": "Usuário investigou checkout e proxy reverso. Foram levantadas três decisões: desativar cache de checkout até investigação do proxy, acionar equipe de infraestrutura, verificar logs de falha em 35.xxx. Pendência: aguardar confirmação da equipe infra.",
  "createdAt": "2026-12-14T10:22:00.000Z",
  "tokenEstimate": 147
}
```

Quando não há resumo (nova conversa ou nunca atingiu 8 mensagens deslocadas):

```json
null
```

## Response 400

Caso o `conversationId` esteja ausente ou vazio:

```json
{
  "code": "INVALID_BODY",
  "message": "conversationId é obrigatório.",
  "issues": [
    { "path": "conversationId", "message": "conversationId é obrigatório.", "code": "required" }
  ]
}
```

## Respostas de erro

Nenhum outro status de erro é retornado por este endpoint. Conversações inexistentes, timeouts ou outros problemas retornam o handler global de erro.

## Segurança e privacidade

- O texto retornado já passou pela condensação do modelo e **nunca** contém raw message content, nomes, segredos, dados PII, resultados de ferramentas ou timestamps. É um parágrafo puramente operacional.
- Nenhuma mensagem bruta de conversação é exposta pelo endpoint. Somente o resumo condensado.
- O evento "summarize" associado não é incluído nesta resposta. Para eventos, ver o contrato separado.

## Compatibilidade

- Endpoint aditivo; clientes existentes não são afetados.
- A estrutura responde com JSON puro: quando presente, objeto com três campos; quando ausente, literal `null` (não objeto vazio).
- Clientes que verificam por `"undefined"` no topo-level devem tratar `null` como "sem resumo".
