# Relatório final de QA — Logística + WhatsApp: APROVADO COM RESSALVAS

Data: 2026-12-12. Branch `feature/logistica-demo`. Detalhes em `docs/LOGISTICA-DEMO.md`.

| Item | Resultado |
| --- | --- |
| Testes executados | 126 unitários/integração + 66 E2E (2 perfis) |
| Aprovados | 126; 58 E2E |
| Reprovados | 0 |
| Não executados | 8 E2E pulados por perfil; leitura do QR real e envio real não executados (dependem do usuário) |
| Bugs encontrados / corrigidos / pendentes | 3 / 3 / 0 (BUG-007, BUG-008, BUG-009); BUG-006 da V2 segue aberto |
| Cobertura medida | 45,9 % instruções de `src/logistics` + `server/src`; UI só por E2E |
| Dependências | raiz 0; `server/` 17 vulnerabilidades transitivas de puppeteer/whatsapp-web.js |

**Ressalvas:** envio real pelo WhatsApp não validado ponta a ponta (sem conta conectada); whatsapp-web.js não é
oficial (risco de restrição da conta) e traz dependências vulneráveis; armazenamento local não é seguro para
produção.

---

# Relatório final de QA — V2 (água e realismo): APROVADO COM RESSALVAS

Data: 2026-12-11. Branch `agua-realismo-v2`. Detalhes em `docs/AGUA-REALISMO-V2.md`.

| Item | Resultado |
| --- | --- |
| Testes executados | 86 unitários + 48 E2E (2 perfis) |
| Aprovados | 86 unitários; 43 E2E |
| Reprovados | 0 |
| Não executados | 5 E2E pulados por não se aplicarem ao perfil (mouse/teclado no mobile; toque/layout empilhado no desktop) |
| Bugs encontrados | 3 (BUG-004, existente desde a V1; BUG-005; BUG-006) |
| Bugs corrigidos | 2 (BUG-004, BUG-005) |
| Bugs pendentes | 1 (BUG-006, baixa gravidade, só em capturas headless raras) |
| Cobertura medida | 55,5 % instruções de `src/`; lógica nova 54–98,6 %; renderização só por E2E |
| Desempenho | GPU RX 580: 60 fps (vsync) em todos os casos; software: 5–18 fps; celular físico não medido |

**Ressalvas:** BUG-006 aberto; desempenho em aparelhos reais não medido; refração é screen-space e cáusticas
são aproximadas; bicas, vazão e volumes são hipóteses demonstrativas.

---

# Relatório final de QA — APROVADO COM RESSALVAS

Data: 2026-12-11. Ambiente: Linux, Node 24.22, Chromium do Playwright 1.65.2.

## Resumo

| Verificação | Resultado |
| --- | --- |
| TypeScript (`tsc -b`) | sem erros |
| ESLint | sem erros nem avisos |
| Build de produção | ok (JS inicial 76 kB gzip; visualizador 3D 295 kB gzip carregado sob demanda; GLB 420 kB) |
| Testes unitários (Vitest) | **52/52** aprovados |
| Testes E2E (Playwright) | **22/22** aprovados (11 casos × 2 perfis, 4 pulados por não se aplicarem ao perfil) |
| `npm audit` | 0 vulnerabilidades |
| Erros de console | nenhum nos testes de carga, água, ocupantes e movimento reduzido |
| Requisições externas | nenhuma (teste "não depende de CDN externa") |

## O que foi testado

- **Água:** ligar (enche progressivamente), desligar (pausa — nível não muda em 0,8 s), esvaziar (até 0%),
  slider em 0/25/50/75/100%. Unitário: em 11 níveis, **todos** os vértices da superfície ficam dentro da seção
  interna da cavidade naquela altura com recuo ≥ 3 mm e do lado de dentro do casco; 100% fica 12 cm abaixo da borda.
- **Ocupantes:** E2E adiciona 1 a 1 até 12 (botão "+" desabilita) e remove até 0; slider. Unitário: para cada
  quantidade de 1 a 12, sem interseção corpo×corpo (folga ≥ 5 mm) e corpo×casco além da tolerância; pés no fundo;
  corpos dentro da projeção do spa. Inspeção visual: perspectiva e vista superior com 12.
- **Câmera:** arrastar gira; roda aproxima até o mínimo (2,4 m) e afasta até o máximo (12 m); ângulo polar não passa
  de 1,42 rad (não vê por baixo); recentralizar após arrastar (regressão BUG-001); teclado (setas, −, R); toque com um
  dedo gira e pinça aproxima (eventos de toque reais via CDP).
