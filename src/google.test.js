import test from 'node:test';
import assert from 'node:assert/strict';
import { google, liveCost } from './google.js';
const KEY = 'AIza' + 'a'.repeat(35);
function setup(reply) {
  const m = new Map(), calls = [], clock = { t: 1e12 }; let n = 0;
  const store = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) };
  const fetcher = async (url, o) => { calls.push({ url, key: o.headers['x-goog-api-key'], body: JSON.parse(o.body) }); const [s, b] = reply?.(calls.length) ?? [200, url.endsWith('auth_tokens') ? { auth_token: 't' } : { id: `i${++n}` }]; return new Response(JSON.stringify(b), { status: s }); };
  return { m, calls, clock, make: () => google({ store, fetcher, now: () => clock.t }) };
}
test('key: accepts pasted noise, rejects junk, forgets', () => {
  const { m, make } = setup(); const a = make();
  assert.equal(a.saveKey('hello'), false); assert.equal(a.saveKey(` GEMINI="${KEY}"\n`), true); assert.equal(m.get('gamepal.key'), KEY); assert.ok(make().hasKey()); a.forgetKey(); assert.ok(!make().hasKey());
});
test('session request', async () => {
  const { calls, make } = setup(); const a = make(); a.saveKey(KEY);
  assert.deepEqual(await a.start({ zh: true, history: [] }), { id: 'i1', token: 't', proactive: false });
  const b = calls[0].body; assert.equal(b.model, 'gemini-live-duplex-1'); assert.equal(b.store, false); assert.equal(b.input, undefined); assert.match(b.system_instruction, /Mandarin/); assert.equal(calls[0].key, KEY);
  await a.start({ zh: false, history: [{ role: 'assistant', text: 'yo' }], resume: true }); assert.equal(calls[2].body.input_mode, 'silent'); assert.match(calls[2].body.input, /reconnected[^]*You: yo/); assert.equal(calls[2].body.tools[1].name, 'update_panel');
});
test('voice fallback and refusals', async () => {
  const v = setup((n) => (n === 1 ? [400, { error: { message: 'voice' } }] : null)); await v.make().start({ zh: true, history: [] }); assert.equal(v.calls[1].body.generation_config.speech_config, undefined);
  for (const [s, msg, want] of [[429, 'x', 'quota'], [400, 'API key not valid', 'key'], [400, 'User location is not supported', 'region'], [403, 'x', 'google']]) await assert.rejects(setup(() => [s, { error: { message: msg } }]).make().start({ history: [] }), { message: want });
});
test('budget adds up across reloads and blocks', async () => {
  const { clock, calls, make } = setup(); const a = make(); const { id } = await a.start({ history: [] });
  clock.t += 600_000; assert.ok(Math.abs(a.tick(id, { total_output_tokens: 10_000 }) - (5 - 1.05 - 0.075) / 0.00175) < 2);
  assert.equal(a.tick(id, { total_output_tokens: 10_000 }), a.secondsLeft()); assert.equal(make().secondsLeft(), a.secondsLeft());
  clock.t += 3600_000; a.end(id); const n = calls.length; await assert.rejects(make().start({ history: [] }), { message: 'budget' }); assert.equal(calls.length, n);
});
test('live 1: proactive settings with fallback, and billing by reported use', async () => {
  const f = setup((n) => (n < 3 ? [400, { error: { message: 'bad' } }] : null)); const a = f.make(); a.model = 'live1';
  const { id, proactive } = await a.start({ zh: true, history: [] }); assert.equal(proactive, false); assert.equal(f.calls[2].body.model, 'gemini-live-1');
  assert.deepEqual(f.calls[0].body.generation_config.proactivity_config, { proactive_audio: true, proactive_video: true }); assert.doesNotMatch(f.calls[0].body.system_instruction, /backchannel frequency/);
  a.begin(); f.clock.t += 60_000; for (let i = 0; i < 24; i++) a.looked(id); a.tick(id); assert.ok(Math.abs(a.thisGame - 0.011) < 1e-6, String(a.thisGame));
  a.used(id, { total_input_tokens: 40_000, total_cached_tokens: 30_000, input_tokens_by_modality: [{ modality: 'video', tokens: 40_000 }], cached_tokens_by_modality: [{ modality: 'video', tokens: 30_000 }], total_output_tokens: 1000, output_tokens_by_modality: [{ modality: 'audio', tokens: 1000 }] });
  a.tick(id); assert.ok(Math.abs(a.thisGame - (0.01 + 0.0015 + 0.012)) < 1e-6, String(a.thisGame));
  a.model = 'duplex'; assert.equal(a.model, 'live1'); a.end(id); a.model = 'duplex'; assert.equal(f.make().model, 'duplex'); assert.equal(Math.round(a.stats.live1.seconds), 60);
});
test('the player can raise the limit, and it is remembered', async () => {
  const { make, clock } = setup(); const a = make(); const { id } = await a.start({ history: [] }); clock.t += 3600_000; a.end(id);
  assert.equal(a.secondsLeft(), 0); assert.equal(a.limit, 5); a.raise(); assert.ok(Math.abs(a.limit - a.spent - 5) < 1e-6);
  assert.equal(make().limit, a.limit); await make().start({ history: [] });
});
