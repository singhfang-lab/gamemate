// 所有跟 Google 说话的地方。文字和看图走兼容接口，实时通话走 Interactions 接口
import { config } from './config.js';
import { q } from './db.js';

export class Down extends Error { constructor(code, status, detail) { super(code); Object.assign(this, { status, detail }); } }
// 每百万 token 的美元价：[新输入, 缓存输入, 输出]。2026-12 官网价
const PRICE = { 'gemini-helium': [1.5, 0.075, 7.5], 'gemini-3.1-flash-lite': [0.25, 0.025, 1.5], 'gemini-3.5-flash-lite': [0.3, 0.03, 2.5], 'gemini-embedding-001': [0.15, 0.15, 0] };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export const cost = (micros, { play = null, kind, model, tokens = {}, reported = false }) =>
  q('insert into costs (play_id, kind, model, micros, tokens, reported) values ($1,$2,$3,$4,$5,$6)', [play, kind, model, Math.round(micros), JSON.stringify(tokens), reported]).catch((e) => console.error('cost', e.message));

async function call(url, { method = 'POST', body, ms = 15_000, native = false } = {}) {
  let r;
  try {
    r = await fetch(`${config.gemini}/v1beta/${url}`, { method, signal: AbortSignal.timeout(ms), headers: { 'content-type': 'application/json', ...(native ? { 'x-goog-api-key': config.geminiKey } : { authorization: `Bearer ${config.geminiKey}` }) }, body: body && JSON.stringify(body) });
  } catch (e) { throw new Down(e.name === 'TimeoutError' ? 'timeout' : 'network'); }
  const text = await r.text();
  if (r.ok) return text ? JSON.parse(text) : {};
  let detail = text.slice(0, 300);
  try { const o = JSON.parse(text); detail = (Array.isArray(o) ? o[0] : o).error?.message ?? detail; } catch { /* 不是 JSON */ }
  if ((r.status === 402 || (r.status === 429 && /credit|billing|spend/i.test(detail))) && Date.now() - (call.warned ?? 0) > 300_000) { call.warned = Date.now(); console.error(JSON.stringify({ alert: 'Google account is out of credit', detail: detail.slice(0, 120) })); }
  throw new Down(r.status === 429 ? 'busy' : r.status === 401 || r.status === 403 ? 'key' : 'google', r.status, detail);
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
      try { return await call('openai/chat/completions', { body, ms: Math.max(1000, end - Date.now()) }); } catch (e) {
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

/** 联网查。兼容接口不支持搜索，只能走原生接口 */
export async function web({ system, text, images = [], ms = 20_000, play }) {
  const model = config.models.brain;
  const o = await call('interactions', { native: true, ms, body: { model, store: false, system_instruction: system, tools: [{ type: 'google_search' }], generation_config: { thinking_level: 'low' }, input: [...images.map((data) => ({ type: 'image', data, mime_type: 'image/jpeg' })), { type: 'text', text }] } });
  const n = (k) => o.usage?.[k] ?? 0, hit = n('total_cached_tokens'), blocks = o.steps ? o.steps.filter((s) => s.type === 'model_output').flatMap((s) => s.content ?? []) : o.outputs ?? [];
  cost((n('total_input_tokens') + n('total_tool_use_tokens') - hit) * 1.5 + hit * 0.075 + (n('total_output_tokens') + n('total_thought_tokens')) * 7.5 + 14_000, { play, kind: 'web', model }); // 1.4 美分：一次搜索的费用
  return blocks.filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
}

export async function embed(texts) {
  const o = await call('openai/embeddings', { body: { model: 'gemini-embedding-001', input: texts, dimensions: 256 }, ms: 30_000 });
  return o.data.map(({ embedding: v }) => { const n = Math.hypot(...v); return v.map((x) => x / n); });
}

/** 建一通实时通话，返回只对这一通有效的临时通行证；真正的 Key 不出服务器 */
export async function open({ system, tools, notes, zh }) {
  const base = { model: config.models.live, store: false, system_instruction: system, tools, ...(notes && { input: notes, input_mode: 'silent' }) };
  const speech_config = [{ voice: 'Fola', language: zh ? 'cmn-CN' : 'en-US' }];
  let made;
  for (const extra of [{ speech_config }, {}]) {
    try { made = await call('interactions', { native: true, body: { ...base, generation_config: { thinking_level: 'low', ...extra } } }); break; } catch (e) { if (e.status !== 400 || !extra.speech_config) throw e; }
  }
  try { return { id: made.id, token: await token(made.id) }; } catch (e) { e.call = made.id; throw e; }
}
/** 通行证只管“接通”那一下，所以给得很短；断线重连时再要一张 */
export const token = async (id) => (await call(`interactions/${encodeURIComponent(id)}/auth_tokens`, { native: true, body: { expire_time: new Date(Date.now() + 120_000).toISOString() } })).auth_token;
export async function hang(id) {
  try { await call(`interactions/${encodeURIComponent(id)}/cancel`, { native: true, body: {} }); } catch (e) { if (e.status === 404 || (e.status === 400 && /complet|cancel|not (found|active)|ended/i.test(e.detail))) return; throw e; }
}
