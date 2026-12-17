# listar incidentes
curl -s http://localhost:3000/chat -X POST -H 'Content-Type:application/json' -d '{"message": "liste os incidentes abertos com severidade de cada um", "userId":"u-42"}' | jq -r '.answer'

# criar um incidente de baixa (sev3)
curl -s http://localhost:3000/chat -X POST -H 'Content-Type:application/json' -d '{"message":"abra um incidente low para o notifications: fila de e-mails atrasada", "userId": "u-42"}' | jq -r '.answer'

# criar um incidente de alta (sev2)
curl -s http://localhost:3000/chat -X POST -H 'Content-Type:application/json' -d '{"message":"abra um incidente de high para o catalog: busca lenta no p95", "userId":"u-42"}' | jq -r '.answer'

# criar um incidente crítica (sev1)
curl -s http://localhost:3000/chat -X POST -H 'Content-Type:application/json' -d '{"message":"abra um incidente de critical para o checkout: p99 acima de 2s e carrinho falhando", "userId": "u-42"}' | jq -r '.answer'

# organizar o plantão
curl -s http://localhost:3000/chat -X POST -H 'Content-Type:application/json' -d '{"message":"organize meu plantão", "userId":"u-42"}' | jq '{answer, r:.metrics.memoriesRecalled}'
 
curl -s http://localhost:3000/chat -X POST -H 'Content-Type:application/json' -d '{"message":"como está o plantão?", "userId":"u-42"}' | jq -r '{promptTokens, contextBrackdown}'

CID=bda37fd0-bb78-4f64-9a6a-6015971404b4
curl -s http://localhost:3000/chat -X POST -H 'Content-Type:application/json' -d '{"message":"Como está o plantão?", "userId":"u-longa", "conversationId":"'"$CID"'"}' \
| jq '.metrics.contextBreakdown'

curl -s http://localhost:3000/chat -X POST -H 'Content-Type:application/json' -d '{"message":"Quantos alertas críticos?", "userId":"u-42"}' \
| jq '.metrics|{route,routeReason}'

curl -s http://localhost:3000/chat -X POST -H 'Content-Type:application/json' -d '{"message":"monte o plano de resposta ao incidente do checkout, em ordem", "userId":"u-42"}' \
| jq '.trace[0] | {type, node, route, reason, source}'

RID=$(curl -s http://localhost:3000/chat -X POST \
-H 'Content-Type:application/json' \
-d '{"message":"resolva o incidente mais antigo", "userId": "u-42"}' | jq -r '.requestId')

curl -s http://localhost:3000/requests/$RID | jq '.'

curl -s http://localhost:3000/stats?since=24h | jq '.'