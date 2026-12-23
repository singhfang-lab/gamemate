// 看画面、查攻略、整理记忆用的文字模型。实时语音在 voice.js
import { config } from './config.js';
import { q } from './db.js';

export class Down extends Error { constructor(code, status, detail) { super(code); Object.assign(this, { status, detail }); } }
// 每百万 token 的美元价：[新输入, 缓存输入, 输出]。2026-12 官网价
const PRICE = { 'gemini-helium': [1.5, 0.075, 7.5], 'gemini-3.1-flash-lite': [0.25, 0.025, 1.5], 'gemini-3.5-flash-lite': [0.3, 0.03, 2.5], 'text-embedding-3-small': [0.02, 0.02, 0] };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export const cost = (micros, { play = null, kind, model, tokens = {}, reported = false }) =>
  q('insert into costs (play_id, kind, model, micros, tokens, reported) values ($1,$2,$3,$4,$5,$6)', [play, kind, model, Math.round(micros), JSON.stringify(tokens), reported]).catch((e) => console.error('cost', e.message));

async function call(url, { method = 'POST', body, ms = 15_000 } = {}) {
  let r;
  try {
    r = await fetch(`${config.ai}/${url}`, { method, signal: AbortSignal.timeout(ms), headers: { 'content-type': 'application/json', ...(config.aiKey !== 'proxy-injected' && { authorization: `Bearer ${config.aiKey}` }) }, body: body && JSON.stringify(body) });
  } catch (e) { throw new Down(e.name === 'TimeoutError' ? 'timeout' : 'network'); }
  const text = await r.text();
  if (r.ok) return text ? JSON.parse(text) : {};
  let detail = text.slice(0, 300);
  try { const o = JSON.parse(text); detail = (Array.isArray(o) ? o[0] : o).error?.message ?? detail; } catch { /* 不是 JSON */ }
  if ((r.status === 402 || (r.status === 429 && /credit|billing|spend|quota|balance|余额/i.test(detail))) && Date.now() - (call.warned ?? 0) > 300_000) { call.warned = Date.now(); console.error(JSON.stringify({ alert: 'AI account is out of credit', detail: detail.slice(0, 120) })); }
  throw new Down(r.status === 429 ? 'busy' : r.status === 401 || r.status === 403 ? 'key' : 'ai', r.status, detail);
}

export function price(model, u = {}) {
  const [fresh, cached, out] = PRICE[model] ?? PRICE['gemini-helium'], hit = u.prompt_tokens_details?.cached_tokens ?? 0;
  return ((u.prompt_tokens ?? 0) - hit) * fresh + hit * cached + Math.max(u.completion_tokens ?? 0, (u.total_tokens ?? 0) - (u.prompt_tokens ?? 0)) * out; // 正好是百万分之一美元
}

/** 问文字模型，要求 JSON 就返回对象 */
export async function ask({ model, system, text, images = [], json = false, schema, hedge = 0, think = 'low', ms = 15_000, max = 1500, kind, play }) {
  const body = {
    model, reasoning_effort: think, max_tokens: max, ...(json && { response_format: schema ? { type: 'json_schema', json_schema: { name: 'reply', strict: true, schema } } : { type: 'json_object' } }),
    messages: [{ role: 'system', content: system }, { role: 'user', content: [...images.map((d) => ({ type: 'image_url', image_url: { url: `data:image/jpeg;base64,${d}` } })), { type: 'text', text }] }],
  };
  const end = Date.now() + ms;
  const go = async () => {
    for (let i = 0; ; i++) {
      try { return await call('chat/completions', { body, ms: Math.max(1000, end - Date.now()) }); } catch (e) {
        if (i > 1 || !(e.status === 429 || e.status >= 500) || Date.now() + 700 * (i + 1) + 1500 > end) throw e;
        await wait(700 * (i + 1));
      }
    }
  };
  // hedge：这么久还没回，就同时再问一次，谁先回用谁
  let timer;
  const first = go(), o = hedge ? await Promise.any([first, new Promise((ok, no) => { timer = setTimeout(() => go().then(ok, no), hedge); first.catch(no); })]).catch((e) => { throw e.errors?.[0] ?? e; }).finally(() => clearTimeout(timer)) : await first;
  const micros = price(model, o.usage), usage = { in: o.usage?.prompt_tokens, cached: o.usage?.prompt_tokens_details?.cached_tokens ?? 0, out: (o.usage?.total_tokens ?? 0) - (o.usage?.prompt_tokens ?? 0) };
  if (kind) cost(micros, { play, kind, model, tokens: usage });
  const said = o.choices?.[0]?.message?.content?.trim() ?? '';
  if (!json) return { text: said, micros, usage };
  const m = said.match(/\{[^]*\}/);
  try { return { data: JSON.parse(m[0]), micros, usage }; } catch { throw new Down('shape', 0, `${o.choices?.[0]?.finish_reason} ${said.slice(0, 120)}`); }
}

export async function embed(texts) {
  const o = await call('embeddings', { body: { model: config.models.embed, input: texts, dimensions: 256 }, ms: 30_000 });
  return o.data.map(({ embedding: v }) => { const n = Math.hypot(...v); return v.map((x) => x / n); });
}
