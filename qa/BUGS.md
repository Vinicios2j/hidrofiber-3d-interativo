# Registro de bugs

## BUG-001 — Recentralizar não fica na posição inicial após arrastar a câmera

- **Gravidade:** média
- **Data:** 2026-12-11
- **Arquivo:** `src/camera/CameraRig.tsx` (`applyHome`)
- **Funcionalidade:** câmera / botão "Recentralizar" e tecla R
- **Reprodução:** girar a cena arrastando o mouse e clicar em "Recentralizar" logo em seguida.
- **Esperado:** câmera volta à posição inicial e permanece nela.
- **Encontrado:** a câmera ia para a posição inicial e continuava girando (polar 0,845 rad em vez de 0,919 rad).
- **Evidência:** falha do teste E2E "câmera: rotação por arraste, zoom com limites e reset" (diferença 0,074 rad).
- **Causa raiz:** o OrbitControls com amortecimento (damping) guarda a rotação pendente (`sphericalDelta`), que
  continuava a ser aplicada nos quadros seguintes ao reposicionamento.
- **Correção:** `applyHome` desliga o damping, chama `update()` para consumir o resto pendente, reposiciona e
  restaura o damping.
- **Teste de regressão:** o mesmo teste E2E agora arrasta e recentraliza imediatamente, espera 1 s e compara.
- **Reteste:** aprovado (desktop). **Status:** corrigido.

## BUG-002 — Spa cortado no visualizador do celular

- **Gravidade:** alta (critério "banheira grande e bem enquadrada")
- **Data:** 2026-12-11
- **Arquivo:** `src/camera/CameraRig.tsx` (`fitDistance`)
- **Funcionalidade:** enquadramento inicial da câmera
- **Reprodução:** abrir em 390×844 (visualizador quadrado) e observar a cena.
- **Esperado:** spa inteiro visível com margem.
- **Encontrado:** laterais e cantos do spa fora do quadro (screenshot de inspeção `mobile-cheio-ocupantes`).
- **Causa raiz:** a distância vinha da esfera envolvente multiplicada por 0,8, aproximação que só funcionava em telas largas.
- **Correção:** cálculo por projeção dos 8 cantos da caixa externa (com encostos) no campo de visão, para a direção e
  o alvo configurados (busca binária), margem de 0,95; zoom máximo ampliado para 12 m para telas em retrato.
- **Teste de regressão:** unitário "BUG-002: tela quadrada exige câmera mais distante que tela larga"; inspeção do
  screenshot `docs/screenshots/mobile-cena-12-ocupantes.png`.
- **Reteste:** aprovado. **Status:** corrigido.

## BUG-003 — Captura do visualizador coberta pelo cabeçalho fixo (ferramenta de evidência)

- **Gravidade:** baixa (afetava só o script de screenshots, não a aplicação)
- **Data:** 2026-12-11
- **Arquivo:** `scripts/screenshots.ts`
- **Causa raiz:** `locator.screenshot` rola o elemento para o topo, por baixo do cabeçalho `position: sticky`.
- **Correção:** rolar o cartão para abaixo do cabeçalho e recortar pela caixa visível.
- **Status:** corrigido.

## Falhas de teste que não eram bugs da aplicação

- Tolerância `toBeCloseTo(…, 9)` em coordenadas float32 da água (diferença 2×10⁻⁸ m): tolerância ajustada para 1 µm,
  mantendo a exigência de recuo de 3 mm da parede.
- Teste de toque no mobile disparava o gesto fora da área visível: o teste passou a rolar o visualizador para a tela.
- Script de desempenho: o `tsx` injetava `__name` na função enviada ao navegador; o código passou a ir como string.
