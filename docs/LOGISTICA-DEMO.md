# Hidro Fiber Gestão & Logística — demonstração (branch `feature/logistica-demo`)

Data: 2026-12-12. Seção nova **abaixo do simulador 3D**, em verde e branco, marcada como demonstração
independente CAVAX com dados fictícios. Sem merge, push, deploy ou integração com o site oficial.
A branch parte de `agua-realismo-v2` (o simulador V2 é preservado; nada dele foi alterado além do
ponto de montagem da seção em `src/App.tsx`).

> **Atualização V3 (2026-12-12):** o servidor local (SQLite) passou a ser a fonte da verdade, o token manual foi
> substituído por login com cookie + CSRF e papéis, a fila do WhatsApp ganhou ACK/incerto/retry e o motorista tem a
> página `/motorista`. Onde este documento falar em token, `localStorage` como única base ou "só Waze", vale o
> **[docs/V3-FULLSTACK.md](V3-FULLSTACK.md)**. Sem login, o modo demonstração local descrito aqui continua igual.

## 1. O que dá para fazer

| Aba | Funciona assim |
| --- | --- |
| **Vendas** | Cadastro de pedido (produto, quantidade, vendedor, cliente, telefone, CPF fictício, CEP, rua, número, complemento, bairro, cidade, UF) com validação local; revisão do endereço; o pedido fica **Aguardando confirmação** até um vendedor **assumir e confirmar** (dois aceites explícitos, sem pagamento). |
| **Expedição** | Seleção de pedidos confirmados, data, motorista e veículo fictícios; roteiro em rascunho com reordenação **por botões e por arrastar**; janela de entrega informada à mão; mapa **esquemático ilustrativo**; revisão e confirmação. |
| **Motorista** | Tela mobile-first com botões grandes, progresso, próxima parada e lista. "Começar rota" inicia a sequência. Ações de navegação/contato só depois de confirmar **veículo parado**. Waze uma parada por vez; "Chegamos" registra horário e, se autorizado, a localização uma única vez; ligação/WhatsApp simulados; atraso; ocorrência; comprovante; "Próxima entrega". |
| **Comprovante** | Nome, CPF, titular ou terceiro autorizado, assinatura em canvas (Pointer Events: dedo, caneta, mouse) com limpar/refazer, observações e confirmação explícita. Gera **PDF demonstrativo local** com CPF mascarado, assinatura e identificador único (UUID). |
| **Acompanhamento** | Indicadores (pendentes, em rota, concluídas, ocorrências), progresso da rota, pedidos, comprovantes (ver e baixar PDF), notificações e histórico de eventos — tudo no mesmo estado compartilhado, atualizado na hora. |
| **Integração WhatsApp** | Painel do backend local: token de administrador, **Conectar WhatsApp** com QR Code real atualizado automaticamente, instruções, status em tempo real, conta conectada, desconectar (mantendo ou apagando a sessão), números autorizados, modo demonstração/real, ativar/desativar e editar cada notificação, mensagem de teste, histórico e reenvio. |

"Restaurar dados de demonstração" volta tudo ao estado inicial.

## 2. Regras implementadas

- **CPF:** 11 dígitos, rejeita todos iguais, confere os dois dígitos verificadores (`src/logistics/validation.ts`).
- **Titular:** compara nome normalizado (sem acentos, caixa ou espaços extras) e CPF com o cadastro. Divergência
  **exige revisão** (caixa "Revisei as divergências…"), nunca é chamada de fraude. Se o CPF do cadastro não estiver
  em memória (página recarregada), isso também pede revisão.
- **Terceiro autorizado:** exige quem autorizou, como autorizou e CPF válido **do próprio recebedor** — não precisa
  ser o do comprador.
- **Assinatura:** obrigatória e não vazia (traço mínimo); a conclusão também exige a confirmação explícita.
- **Entrega nunca é concluída por GPS.** "Chegamos" não conclui; a localização é pedida uma vez, só se marcada.
- **Waze:** `https://waze.com/ul?q=<endereço completo>&navigate=yes` montado com `URLSearchParams`
  (ou `ll=` se houver coordenadas verificadas — nenhum endereço fictício tem). Endereços demonstrativos **não abrem
  o Waze**: só "Simular navegação". Não há retorno automático do Waze.
- **Telefone:** normalizado para `55+DDD+número`; `tel:` e `https://wa.me/` são mostrados, mas na demonstração a
  ação é só simulada e registrada.
- **Ocorrências:** cliente ausente, endereço incorreto, entrega recusada, reagendamento (encerram a parada) e
  observação (não encerra).
- **Sem ETA calculado:** a "previsão" é a janela informada pela expedição.

