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
