# Hidro Fiber — V3 full-stack, WhatsApp e motorista mobile

Data: 2026-12-12 · branch `feature/logistica-demo` · sem merge, push ou deploy.
O simulador 3D V2 e a apresentação não foram alterados (só a seção de logística abaixo dele).

## 1. O que mudou

| Antes (V2) | Agora (V3) |
| --- | --- |
| Estado no `localStorage` do navegador | **Servidor local é a fonte da verdade**: Node + SQLite (`node:sqlite`), migrações, transações, IDs estáveis |
| Token de administrador colado no painel | **Login com cookie HttpOnly + SameSite=Strict + CSRF**, papéis admin / expedição / motorista |
| Notificações disparadas pelo navegador | **Outbox transacional**: o evento de negócio e a notificação gravam juntos; a fila envia |
| Fila presa em "Na fila / 0 tentativas" (BUG-010) | Corrigido; estados aceito → entregue → lido, incerto, timeout, retry limitado, recuperação após reinício |
| Só Waze | Waze, Google Maps, Apple Maps (aparelhos Apple), HERE WeGo (só com coordenadas verificadas → desligado) e "copiar endereço"; preferência salva |
| Motorista dentro do site | Página **`/motorista`** independente, leve (sem 3D), login simples ou QR de acesso de uso único, só as rotas dele, tempo real |

Sem login o site continua funcionando em **modo demonstração local** (dados fictícios só no navegador, nada é enviado).

## 2. Como rodar

Dois processos, em dois terminais, na pasta do projeto:

```bash
npm run backend      # API em 127.0.0.1:3333 (só loopback); WhatsApp em modo DEMONSTRAÇÃO
npm run dev          # site em http://127.0.0.1:5173/  (só este computador)
```

Para abrir no celular pela rede Wi-Fi, troque o segundo por:

```bash
npm run lan          # site em 0.0.0.0:5173 → http://<IP-da-máquina>:5173/  e  /motorista/
```

- O backend **nunca** escuta na rede: o celular fala com o Vite, que repassa `/api` para 127.0.0.1 (mesma origem, sem
  URL `127.0.0.1` no código do celular).
- Nenhuma porta pública é aberta e o firewall não é alterado. Se o celular não alcançar o computador, permita a porta
  5173 **só na rede privada** no firewall do seu sistema (decisão sua).
- O backend imprime o IP real e a URL do `/motorista`; a aba **Motorista** (admin) mostra o QR dessa URL.
- **Parar:** `Ctrl+C` em cada terminal. A sessão do WhatsApp fica salva em `server/.wwebjs_auth/` e reconecta no próximo
  início.

## 3. Login

| Usuário | Papel | Vê |
| --- | --- | --- |
| `admin` | administrador | tudo, inclusive WhatsApp, QR, acesso pelo celular, restaurar demonstração |
| `expedicao` | expedição | Vendas, Expedição, Acompanhamento (sem WhatsApp nem dados de envio) |
| `carlos`, `diego` | motorista | só as próprias rotas e pedidos; sem notificações |

- **No próprio computador:** "Entrar no sistema" → **"Entrar como administrador neste computador"** (só funciona via
  loopback; pela rede é recusado).
- **Senhas temporárias** geradas no primeiro início: `server/.data/credenciais-demo.txt` (permissão 0600). Nenhum
  segredo vai para o frontend.
- **Motorista pelo QR:** admin → aba Motorista → "Gerar QR de acesso" → o motorista lê com a câmera; o código vale
  uma vez por 10 minutos e é apagado da barra de endereço.
- Sessão: 12 h; só o hash do identificador fica no banco. Limite de 10 tentativas de login por minuto por IP.

## 4. WhatsApp

### Diagnóstico do "na fila / 0 tentativas" (BUG-010)
Investigado sem presumir: o backend marcava como simulada, mas o painel aplicava respostas antigas do histórico sobre
eventos novos (corrida entre a busca do histórico e o evento em tempo real). Corrigido com comparação de versão e
regressões (unitária, integração e E2E). Ver `qa/BUGS.md`.

### Estados de cada mensagem
`na_fila` → `enviando` → `aceito` (servidor do WhatsApp recebeu) → `entregue` (chegou no aparelho) → `lido`
(confirmação de leitura; pode estar desligada pelo destinatário). Também `simulado` (modo demonstração), `bloqueado`
(fora da lista, pedido fictício, pedido sem autorização), `falhou` (erro definitivo após até 3 tentativas com backoff)
e `incerto` (timeout de 30 s ou erro ambíguo: **nunca é repetido sozinho**; o operador confere no celular e escolhe
"Chegou" ou "Não chegou — reenviar").

- Chave de idempotência por modo + tipo + pedido + telefone: o mesmo evento não gera duas mensagens.
- Ao reiniciar, mensagens em `enviando` viram `incerto` (sem reenvio automático).
- O modo de cada mensagem é fixado ao criar: **mensagens antigas de demonstração nunca viram envio real**.
- O histórico antigo em JSON (`server/.data/messages.json`, `settings.json`) **não foi importado** (contém número real)
  e não foi apagado.

