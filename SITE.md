# Tudo o que tem no site — Hidro Fiber 3D + Gestão & Logística

Demonstração independente feita com tecnologia CAVAX. **Não é o site oficial da Hidro Fiber do Brasil.**
Todos os clientes, endereços, CPFs e telefones são fictícios.

- Versão online (só a parte visual, sem servidor): página principal e `motorista/` no GitHub Pages (link no README).
- Sistema completo (login, banco de dados, WhatsApp, celular do motorista em tempo real): roda localmente, veja
  [README.md](README.md#rodar-o-sistema-completo).

---

## 1. Topo e navegação

- Marca **HIDRO FIBER do Brasil** (ilustrativa) e menu Home · Banheiras · **SPAs** · Ofurôs · Quem somos
  (navegação ilustrativa do protótipo; não leva a outras páginas).
- Botões **Ver modelos** (abre o catálogo) e **Explorar em 3D** (leva ao visualizador).
- Link de acessibilidade "pular para o configurador".

## 2. Apresentação do produto

- Título **"Conheça agora nosso Spa New Vancouver"**.
- Medidas externas e capacidade informadas: **2,92 m × 2,22 m × 0,96 m**, **12 pessoas**
  (conforme a página pública do produto, consultada em 11/12/2026).
- Botões **Explorar em 3D** e **Trocar modelo**.
- "Como usar": mouse (arrastar gira, roda dá zoom), toque (um dedo gira, pinça aproxima), teclado (setas giram,
  +/− zoom, **R** recentraliza, **F** tela cheia).

## 3. Visualizador 3D (configurador)

Modelo 3D próprio (GLB, ~400 KB), carregado sob demanda depois do texto da página.

| Controle | O que faz |
| --- | --- |
| **Água** | Ligar água (enchimento animado com filetes e respingos), Desligar (pausa e preserva o nível), Esvaziar |
| **Nível visual** | Slider 0–100 % (Vazio, 25, 50, 75, Cheio); indica nível visual, não volume |
| **Hidromassagem** (demonstrativa) | Liga/desliga bolhas e jatos ilustrativos; pede água suficiente — avisa quando o nível é baixo |
| **Ocupantes** | 0 a 12 pessoas sentadas nos assentos, uma a uma; a água reage ao volume deslocado |
| **Qualidade gráfica** | Auto, Alto, Econômico (o Auto escolhe Econômico em aparelhos/renderização mais fracos) |
| **Câmera** | Girar 360°, zoom com limites, recentralizar, tela cheia |
| **Selo de status** | "Vazio · 0 %", "Enchendo…", "Hidromassagem ligada" etc., atualizado em tempo real |

- Respeita "movimento reduzido" do sistema (animações mínimas, tudo continua funcional).
- Avisos: "Simulação ilustrativa. Geometria interna e acomodação sujeitas à validação do fabricante" e
  "posição e número de jatos ilustrativos, não configuração hidráulica oficial".

## 4. Catálogo ("Ver modelos" / "Trocar modelo")

Janela com os modelos. Disponível agora: **Spa New Vancouver**. A estrutura aceita outros modelos (banheiras,
ofurôs) cadastrados no catálogo.

## 5. Gestão & Logística — "Da venda à entrega, tudo conectado."

Fluxo em 6 passos: **1** Cliente compra → **2** Vendedor assume e confirma → **3** Expedição organiza →
**4** Motorista navega → **5** Recebedor assina → **6** Empresa acompanha.

Na versão online tudo funciona com dados fictícios **só no navegador** (nada é enviado). Botão
**Restaurar dados de demonstração** volta ao início.

### 5.1 Vendas
- Cadastro de pedido: produto (Spa New Vancouver, banheira, ofurô, kit de manutenção — demonstrativos),
  quantidade, vendedor (Ana Demo / Bruno Demo), cliente, telefone com DDD, CPF, CEP, rua, número, complemento,
  bairro, cidade, UF.
- Validação de todos os campos (CPF com dígitos verificadores, telefone, CEP, UF) e **revisão do endereço** antes
  de registrar.
- Pedido fica **Aguardando confirmação**; o vendedor **assume e confirma** com dois aceites explícitos
  (endereço revisado e venda confirmada). Sem pagamento.
- Tabela "Todos os pedidos" com status.

### 5.2 Expedição
- Seleção dos pedidos confirmados, data, motorista e veículo fictícios.
- Roteiro em rascunho com **reordenação por botões e por arrastar**, janela de entrega informada à mão
  (não é horário calculado) e **mapa esquemático ilustrativo**.
- Revisão obrigatória e **Confirmar roteiro**.

### 5.3 Motorista (também em `motorista/`, otimizado para celular)
- Botões grandes, progresso da rota, parada atual e lista.
- **Começar rota** → para cada parada:
  - ações só depois de confirmar **"Veículo parado"** (segurança);
  - **Navegar** escolhendo o aplicativo: **Waze**, **Google Maps**, **Apple Maps** (em iPhone/iPad/Mac),
    HERE WeGo (indisponível sem coordenadas verificadas) ou **Copiar endereço** — a escolha fica salva;
    endereços fictícios nunca abrem o app (navegação simulada);
  - **Ligar** e **WhatsApp** do cliente (simulados nos dados fictícios; mostra o link real `tel:` / `wa.me`);
  - **Chegamos** (registra horário e, se autorizado, a localização uma única vez — a entrega nunca é concluída
    por GPS);
  - **Informar atraso**, **Registrar ocorrência** (cliente ausente, endereço incorreto, recusa, reagendamento,
    observação);
  - **Concluir entrega (comprovante)** e **Próxima entrega**.
- Na versão online, o `motorista/` usa os dados deste navegador: monte o roteiro na Expedição no mesmo aparelho.

### 5.4 Comprovante de entrega
- Nome e CPF do recebedor, **titular** ou **terceiro autorizado** (quem autorizou, como, CPF do próprio recebedor).
- **Assinatura na tela** (dedo, caneta ou mouse) com limpar/refazer, observações e confirmação explícita.
- Compara com o cadastro: divergências **exigem revisão** e nunca são tratadas como fraude.
- Gera **PDF demonstrativo** com CPF mascarado (`***.444.777-**`), assinatura e identificador único.
  Sem validade jurídica automática; não é verificação oficial de identidade.

### 5.5 Acompanhamento
- Indicadores: pendentes, em rota, concluídas, ocorrências.
- Progresso da rota, pedidos com status, comprovantes (ver e **baixar PDF**), notificações e histórico de eventos —
  tudo atualizado na hora.

### 5.6 Integração WhatsApp
- Online: explica que as notificações aparecem como **simuladas**.
- No sistema local (administrador): conectar pelo **QR Code** real, status da conexão, **modo demonstração** (padrão)
  ou **modo real** com confirmação explícita, **números autorizados com consentimento**, modelos editáveis das 7
  notificações (pedido confirmado, saiu para entrega, previsão de chegada, motorista a caminho, chegou, atraso,
  entrega concluída), **mensagem de teste**, histórico com estados **aceita → entregue → lida**, "envio incerto"
  com conferência manual, e teste guiado do envio real.

## 6. Rodapé

"Demonstração independente — tecnologia CAVAX": protótipo; não é o site oficial; medidas conforme a página pública
do produto; modelo 3D é reconstrução visual aproximada; percentual de água é nível visual, não volume.

## 7. Só no sistema completo (local)

Login com perfis (administrador, expedição, motorista), banco SQLite como fonte da verdade, CPF guardado só como
hash + versão mascarada, assinatura cifrada com prazo de retenção, sincronização em tempo real entre computador e
celular, QR de acesso do motorista, fila do WhatsApp com confirmação de entrega/leitura, API documentada
(`docs/openapi.yaml`, `docs/API.md`). Detalhes em `docs/V3-FULLSTACK.md`.

## 8. Limitações

- Modelo 3D, jatos e ocupação são ilustrativos. Sem pagamentos, ERP ou NF-e.
- Sem cálculo de rota, trânsito ou ETA; o mapa é esquemático.
- Na versão online não há servidor: nada é salvo fora do navegador e nada é enviado.
