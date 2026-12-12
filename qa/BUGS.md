# Registro de bugs

## BUG-001 — Recentralizar não fica na posição inicial após arrastar a câmera

- **Gravidade:** média
- **Data:** 2026-12-11
- **Arquivo:** `src/camera/CameraRig.tsx` (`applyHome`)
- **Funcionalidade:** câmera / botão "Recentralizar" e tecla R
- **Reprodução:** girar a cena arrastando o mouse e clicar em "Recentralizar" logo em seguida.
- **Esperado:** câmera volta à posição inicial e permanece nela.
- **Encontrado:** a câmera ia para a posição inicial e continuava girando (polar 0,845 rad em vez de 0,919 rad).
- **Evidência:** falha do teste E2E "câmera: rotação por arraste, zoom com limites e reset" (diferença 0,074 rad).
- **Causa raiz:** o OrbitControls com amortecimento (damping) guarda a rotação pendente (`sphericalDelta`), que
  continuava a ser aplicada nos quadros seguintes ao reposicionamento.
- **Correção:** `applyHome` desliga o damping, chama `update()` para consumir o resto pendente, reposiciona e
  restaura o damping.
- **Teste de regressão:** o mesmo teste E2E agora arrasta e recentraliza imediatamente, espera 1 s e compara.
- **Reteste:** aprovado (desktop). **Status:** corrigido.

## BUG-002 — Spa cortado no visualizador do celular

- **Gravidade:** alta (critério "banheira grande e bem enquadrada")
- **Data:** 2026-12-11
- **Arquivo:** `src/camera/CameraRig.tsx` (`fitDistance`)
- **Funcionalidade:** enquadramento inicial da câmera
- **Reprodução:** abrir em 390×844 (visualizador quadrado) e observar a cena.
- **Esperado:** spa inteiro visível com margem.
- **Encontrado:** laterais e cantos do spa fora do quadro (screenshot de inspeção `mobile-cheio-ocupantes`).
- **Causa raiz:** a distância vinha da esfera envolvente multiplicada por 0,8, aproximação que só funcionava em telas largas.
- **Correção:** cálculo por projeção dos 8 cantos da caixa externa (com encostos) no campo de visão, para a direção e
  o alvo configurados (busca binária), margem de 0,95; zoom máximo ampliado para 12 m para telas em retrato.
- **Teste de regressão:** unitário "BUG-002: tela quadrada exige câmera mais distante que tela larga"; inspeção do
  screenshot `docs/screenshots/mobile-cena-12-ocupantes.png`.
- **Reteste:** aprovado. **Status:** corrigido.

## BUG-003 — Captura do visualizador coberta pelo cabeçalho fixo (ferramenta de evidência)

- **Gravidade:** baixa (afetava só o script de screenshots, não a aplicação)
- **Data:** 2026-12-11
- **Arquivo:** `scripts/screenshots.ts`
- **Causa raiz:** `locator.screenshot` rola o elemento para o topo, por baixo do cabeçalho `position: sticky`.
- **Correção:** rolar o cartão para abaixo do cabeçalho e recortar pela caixa visível.
- **Status:** corrigido.

## BUG-004 — Recursos de GPU crescem sem parar durante o enchimento (existia na V1)

- **Gravidade:** alta (vazamento de memória de GPU)
- **Data:** 2026-12-11
- **Arquivo:** `src/scene/SpaScene.tsx` (`ContactShadows` do drei)
- **Funcionalidade:** cena 3D em qualquer interação que renderize de novo o `SpaScene`
- **Reprodução:** ligar a água e ler `window.__spaStats()` a cada segundo.
- **Esperado:** número de geometrias e texturas estável.
- **Encontrado:** geometrias 17 → 200 e texturas 10 → 371 em 3 s de enchimento. Confirmado também no `master` (V1).
- **Evidência:** teste E2E "BUG-004: recursos de GPU estáveis durante o enchimento" (falhava antes da correção).
- **Causa raiz:** a prop `scale` do `ContactShadows` era um array novo a cada render; o drei recriava 2 render
  targets e uma geometria a cada vez sem liberar os anteriores.
