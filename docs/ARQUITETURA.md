# Arquitetura

Aplicação estática: React 19 + Vite 8 + TypeScript 6 + Three.js r187 + React Three Fiber 9 + Drei 10.
Sem backend, banco, login, checkout ou serviços externos. Fontes (Inter, Playfair Display) vêm de pacotes
`@fontsource` empacotados no build; nenhum CDN é usado em tempo de execução (verificado em teste E2E).

## Princípio central: uma geometria, vários consumidores

O casco é definido por um **perfil 2D** (recuo `s`, altura `y`, raio de canto `r`) varrido ao longo de
retângulos arredondados. O mesmo perfil alimenta:

| Consumidor | Arquivo | Uso |
| --- | --- | --- |
| Malha GLB (Blender) | `scripts/blender_build_spa.py` | lê `models/new-vancouver.spec.json` e exporta o GLB |
| Malha procedural (fallback) | `src/model/shell.ts` | mesma varredura em TS, usada se o GLB falhar |
| Água | `src/water/waterGeometry.ts` | contorno exato da cavidade na altura do nível |
| Colisões | `src/occupants/collision.ts` | distância com sinal ponto→superfície interna |
| Encostos e jatos | `src/model/details.ts` | posicionados por raio/gradiente sobre a superfície |

Assim, água e ocupantes não dependem de "ajuste a olho" sobre um modelo externo.

## Estrutura

```
src/
  model/        tipos, contorno (SDF), perfil, varredura do casco, assentos, encostos/jatos
  catalog/      configurações de modelo (newVancouver.ts) e catálogo
  water/        nível (percentual → altura), passo de enchimento, malha e componente da água
  occupants/    corpo em cápsulas, colisão, análise de ocupação, componente dos manequins
  camera/       OrbitControls com limites, reset, teclado, enquadramento automático
  scene/        materiais PBR, carregamento do GLB com fallback, cena de estúdio
  state/        reducer do configurador (água, ocupantes, modelo)
  ui/           página, visualizador, painel de controles, catálogo, ícones, estilos
  utils/        detecção de WebGL, movimento reduzido, dispositivo modesto
scripts/        geração da spec, Blender, ajuste de posturas, capturas
tests/unit      Vitest  ·  tests/e2e  Playwright
```

## Fluxo de dados

`App` mantém o estado com `useReducer` (`src/state/spaState.ts`). O enchimento/esvaziamento avança com
`requestAnimationFrame` despachando `water/tick` (9 %/s). O visualizador (`SpaViewer`) é carregado sob
demanda (`React.lazy`), então o texto da página aparece antes do bundle 3D (~295 kB gzip).

`SpaViewer` → `Canvas` → `SpaScene` (luzes, ambiente com Lightformers locais, `SpaModel`, `Water`,
`Occupants`, `ContactShadows`, `CameraRig`).

## Configuração reutilizável de modelos

Cada modelo é um `SpaModelConfig` (`src/model/types.ts`) com: `glbPath`, `dimensions`, `shell`
(parâmetros do perfil da cavidade), `water.maxLevelY`, `seats` (pontos de assento com postura), `seatFillOrder`,
`camera` (posição, alvo, FOV, limites) e `materials`. Para adicionar um modelo:

1. Criar `src/catalog/<modelo>.ts` com os dados **reais** do fabricante (não inventar modelos).
2. Ajustar o perfil; validar com `npx tsx scripts/check-seats.ts` (e `tune-seats.ts`, se preciso).
3. Gerar a spec e o GLB (`npm run model:glb`, parametrizando caminhos) — ou apontar `glbPath` para um GLB
   oficial e manter o perfil coerente com ele para água e assentos.
4. Incluir no array `CATALOG` (`src/catalog/catalog.ts`) e rodar `npm test`.

## Desempenho e acessibilidade

- DPR adaptativo (`PerformanceMonitor` + `AdaptiveDpr`), teto 2 (desktop) / 1,5 (celular/toque).
- Sombras moderadas: 1 luz direcional com mapa 2048 (1024 no celular), sombra de contato desenhada uma vez.
- Ondulação da água desligada com `prefers-reduced-motion`; damping da câmera também.
- GLB de ~420 kB, sem texturas; jatos e encostos instanciados (malha compartilhada).
- Visualizador focável (`role="application"`, rótulo com instruções), botões com nomes acessíveis,
  foco visível, link "pular para o configurador", diálogo nativo (`<dialog>`) com Esc.
- Fallbacks: sem WebGL → aviso; erro na cena → aviso; GLB indisponível → malha procedural.

## Integração futura ao site oficial (não implementada)

- `base: './'` no Vite permite servir `dist/` em qualquer subcaminho.
- O configurador pode virar um componente embutível (`<SpaViewer config=… />` + `ControlsPanel`) ou um
  iframe; a página atual é só a moldura de demonstração.
- `window.__spaCamera` é um gancho de diagnóstico usado pelos testes; remover ou proteger antes de produção.

## V2 — água e realismo

Ver [AGUA-REALISMO-V2.md](AGUA-REALISMO-V2.md). Em resumo: `src/water/volume.ts` (volume ↔ nível com corpos),
`src/effects/sim.ts` (partículas e ondulações, passo fixo), `src/effects/WaterSystem.tsx` (superfície, filetes,
bolhas, passe de refração), `src/water/waterShader.ts` (shader da água e cáusticas), `src/quality.ts` (perfis).
`src/water/Water.tsx` foi removido.
