import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { migrate, one, pool } from './db.js';
import { serve } from './http.js';
import * as auth from './auth.js';
import * as plays from './plays.js';
import * as pay from './pay.js';
import * as account from './account.js';
import * as voice from './voice.js';
import * as lab from './lab.js';

const open = (f) => Object.assign((c) => f(c), { open: true, max: f.max });
export const routes = {
  'GET /api/health': open(async () => { await one('select 1'); return { ok: true }; }),
  'POST /api/code': open(auth.sendCode), 'POST /api/login': open(auth.login), 'POST /api/logout': auth.logout,
  'GET /api/me': account.me, 'GET /api/history': account.history, 'GET /api/copy': account.copy,
  'POST /api/forget': account.forget, 'POST /api/remove': account.remove, 'POST /api/report': account.report,
  'POST /api/plays': plays.open, 'POST /api/plays/:id/see': plays.see, 'POST /api/plays/:id/ask': plays.askGuide, 'POST /api/plays/:id/know': plays.know,
  'POST /api/plays/:id/end': plays.close,
  'POST /api/buy': pay.buy, 'GET /api/orders/:id': pay.order, 'POST /api/orders/:id/pretend': pay.pretend, 'POST /api/sub': pay.cancel, 'POST /api/hook': pay.hook,
  'POST /api/admin/lab': lab.start, 'GET /api/admin/lab/:id': lab.result,
  'GET /api/admin': account.admin, 'GET /api/admin/voicetest': async ({ user }) => (user.admin || user.tester ? voice.selftest() : { error: 'not_found' }),
};

export async function boot() {
  await migrate();
  const server = serve({ routes, who: auth.who, root: fileURLToPath(new URL('../web/dist', import.meta.url)) });
  voice.mount(server);
  server.requestTimeout = 60_000; server.headersTimeout = 15_000;
  let sweeping = false;
  const every = (ms, f) => { const t = setInterval(() => f().catch((e) => console.error(e.message)), ms); t.unref(); return t; };
  const timers = [every(10_000, async () => { if (sweeping) return; sweeping = true; try { await plays.sweep(); } finally { sweeping = false; } }), every(60_000, pay.renewals), every(3600_000, account.tidy)];
  await new Promise((r) => server.listen(config.port, r));
  return { server, async stop() { timers.forEach(clearInterval); voice.stop(); server.close(); server.closeIdleConnections(); await new Promise((r) => { server.on('close', r); setTimeout(r, 8000).unref(); }); await pool.end(); } };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const app = await boot();
  console.log(`GameMate on ${config.origin} (${config.pay} payments)`);
  for (const s of ['SIGTERM', 'SIGINT']) process.once(s, () => app.stop().then(() => process.exit(0)));
}