- **Correção:** ambiente e sombra de contato em componentes memoizados com props estáveis (`useMemo`).
- **Reteste:** 16 → 19 geometrias e estável; troca de perfil também estável. **Status:** corrigido.

## BUG-005 — Retângulo onde a parede externa frontal some (perfil Alto)

- **Gravidade:** alta (defeito visual evidente na vitrine)
- **Data:** 2026-12-11
- **Arquivo:** `src/water/waterShader.ts` / `src/effects/WaterSystem.tsx` (transmissão do `MeshPhysicalMaterial`)
- **Funcionalidade:** superfície da água com refração
- **Reprodução:** perfil Alto, água 50–100 %, capturas repetidas no mobile DPR 2 com GPU.
- **Esperado:** casco sempre opaco.
- **Encontrado:** em 2/24 e 1/40 capturas aparecia um retângulo onde se via o interior (ocupantes) através da
  parede externa. 0/30 no Econômico, 0/40 com transmissão desligada.
- **Evidência:** `qa/evidence/v2/BUG-005-ocupantes-atraves-da-parede.png`.
- **Causa raiz (provável):** o passe de transmissão do three.js (render target com MSAA e resolução atrelada ao
  DPR) produzia leitura de profundidade/cor incoerente de forma intermitente no driver usado. Reduzir a
  resolução da transmissão não resolveu; limitar o DPR a 1,5 resolveu no mobile mas não no desktop (revertido).
- **Correção:** a transmissão do three foi substituída por um passe de refração próprio, sem MSAA, com textura
  de profundidade e teste de profundidade no shader; vale para a água e os filetes.
- **Reteste:** 0/140 capturas no mobile DPR 2 e 0/80 no desktop com detector automático. **Status:** corrigido.

## BUG-006 — Pontos escuros na borda frontal em capturas raras (perfil Alto, desktop)

- **Gravidade:** baixa
- **Data:** 2026-12-11
- **Arquivo:** não identificado (suspeita: captura de tela do Chromium headless)
- **Funcionalidade:** capturas de tela do visualizador
- **Reprodução:** gerar a matriz de capturas no desktop com GPU; em ~1 a cada 30 capturas os bicos internos da
  parede próxima aparecem como pontos escuros sobre a borda externa.
- **Esperado:** borda branca contínua.
- **Encontrado:** 1/30 capturas com 100 % no Alto, 0/30 no Econômico, 0/30 em 75 %; 0 de ~7.500 quadros lidos
  com `readPixels` logo após cada renderização (0/2.223, 0/3.341, 0/1.982) nas mesmas sequências.
- **Evidência:** `qa/evidence/v2/BUG-006-pontos-jatos-borda.png`, `qa/evidence/v2/BUG-006-borda-100-6.png`.
- **Causa raiz:** não confirmada. Como os quadros renderizados pela aplicação nunca mostraram o defeito,
  a hipótese é a captura do compositor pegar um buffer intermediário (por exemplo, o passe de refração).
- **Correção:** nenhuma aplicada (3 tentativas de reprodução em quadro falharam). Capturas da matriz
  regeneradas e conferidas visualmente sem o defeito.
- **Status:** aberto, em observação. Verificar em navegador com janela (não headless) e em aparelho real.

## BUG-007 — Assinatura aparecia em branco no comprovante e no PDF

- **Gravidade:** alta (comprovante sem assinatura visível)
- **Data:** 2026-12-12
- **Arquivo:** `src/logistics/ui/SignaturePad.tsx`
- **Funcionalidade:** comprovante digital (assinatura em canvas)
- **Reprodução:** concluir uma entrega e abrir o comprovante ou o PDF.
- **Esperado:** traço visível. **Encontrado:** área vazia, embora o sistema dissesse "Assinatura registrada".
- **Evidência:** capturas `desktop-07`/`mobile-07` da primeira geração (área de assinatura vazia).
- **Causa raiz:** o canvas era dimensionado no `useEffect` do filho, que roda antes do `showModal()` do diálogo pai;
  com o diálogo fechado o tamanho medido era 0, e o desenho ia para um canvas de 1×1 px.