- **Tela cheia:** entra (área ≥ 90% da altura da tela) e sai.
- **Trocar modelo:** diálogo abre, mostra o New Vancouver selecionado e o aviso de novos modelos, fecha por Esc e por seleção.
- **Responsivo:** mobile empilhado, controles abaixo da cena (não a cobrem), sem overflow horizontal.
- **Fallbacks:** GLB 404 → malha procedural; sem WebGL → aviso, controles continuam na página; movimento reduzido.
- **Geometria:** medidas exatas do casco TS e do GLB (2,92 × 0,96 × 2,22 m), malha fechada, normais orientadas,
  seções aninhadas, 12 encostos, jatos sobre a superfície (< 6 mm), GLB sem texturas nem URLs externas.

## Desempenho medido

`npx tsx scripts/measure-perf.ts http://127.0.0.1:4173/ gpu`:

| Perfil | Modelo pronto | Vazio | Água 75% + 12 ocupantes |
| --- | --- | --- | --- |
| Desktop 1440×900, GPU AMD RX 580 | 984 ms | 60,0 fps | 60,0 fps |
| Viewport 390×844 (emulação, mesma GPU) | 882 ms | 60,2 fps | 60,0 fps |

60 fps é o teto do `requestAnimationFrame`. Em renderização por software (SwiftShader, sem GPU) a cena cai para
5–18 fps, o que só serve para comparar estados. **Não houve teste em celular físico.**

## Screenshots (reais, build de produção)

`docs/screenshots/`: `desktop-vazio`, `desktop-cheio`, `desktop-12-ocupantes`, `cena-vazio-detalhe`, `cena-agua-50`,
`cena-12-ocupantes-detalhe`, `cena-12-ocupantes-topo`, `mobile-vazio`, `mobile-cheio-ocupantes`, `mobile-cena-12-ocupantes`.
As capturas mobile de página inteira mostram o cabeçalho fixo no meio da imagem (efeito da captura `fullPage`).

## Limitações conhecidas

1. **Geometria interna hipotética.** Sem CAD/medidas do fabricante; volume da hipótese (~2.294 L a 100%) difere dos
   2.000 L informados.
2. **Capacidade não validada.** 12 manequins cabem sem interseção no modelo, em arranjo apertado; isso não é
   validação ergonômica.
3. **Contato com o casco tolerado até 2 cm** nas partes de apoio (pelve, costas, coxas, pés, cabeça); colisões são
   por cápsulas, não por malha.
4. **Ondulação da água** (±3,5 mm) pode, com nível rente ao banco, deixar o banco aparecer por instantes; não atravessa
   paredes (ondulação é nula na borda).
5. **Jatos** são ilustrativos (66 no modelo; a página informa 12 na configuração Intermediária).
6. Testes automatizados não substituem aprovação visual humana; a inspeção visual foi feita nas capturas listadas.
7. Sem teste em Safari/iOS e em aparelho físico; em navegadores sem Fullscreen API em elementos (iPhone) é usado
   um modo tela cheia por CSS, testado apenas no código, não em aparelho.
8. Aviso do R3F no console em modo dev: `THREE.Clock` obsoleto (vem da biblioteca, não afeta o uso).

## Totais

- Executados: 52 unitários + 22 E2E + tsc + ESLint + build + npm audit + 2 medições de desempenho + 10 capturas inspecionadas.
- Aprovados: todos. Reprovados: 0. Não executados: 4 E2E pulados por não se aplicarem ao perfil (intencional).
- Bugs encontrados: 3 (BUG-001, BUG-002, BUG-003). Corrigidos: 3. Pendentes: 0.
- Cobertura medida: ver `qa/COVERAGE.md` (lógica ~95–100%; componentes de UI cobertos só por E2E, sem percentual).

**Status: APROVADO COM RESSALVAS** — funcional e sem falhas pendentes; ressalvas: geometria interna e
acomodação hipotéticas, sem teste em aparelho móvel físico nem em Safari.

---

# Relatório final — V3 full-stack, WhatsApp e motorista mobile (2026-12-12)

**Resultado: APROVADO COM RESSALVAS**

| Item | Valor |
| --- | --- |
| Testes automatizados executados | 134 unitários/integração + 74 E2E (62 aprovados, 12 pulados por perfil) |
| Reprovados na validação final | 0 |
| Bugs encontrados / corrigidos / pendentes | 4 (BUG-010, 011, 012, 013) / 4 / 0 |
| Cobertura medida | 52,2 % instruções (unit + integração; E2E não instrumentado) |
| Vulnerabilidades | frontend 0; backend 16 transitivas documentadas, 1 corrigida |

Ressalvas (não aprovadas por falta de evidência):
- **Envio real pelo WhatsApp não verificado**: depende do usuário autorizar um número de teste (roteiro em
  `docs/V3-FULLSTACK.md` §4). Toda a lógica de modo real foi testada com o driver falso.
- **GPS e /motorista em aparelho real não testados**: só emulação Chromium 390×844.
- Geolocalização pelo IP da rede local exige HTTPS (não configurado); a tela avisa e registra só o horário.
- Apple Maps sem fallback web documentado; HERE desligado por falta de coordenadas verificadas.