### Teste real guiado (pendente da sua autorização)
Nada real foi enviado nesta entrega. Para testar com **o seu** número:
1. `npm run backend` + `npm run dev`; entre como admin neste computador; aba **Integração WhatsApp**.
2. Conecte a conta de teste pelo QR (a sua sessão atual já reconectou sozinha).
3. Em "Números autorizados", digite o seu número, marque o consentimento e salve.
4. "Ativar modo real…" → marque o risco e digite `ATIVAR ENVIOS REAIS`.
5. "Enviar teste" para o seu número e acompanhe no histórico: Aceita → Entregue → Lida.
6. Para notificações de pedido: em Vendas, crie um pedido com o seu telefone marcando **Pedido de teste real** + consentimento,
   confirme, monte a rota e comece-a pelo `/motorista`.
7. Volte ao modo demonstração.

Riscos: whatsapp-web.js automatiza o WhatsApp Web, **não é API oficial**; a conta pode ser restringida ou banida. Use
número de teste. Para produção, migrar para a WhatsApp Business Platform (Cloud API).

## 5. GPS

Links montados com `URLSearchParams` (endereço completo codificado), abertos só por toque do motorista, uma parada
por vez; a ordem fica no sistema (reordenável na Expedição). Sem otimização, ETA ou coordenadas inventadas; a janela
mostrada é a informada à mão.

| Provedor | Link | Situação |
| --- | --- | --- |
| Waze | `https://waze.com/ul?q=<endereço>&navigate=yes` | ativo (1 parada) |
| Google Maps | `https://www.google.com/maps/dir/?api=1&destination=<endereço>&travelmode=driving&dir_action=navigate` | ativo; abre o app ou o navegador |
| Apple Maps | `https://maps.apple.com/directions?destination=<endereço>&mode=driving` | só iPhone/iPad/Mac (iOS 18.4+); sem fallback web documentado |
| HERE WeGo | `https://share.here.com/r/<lat,lng>` | **desligado**: exige coordenadas verificadas, que não temos |
| Copiar endereço | área de transferência | exige HTTPS ou loopback; senão orienta a copiar à mão |

Ações externas reais (abrir GPS, `tel:`, `wa.me`) só em **pedido de teste real autorizado**; dados fictícios são sempre
simulados.

**Geolocalização:** navegadores só liberam GPS em HTTPS ou loopback. Em `http://<IP>:5173` a tela avisa e registra a
chegada só com o horário (os links de navegação funcionam). Não contornamos isso; para ter localização no celular
seria preciso HTTPS local com certificado confiável instalado no aparelho (não feito).

## 6. API

`docs/openapi.yaml` (OpenAPI 3.1, 34 rotas em `/api/v1`) e exemplos em `docs/API.md`. SSE em `/api/v1/events` com
reconexão (1 → 15 s) e nova busca do estado ao reconectar.

## 7. Dados pessoais

- CPF: guardado só como HMAC (para comparar) + versão mascarada `***.444.777-**`; nunca em log, URL ou PDF completo.
- Assinatura: cifrada (AES-256-GCM) no banco; só admin e o motorista da rota leem; apagada após 90 dias
  (`HF_RETENTION_DAYS`).
- Chave em `server/.data/secret.key` (0600). Banco `server/.data/hidrofiber.db` (0600). Tudo fora do Git.
- Seed fictício marcado `demo=1`, separado dos pedidos de teste real; "Restaurar demonstração" não apaga testes reais.
- O comprovante compara com o cadastro e **não** é verificação oficial de identidade nem tem validade jurídica automática.

## 8. Vulnerabilidades (npm audit)

Frontend: **0**. Backend: eram 17; a de `unzipper` foi corrigida com `overrides` (sem atualização destrutiva). Restam
16 (11 altas, 5 moderadas), todas **transitivas** de `whatsapp-web.js`:

| Pacote | Via | Por que não é alcançável aqui |
| --- | --- | --- |
| extract-zip, @puppeteer/browsers, proxy-agent, pac-proxy-agent, get-uri, basic-ftp | puppeteer (download do Chrome) | `PUPPETEER_SKIP_DOWNLOAD`; usa o Chrome já instalado; nenhum FTP/proxy PAC |
| zod, chromium-bidi | puppeteer-core | só o protocolo CDP é usado; nenhuma entrada externa chega ao zod |
| archiver, archiver-utils, zip-stream, glob, minimatch | whatsapp-web.js (RemoteAuth) | usamos `LocalAuth`; sem compactação de sessão |
| puppeteer, puppeteer-core, whatsapp-web.js | agregadores | — |

A correção oferecida (`npm audit fix --force`) troca a versão principal do whatsapp-web.js e pode quebrar a conexão;
não foi aplicada. Revisar quando houver versão compatível.

## 9. Limitações

- **Envio real não verificado** (aguarda seu número autorizado). **GPS em aparelho real não testado** — só emulação
  Chromium; Android/iOS reais pendentes.
- Apple Maps sem fallback web; HERE desligado; múltiplas paradas não usadas.
- Localização do celular via LAN exige HTTPS (não configurado).
- Um backend por máquina; sem HTTPS, auditoria externa ou backup automático. Não é ambiente de produção.
- `scripts/screenshots-logistica.ts` ainda usa o fluxo antigo de token para as capturas do painel WhatsApp.