- **Correção:** `ResizeObserver` reconfigura o canvas quando ele ganha tamanho (só enquanto não há traço) e o
  `pointerdown` confere o tamanho antes do primeiro traço.
- **Teste de regressão:** o E2E do fluxo completo verifica largura real do canvas e pixels pintados após assinar.
- **Reteste:** aprovado (desktop e mobile); PDF e capturas regenerados mostram a assinatura. A versão anterior não
  foi reexecutada contra o novo teste. **Status:** corrigido.

## BUG-008 — Backend real ficava preso ao iniciar com perfil de navegador inconsistente

- **Gravidade:** média
- **Data:** 2026-12-12
- **Arquivo:** `server/src/driver.ts`
- **Funcionalidade:** conectar WhatsApp (QR)
- **Reprodução:** primeira tentativa de conexão falhou ("Waiting failed: 30000ms exceeded"); as seguintes, com o
  mesmo perfil `server/.wwebjs_auth/session-hidrofiber-demo`, também falharam.
- **Esperado:** QR Code. **Encontrado:** reconexões em sequência sem QR.
- **Causa raiz (provável):** perfil do Chromium criado numa inicialização interrompida, nunca autenticado. Com
  perfil novo o QR veio em ~2 s.
- **Correção:** se a inicialização falha **sem** sessão autenticada (marcador `.autenticada` ausente), o perfil é
  apagado antes da próxima tentativa. Sessões autenticadas nunca são apagadas automaticamente. Além disso,
  `connect()` deixou de bloquear a requisição HTTP enquanto o navegador inicia.
- **Reteste:** QR real gerado pelo backend. **Status:** corrigido (falha original não reproduzida de novo).

## BUG-009 — Regressão: selo da logística duplicava o texto procurado pelo teste do 3D

- **Gravidade:** baixa
- **Data:** 2026-12-12
- **Arquivo:** `src/logistics/LogisticsSection.tsx`
- **Encontrado:** E2E "carrega página, cena 3D…" falhou por violação de modo estrito (dois elementos com
  "Demonstração independente — tecnologia CAVAX").
- **Correção:** o selo da seção passou a "Gestão & Logística · demonstração independente CAVAX · dados fictícios";
  o teste antigo não foi alterado.
- **Reteste:** suíte do 3D 22/22 (4 pulados por perfil). **Status:** corrigido.

## BUG-010 — Notificações ficavam "Na fila / 0 tentativas" na tela mesmo processadas pelo backend

- **Gravidade:** alta (operador não sabe se a mensagem saiu)
- **Data:** 2026-12-12
- **Arquivos:** `src/logistics/LogisticsContext.tsx` (notify/applyMessage), `server/src/queue.ts`
- **Funcionalidade:** histórico de envios e feed de notificações com backend conectado
- **Reprodução:** backend conectado em modo demonstração → confirmar venda / começar rota → histórico e
  acompanhamento mostram "Na fila", "0 tentativa(s)". `server/.data/messages.json` mostrava as mesmas mensagens como
  `simulado`, `attempts: 1` (o worker funcionava).
- **Causa raiz:** corrida entre canais. O backend processa a mensagem logo após enfileirar e publica "simulado"
  pelo SSE; esse evento chegava ao navegador **antes** da resposta do `POST /api/notifications`. (1) O feed do
  acompanhamento ainda não conhecia o id remoto e descartava o evento; (2) ao chegar a resposta (retrato
  `na_fila`, 0 tentativas), `applyMessage(r.message)` **sobrescrevia** o estado correto no histórico.
- **Correção:** cada mensagem do backend ganhou `version` (incrementa a cada mudança); o navegador guarda o último
  estado por id e descarta atualizações mais antigas; a resposta do POST é reconciliada com o último evento. A
  chave de duplicidade passou a incluir o modo (`demo:`/`real:`), para uma simulação nunca bloquear nem virar envio real.
- **Teste de regressão:** E2E "BUG-010: no modo demonstração a fila é processada…" — falhou antes da correção
  (feed só com "Na fila") e passa depois.
- **Status:** corrigido.

## BUG-011 — "Desconectar e apagar sessão" não apagava a sessão em estado de falha

