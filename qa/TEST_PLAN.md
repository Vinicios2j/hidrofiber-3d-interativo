# Plano de testes — hidrofiber-3d-interativo

## Mapeamento
- Tecnologias: React 19, Vite 8, TypeScript 6, three r187, R3F 9, Drei 10; Blender 5.2.3 (geração do GLB).
- Funcionalidades: página (composição verde), cena 3D (GLB + fallback), câmera (orbitar, zoom, limites, reset,
  tela cheia, teclado, toque), água (ligar/pausar/esvaziar, slider 0–100), ocupantes (0–12, ±1, slider),
  catálogo (diálogo), fallbacks (sem WebGL, GLB ausente), movimento reduzido, responsividade.
- Integrações: nenhuma (aplicação estática, sem backend, sem rede externa).
- Riscos: água atravessando o casco; interseção de manequins; enquadramento ruim em telas estreitas;
  desempenho em celular; dados técnicos apresentados como oficiais; dependência de CDN.
- Segurança: sem formulários, credenciais ou dados pessoais; links externos com `rel="noopener noreferrer"`;
  sem segredos no repositório; `npm audit`.

## Níveis
| Tipo | Ferramenta | Escopo |
| --- | --- | --- |
| Unitário | Vitest | contorno/SDF, perfil, malha (medidas, fechamento, normais), GLB (medidas, nós, sem URLs), água (11 níveis × todos os vértices), passo de enchimento, reducer, catálogo, câmera, colisões 1–12 ocupantes |
| E2E | Playwright (Chromium, SwiftShader) | desktop 1440×900 e mobile 390×844: carga, console, CDN, água, ocupantes, câmera (mouse, roda, limites, reset), teclado, tela cheia, catálogo, toque (arrastar/pinça), overflow, fallbacks, movimento reduzido |
| Estático | tsc, ESLint | todo o código |
| Build | vite build | produção |
| Visual | screenshots reais + inspeção | vazio, 50%, cheio, 12 ocupantes (perspectiva e topo), desktop e mobile |
| Desempenho | scripts/measure-perf.ts | FPS por rAF (software rendering) |
| Dependências | npm audit | vulnerabilidades conhecidas |

## V2 — água e realismo

| Tipo | Ferramenta | Escopo |
| --- | --- | --- |
| Unitário | Vitest | volume×nível, encher/pausar/esvaziar, limite, slider, independência de FPS (30 vs 144 Hz), deslocamento e aviso, bicas sem colisão, partículas dentro da cavidade/fora dos corpos, jatos secos, ondulações, pools, contorno da superfície em 11 níveis, perfis |
| E2E | Playwright (GPU ou SwiftShader) | enchimento animado, limite, slider, hidromassagem, deslocamento, qualidade + liberação de recursos, redimensionamento, recursos de GPU estáveis, aba oculta, movimento reduzido, teclado |
| Visual | `scripts/screenshots-v2.ts` | 0/25/50/75/100 % × 0/6/12 ocupantes, desktop 1440×900 e mobile 390×844, extras e vídeo |
| Desempenho | `scripts/measure-perf-v2.ts` | FPS e tempos de quadro por perfil e estado, GPU e software |

## Logística + WhatsApp

| Tipo | Ferramenta | Escopo |
| --- | --- | --- |
| Unitário | Vitest | CPF, telefone, CEP, links Waze/WhatsApp, reducer (vendas, expedição, motorista, comprovante), persistência sem dados sensíveis, PDF |
| Integração | Vitest + HTTP real + driver falso | autenticação, origem, QR, SSE, sessão persistida, reconexão, fila, duplicidade, lista autorizada, modo real |
| E2E | Playwright (preview 4174 + backend de teste 3399) | fluxo venda→entrega, reordenação, CPF inválido, divergência, terceiro, assinatura vazia, ocorrência, avanço, reset, PDF, ausência de chamadas externas, painel WhatsApp, regressão do 3D |
| Manual | backend real | QR do WhatsApp Web gerado (sem leitura e sem envio) |

## V3 full-stack (2026-12-12)

Riscos priorizados: envio real indevido (dados fictícios, modo antigo, duplicidade, reenvio de incerto), acesso
sem login a QR/pedidos/envios, vazamento de CPF/assinatura, perda de estado no reinício, divergência
desktop↔celular. Cobertura: integração do backend real em processo (HTTP + SQLite temporário + driver falso),
E2E com dois contextos (admin desktop + motorista celular), regressão completa do 3D e do modo local.
