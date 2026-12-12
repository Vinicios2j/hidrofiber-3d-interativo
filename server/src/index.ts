/**
 * Backend local da integração WhatsApp.
 * Uso: npm run whatsapp            (driver real: whatsapp-web.js)
 *      HF_WA_DRIVER=fake ...       (somente testes automatizados)
 * Variáveis: HF_WA_PORT (3333), HF_ADMIN_TOKEN (senão gera server/.data/admin-token), HF_CHROME_PATH.
 */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.ts';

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
  queue: driver === 'fake' ? { minIntervalMs: 50, jitterMs: 0, retryBaseMs: 50 } : undefined,
  manager: driver === 'fake' ? { baseDelayMs: 100 } : undefined,
  log: (m) => console.log(`[whatsapp] ${new Date().toLocaleTimeString('pt-BR')} ${m}`),
});

const p = await app.start(port);
console.log(`[whatsapp] backend em http://127.0.0.1:${p} (driver: ${driver === 'fake' ? 'FALSO — só para testes' : 'whatsapp-web.js'})`);
console.log(`[whatsapp] token de administrador em ${join(dataDir, 'admin-token')} (cole no painel "Integração WhatsApp")`);
console.log('[whatsapp] modo padrão: DEMONSTRAÇÃO (nenhuma mensagem real é enviada até você ativar o modo real).');

const stop = async () => {
  await app.close();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
