# Hidrofiber 3D Interativo — V2: água e realismo premium

Branch: `agua-realismo-v2` (sem merge, push ou deploy). Data: 2026-12-11.
Tudo o que está aqui é **demonstrativo**: vazão, tempo de enchimento, volumes, posição das entradas de água
e configuração dos jatos não são especificações da CAVAX nem do fabricante.

## 1. O que mudou para o usuário

| Recurso | Como funciona |
| --- | --- |
| Enchimento animado | "Ligar água" abre duas bicas cromadas na borda; filetes 3D contínuos caem em trajetória balística, geram gotas, respingos e ondas no ponto de impacto. O filete encurta conforme o nível sobe. |
| Desligar / esvaziar | "Desligar água" fecha a bica (a cauda do filete termina de cair) e mantém o nível; "Esvaziar" baixa o nível aos poucos. |
| Status | Chip no visualizador e painel: **Vazio, Enchendo, Pausado, Cheio, Esvaziando**, nível em % e estado da hidromassagem. |
| Slider | Continua funcionando e sincronizado com status, painel e cena. |
| Superfície | Shader próprio: ondas animadas, Fresnel, reflexo do ambiente, absorção por profundidade (Beer-Lambert por canal), refração da cena e cáusticas moderadas no acrílico submerso. A malha segue o contorno interno em qualquer nível, inclusive nas paredes inclinadas. |
| Hidromassagem | Botão independente, marcado como "demonstrativa". Bolhas e turbulência só nos jatos submersos, na direção de cada jato; bolhas sobem, estouram na superfície e geram ondulações. Sem água, não funciona. |
| Ocupantes | Entrar/sair gera ondas locais no assento e desloca o nível suavemente. A água simulada não aumenta por adicionar pessoas; se o nível chegaria acima do máximo, ele é limitado e aparece o aviso "nível limitado". |
| Qualidade | Auto / Alto / Econômico. Auto escolhe Econômico em aparelho fraco, renderização por software ou queda de desempenho medida. |
| Acrílico e luz | Material branco brilhante refinado, sombras e contraste da cavidade; fundo branco e layout verde preservados. |

Acessibilidade: todos os controles novos funcionam por teclado (testado) e toque; `prefers-reduced-motion`
desliga partículas e faz o nível saltar direto ao valor; não há áudio.

## 2. Arquitetura

```
spaState (reducer)  ──► volume de água (L)  ──► nível resolvido (volume.ts: cavidade − corpos)
        │                                          │
        ▼                                          ▼
   ControlsPanel / chip            WaterSystem (useFrame)
                                     ├─ FluidSim (sim.ts): passo fixo 1/120 s, PRNG com semente
                                     │    filetes, gotas, respingos, bolhas, 24 ondulações
                                     ├─ malha da superfície (waterSurface.ts, buffers fixos)
                                     ├─ material da água (waterShader.ts, onBeforeCompile)
                                     └─ passe de refração próprio (render target, só no Alto)
```

- **Volume → nível.** `src/water/volume.ts` tabela o volume da cavidade em passos de 1 mm a partir do perfil
  interno; o volume dos corpos vem de voxels de 2 cm da união das cápsulas de cada assento. O nível é a raiz de
  `V_cavidade(y) − V_corpos(y) = V_água`, por bisseção. Máximo modelado ≈ 2.294 L; 12 manequins ≈ 584 L
  (valores do modelo geométrico, não do produto real).
- **Estado determinístico.** O reducer avança o volume com `dt` (taxa demonstrativa de 9 % do volume máximo
  por segundo). A simulação de partículas usa acumulador com passo fixo de 1/120 s e no máximo 12 subpassos por
  quadro; o teste unitário compara 30 Hz com 144 Hz e obtém o mesmo estado.
- **Geometria como fonte da verdade.** `src/effects/cavity.ts` dá função distância (SDF) do casco interno e a
  altura do fundo; partículas que encostam na parede são empurradas de volta, bolhas morrem dentro dos corpos ou
  na superfície. Testes verificam que nenhuma partícula sai da cavidade nem entra num corpo.
- **Pools.** Partículas em estrutura de arrays com sobrescrita circular; duas `InstancedMesh` (gotas+respingos,
  bolhas); tubos dos filetes reconstruídos no mesmo buffer. Nenhum objeto é criado por quadro.
- **Superfície.** Malha em anéis com número fixo de vértices, preenchida de novo quando o nível muda ≥ 0,25 mm.
  O peso de borda é zero junto à parede, então as ondas não atravessam o casco.