## 3. Integração WhatsApp (real, local, sem API paga)

```
navegador ──/api (proxy do Vite)──► backend Node local 127.0.0.1:3333 ──► whatsapp-web.js + Puppeteer + LocalAuth
                                       ├─ fila (duplicidade, lista autorizada, intervalo, novas tentativas)
                                       ├─ settings.json / messages.json (0600)       └─ sessão em server/.wwebjs_auth
                                       └─ SSE /api/events (status + QR + mensagens)
```

- **Separado do site:** `server/` com `package.json` próprio. Sessão, token e histórico ficam só no backend; o
  frontend nunca recebe arquivos de sessão. Números aparecem mascarados na API.
- **Segurança:** escuta só em `127.0.0.1`; recusa `Host`/`Origin` não locais (DNS rebinding); rotas
  administrativas com `Authorization: Bearer` (comparação em tempo constante; 20 falhas/min → 429); token gerado em
  `server/.data/admin-token` (0600) ou via `HF_ADMIN_TOKEN`; corpo JSON limitado a 64 KB; o SSE é lido com `fetch`
  para o token não ir na URL. O token fica só na memória da aba.
- **Modo demonstração é o padrão.** O modo real exige: lista de números autorizados não vazia, aceite dos riscos e
  digitar `ATIVAR ENVIOS REAIS`. Esvaziar a lista volta ao modo demonstração. No modo real, número fora da lista
  fica **Bloqueado** (os clientes fictícios estão sempre fora dela).
- **Fila:** chave de duplicidade `tipo:pedido:número` (teste: por minuto); intervalo mínimo de 5 s + variação
  aleatória entre envios reais; até 3 tentativas com recuo; "número sem WhatsApp" falha sem nova tentativa;
  mensagens esperam a conexão; reenvio manual de falhas e bloqueios.
- **Reconexão:** queda temporária → recuo exponencial (2 s … 60 s, até 8 tentativas); logout pelo celular não
  reconecta. Com sessão salva, o backend **reconecta sozinho ao reiniciar** (sem novo QR).
- **Notificações:** pedido confirmado (vendedor confirma), saiu para entrega (Começar rota — uma por cliente, com
  número, produto, pedido e janela), previsão de chegada (parada vira a próxima), motorista a caminho (navegação),
  chegou (Chegamos), atraso (Informar atraso), entrega concluída (comprovante). Modelos editáveis com
  `{cliente} {pedido} {produto} {previsao} {motorista} {empresa}`; CPF nunca entra em mensagem.
- **Migração futura:** o gerenciador só conhece a interface `WaDriver` (`server/src/driver.ts`); um driver para a
  API oficial (WhatsApp Business Platform / Cloud API) entra sem mudar fila, rotas ou interface.

> **Aviso:** whatsapp-web.js automatiza o WhatsApp Web; não é uma API oficial. O WhatsApp pode restringir ou banir
> a conta. Use um número de teste e só números que concordaram em receber mensagens.

## 4. Como rodar

```bash
npm install
(cd server && PUPPETEER_SKIP_DOWNLOAD=1 npm install)   # usa um Chrome/Chromium já instalado
npm run whatsapp        # backend real em 127.0.0.1:3333; mostra onde está o token
npm run dev             # http://127.0.0.1:5173/#logistica
```

Chrome usado pelo backend: `HF_CHROME_PATH`, senão Chrome/Chromium do sistema, senão o Chromium do Playwright.
Para conectar: aba **Integração WhatsApp** → cole o token → **Conectar WhatsApp** → no celular, *Dispositivos
conectados* → *Conectar um dispositivo* → leia o QR.

## 5. Testes (execução de 2026-12-12)

| Verificação | Resultado |
| --- | --- |
| `tsc -b`, `eslint .`, `vite build` | sem erros |
| Unitários (`vitest run`) | **126/126** (86 anteriores + 22 da logística + 18 de integração do backend) |
| E2E (`playwright test`, desktop 1440×900 e mobile 390×844) | **58 aprovados, 0 reprovados, 8 pulados** (66). Inclui toda a suíte do 3D (regressão). |
| `npm audit` (raiz) | 0 vulnerabilidades |
| `npm audit` (`server/`) | **17** (5 moderadas, 12 altas), todas transitivas do `puppeteer`/`whatsapp-web.js` (basic-ftp, extract-zip, unzipper, glob, minimatch, zod…) — ver limitações |
| Cobertura (v8, `src/logistics` + `server/src`) | 45,9 % instruções no total; app.ts 88 %, queue.ts 92 %, manager.ts 80 %, store.ts 84 %, validation.ts 80 %, pdf.ts 91 %; componentes React e `waClient.ts` só por E2E (0 % unitário); driver real 30 % |