- **Gravidade:** média · **Data:** 2026-12-12 · **Status:** corrigido
- **Arquivos:** `server/src/manager.ts` (disconnect), `server/src/driver.ts` (clearSession)
- **Reprodução:** conexão em "falha" (sem driver ativo) → desconectar com logout → `server/.wwebjs_auth/session-…`
  continuava no disco e a próxima conexão reaproveitava a sessão.
- **Causa raiz:** o logout só era repassado ao driver ativo; sem driver, nada apagava a pasta.
- **Correção:** `disconnect(logout)` sem driver cria o driver só para `clearSession()` (remove apenas
  `session-hidrofiber-demo`).
- **Teste de regressão:** integração "persistência, reconexão e logout" (`tests/unit/backend-v1.test.ts`).

## BUG-012 — Após migrar para SQLite a sessão do WhatsApp não reconectava sozinha

- **Gravidade:** média · **Data:** 2026-12-12 · **Status:** corrigido
- **Arquivo:** `server/src/app.ts` (start)
- **Reprodução:** sessão conectada no backend antigo (JSON) → iniciar o backend V3 → ficava "Desconectado" e
  exigiria novo QR.
- **Causa raiz:** a preferência `autoConnect` mora no banco novo, que começa vazio (o JSON antigo não é importado por
  conter dados pessoais).
- **Correção:** no primeiro início (sem preferência gravada), se a pasta de sessão existir, reconecta. Só conecta; o
  modo continua demonstração.
- **Reteste:** backend real reiniciado às 09:10 → "WhatsApp conectado" às 09:11, modo DEMONSTRAÇÃO, nenhum envio.

## BUG-013 — Página 3D com erro no console ("401 Unauthorized") para visitante sem login

- **Gravidade:** média (regressão do V3 no simulador) · **Data:** 2026-12-12 · **Status:** corrigido
- **Arquivos:** `server/src/app.ts` (`GET /api/v1/auth/session`), `src/logistics/api.ts` (`session()`)
- **Reprodução:** abrir o site sem login com o backend ligado → console: "Failed to load resource … 401".
- **Evidência:** suíte E2E completa — 5 testes do 3D (`app.spec.ts`, `v2-water.spec.ts`) reprovados com esse erro.
- **Causa raiz:** a checagem de sessão respondia 401 ao visitante anônimo; o navegador registra todo 4xx como erro.
- **Correção:** a checagem responde 200 com `user: null`; todas as rotas protegidas continuam com 401.
- **Teste de regressão:** integração (`backend-v1.test.ts`: sessão anônima 200 + `/state` 401) e os E2E do 3D.

## Falhas de teste que não eram bugs da aplicação

- Tolerância `toBeCloseTo(…, 9)` em coordenadas float32 da água (diferença 2×10⁻⁸ m): tolerância ajustada para 1 µm,
  mantendo a exigência de recuo de 3 mm da parede.
- Teste de toque no mobile disparava o gesto fora da área visível: o teste passou a rolar o visualizador para a tela.
- Script de desempenho: o `tsx` injetava `__name` na função enviada ao navegador; o código passou a ir como string.
- V2: o E2E do slider lia o nível antes de a animação convergir; o teste passou a esperar o valor (> 0,835 e
  depois < 0,4) com `expect.poll`. Nenhuma tolerância da aplicação foi alterada.
- V2: em renderização por software os E2E da água estouravam o tempo; o Auto passou a escolher Econômico
  quando detecta SwiftShader/llvmpipe (comportamento da aplicação, coberto por teste) e os polls ficaram mais longos.
- Logística: contagem de alertas esperados (11 → 10; a quantidade padrão já é válida) e verificação "não contém
  fraude" (o texto correto diz "Divergência não significa fraude") eram erros do teste. O teste de carga sob
  demanda revelou que a seção era baixada antes do 3D no desktop — comportamento da aplicação corrigido (a seção
  espera o modelo 3D ficar pronto, uma rolagem ou 8 s).
- V3: o E2E servidor esperava "Saiu para entrega" (o texto é "Pedido saiu para entrega"), clicava em "Chegamos" sem
  confirmar veículo parado (regra intencional) e procurava o comprovante na aba errada após recarregar. Ajustes só no
  teste.
