import { randomBytes } from 'node:crypto';
const e = process.env, prod = e.NODE_ENV === 'production';
const need = (k, dev) => { if (e[k]) return e[k]; if (prod) throw new Error(`${k} is not set`); return dev; };
const H = 3600;

export const config = {
  prod,
  port: Number(e.PORT) || 8080,
  origin: e.ORIGIN || e.RENDER_EXTERNAL_URL || need('ORIGIN', `http://localhost:${Number(e.PORT) || 8080}`),
  database: need('DATABASE_URL', 'postgres://gamemate:gamemate@localhost/gamemate'),
  secret: need('APP_SECRET', randomBytes(32).toString('hex')),
  aiKey: need('AI_API_KEY', 'proxy-injected'),                // 一把 Key：语音、看画面、查攻略都用它
  ai: e.AI_URL || 'https://api.apiyi.com/v1',
  voiceUrl: e.VOICE_URL || 'wss://api.apiyi.com/v1/realtime',
  voices: (e.VOICES || 'Qiao,Angel,Tina,Momo').split(',').map((s) => s.trim()).filter(Boolean), // 第一个是默认声音
  // 怎么判断他说完了：停顿这么多毫秒就接话。0 是交给模型按语义判断（更稳但更慢）
  pauseMs: Number(e.VOICE_PAUSE_MS ?? 500),
  sight: e.LIVE_SIGHT !== '0',                                // 画面直接给语音模型看（她自己看得见）
  swapMinutes: Number(e.VOICE_SWAP_MINUTES ?? 10),            // 聊这么久就悄悄换一条新线，免得上文越积越贵；0 是不换
  mailKey: e.RESEND_API_KEY || '', mailFrom: e.MAIL_FROM || '', // 没配邮件时，只有内测名单能登录
  support: e.SUPPORT_EMAIL || '',
  proxies: Number(e.TRUST_PROXIES ?? (prod ? 1 : 0)),        // 前面有几层可信代理
  pay: e.PAY || 'mock',
  testers: (e.TESTERS || '').toLowerCase().split(/[\s,]+/).filter(Boolean),
  admins: (e.ADMINS || '').toLowerCase().split(/[\s,]+/).filter(Boolean),
  open: prod && !e.RESEND_API_KEY,                           // 公开内测：还没接邮件，谁都能直接登录，付款是模拟的
  dayUsd: Number(e.DAY_USD) || 5,                             // 公开内测期间，全站每天最多花多少 AI 费用
  freeUsdPerDay: Number(e.FREE_USD_PER_DAY) || 30,           // 免费试用每天最多花多少；付费用户不受影响
  models: { live: e.LIVE_MODEL || 'qwen3.5-omni-flash-realtime', eyes: e.EYES_MODEL || 'gemini-3.1-flash-lite', brain: e.BRAIN_MODEL || 'gemini-helium', embed: e.EMBED_MODEL || 'text-embedding-3-small' },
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
