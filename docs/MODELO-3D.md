# Modelo 3D — Spa New Vancouver

**Classificação:** reconstrução visual aproximada. **Não** é réplica técnica certificada. Não houve acesso a CAD,
desenho técnico nem medidas internas do fabricante.

## Fontes consultadas (2026-12-11)

| Fonte | Uso |
| --- | --- |
| https://hidrofiberdobrasil.com.br/ (pública) | Composição visual da página: cabeçalho verde, navegação horizontal, fundo verde profundo, título serifado com destaque verde-claro em itálico, botões verdes, imagens à direita. Recriada em código próprio, sem copiar código, imagens, logotipo ou outros ativos. |
| https://hidrofiberdobrasil.com.br/produto/spa-new-vancouver-o-maior-do-brasil/ (pública) | Medidas externas, capacidade e observação da foto principal (vista superior) para a disposição de bancos, poço, encostos e jatos. Nenhuma imagem foi baixada para o projeto. |
| Medidas fornecidas pelo usuário | 2,92 × 2,22 × 0,96 m; 12 pessoas. |

Os screenshots citados no briefing **não foram anexados** à conversa; usei as páginas públicas, que estavam
acessíveis. O "esboço do usuário" para organizar visualizador/controles também não foi recebido; o layout segue a
composição da página inicial (texto à esquerda, visual à direita, controles abaixo da cena, empilhado no celular).

## Medidas

| Item | Usuário | Página oficial | Modelo 3D | Situação |
| --- | --- | --- | --- | --- |
| Comprimento | 2,92 m | 2,92 m | 2,920 m (X) | confere |
| Largura | 2,22 m | 2,22 m | 2,220 m (Z) | confere |
| Altura | 0,96 m | 0,96 m | 0,960 m (Y), encostos sobressaem ~8 cm acima da borda | confere |
| Capacidade | 12 pessoas | "Acomoda 12 pessoas" | 12 pontos de assento | informada, **não validada ergonomicamente** |
| Volume | — | "Capacidade 2.000 L" | ~2.294 L até o nível visual máximo (0,84 m); ~2.881 L até a borda | **divergência ~15%**: a cavidade é hipótese |
| Jatos | — | "12 jatos" (configuração Intermediária) | 66 jatos ilustrativos | a foto pública mostra muito mais pontos que 12; quantidade é **visual** |
| Arejadores | — | lista: "02 arejadores"; resumo: "04 Controladores de Ar" | não modelados | divergência interna na própria página |

Unidade da cena: metros. X = comprimento, Z = largura, Y = altura, chão em Y = 0. Os testes unitários verificam
que o casco (TS e GLB) mede exatamente 2,92 × 0,96 × 2,22 m.

## Hipóteses da geometria interna

Observado na foto pública (vista superior): casco retangular de cantos arredondados, **banco contínuo em todo o
perímetro**, **poço central retangular** mais fundo, **12 encostos pretos** sobre a borda — 3 em cada lado longo,
1 em cada cabeceira e 4 nos cantos, em diagonal — e numerosos jatos nas paredes.

Parâmetros adotados (`src/catalog/newVancouver.ts`), todos **hipóteses**:

| Parâmetro | Valor |
| --- | --- |
| Raio do canto externo (planta) | 0,32 m |
| Largura da borda superior | ~0,14 m (lábio arredondado 3,5 cm) |
| Encosto (parede interna) | inclinado ~15°, de 0,14 m a 0,26 m de recuo |
| Cavidade no topo | 2,64 × 1,94 m, cantos r 0,46 m |
| Banco perimetral | topo a 0,43 m do chão (0,36 m acima do fundo interno), frente a 0,62 m da borda externa |
| Poço central | 1,68 × 0,98 m no topo; 1,56 × 0,86 m no fundo |
| Fundo interno | Y = 0,07 m (profundidade interna ~0,89 m) |
| Nível visual máximo (100%) | Y = 0,84 m (12 cm abaixo da borda) |