- **Refração.** No perfil Alto a cena (sem água, filetes e respingos) é renderizada num render target próprio
  (HalfFloat, com textura de profundidade, sem MSAA, resolução ≤ 1,25× CSS) e amostrada pelo shader com
  deslocamento pela normal; um teste de profundidade evita refratar o que está na frente da água. No Econômico
  não há esse passe: a água é transparente com alfa por profundidade e Fresnel.
- **Recursos.** Todas as geometrias, materiais, texturas e render targets são liberados ao desmontar ou trocar
  de perfil. A simulação pausa quando a aba fica oculta (`visibilitychange`).

## 3. Hipóteses (documentadas, não confirmadas pelo fabricante)

1. **Entrada de água separada dos jatos.** Os 66 jatos de hidromassagem **não** foram tratados como entrada de
   enchimento. Criei duas bicas demonstrativas na borda dos lados longos. A posição foi achada por busca
   offline (`npm run model:inlets`, `src/effects/inlet.ts`): 3 alturas × pontos do contorno × velocidades,
   aceitando só trajetórias que não tocam parede nem manequim e caem no fundo. Resultado gravado no catálogo:
   origem (±1,278; 0,90; ∓0,236) m, folga mínima de 23 mm da parede e 7,3 mm do corpo mais próximo.
2. **Volume e deslocamento** vêm do modelo geométrico e de manequins simplificados; não representam volume
   real do spa nem de pessoas.
3. **Excesso por ocupantes.** Quando adicionar pessoas faria o nível passar do máximo, o excedente é descartado
   e a interface avisa ("nível limitado"), em vez de mostrar transbordamento.
4. **Jatos** usam as posições e normais dos 66 bicos do modelo 3D; a quantidade de bolhas por jato é visual.

## 4. Limitações conhecidas

- Não é CFD: ondas são soma de senos e pacotes de ondulação; filetes são balísticos.
- Refração é de tela (screen-space): objetos fora do quadro não aparecem refratados.
- Cáusticas são um padrão procedural aproximado, não traçado de luz.
- O passe de refração custa uma renderização extra da cena no perfil Alto.
- **BUG-006 (aberto, baixa gravidade):** em ~1 de 30 capturas com GPU no desktop aparecem pontos escuros na
  borda frontal (bicos internos vistos através da borda). Não aparece em 0 de ~7.500 quadros lidos com
  `readPixels` dentro da própria renderização, nem no perfil Econômico. Hipótese: captura de tela do
  Chromium headless pegando um buffer intermediário. Detalhes em `qa/BUGS.md`.
- Renderização por software (sem GPU) fica entre 5 e 18 fps; o Auto cai para Econômico nesses casos, mas
  continua lento.

## 5. Desempenho medido

Máquina: AMD Ryzen 5 5500 (12 threads), GPU AMD Radeon RX 580 (driver radeonsi, ANGLE/OpenGL 4.6), Linux,
Chromium headless do Playwright. Script: `npx tsx scripts/measure-perf-v2.ts http://127.0.0.1:4173/ <modo> 4`
(build de produção, 4 s por estado, tempos de `requestAnimationFrame`).

**GPU (renderização por hardware):** 60,0 fps em **todos** os 12 casos (desktop e mobile 390×844 DPR 2;
Alto e Econômico; vazio, enchendo e 75 % + 12 ocupantes + hidromassagem). Quadro mediano 16,7 ms, p95 ≤ 16,8 ms,
pior quadro ≤ 16,8 ms. O valor é limitado pelo vsync, então a folga real abaixo de 16,7 ms não foi medida.

**Software (SwiftShader, CPU, só para comparação):**

| viewport | perfil | estado | fps | mediano (ms) | p95 (ms) |
| --- | --- | --- | --- | --- | --- |
| desktop | Alto | vazio / enchendo / 75%+12+hidro | 10,6 / 7,3 / 5,5 | 99,9 / 133,4 / 166,7 | 183 / 317 / 350 |
| desktop | Econômico | vazio / enchendo / 75%+12+hidro | 15,2 / 7,2 / 5,9 | 16,7 / 116,7 / 200,1 | 183 / 283 / 267 |
| mobile | Alto | vazio / enchendo / 75%+12+hidro | 13,3 / 7,3 / 5,3 | 33,2 / 166,6 / 150,1 | 217 / 350 / 317 |
| mobile | Econômico | vazio / enchendo / 75%+12+hidro | 17,6 / 10,0 / 6,9 | 50,1 / 99,9 / 150,1 | 150 / 283 / 200 |

