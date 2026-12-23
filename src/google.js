// 只在这台手机上运行：Key 存在浏览器里，只发给 Google
import { TOOLS, prompt } from './prompt.js';

// 两种实时模型。rate 是每秒估价：Duplex 按时长收费，Live 1 按用量收费，先按每分钟 2.5 美分估
export const MODELS = { duplex: { id: 'gemini-live-duplex-1', rate: 0.105 / 60 }, live1: { id: 'gemini-live-1', rate: 0.025 / 60 } };
// Live 1 每百万 token 的价格：[新输入, 缓存输入, 输出]
const PRICE = { audio: [3, 0.15, 12], video: [1, 0.05, 4.5], image: [1, 0.05, 4.5], text: [0.75, 0.0375, 4.5] };
const HEAR = 0.005 / 60, LOOK = 0.00025; // 听一秒、看一张图的底价

/** Live 1 一条用量记录值多少钱 */
export function liveCost(u = {}) {
  const sum = (list, total, k, other) => {
    let usd = 0, rest = total ?? 0;
    for (const m of list ?? []) { const n = m.tokens ?? m.token_count ?? 0; usd += n * (PRICE[String(m.modality).toLowerCase()] ?? PRICE[other])[k]; rest -= n; }
    return usd + Math.max(0, rest) * PRICE[other][k];
  };
  const cached = sum(u.cached_tokens_by_modality, u.total_cached_tokens, 1, 'video');
  const full = sum(u.cached_tokens_by_modality, u.total_cached_tokens, 0, 'video');
  return (Math.max(0, sum(u.input_tokens_by_modality, u.total_input_tokens, 0, 'video') - full) + cached + sum(u.output_tokens_by_modality, u.total_output_tokens, 2, 'audio') + (u.total_thought_tokens ?? 0) * 4.5) / 1e6;
}
export const BUDGET = 5; // 每次加的额度，也是起始额度
const read = (store, k) => { try { return store.getItem(k); } catch { return null; } };
const write = (store, k, v) => { try { v === null ? store.removeItem(k) : store.setItem(k, v); } catch { /* 无痕模式可能存不了 */ } };

export class Fail extends Error { constructor(code, detail = '') { super(code); this.detail = detail; } }

