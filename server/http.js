import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { config } from './config.js';
import { q } from './db.js';

export class Oops extends Error { constructor(status, code, extra = {}) { super(code); Object.assign(this, { status, code, extra }); } }
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', jpg: 'image/jpeg', png: 'image/png', webmanifest: 'application/manifest+json' };
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; manifest-src 'self'; media-src blob: mediastream:; connect-src 'self' " + config.origin.replace(/^http/, 'ws') + "; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const HEADERS = { 'content-security-policy': CSP, 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff', 'permissions-policy': 'camera=(self), microphone=(self), geolocation=()', 'strict-transport-security': 'max-age=31536000' };

/** 限流：同一个 key 在 seconds 内最多 max 次 */
export async function limit(key, max, seconds) {
  const slot = Math.floor(Date.now() / 1000 / seconds);
  const [r] = await q('insert into limits values ($1,$2,1) on conflict (key, slot) do update set n = limits.n + 1 returning n', [`${key}/${seconds}`, slot]);
  if (r.n > max) throw new Oops(429, 'slow_down');
}

export function serve({ routes, who, root }) {
  const files = new Map();
  const walk = (dir) => { for (const f of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, f.name); if (f.isDirectory()) walk(p); else { const body = fs.readFileSync(p), type = TYPES[p.split('.').at(-1)]; if (type) files.set(`/${path.relative(root, p)}`, { body, type, gz: /text|manifest/.test(type) ? gzipSync(body) : null }); } } };
  if (fs.existsSync(root)) walk(root);
  const table = Object.entries(routes).map(([k, f]) => { const [method, url] = k.split(' '); return { method, rx: new RegExp(`^${url.replace(/:(\w+)/g, '(?<$1>[\\w-]+)')}$`), f }; });

  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x'), started = Date.now();
    const send = (status, body, headers = {}) => { res.writeHead(status, { ...HEADERS, 'cache-control': 'no-store', ...headers }); res.end(body); };
    const json = (status, o, h) => send(status, JSON.stringify(o), { 'content-type': 'application/json', ...h });
    try {
      const hit = table.map((r) => ({ r, m: url.pathname.match(r.rx) })).find((x) => x.m && x.r.method === req.method);
      if (!hit) {
        if (url.pathname.startsWith('/api/') || !['GET', 'HEAD'].includes(req.method)) throw new Oops(404, 'not_found');
        const name = url.pathname === '/' ? '/index.html' : /\.\w+$/.test(url.pathname) ? url.pathname : `${url.pathname}.html`, f = files.get(name);
        if (!f) return send(404, 'Not found', { 'content-type': 'text/plain' });
        const gz = f.gz && /gzip/.test(req.headers['accept-encoding'] ?? '');
        return send(200, req.method === 'HEAD' ? '' : gz ? f.gz : f.body, { 'content-type': f.type, vary: 'accept-encoding', ...(gz && { 'content-encoding': 'gzip' }), 'cache-control': url.searchParams.has('v') ? 'public, max-age=31536000, immutable' : 'no-cache' });
      }
      const { f } = hit.r, hops = (req.headers['x-forwarded-for'] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
      const ip = (config.proxies && hops.at(-config.proxies)) || req.socket.remoteAddress;
      const ctx = { req, params: hit.m.groups ?? {}, query: url.searchParams, ip, headers: {} };
      if (req.method !== 'GET') {
        // 防止别的网站借用户的登录来操作：必须是本站页面发的。支付回调不带登录，单独验签
        if (!f.webhook && (req.headers.origin !== config.origin || req.headers['x-gamemate'] !== '1')) throw new Oops(403, 'origin');
        const max = f.max ?? 20_000, parts = [];
        let size = 0;
        for await (const p of req) { size += p.length; if (size > max) throw new Oops(413, 'too_big'); parts.push(p); }
        ctx.raw = Buffer.concat(parts);
        if (!f.webhook) { try { ctx.body = ctx.raw.length ? JSON.parse(ctx.raw) : {}; } catch { throw new Oops(400, 'bad_json'); } if (!ctx.body || typeof ctx.body !== 'object' || Array.isArray(ctx.body)) throw new Oops(400, 'bad_json'); }
      }
      if (!f.open && !f.webhook) { ctx.user = await who(req); if (!ctx.user) throw new Oops(401, 'login'); }
      const out = await f(ctx);
      if (out?.html) return send(200, out.html, { 'content-type': TYPES.html, ...ctx.headers });
      json(200, out ?? { ok: true }, ctx.headers);
    } catch (e) {
      if (res.headersSent) return res.destroy();
      if (e instanceof Oops) { req.resume(); return json(e.status, { error: e.code, ...e.extra }); }
      if (e.code === 'ECONNRESET' || e.code === 'ERR_STREAM_PREMATURE_CLOSE') return;
      console.error(JSON.stringify({ at: new Date().toISOString(), url: url.pathname.replace(/[0-9a-f-]{36}/g, ':id'), ms: Date.now() - started, error: e.message, stack: config.prod ? undefined : e.stack }));
      json(500, { error: 'server' });
    }
  });
}