## Ocupantes

- Manequim neutro articulado (~1,65 m em pé) feito de cápsulas: pelve, tronco, ombros, pescoço, cabeça, braços,
  antebraços, mãos, coxas, canelas e pés. Roupa de banho estilizada (bermuda; maiô em ocupantes alternados).
- Cada assento tem quadril, orientação e postura das pernas configuráveis (`SeatPose`). As posturas foram obtidas por
  busca numérica (`scripts/tune-seats.ts`) que minimiza interseções nas **mesmas cápsulas** usadas na renderização.
- Critério testado para 1 a 12 ocupantes: folga corpo×corpo ≥ 5 mm; corpo×casco sem penetração além de 5 mm
  (braços, canelas) ou 2 cm nas partes de apoio (pelve, costas, coxas, pés, cabeça — equivale a contato/afundamento
  no assento). Resultado atual: folga mínima entre corpos 7 mm; contato máximo com o casco 1,2 cm.
- Com 12 pessoas o arranjo **cabe sem interseções** na hipótese de geometria, mas é **apertado** (pés e joelhos
  intercalados no poço). Isso **não** valida a capacidade ergonômica real.

## Materiais (PBR, Three.js)

| Material | Definição |
| --- | --- |
| Acrílico (casco) | `MeshPhysicalMaterial` branco, rugosidade 0,18, clearcoat 1 (rugosidade 0,04), oclusão aproximada por cor de vértice (escurece com a profundidade e nos cantos côncavos) |
| Encostos | preto fosco (rugosidade 0,5) |
| Jatos | aro cromado (metal 1, rugosidade 0,12) + bocal escuro |
| Água | `MeshPhysicalMaterial` translúcido (opacidade 0,42), clearcoat, IOR 1,33, ondulação leve por vértice |
| Manequins | bege-acinzentado fosco; roupa de banho em tons neutros |

Iluminação de estúdio: luz principal direcional com sombra, contraluz, hemisférica fraca e mapa de ambiente gerado
localmente com `Lightformer` (sem HDR externo). Fundo branco e sombra de contato no piso.

## Ativos e licenças

| Ativo | Origem | Licença |
| --- | --- | --- |
| `public/models/new-vancouver.glb` | Gerado por `scripts/blender_build_spa.py` (Blender 5.2.3) a partir de `models/new-vancouver.spec.json` | Próprio (CAVAX), procedural |
| Manequins, água, malha fallback | Gerados em código (`src/`) | Próprio |
| Ícones SVG | Desenhados em código (`src/ui/icons.tsx`) | Próprio |
| Fonte Inter | `@fontsource/inter` | SIL Open Font License 1.1 |
| Fonte Playfair Display | `@fontsource/playfair-display` | SIL Open Font License 1.1 |
| three, @react-three/fiber, @react-three/drei, React | npm | MIT |
| numpy (só para exportar o GLB, em `.tools/`, fora do Git) | PyPI | BSD-3-Clause |

Nenhuma imagem, logotipo ou modelo da Hidro Fiber foi copiado. O nome da marca aparece em texto apenas como
referência da apresentação, com o aviso "Demonstração independente — tecnologia CAVAX".

## Materiais faltantes (para evoluir à réplica técnica)

1. CAD/STEP ou desenho técnico do casco (cortes longitudinal e transversal).
2. Medidas internas: profundidade, altura e profundidade dos bancos, dimensões do poço, raios de canto.
3. Posição e quantidade reais de jatos, arejadores, sucções, válvulas e painel por configuração.
4. Modelo e posição exatos dos encostos (travesseiros anatômicos).
5. Nível de água operacional e volume por nível (para substituir o percentual visual por litros).
6. Fotos de referência em vistas ortogonais e do acabamento/cores disponíveis.
7. Validação do fabricante para a acomodação dos 12 lugares.
