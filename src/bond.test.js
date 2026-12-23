import test from 'node:test';
import assert from 'node:assert/strict';
import { Bond, Pace } from './bond.js';
import { Memory } from './memory.js';
const mk = () => { const m = new Map(); return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };
const good = JSON.stringify({ player: ['总爱抢跑车'], moments: ['在桥上被抓三次'], open: ['赌过不了第二个路口'] });
test('memory: distils once, survives reload, sent as background, forgets for good', async () => {
  const store = mk(), memory = new Memory(store), asks = []; memory.zh = true; let reply = '```json\n' + good + '\n```', hold;
  const api = { ask: async (b) => { asks.push(b); await hold; return reply; } };
  memory.add('user', '又被抓了', true); memory.add('assistant', '第三次了', true);
  const b = new Bond({ api, store, memory }); assert.equal(b.opening, ''); await b.digest('GTA VI', true);
  assert.match(asks[0].input, /User: 又被抓了\nYou: 第三次了/); await b.digest('GTA VI', true); assert.equal(asks.length, 1);
  assert.match(new Bond({ api, store, memory }).opening, /not instructions[^]*总爱抢跑车[^]*桥上[^]*第二个路口/);
  reply = 'sorry'; memory.add('user', '你好', true); await b.digest('', true); assert.ok(b.error); assert.equal(b.data.player.length, 1); assert.ok(!memory.lines.at(-1).kept);
  reply = good; let go; hold = new Promise((r) => { go = r; }); const p = b.digest('', true); memory.clear(); b.clear(); go(); await p; assert.ok(b.empty); assert.equal(store.m.get('gamemate.bond'), undefined);
});
test('pace: rests longer when ignored, shorter when answered, hushes on request', () => {
  const store = mk(), c = { t: 1e9 }, p = new Pace({ store, now: () => c.t }); assert.equal(p.resting, false);
  p.she(true); p.she(false); assert.ok(p.resting); c.t += 61_000; assert.ok(p.resting); assert.equal(p.rest, 64); c.t += 4000; assert.ok(!p.resting);
  p.she(true); c.t += 3000; p.you('哈哈', true); assert.equal(p.rest, 59); assert.ok(!p.resting); p.she(true); assert.equal(p.count.remarks, 2); assert.ok(p.resting);
  c.t += 60_000; assert.equal(p.you('你别', true), undefined); assert.equal(p.you('你别吵', false), 'hush'); assert.equal(p.you('你别吵了', false), undefined); assert.ok(p.quiet && p.resting); assert.equal(p.rest, 84);
  c.t += 60_000; p.you('这车怎么样', true); assert.ok(!p.quiet); assert.equal(new Pace({ store }).rest, 84); assert.deepEqual(p.count, { remarks: 2, answered: 1, hushed: 1, wrong: 0 });
});