**Não medido:** celular físico. As metas de 60 fps (desktop) e 30 fps (mobile) foram atingidas apenas na GPU
desta máquina com viewport de celular emulado; isso não garante o resultado em aparelhos reais.

Recursos de GPU (`window.__spaStats()`): durante 3 s de enchimento as geometrias vão de 16 para 19 e se
estabilizam (antes da correção do BUG-004 iam de 17 para 200).

## 6. Testes e resultados (execução de 2026-12-11)

| Verificação | Resultado |
| --- | --- |
| `tsc -b` | sem erros |
| `eslint .` | sem erros |
| `vite build` | ok |
| Unitários (`vitest run`) | **86/86** (52 da V1 + 34 novos) |
| E2E (`playwright test`, desktop 1440×900 e mobile 390×844) | **43 aprovados, 0 reprovados, 5 pulados** de 48 |
| `npm audit` | 0 vulnerabilidades |
| Cobertura (v8) | 55,5 % das instruções de `src/` (57,4 % das linhas); lógica nova: sim 96,7 %, volume 97,6 %, superfície 98,6 %, estado 96 %, cavidade 97 %, inlet 54 % (a busca offline não roda nos testes). Componentes de renderização (WaterSystem, SpaViewer, shader) têm 0 % de cobertura unitária e são testados só por E2E/visual. |

Os 5 pulados são intencionais: mouse/roda e teclado físico só rodam no desktop; toque e layout empilhado só no
mobile.

Novos testes unitários (`tests/unit/v2-water.test.ts`): encher/pausar/esvaziar e status, limite máximo,
slider, independência de FPS, deslocamento e aviso de limite, validação das bicas, determinismo da simulação,
limite de subpassos, partículas dentro da cavidade e fora dos corpos, jatos secos sem bolhas, ondulação das
bolhas, parada do filete, reuso dos pools, contorno da superfície em 11 níveis, perfis de qualidade.

Novos E2E (`tests/e2e/v2-water.spec.ts`): enchimento animado, limite máximo, slider, hidromassagem,
deslocamento/limite, qualidade + liberação de recursos, redimensionamento, BUG-004 (recursos estáveis), aba
oculta, movimento reduzido, teclado.

## 7. Evidências

- `docs/screenshots/v2/matriz-{desktop,mobile}-aguaNNN-ocupNN.png`: 0/25/50/75/100 % × 0/6/12 ocupantes, nos dois
  viewports (30 imagens), mais as folhas `folha-matriz-desktop.png` e `folha-matriz-mobile.png`.
- `docs/screenshots/v2/`: `enchendo-inicio`, `enchendo-detalhe-filete`, `detalhe-hidromassagem`,
  `aviso-nivel-limitado`, `perfil-economico-75-6`, `pagina-desktop-75-6-hidro`, `pagina-mobile-50-6-hidro`.
- Vídeo: `docs/screenshots/v2/video-enchimento-hidromassagem.webm`.
- Bugs: `qa/evidence/v2/`.
- Gerar de novo: `npx tsx scripts/screenshots-v2.ts http://localhost:5173/ docs/screenshots/v2 gpu`.

## 8. Arquivos alterados

Novos: `src/water/volume.ts`, `src/water/waterSurface.ts`, `src/water/waterShader.ts`, `src/effects/sim.ts`,
`src/effects/cavity.ts`, `src/effects/inlet.ts`, `src/effects/WaterSystem.tsx`, `src/quality.ts`,
`scripts/find-inlets.ts`, `scripts/screenshots-v2.ts`, `scripts/measure-perf-v2.ts`,
`tests/unit/v2-water.test.ts`, `tests/e2e/v2-water.spec.ts`, este documento.

Alterados: `src/state/spaState.ts`, `src/scene/SpaScene.tsx`, `src/ui/SpaViewer.tsx`, `src/ui/ControlsPanel.tsx`,
`src/ui/styles.css`, `src/ui/icons.tsx`, `src/App.tsx`, `src/occupants/Occupants.tsx`, `src/model/types.ts`,
`src/catalog/newVancouver.ts`, `package.json`, documentos em `qa/`.

Removido: `src/water/Water.tsx` (substituído pelo `WaterSystem`).

Preservados: GLB do New Vancouver, medidas externas 2,92 × 2,22 × 0,96 m, 12 posturas e testes de colisão,
catálogo extensível, câmera, zoom, reset, tela cheia, troca de modelo e fallback sem WebGL.

## 9. Como ver localmente

```bash
npm install
npm run dev          # http://localhost:5173/
npm run build && npm run preview   # http://127.0.0.1:4173/
```
