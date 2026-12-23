import test from 'node:test';
import assert from 'node:assert/strict';
import { Guide } from './guide.js';
const files = { 'index.json': JSON.stringify([{ id: 'gta6', names: ['Grand Theft Auto VI', 'GTA 6'], tell: 'T' }]), 'gta6.md': '# G\n### Lab Fees — Ch.1\ncode LIB\n### Moses — Ch.2\nOTHER', 'gta6-core.md': 'CORE' };
function setup(replies, m = new Map()) {
  const asks = [], games = [];
  const store = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
  const api = { ask: async (b) => { asks.push(b); const r = replies.shift(); if (r instanceof Error) throw r; return r; } };
  const g = new Guide({ api, store, zh: true, frame: () => 'JPG', lines: () => [{ role: 'user', text: '怎么过' }], onGame: (x) => games.push(x), load: async (f) => files[f], wait: async (ms) => { if (ms > 5000) await new Promise((r) => setTimeout(r, 200)); } });
  return { g, asks, games, m };
}
test('preset game: corrects a wrong guess, hands over notes once, uses the library', async () => {
  const { g, asks, games } = setup(['Grand Theft Auto VI', 'In Lab Fees', '先右转']);
  const r = await g.call('update_panel', { game: 'GTA V', steps: [] });
  assert.equal(r.game, 'Grand Theft Auto VI'); assert.match(r.notes, /^CORE/); assert.deepEqual(games, ['Grand Theft Auto VI']); assert.equal(asks[0].input.filter((x) => x.type === 'image').length, 3);
  const a = await g.call('look_up', { question: 'Lab Fees code' }); assert.equal(a.answer, '先右转'); assert.ok(!/CORE/.test(a.notes ?? '')); assert.match(g.opening, /CORE[^]*In Lab Fees/); assert.match(asks[2].system_instruction, /CORE[^]*code LIB/); assert.ok(!asks[2].system_instruction.includes('OTHER')); assert.match(asks[1].system_instruction, /Moses — Ch\.2/); assert.equal(asks[2].input[0].data, 'JPG'); assert.equal(asks[2].tools, undefined);
  await g.call('update_panel', { game: 'GTA V', steps: [] }); assert.equal(asks.length, 3);
});
test('other games are researched and remembered for next time', async () => {
  const { g, asks, m } = setup(['Hades II', 'NOTES']); await g.study(); assert.ok(g.undelivered); assert.equal(asks[1].tools[0].type, 'google_search');
  const next = setup([], m).g; assert.match(next.opening, /Last time they played Hades II[^]*NOTES/);
  assert.match(g.opening, /They are playing Hades II/); assert.ok(!g.undelivered);
});
test('unknown screen and failures are honest', async () => {
  const { g, games } = setup(['UNKNOWN', new Error('x')]); await g.study(); assert.equal(games.length, 0);
  const r = await g.call('look_up', { question: 'q' }); assert.equal(r.ok, false); assert.match(r.answer, /not sure/);
});
test('hears a question, reads the screen, uses the guide, then the web; her own call shares it', async () => {
  const { g, asks } = setup(['Grand Theft Auto VI', 'spot', '{"ask":true,"question":"What is Lab Fees?","screen":"map card: Lab Fees"}', 'NOT_IN_GUIDE', '网上说', '{"ask":false,"question":"","screen":""}', '{"ask":true,"question":"code?","screen":""}', 'NOT_IN_GUIDE', new Error('quota')]);
  await g.call('update_panel', { game: '', steps: [] }); await new Promise((r) => setTimeout(r, 5));
  const p = g.hear('这是什么？'); const own = await g.call('look_up', { question: 'gas station?' }); const a = await p;
  assert.equal(a.answer, '网上说'); assert.equal(own.answer, '网上说'); assert.match(asks[3].input[1].text, /map card: Lab Fees/); assert.match(asks[3].system_instruction, /code LIB/); assert.equal(asks[3].tools, undefined); assert.equal(asks[4].tools[0].type, 'google_search');
  assert.equal(await g.hear('哈哈'), null); assert.equal(asks.length, 6); assert.match((await g.hear('密码？')).answer, /不确定/); assert.equal(g.pending, null);
});
