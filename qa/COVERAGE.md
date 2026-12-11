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
