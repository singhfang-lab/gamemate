// 只在这台手机上运行：Key 存在浏览器里，只发给 Google
import { TOOLS, prompt } from './prompt.js';

const PER_SECOND = 0.105 / 60; // 语音 + 画面
export const BUDGET = 5;
const read = (store, k) => { try { return store.getItem(k); } catch { return null; } };
const write = (store, k, v) => { try { v === null ? store.removeItem(k) : store.setItem(k, v); } catch { /* 无痕模式可能存不了 */ } };

export class Fail extends Error { constructor(code, detail = '') { super(code); this.detail = detail; } }

export function google({ store, now = Date.now, fetcher = (...a) => fetch(...a), base = 'https://generativelanguage.googleapis.com' }) {
  let key = read(store, 'gamepal.key') ?? '';
  let spent = Number(read(store, 'gamepal.spent')) || 0;
  let live = null; // { id, last, tokens }

  const add = (usd) => { spent += usd; write(store, 'gamepal.spent', String(spent)); };
  const secondsLeft = () => Math.max(0, Math.floor((BUDGET - spent) / PER_SECOND));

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
    async start({ zh, history = [], resume = false, notes = '' }) {
      if (secondsLeft() < 30) throw new Fail('budget');
      const lines = history.slice(-20).map((l) => `${l.role === 'user' ? 'User' : 'You'}: ${l.text.slice(0, 300)}`);
      const body = {
        model: 'gemini-live-duplex-1', store: false, system_instruction: prompt(zh), tools: TOOLS,
        ...((lines.length || notes) && { input: [notes, lines.length && `${resume ? 'The call dropped and just reconnected. Carry on naturally without greeting again. Conversation so far:' : 'You have played together before. Welcome them back in one short line. Last time you said:'}\n${lines.join('\n')}`].filter(Boolean).join('\n\n'), input_mode: 'silent' }),
      };
      const config = { thinking_level: 'medium' };
      let made;
      try {
        made = await post('interactions', { ...body, generation_config: { ...config, speech_config: [{ voice: 'Fola', language: zh ? 'cmn-CN' : 'en-US' }] } });
      } catch (e) {
        if (e.status !== 400) throw e; // 声音和语言的组合不被接受时，用默认声音
        made = await post('interactions', { ...body, generation_config: config });
      }
      const expire = new Date(now() + (secondsLeft() + 60) * 1000).toISOString();
      const { auth_token: token } = await post(`interactions/${made.id}/auth_tokens`, { expire_time: expire });
      live = { id: made.id, last: now(), tokens: 0 };
      return { id: made.id, token };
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
      const n = (k) => (Number.isFinite(usage?.[k]) && usage[k] > 0 ? usage[k] : 0);
      const tokens = Math.max(live.tokens, (n('total_input_tokens') * 1.5 + (n('total_output_tokens') + n('total_thought_tokens')) * 7.5) / 1e6);
      add(((now() - live.last) / 1000) * PER_SECOND + tokens - live.tokens);
      live.last = now(); live.tokens = tokens;
      return secondsLeft();
    },
    end(id, usage) { this.tick(id, usage); if (live?.id === id) live = null; },
  };
}
