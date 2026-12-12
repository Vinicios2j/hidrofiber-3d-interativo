# Cobertura

## Medida (Vitest + @vitest/coverage-v8, `src/**`, 2026-12-11)

| Escopo | Linhas | Ramos | Funções |
| --- | --- | --- | --- |
| Total `src/` | 57,69% | 47,30% | 31,03% |
| `src/model` (perfil, contorno, assentos, detalhes) | 97,52% | 82,08% | 100% |
| `src/occupants` lógica (`collision.ts`, `analysis.ts`) | 100% | 62,5–96% | 100% |
| `src/water/waterGeometry.ts` | 100% | 66,7% | 100% |
| `src/state/spaState.ts` | 93,33% | 90% | 100% |

Comando: `npx vitest run --coverage --coverage.include='src/**'`.

## Não medida por instrumentação

Componentes React/Three (`App`, `SpaViewer`, `ControlsPanel`, `CatalogDialog`, `SpaScene`, `SpaModel`, `Water.tsx`,
`Occupants.tsx`, `CameraRig.tsx`, `env.ts`) aparecem com 0% na tabela acima porque são exercitados **apenas pelos
testes E2E** (Playwright), que não coletam cobertura. A cobertura funcional deles está listada em `qa/TEST_HISTORY.md`;
não é declarado nenhum percentual para eles.

## V2 (2026-12-11, `vitest run --coverage --coverage.include='src/**'`)

| Escopo | Instruções | Ramos | Funções | Linhas |
| --- | --- | --- | --- | --- |
| Total `src/` | 55,54 % | 51,16 % | 35,35 % | 57,44 % |
| `effects/sim.ts` | 96,67 % | 93,57 % | 100 % | 97,37 % |
| `water/volume.ts` | 97,61 % | 89,28 % | 100 % | 100 % |
| `water/waterSurface.ts` | 98,61 % | 85,71 % | 100 % | 100 % |
| `state/spaState.ts` | 96 % | 96,15 % | 100 % | 95,23 % |
| `effects/cavity.ts` | 96,96 % | 83,33 % | 100 % | 100 % |
| `effects/inlet.ts` | 54 % | 12,5 % | 66,66 % | 58,13 % |
| `WaterSystem.tsx`, `SpaViewer.tsx`, `waterShader.ts` | 0 % | 0 % | 0 % | 0 % |

Os componentes de renderização não têm cobertura unitária; são exercitados por E2E e inspeção visual,
cuja cobertura não foi medida.

## Logística + backend WhatsApp (2026-12-12, `--coverage.include='src/logistics/**' --coverage.include='server/src/**'`)

Total 45,88 % instruções / 41,19 % ramos / 30,29 % funções / 46,72 % linhas. app.ts 88 %, queue.ts 92 %,
manager.ts 80 %, persist.ts 92 %, store.ts 84 %, validation.ts 80 %, pdf.ts 91 %, notifications.ts 100 %,
receiptPdf.ts 75 %, driver.ts 30 % (driver real não roda nos testes), index.ts 0 %. Componentes React,
`waClient.ts` e `receiptFiles.ts`: 0 % unitário, cobertos só por E2E (cobertura E2E não medida).

## V3 (2026-12-12)

`vitest run --coverage --coverage.include='src/logistics/**' --coverage.include='server/src/**'`:
instruções 52,15 % · ramos 46,79 % · funções 37,8 % · linhas 54,3 %. Backend: app.ts 91,3 %, auth.ts 89,9 %,
db.ts 100 %, domain.ts 86,1 %, queue.ts 86,2 %, secure.ts 89,2 %. Componentes React cobertos só por E2E
(não instrumentado).