Pulados (intencional): teclado só no desktop; layout do motorista no celular só no mobile; painel WhatsApp com
backend de teste compartilhado só no desktop; mais os 4 pulados por perfil já existentes no 3D.

**Unitários da logística:** CPF (válidos, tamanho, repetidos, verificadores), máscara, telefone, Waze/WhatsApp
links, validação do pedido, criação/confirmação, expedição (só confirmados, reordenação, limites), fluxo do
motorista (chegada não conclui, ocorrência, observação, conclusão, avanço, fim da rota), comprovante (titular,
divergência, terceiro, assinatura vazia), persistência sem CPF/assinatura, reset, duplicidade e PDF (xref válido).

**Integração do backend (driver falso, nada sai da máquina):** autenticação, Origin, força bruta, token 0600, QR
como imagem, SSE, conexão, **persistência de sessão ao reiniciar**, **reconexão** após queda e após falha ao
iniciar, limite de reconexão, logout, modo demonstração, **duplicidade**, modo real com confirmação, lista
autorizada, fila aguardando conexão, novas tentativas e reenvio, número sem WhatsApp, modelo personalizado,
histórico persistido.

**E2E:** carregamento sob demanda (depois do 3D), vendas com CPF inválido e confirmação, reordenação por botões e
arrasto, fluxo completo até a entrega (veículo parado, Waze bloqueado em endereço fictício, contato simulado,
chegada com geolocalização permitida, assinatura vazia, divergência, limpar/refazer, PDF baixado e inspecionado,
ocorrência, terceiro autorizado, painel sincronizado), persistência e reset, abas por teclado, botões grandes no
celular, painel WhatsApp com backend de teste e backend desligado. Em todos: **nenhuma requisição externa** e
nenhuma janela aberta.

**WhatsApp real (verificação manual):** o backend real abriu o WhatsApp Web no Chromium do Playwright e entregou
um QR Code de pareamento válido em ~2 s. **Não foi lido nem conectado** a nenhuma conta, e **nenhuma mensagem real
foi enviada** nesta entrega: a leitura do QR e o primeiro envio real dependem de você.

## 6. Limitações e próximos passos para produção

- Dados ficam no `localStorage` do navegador (sem CPF completo nem assinatura, que ficam só em memória). Isto **não
  é** armazenamento seguro. Produção exige backend, autenticação, RBAC, auditoria, armazenamento protegido,
  política de retenção e adequação à LGPD.
- PDF e assinatura não têm validade jurídica automática nem confirmam titularidade/autenticidade.
- Sem checkout, pagamento, ERP ou NF-e. Sem cálculo de rota, trânsito ou ETA; mapa só ilustrativo.
- whatsapp-web.js depende do WhatsApp Web atual (pode quebrar com mudanças da Meta) e traz dependências com
  vulnerabilidades conhecidas (usadas para baixar/descompactar navegador, que esta instalação não usa). O caminho
  recomendado para produção é a API oficial.
- O backend aceita um operador (token único); não há perfis de acesso.

## 7. Evidências

`docs/screenshots/logistica/`: `desktop-01…12` e `mobile-01…09` (vendas, validação, confirmação, rascunho com mapa,
motorista, Waze bloqueado, comprovante com divergência, ocorrência, acompanhamento, comprovante, painel WhatsApp com
QR **do backend de teste** e histórico) e `comprovante-demonstrativo-exemplo.pdf` (+ `.png`).
Regerar: `npx tsx scripts/screenshots-logistica.ts <url> <pasta> <token-de-teste> <url-do-backend-de-teste>`.

## 8. Arquivos

Novos: `src/logistics/` (types, validation, notifications, seed, store, pdf, receiptPdf, waClient,
LogisticsContext, LogisticsSection, logistics.css, `ui/*`), `server/` (package.json, `src/app.ts`, `driver.ts`,
`manager.ts`, `queue.ts`, `persist.ts`, `index.ts`), `tests/unit/logistica.test.ts`,
`tests/unit/whatsapp-server.test.ts`, `tests/e2e/logistica.spec.ts`, `scripts/screenshots-logistica.ts`, este documento.
Alterados: `src/App.tsx` (montagem sob demanda), `src/ui/styles.css` (slot), `vite.config.ts` (proxy `/api`),
`playwright.config.ts` (preview isolado 4174 + backend de teste 3399), `package.json` (scripts `whatsapp`,
`whatsapp:fake`), `tsconfig.json`, `.gitignore` (sessão, dados e token do backend).
