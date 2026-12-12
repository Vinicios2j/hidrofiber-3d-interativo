# Histórico de testes (2026-12-11)

| # | Etapa | Comando | Resultado |
| --- | --- | --- | --- |
| 1 | Colisão inicial (12 assentos) | `npx tsx scripts/check-seats.ts` | 60 interseções (corpos dos cantos × laterais) |
| 2 | Otimização de posturas | `npx tsx scripts/tune-seats.ts 900` | 0 interseções; folga mínima corpo×corpo 8 mm |
| 3 | Unitários (1ª execução) | `npx vitest run` | 40 ok / 11 falhas (tolerância float32 do teste) |
| 4 | Unitários após ajuste | `npx vitest run` | 51/51 ok |
| 5 | Lint / typecheck / build | `eslint .`, `tsc -b`, `vite build` | sem erros |
| 6 | E2E (1ª rodada) | `npx playwright test` | 20 ok / 2 falhas (BUG-001; teste de toque fora da tela) / 4 pulados |
| 7 | E2E reteste dos 2 casos | `npx playwright test -g …` | 2/2 ok |
| 8 | Inspeção visual mobile | `scripts/screenshots.ts` | BUG-002 (spa cortado) → corrigido |
| 9 | Unitários com regressão BUG-002 | `npx vitest run` | 52/52 ok |
| 10 | E2E completo (rodada 2) | `npx playwright test` | 22 ok / 0 falhas / 4 pulados por projeto |
| 11 | Cobertura | `vitest --coverage` | ver `qa/COVERAGE.md` |
| 12 | Dependências | `npm audit` | 0 vulnerabilidades |
| 13 | Desempenho (software) | `measure-perf.ts … software` | desktop 9,2/5,6 fps; mobile 17,8/4,5 fps (vazio / 75%+12) |
| 14 | Desempenho (GPU RX 580) | `measure-perf.ts … gpu` | 60,0 fps em todos os estados; modelo pronto ~0,9–1,0 s |
| 15 | Rodada 3 (após fusão das malhas dos manequins) | tsc, eslint, vitest, playwright, screenshots | tudo ok: 52/52 unitários, 22/22 E2E, 10 capturas |

Os 4 casos pulados são intencionais: mouse/roda e teclado físico só no desktop; toque e layout empilhado só no mobile.
Evidências: `qa/evidence/e2e-results.json`, `docs/screenshots/*.png`.

## V2 — água e realismo (branch `agua-realismo-v2`)

| # | Etapa | Comando | Resultado |
| --- | --- | --- | --- |
| 16 | Unitários V2 incrementais | `npx vitest run` | 86/86 ok após correções do preenchimento da superfície (NaN inicial) |
| 17 | Busca das bicas | `npm run model:inlets` | 2 bicas válidas; folga 23 mm parede / 7,3 mm corpo |
| 18 | Recursos de GPU | `__spaStats()` em enchimento | BUG-004 (17 → 200 geometrias) → corrigido (16 → 19) |
| 19 | E2E V2 (1ª rodada) | `npx playwright test` | 41 ok / 2 falhas (teste do slider lia cedo) → teste corrigido, 2/2 ok |
| 20 | Inspeção visual repetida | detector de pixels em capturas | BUG-005 (2/24, 1/40) → refração própria → 0/140 mobile, 0/80 desktop |
| 21 | Matriz 30 capturas + extras + vídeo | `scripts/screenshots-v2.ts … gpu` | BUG-006 em 1/30 (100 %/6, desktop); 0 em 7.500 quadros por `readPixels`; matriz regenerada limpa |
| 22 | Rodada 3 V2: tsc, eslint, build | | sem erros |
| 23 | Rodada 3 V2: unitários | `npx vitest run` | 86/86 ok |
| 24 | Rodada 3 V2: E2E | `npx playwright test` | 43 ok / 0 falhas / 5 pulados (48) |
| 25 | Dependências | `npm audit` | 0 vulnerabilidades |
| 26 | Cobertura | `vitest --coverage --coverage.include='src/**'` | 55,5 % instruções / 57,4 % linhas |
| 27 | Desempenho GPU | `measure-perf-v2.ts … gpu 4` | 60,0 fps em 12/12 casos (limitado por vsync) |
| 28 | Desempenho software | `measure-perf-v2.ts … software 4` | 5,3–17,6 fps |

## Logística + WhatsApp (branch `feature/logistica-demo`, 2026-12-12)

| # | Etapa | Comando | Resultado |
| --- | --- | --- | --- |
| 29 | Unitários da logística | `vitest run tests/unit/logistica.test.ts` | 21 ok / 1 falha (teste: tamanho do slice) → 22/22 |
| 30 | Integração do backend (driver falso) | `vitest run tests/unit/whatsapp-server.test.ts` | 18/18 |
| 31 | QR real | backend real + `/api/connect` | falhou (BUG-008) → corrigido → QR gerado; não lido, nada enviado |
| 32 | E2E logística (1ª rodada, desktop) | `playwright test logistica --project=desktop` | 5 ok / 3 falhas (2 do teste, 1 de carregamento antecipado) → corrigidos |
| 33 | E2E logística (2 perfis) | `playwright test logistica` | 15 ok / 3 pulados após correções |
| 34 | Suíte completa (rodada 2) | `playwright test` | 57 ok / 1 falha (BUG-009) → corrigido; 3D 22/22 |
| 35 | Capturas | `scripts/screenshots-logistica.ts` | BUG-007 (assinatura em branco) → corrigido + regressão |
| 36 | Rodada 3: tsc, eslint, build | | sem erros |
| 37 | Rodada 3: unitários | `vitest run` | 126/126 |
| 38 | Rodada 3: E2E | `playwright test` | 58 ok / 0 falhas / 8 pulados (66) |
| 39 | Dependências | `npm audit` raiz / `server` | 0 / 17 (transitivas de puppeteer) |
| 40 | Cobertura | `vitest --coverage` (`src/logistics`, `server/src`) | 45,9 % instruções |