export function google({ store, now = Date.now, fetcher = (...a) => fetch(...a), base = 'https://generativelanguage.googleapis.com' }) {
  let key = read(store, 'gamepal.key') ?? '';
  let spent = Number(read(store, 'gamepal.spent')) || 0;
  let live = null; // { id, last, tokens }

  let model = MODELS[read(store, 'gamemate.model')] ? read(store, 'gamemate.model') : 'duplex';
  let stats = {};
  try { stats = JSON.parse(read(store, 'gamemate.stats')) ?? {}; } catch { /* 第一次用 */ }
  let started = 0; // 这一局开始前花了多少

  const add = (usd, seconds = 0) => {
    spent += usd;
    write(store, 'gamepal.spent', String(spent));
    const s = stats[model] ??= { usd: 0, seconds: 0 };
    s.usd += usd; s.seconds += seconds;
    write(store, 'gamemate.stats', JSON.stringify(stats));
  };
  let limit = Number(read(store, 'gamemate.limit')) || BUDGET;
  const secondsLeft = () => Math.max(0, Math.floor((limit - spent) / MODELS[model].rate));

  async function post(url, body, signal) {
    let r;
    try { r = await fetcher(`${base}/v1beta/${url}`, { method: 'POST', headers: { 'x-goog-api-key': key, 'content-type': 'application/json' }, body: JSON.stringify(body), signal }); } catch { throw new Fail('network'); }
    const text = await r.text();
    if (r.ok) return JSON.parse(text);
    let detail = '';
    try { const o = JSON.parse(text); detail = (Array.isArray(o) ? o[0] : o).error?.message ?? ''; } catch { /* 不是 JSON */ }
    if (r.status === 429) throw new Fail('quota', detail);
    if (r.status === 401 || /API[ _]key/i.test(text)) throw new Fail('key', detail);
    if (/location/i.test(detail)) throw new Fail('region', detail);
    throw Object.assign(new Fail('google', detail), { status: r.status });
  }

  return {
    hasKey: () => Boolean(key),
    /** 认得出 Key 才存，粘贴时带了多余文字也没关系 */
    saveKey(text) {
      const found = text.match(/AIza[\w-]{35}|AQ\.[\w-]{20,}/)?.[0];
      if (found) { key = found; write(store, 'gamepal.key', key); }
      return Boolean(found);
    },
    forgetKey() { key = ''; write(store, 'gamepal.key', null); },
    secondsLeft,
    get spent() { return spent; },
    get limit() { return limit; },
    /** 玩家自己点了加额度 */
    raise() { limit = Math.max(limit, spent) + BUDGET; write(store, 'gamemate.limit', String(limit)); },
    get model() { return model; },
    set model(m) { if (MODELS[m] && !live) { model = m; write(store, 'gamemate.model', m); } },
    get stats() { return stats; },
    begin() { started = spent; },
    get thisGame() { return spent - started; },
    async start({ zh, history = [], resume = false, notes = '' }) {
      if (secondsLeft() < 30) throw new Fail('budget');
      const lines = history.slice(-20).map((l) => `${l.role === 'user' ? 'User' : 'You'}: ${l.text.slice(0, 300)}`);
      const body = {
        model: MODELS[model].id, store: false, system_instruction: prompt(zh, MODELS[model].id), tools: TOOLS,
        ...((lines.length || notes) && { input: [notes, lines.length && `${resume ? 'The call dropped and just reconnected. Carry on naturally without greeting again. Conversation so far:' : 'You have played together before. Welcome them back in one short line. Last time you said:'}\n${lines.join('\n')}`].filter(Boolean).join('\n\n'), input_mode: 'silent' }),
      };
      const config = { thinking_level: model === 'live1' ? 'low' : 'medium' };
      const speech_config = [{ voice: 'Fola', language: zh ? 'cmn-CN' : 'en-US' }];
      const proactivity_config = { proactive_audio: true, proactive_video: true };
      // 参数不被接受时，依次退回到更简单的配置
      const options = model === 'live1' ? [{ speech_config, proactivity_config }, { proactivity_config }, { speech_config }, {}] : [{ speech_config }, {}];
      let made, option;
      for (option of options) {
        try { made = await post('interactions', { ...body, generation_config: { ...config, ...option } }); break; } catch (e) { if (e.status !== 400 || option === options.at(-1)) throw e; }
      }
      const expire = new Date(now() + Math.min(secondsLeft() + 60, 36_000) * 1000).toISOString();
      const { auth_token: token } = await post(`interactions/${made.id}/auth_tokens`, { expire_time: expire });
      live = { id: made.id, last: now(), tokens: 0, looks: 0, base: 0, told: 0, paid: 0 };
      return { id: made.id, token, proactive: Boolean(option.proactivity_config) };
    },
    /** 让文字模型看图、查资料，返回纯文字 */
    async ask(body, ms) {
      if (secondsLeft() <= 0) throw new Fail('budget');
      const o = await post('interactions', { store: false, ...body }, AbortSignal.timeout(ms));
      const n = (k) => o.usage?.[k] ?? 0;
      const cached = n('total_cached_tokens');
      add(((n('total_input_tokens') + n('total_tool_use_tokens') - cached) * 1.5 + cached * 0.075 + (n('total_output_tokens') + n('total_thought_tokens')) * 7.5) / 1e6);
      const blocks = o.steps ? o.steps.filter((s) => s.type === 'model_output').flatMap((s) => s.content ?? []) : o.outputs ?? [];
      return blocks.filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
    },
    /** 通话中定时调用，边打边记账 */
    tick(id, usage) {
      if (live?.id !== id) return secondsLeft();
      if (model === 'live1') { // 以上报的用量为准；还没上报时，至少按听和看的底价算
        const s = (now() - live.last) / 1000;
        live.last = now();
        live.base += s * HEAR + live.looks * LOOK;
        live.looks = 0;
        const due = Math.max(live.told, live.base);
        add(due - live.paid, s);
        live.paid = due;
        return secondsLeft();
      }
      const n = (k) => (Number.isFinite(usage?.[k]) && usage[k] > 0 ? usage[k] : 0);
      const tokens = Math.max(live.tokens, (n('total_input_tokens') * 1.5 + (n('total_output_tokens') + n('total_thought_tokens')) * 7.5) / 1e6);
      const s = (now() - live.last) / 1000;
      add(s * MODELS.duplex.rate + tokens - live.tokens, s);
      live.last = now(); live.tokens = tokens;
      return secondsLeft();
    },
    looked(id) { if (live?.id === id) live.looks++; },
    used(id, usage) { if (live?.id === id && model === 'live1') live.told += liveCost(usage); },
    end(id, usage) { this.tick(id, usage); if (live?.id === id) live = null; },
  };
}
