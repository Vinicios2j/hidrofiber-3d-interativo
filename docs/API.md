# API local — exemplos (curl)

Especificação: `docs/openapi.yaml`. Base: `http://127.0.0.1:3333/api/v1` (só loopback).
Pelo navegador use sempre o site (proxy do Vite); os exemplos abaixo são para scripts **no próprio computador**.

```bash
B=http://127.0.0.1:3333/api/v1
curl -s $B/health
```

Login com cookie + CSRF (fluxo do navegador). A senha está em `server/.data/credenciais-demo.txt`:

```bash
read -rs -p 'senha do admin: ' PASS; echo
CSRF=$(curl -s -c /tmp/hf.cookies -H 'content-type: application/json' -d "{\"username\":\"admin\",\"password\":\"$PASS\"}" $B/auth/login | node -pe 'JSON.parse(require("fs").readFileSync(0)).csrf')
curl -s -b /tmp/hf.cookies $B/state | head -c 400; echo
curl -s -b /tmp/hf.cookies -H "x-csrf-token: $CSRF" -H 'content-type: application/json' -X PUT -d '{"gpsProvider":"google"}' $B/me/preferences
```

Token de administrador (CLI, sem cookie nem CSRF):

```bash
T=$(cat server/.data/admin-token)
curl -s -H "authorization: Bearer $T" $B/whatsapp/status
curl -s -H "authorization: Bearer $T" "$B/whatsapp/messages"
```

Pedido fictício → confirmar → rota → iniciar:

```bash
H=(-H "authorization: Bearer $T" -H 'content-type: application/json')
ID=$(curl -s "${H[@]}" -d '{"product":"Spa New Vancouver","quantity":1,"seller":"Ana (vendas)","customerName":"Teste Fictício","phone":"11900000123","cpf":"52998224725","cep":"13300000","street":"Rua Exemplo","number":"10","district":"Centro","city":"Itu","uf":"SP"}' $B/orders | node -pe 'JSON.parse(require("fs").readFileSync(0)).order.id')
curl -s "${H[@]}" -d '{"seller":"Ana (vendas)","addressReviewed":true,"saleConfirmed":true}' $B/orders/$ID/confirm >/dev/null
R=$(curl -s "${H[@]}" -d "{\"date\":\"$(date +%F)\",\"driverId\":\"drv-1\",\"vehicleId\":\"veh-1\",\"orderIds\":[\"$ID\"],\"windows\":{\"$ID\":\"8h–12h\"},\"reviewed\":true}" $B/routes | node -pe 'JSON.parse(require("fs").readFileSync(0)).route.id')
curl -s "${H[@]}" -X POST $B/routes/$R/start
```

Tempo real (SSE):

```bash
curl -sN -H "authorization: Bearer $T" $B/events
```

Erros: `{ "error": "...", "fields": { "campo": "mensagem" } }` com 400 (validação), 401 (sem login), 403 (papel,
origem ou CSRF), 404, 409 (conflito de estado), 429 (limite de tentativas).
