# Hidro Fiber 3D Interativo — protótipo CAVAX

Protótipo comercial **independente** (tecnologia CAVAX) para apresentação privada à Hidro Fiber do Brasil:
configurador 3D do **Spa New Vancouver** com água, ocupantes, câmera 360° e seletor de modelos.

> Não é o site oficial da Hidro Fiber. Não foi publicado. O modelo 3D é uma **reconstrução visual aproximada**
> (sem CAD nem medidas internas do fabricante). Simulação ilustrativa; geometria interna e acomodação
> sujeitas à validação do fabricante.

![Desktop com 12 ocupantes](docs/screenshots/desktop-12-ocupantes.png)

## Requisitos

- Node.js 20+ (testado com Node 24.22 / npm 12.2)
- Navegador com WebGL (Chrome, Edge, Firefox, Safari)
- Opcional, só para regenerar o GLB: Blender 4.2+ (testado com 5.2.3) e `numpy` para o exportador glTF

## Instalação e execução

```bash
cd hidrofiber-3d-interativo
npm install
npm run dev
```

Abra **http://127.0.0.1:5173/**.

Build de produção servido localmente:

```bash
npm run build
npm run preview
```

Abra **http://127.0.0.1:4173/**. O conteúdo de `dist/` é estático (sem backend) e usa caminhos relativos.

## Comandos

| Comando | O que faz |
| --- | --- |
| `npm run dev` | Servidor de desenvolvimento (porta 5173) |
| `npm run build` | Verificação TypeScript + build de produção em `dist/` |
| `npm run preview` | Serve `dist/` em 127.0.0.1:4173 |
| `npm run typecheck` | Só a verificação TypeScript |
| `npm run lint` | ESLint |
| `npm test` | Testes unitários (Vitest): geometria, água, colisões, GLB, estado |
| `npm run test:e2e` | Testes de navegador (Playwright, desktop 1440×900 e mobile 390×844) |
| `npm run model:spec` | Gera `models/new-vancouver.spec.json` a partir da configuração TS |
| `npm run model:glb` | Gera a spec e exporta `public/models/new-vancouver.glb` pelo Blender (headless) |
| `npx tsx scripts/screenshots.ts [url] [pasta]` | Captura os screenshots de `docs/screenshots` |
| `npx tsx scripts/check-seats.ts` | Relatório de colisões dos 12 assentos |
| `npx tsx scripts/tune-seats.ts [iterações]` | Busca numérica de posturas sem interseção |

Para o E2E, o Chromium do Playwright precisa existir em cache (`npx playwright install chromium` baixa-o, se faltar).

### Regenerar o GLB

O exportador glTF do Blender precisa de `numpy`. Se o Python do sistema não o tiver, instale localmente
(sem mexer no sistema) e o script o encontra automaticamente:

```bash
python3 -m pip install --target .tools/pydeps numpy
npm run model:glb
```

## Uso

- **Mouse:** arraste para girar · roda para zoom
- **Toque:** um dedo gira · pinça aproxima
- **Teclado (visualizador focado):** setas giram · `+`/`−` zoom · `R` recentraliza · `F` tela cheia
- **Água:** Ligar água (bicas demonstrativas enchem com filetes e respingos), Desligar (pausa), Esvaziar (baixa aos poucos) ou o controle deslizante 0–100%. Status Vazio/Enchendo/Pausado/Cheio/Esvaziando.
- **Hidromassagem (demonstrativa):** bolhas só nos jatos submersos.
- **Qualidade:** Auto, Alto (refração) ou Econômico.
- Detalhes da V2: [docs/AGUA-REALISMO-V2.md](docs/AGUA-REALISMO-V2.md).
- **Gestão & Logística (demonstração):** abaixo do 3D — vendas, expedição, motorista, comprovante com assinatura e PDF, acompanhamento e integração WhatsApp local (`npm run whatsapp`). Ver [docs/LOGISTICA-DEMO.md](docs/LOGISTICA-DEMO.md).
  O percentual é o **nível visual**, não litros nem volume.
- **Ocupantes:** botões −/+ (um a um) ou controle deslizante 0–12.
- **Trocar modelo:** abre o catálogo (hoje só o New Vancouver).

## Documentação

- [docs/ARQUITETURA.md](docs/ARQUITETURA.md) — estrutura, fluxo de dados, como adicionar modelos, integração futura
- [docs/MODELO-3D.md](docs/MODELO-3D.md) — fontes, medidas, hipóteses, ativos e licenças, materiais faltantes
- [docs/QA.md](docs/QA.md) — testes executados, resultados e limitações
- [qa/](qa/) — registros do processo de QA (plano, histórico, bugs, cobertura, relatório)
