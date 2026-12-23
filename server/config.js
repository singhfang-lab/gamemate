import { randomBytes } from 'node:crypto';
const e = process.env, prod = e.NODE_ENV === 'production';
const need = (k, dev) => { if (e[k]) return e[k]; if (prod) throw new Error(`${k} is not set`); return dev; };
const H = 3600;

export const config = {
  prod,
  port: Number(e.PORT) || 8080,
  origin: need('ORIGIN', `http://localhost:${Number(e.PORT) || 8080}`),
  database: need('DATABASE_URL', 'postgres://gamemate:gamemate@localhost/gamemate'),
  secret: need('APP_SECRET', randomBytes(32).toString('hex')),
  geminiKey: need('GEMINI_API_KEY', 'proxy-injected'),
  gemini: e.GEMINI_URL || 'https://generativelanguage.googleapis.com',
  mailKey: need('RESEND_API_KEY', ''), mailFrom: need('MAIL_FROM', ''),
  support: e.SUPPORT_EMAIL || '',
  proxies: Number(e.TRUST_PROXIES ?? (prod ? 1 : 0)),        // 前面有几层可信代理
  pay: e.PAY || 'mock',
  testers: (e.TESTERS || '').toLowerCase().split(/[\s,]+/).filter(Boolean),
  admins: (e.ADMINS || '').toLowerCase().split(/[\s,]+/).filter(Boolean),
  freeUsdPerDay: Number(e.FREE_USD_PER_DAY) || 30,           // 免费试用每天最多花多少；付费用户不受影响
  models: { live: e.LIVE_MODEL || 'gemini-live-1', eyes: e.EYES_MODEL || 'gemini-3.1-flash-lite', brain: e.BRAIN_MODEL || 'gemini-helium' },
  termsVersion: '2026-12-23',
};

// 价格全在这里。currency 用美元分；days 是买的时长多久内有效
export const TRIAL = { seconds: (Number(e.TRIAL_MINUTES) || 5) * 60, days: 30 }; // 免费试用送多久
export const PRODUCTS = {
  pack5: { kind: 'pack', seconds: 5 * H, cents: 1299, days: 365 },
  pack15: { kind: 'pack', seconds: 15 * H, cents: 3299, days: 365 },
  month: { kind: 'sub', seconds: 12 * H, cents: 2499, days: 31 },
};
export const CURRENCY = 'usd';
