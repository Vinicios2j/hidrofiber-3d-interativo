# Checkpoint

- 2026-12-11 — Etapas concluídas: referências lidas, projeto criado, casco (TS + Blender/GLB), água, ocupantes,
  catálogo, página, unitários (52), lint, build, screenshots. Concluído: 3 rodadas de validação e relatório final.
- Para retomar: `npm install && npm test && npx playwright test`; servidor dev em `npm run dev`.
- 2026-12-11 — V2 (branch `agua-realismo-v2`): implementação completa, BUG-004 e BUG-005 corrigidos, BUG-006 em
  observação, 3 rodadas concluídas, relatório em `docs/AGUA-REALISMO-V2.md`. Sem merge, push ou deploy.
- 2026-12-12 — Logística + WhatsApp (branch `feature/logistica-demo`, a partir de `agua-realismo-v2`): implementação,
  3 rodadas, BUG-007/008/009 corrigidos, relatório em `docs/LOGISTICA-DEMO.md`. Pendente do usuário: ler o QR e
  autorizar o primeiro envio real. Sem merge, push ou deploy.
- 2026-12-12 — V3 full-stack (mesma branch): backend SQLite `/api/v1`, login cookie+CSRF, papéis, outbox, fila com
  ACK/incerto/retry, `/motorista`, GPS multiprovedor, acesso LAN. BUG-010/011/012 corrigidos. Backend real reiniciado
  com a sessão do usuário reconectada em modo demonstração. Pendente do usuário: autorizar teste de envio real e
  testar em aparelho real. Relatório: `docs/V3-FULLSTACK.md`.
