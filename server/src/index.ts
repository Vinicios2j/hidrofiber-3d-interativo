/**
 * Backend local da integração WhatsApp.
 * Uso: npm run whatsapp            (driver real: whatsapp-web.js)
 *      HF_WA_DRIVER=fake ...       (somente testes automatizados)
 * Variáveis: HF_WA_PORT (3333), HF_ADMIN_TOKEN (senão gera server/.data/admin-token), HF_CHROME_PATH.
 */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp, lanAddresses } from './app.ts';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const driver = process.env.HF_WA_DRIVER === 'fake' ? 'fake' : 'real';
const dataDir = process.env.HF_WA_DATA_DIR ?? join(root, driver === 'fake' ? '.data-test' : '.data');
const port = Number(process.env.HF_WA_PORT ?? 3333);

const app = createApp({
  dataDir,
  authDir: join(root, '.wwebjs_auth'),
  driver,
  token: process.env.HF_ADMIN_TOKEN,
  allowedOrigins: process.env.HF_ALLOWED_ORIGINS ? process.env.HF_ALLOWED_ORIGINS.split(',') : undefined,
  frontendPorts: process.env.HF_FRONTEND_PORTS ? process.env.HF_FRONTEND_PORTS.split(',').map(Number) : undefined,
  demoPasswords: process.env.HF_DEMO_PASSWORD ? Object.fromEntries(['admin', 'expedicao', 'carlos', 'diego'].map((u) => [u, process.env.HF_DEMO_PASSWORD!])) : undefined,
  retentionDays: process.env.HF_RETENTION_DAYS ? Number(process.env.HF_RETENTION_DAYS) : undefined,
  queue: driver === 'fake' ? { minIntervalMs: 50, jitterMs: 0, retryBaseMs: 50 } : undefined,
  manager: driver === 'fake' ? { baseDelayMs: 100 } : undefined,
  log: (m) => console.log(`[backend] ${new Date().toLocaleTimeString('pt-BR')} ${m}`),
});

const p = await app.start(port).catch(async (e: NodeJS.ErrnoException) => {
  if (e.code !== 'EADDRINUSE') throw e;
  console.error(`[backend] A porta ${port} já está em uso: provavelmente o backend já está rodando em outro terminal.`);
  console.error('[backend] Use o que já está aberto, ou feche-o (Ctrl+C naquele terminal) e rode de novo.');
  await app.close().catch(() => {});
  process.exit(1);
});
console.log(`[backend] API em http://127.0.0.1:${p}/api/v1 (somente loopback; o navegador e o celular usam o proxy do Vite)`);
console.log(`[backend] driver WhatsApp: ${driver === 'fake' ? 'FALSO — só para testes' : 'whatsapp-web.js'}; modo padrão: DEMONSTRAÇÃO`);
console.log(`[backend] login: no próprio computador use "Entrar neste computador"; senhas temporárias em ${join(dataDir, 'credenciais-demo.txt')}`);
const lan = lanAddresses();
if (lan.length) console.log(`[backend] celular na mesma rede Wi-Fi (com "npm run lan"): ${lan.map((ip) => `http://${ip}:5173/motorista/`).join('  ')}`);

const stop = async () => {
  await app.close();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
