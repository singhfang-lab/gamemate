import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import WebSocket, { WebSocketServer } from 'ws';
// 假的 AI 平台：只在测试里用。文字模型走 HTTP，语音模型走 WebSocket
const ai = { calls: [], voice: [], lines: [], fail: {}, delay: 0 };
const fake = http.createServer(async (q, r) => {
  let raw = ''; for await (const c of q) raw += c;
  const body = raw ? JSON.parse(raw) : {}; ai.calls.push({ url: q.url, body, headers: q.headers });
  const send = (o, s = 200) => { r.statusCode = s; r.setHeader('content-type', 'application/json'); r.end(JSON.stringify(o)); };
  if (q.url.endsWith('/embeddings')) return send({ data: body.input.map(() => ({ embedding: Array.from({ length: 256 }, () => 0.1) })) });
  if (ai.delay) await new Promise((ok) => setTimeout(ok, ai.delay));
  const sys = body.messages[0].content, o = /You read a photo/.test(sys) ? ai.see : /shared memory/.test(sys) ? { player: ['Loves vans'], moments: [], open: [] } : ai.answer;
  send({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(o) } }], usage: { prompt_tokens: 1000, completion_tokens: 100, total_tokens: 1100 } });
});
new WebSocketServer({ server: fake }).on('connection', (ws, req) => {
  if (ai.fail.voice) return ws.close();
  const line = { ws, got: [], auth: req.headers.authorization, url: req.url, origin: req.headers.origin, cookie: req.headers.cookie }, out = (o) => ws.send(JSON.stringify(o));
  ai.lines.push(line);
  ws.on('message', (raw) => {
    const m = JSON.parse(raw); line.got.push(m);
    if (m.type === 'session.update') { line.session = m.session; out({ type: 'session.updated' }); }
    if (m.type === 'response.create') { // 她回一句：有字幕、有声音、有用量
      out({ type: 'response.created' }); out({ type: 'response.audio_transcript.delta', delta: '好呀' }); out({ type: 'response.audio.delta', delta: Buffer.alloc(480).toString('base64') }); out({ type: 'response.audio_transcript.delta', delta: '～' });
      out({ type: 'response.done', response: { usage: { input_tokens: 1000, output_tokens: 100, input_tokens_details: { text_tokens: 800, audio_tokens: 200 } } } });
    }
  });
});
await new Promise((r) => fake.listen(0, r));
const PORT = 18000 + Math.floor(Math.random() * 2000), AI = `localhost:${fake.address().port}`;
Object.assign(process.env, { PORT: String(PORT), AI_URL: `http://${AI}/v1`, VOICE_URL: `ws://${AI}/v1/realtime`, AI_API_KEY: 'sk-server-only', DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgres://gamemate:gamemate@localhost/gamemate_test', ADMINS: 'boss@example.com', APP_SECRET: 'test', TRIAL_MINUTES: '30' });
const { pool, q, one } = await import('../server/db.js');
await q('drop schema public cascade'); await q('create schema public');
const { PRODUCTS } = await import('../server/config.js');
const { boot } = await import('../server/main.js'), { outbox } = await import('../server/auth.js'), plays = await import('../server/plays.js'), pay = await import('../server/pay.js'), voice = await import('../server/voice.js');
let app;
before(async () => { app = await boot(); });
after(async () => { await app.stop(); fake.close(); fake.closeAllConnections(); });

const U = `http://localhost:${PORT}`;
const call = async (path, body, cookie = '', headers = {}) => { const r = await fetch(`${U}/api/${path}`, { method: body === undefined ? 'GET' : 'POST', headers: { cookie, ...(body !== undefined && { origin: U, 'x-gamemate': '1', 'content-type': 'application/json' }), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, cookie: r.headers.get('set-cookie')?.split(';')[0], ...(await r.json()) }; };
const enter = async (email) => { await q('delete from limits'); assert.equal((await call('code', { email })).status, 200); const r = await call('login', { email, code: outbox.at(-1).code, adult: true, terms: true, lang: 'zh' }); assert.equal(r.status, 200); return r.cookie; };
const until = async (f) => { for (let i = 0; i < 60; i++) { if (await f()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
/** 手机连上语音。返回这条连接和它收到的东西 */
const dial = (play, cookie, { origin = U, query = '' } = {}) => new Promise((ok) => {
  const ws = new WebSocket(`ws://localhost:${PORT}/api/plays/${play}/voice${query}`, { headers: { cookie, origin } }), c = { ws, got: [], audio: 0, closed: false };
  ws.on('message', (d, bin) => { if (bin) c.audio += d.length; else { const m = JSON.parse(d); c.got.push(m); if (m.type === 'ready') ok(c); } });
  ws.on('unexpected-response', (_, res) => { c.refused = res.statusCode; ok(c); });
  ws.on('close', () => { c.closed = true; ok(c); }); ws.on('error', () => {});
});
const join = async (c) => { const p = await call('plays', { lang: 'zh' }, c); assert.equal(p.status, 200, JSON.stringify(p)); const line = await dial(p.play, c); assert.ok(line.got.some((m) => m.type === 'ready'), JSON.stringify(line.got)); return { ...p, line, up: ai.lines.at(-1) }; };
const back = (id, s) => q("update plays set charged_at = charged_at - $2 * interval '1 second', started_at = started_at - $2 * interval '1 second' where id=$1", [id, s]);
const texts = (up) => up.got.filter((m) => m.type === 'conversation.item.create').map((m) => m.item.content[0].text);
const JPEG = '/9j/4AAQSkZJRg==';

test('login: wrong code, one use, consent required, brute force stops', async () => {
  await call('code', { email: 'a@example.com' });
  const { code } = outbox.at(-1), bad = code === '000000' ? '000001' : '000000', go = (c, x = {}) => call('login', { email: 'A@example.com', code: c, adult: true, terms: true, ...x });
  assert.equal((await go(code, { adult: false })).error, 'agree');
  assert.equal((await go(bad)).error, 'code');
  assert.equal((await go(code)).status, 200);
  assert.equal((await go(code)).error, 'code');
  assert.equal((await call('code', { email: 'a@example.com' })).status, 200);
  await q("update codes set sent_at = now() - interval '1 minute'");
  for (let i = 0; i < 5; i++) await go(outbox.at(-1).code === '111111' ? '222222' : '111111');
  assert.equal((await go(outbox.at(-1).code)).error, 'code');
  assert.equal((await call('code', { email: 'not an email' })).error, 'email');
});
test('two people cannot both use one code at the same moment', async () => {
  await call('code', { email: 'race@example.com' });
  const code = outbox.at(-1).code, rs = await Promise.all([1, 2, 3].map(() => call('login', { email: 'race@example.com', code, adult: true, terms: true })));
  assert.equal(rs.filter((r) => r.status === 200).length, 1);
});
test('other websites cannot act for the user; nothing works without login', async () => {
  const c = await enter('b@example.com');
  assert.equal((await call('forget', {}, c, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await call('forget', {}, c, { 'x-gamemate': '' })).status, 403);
  for (const p of ['me', 'history', 'copy', 'admin']) assert.equal((await call(p)).status, 401);
  assert.equal((await call('admin', undefined, c)).status, 404);
  assert.equal((await call('admin', undefined, await enter('boss@example.com'))).status, 200);
});
test('trial once per person, also after deleting the account and with email aliases', async () => {
  const c = await enter('t.rial@gmail.com');
  assert.equal((await call('me', undefined, c)).left, 1800);
  assert.equal((await call('remove', { email: 'wrong@x.com' }, c)).status, 400);
  assert.equal((await call('remove', { email: 't.rial@gmail.com' }, c)).status, 200);
  assert.equal((await call('me', undefined, c)).status, 401);
  assert.equal((await call('me', undefined, await enter('trial+2@gmail.com'))).left, 0);
});
test('time runs on the server clock, only once the voice line is up', async () => {
  const c = await enter('time@example.com'), p = await call('plays', {}, c);
  await q("update plays set created_at = created_at - interval '40 seconds' where id=$1", [p.play]);
  assert.equal((await call('me', undefined, c)).left, 1800);
  const line = await dial(p.play, c);
  await back(p.play, 600);
  const b = await voice.tick(p.play);
  assert.ok(Math.abs(b.left - 1200) <= 2, String(b.left));
  assert.ok(await until(() => line.got.some((m) => m.type === 'left' && Math.abs(m.left - 1200) <= 2)));
  const e = await call(`plays/${p.play}/end`, {}, c);
  assert.ok(Math.abs(e.left - 1200) <= 3);
  assert.ok(await until(() => line.closed && ai.lines.at(-1).ws.readyState === 3), 'both ends of the line are closed');
  assert.equal((await dial(p.play, c)).refused, 410);
  assert.equal((await one('select sum(seconds)::int n from ledger l join users u on u.id=l.user_id where email=$1', ['time@example.com'])).n, e.left);
});
test('time cannot go below zero, and the line is cut when it runs out', async () => {
  const c = await enter('zero@example.com'), p = await join(c);
  await back(p.play, 5000);
  const rs = await Promise.all([1, 2, 3, 4].map(() => voice.tick(p.play)));
  assert.ok(rs.some((r) => r?.ended === 'empty'));
  assert.ok(await until(() => p.line.got.some((m) => m.type === 'end' && m.reason === 'empty') && p.line.closed && p.up.ws.readyState === 3));
  assert.equal((await call('me', undefined, c)).left, 0);
  assert.equal((await call('plays', {}, c)).error, 'empty');
});
test('a phone that vanishes is not billed for the silence, and can come back in time', async () => {
  const c = await enter('gone@example.com'), p = await join(c);
  p.line.ws.terminate();
  assert.ok(await until(() => p.up.ws.readyState === 3), 'the model line is dropped with it');
  await q("update plays set charged_at = now() - interval '20 seconds', last_beat = now() - interval '20 seconds' where id=$1", [p.play]);
  await plays.sweep();
  const again = await dial(p.play, c); assert.ok(again.got.some((m) => m.type === 'ready'), 'reconnects within 45 seconds');
  assert.ok((await call('me', undefined, c)).left >= 1798, 'the gap is free');
  again.ws.terminate(); await until(() => again.closed);
  await q("update plays set charged_at = now() - interval '300 seconds', last_beat = now() - interval '280 seconds' where id=$1", [p.play]);
  await plays.sweep();
  const left = (await call('me', undefined, c)).left;
  assert.ok(left >= 1766 && left <= 1772, String(left));
  assert.equal((await one('select reason from plays where id=$1', [p.play])).reason, 'lost');
});
test('one session per person: a second phone takes over, a race leaves one', async () => {
  const c = await enter('two@example.com'), p = await join(c), p2 = await join(c);
  assert.ok(await until(() => p.line.got.some((m) => m.type === 'end' && m.reason === 'moved') && p.line.closed));
  await call(`plays/${p2.play}/end`, {}, c);
  await Promise.all([1, 2, 3].map(() => call('plays', {}, c)));
  assert.ok((await one("select count(*)::int n from plays p join users u on u.id=p.user_id where email='two@example.com' and state <> 'ended'")).n <= 1);
});
test('a session that never connects costs nothing and is cleaned up', async () => {
  const c = await enter('idle@example.com'), p = await call('plays', {}, c), before = ai.lines.length;
  await q("update plays set created_at = created_at - interval '61 seconds' where id=$1", [p.play]); await plays.sweep();
  assert.equal((await one('select reason from plays where id=$1', [p.play])).reason, 'failed');
  assert.equal(ai.lines.length, before, 'no model line was opened');
  assert.equal((await call('me', undefined, c)).left, 1800);
});
test('no charge when the voice model cannot be reached', async () => {
  const c = await enter('down@example.com'), p = await call('plays', {}, c); ai.fail.voice = true;
  const line = await dial(p.play, c); ai.fail.voice = false;
  assert.ok(line.got.some((m) => m.type === 'end' && m.reason === 'voice'));
  assert.equal((await call('me', undefined, c)).left, 1800);
  assert.equal((await join(c)).status, 200);
});
test('nobody can touch another person’s session, order or data', async () => {
  const a = await enter('own1@example.com'), b = await enter('own2@example.com'), p = await join(a);
  assert.equal((await dial(p.play, b)).refused, 410);
  assert.equal((await dial(p.play, '')).refused, 401);
  assert.equal((await dial(p.play, a, { origin: 'https://evil.example' })).refused, 403);
  for (const x of ['ask', 'know']) assert.equal((await call(`plays/${p.play}/${x}`, { said: 'x' }, b)).status, 410, x);
  assert.equal((await call(`plays/${p.play}/see`, { jpeg: JPEG }, b)).status, 410);
  assert.equal((await call(`plays/${p.play}/end`, {}, b)).status, 404);
  assert.equal(p.line.closed, false, 'the owner is still connected');
  const { url } = await call('buy', { product: 'pack5' }, a), id = url.split('=')[1];
  assert.equal((await call(`orders/${id}`, undefined, b)).status, 404);
  assert.equal((await call(`orders/${id}/pretend`, { ok: true }, b)).status, 404);
});
test('the voice line: key stays on the server, sound and words flow both ways and are recorded', async () => {
  const c = await enter('line@example.com'), p = await join(c), { up, line } = p;
  assert.equal(up.auth, 'Bearer sk-server-only'); assert.ok(!up.cookie && !JSON.stringify([p.play, p.left, line.got]).includes('sk-server-only'));
  assert.match(up.url, /model=qwen3\.5-omni-flash-realtime/); assert.equal(up.session.voice, 'Qiao'); assert.match(up.session.instructions, /GameMate/);
  line.ws.send(JSON.stringify({ type: 'frame', jpeg: JPEG }));        // 还没有声音：画面先不送
  line.ws.send(Buffer.alloc(3200));                                  // 麦克风的声音
  line.ws.send(JSON.stringify({ type: 'frame', jpeg: JPEG })); line.ws.send(JSON.stringify({ type: 'frame', jpeg: JPEG })); line.ws.send(JSON.stringify({ type: 'frame', jpeg: 'javascript:1' }));
  line.ws.send(JSON.stringify({ type: 'tell', text: 'KNOW: they are playing Grand Theft Auto VI.', silent: true }));
  line.ws.send(JSON.stringify({ type: 'tell', text: '(Greet them.)', silent: false }));
  assert.ok(await until(() => up.got.some((m) => m.type === 'input_audio_buffer.append' && m.audio.length > 4000) && line.audio === 480));
  assert.deepEqual(texts(up), ['KNOW: they are playing Grand Theft Auto VI.', '(Greet them.)']);
  assert.deepEqual(up.got.filter((m) => m.type === 'input_image_buffer.append').map((m) => m.image), [JPEG], 'she sees the screen: one frame, after sound, rate limited');
  assert.equal(up.got.filter((m) => m.type === 'response.create').length, 1, 'only the loud note makes her speak');
  assert.deepEqual(line.got.filter((m) => m.type === 'say').map((m) => [m.who, m.text, m.fresh]), [['ai', '好呀', true], ['ai', '～', false]]);
  up.ws.send(JSON.stringify({ type: 'input_audio_buffer.speech_started' })); up.ws.send(JSON.stringify({ type: 'conversation.item.input_audio_transcription.completed', transcript: '怎么甩掉警察' }));
  assert.ok(await until(() => line.got.some((m) => m.type === 'stop') && line.got.some((m) => m.type === 'say' && m.who === 'user' && m.text === '怎么甩掉警察')));
  assert.ok(await until(async () => (await q("select role, text from lines where play_id=$1 order by id", [p.play])).map((l) => `${l.role}:${l.text}`).join('|') === 'ai:好呀～|user:怎么甩掉警察'));
  assert.ok(await until(async () => { const k = await one("select micros from costs where play_id=$1 and kind='live'", [p.play]); return k && Math.round(k.micros) === Math.round(800 * 0.45 + 200 * 3.71 + 100 * 14.71); }));
  line.ws.send(JSON.stringify({ type: 'hack', text: 'x' })); line.ws.send('not json'); line.ws.send(JSON.stringify({ type: 'tell', text: 5 }));
  for (let i = 0; i < 40; i++) line.ws.send(JSON.stringify({ type: 'tell', text: `KNOW: flood ${i}`, silent: true }));
  await new Promise((r) => setTimeout(r, 200));
  assert.ok(texts(up).length <= 2 + 30, 'notes are rate limited'); assert.equal(line.closed, false);
});
test('the voice model dropping out is repaired without the phone noticing, with what she knew', async () => {
  const c = await enter('redial@example.com'), p = await join(c), n = ai.lines.length;
  p.line.ws.send(JSON.stringify({ type: 'tell', text: 'KNOW: they are playing Grand Theft Auto VI.', silent: true }));
  await until(() => texts(p.up).length === 1);
  p.up.ws.close();
  assert.ok(await until(() => ai.lines.length === n + 1 && ai.lines.at(-1).session));
  assert.match(ai.lines.at(-1).session.instructions, /KNOW: they are playing Grand Theft Auto VI/);
  assert.equal(p.line.closed, false);
  p.line.ws.send(JSON.stringify({ type: 'tell', text: '(Say hi.)' }));
  assert.ok(await until(() => texts(ai.lines.at(-1)).includes('(Say hi.)')));
  assert.equal((await dial(p.play, c, { query: '?voice=Angel' })).got.some((m) => m.type === 'ready'), true);
  assert.equal(ai.lines.at(-1).session.voice, 'Angel'); assert.ok(await until(() => p.line.closed), 'the older phone connection gives way');
});
test('lab: a scripted session runs against the voice model without a phone, testers only', async () => {
  const boss = await enter('boss@example.com'), other = await enter('nolab@example.com');
  assert.equal((await call('admin/lab', { steps: [] }, other)).status, 404);
  const { id } = await call('admin/lab', { model: 'other-model', session: { turn_detection: null }, steps: [{ text: 'KNOW: x', respond: false, wait: 50 }, { text: '(Greet them.)' }, { audio: Buffer.alloc(6400).toString('base64'), fps: 5, tail: 200, wait: 3000 }] }, boss);
  let r; assert.ok(await until(async () => (r = await call(`admin/lab/${id}`, undefined, boss)).done), 'finishes');
  assert.equal(r.errors.length, 0, JSON.stringify(r.errors)); assert.equal(r.steps.length, 3); assert.equal(r.steps[1].said, '好呀～'); assert.equal(r.steps[2].said, '好呀～'); assert.ok(r.steps[2].frames >= 1 && r.steps[2].first_audio_ms >= 0);
  const up = ai.lines.at(-1); assert.match(up.url, /model=other-model/); assert.equal(up.session.turn_detection, null); assert.ok(up.got.some((m) => m.type === 'input_audio_buffer.commit'));
});
test('screen reading: a game counts after two looks, mission and card come back', async () => {
  const c = await enter('see@example.com'), p = await join(c);
  ai.see = { game: 'Grand Theft Auto VI', mode: 'on_foot', event: 'none', stars: 0, star_look: '', text: 'Security Expert', mission: 'Security Expert', place: '', wow: 0, scene: 'Lucia in a bank' };
  assert.equal((await call(`plays/${p.play}/see`, { jpeg: JPEG }, c)).game, undefined);
  const s = await call(`plays/${p.play}/see`, { jpeg: JPEG }, c);
  assert.equal(s.game, 'Grand Theft Auto VI'); assert.equal(s.at.chapter, 3); assert.ok(s.at.steps.length); assert.match(s.know, /Leonida/);
  ai.see = { ...ai.see, text: '', mission: '', event: 'wasted', feat: 'drove into the canal' };
  { const s2 = await call(`plays/${p.play}/see`, { jpeg: JPEG }, c); assert.ok(s2.card); assert.equal(s2.feat, 'drove into the canal'); }
  assert.equal((await call(`plays/${p.play}/see`, { jpeg: 'javascript:1' }, c)).status, 400);
  ai.answer = { kind: 'game', found: true, answer: '7777', question: 'code?', source: 'x' };
  assert.equal((await call(`plays/${p.play}/ask`, { said: '密码多少' }, c)).answer, '7777');
  assert.match(ai.calls.findLast((x) => /game expert/.test(x.body.messages?.[0].content)).body.messages[1].content.at(-1).text, /chapter 3/);
  assert.ok(await until(async () => (await one("select count(*)::int n from lines where role='look' and text like '%→%'")).n === 1));
  assert.ok(await until(async () => (await q("select text from lines where play_id=$1 and role='look' and text like '👁%'", [p.play])).some((l) => /秒 · Grand Theft Auto VI · on_foot · 任务 Security Expert · Lucia in a bank/.test(l.text))), 'every look leaves a trace');
});
test('soonest-expiring time is used first', async () => {
  const c = await enter('first@example.com'), id = (await call('buy', { product: 'pack5' }, c)).url.split('=')[1]; await call(`orders/${id}/pretend`, { ok: true }, c);
  const p = await join(c); await back(p.play, 1000); await call(`plays/${p.play}/end`, {}, c);
  assert.equal((await one("select left_seconds n from grants g join users u on u.id=g.user_id where email='first@example.com' and source='pack'")).n, 18000);
});
test('payment: credited once even if told five times, wrong amount refused, refund takes back the rest', async () => {
  const c = await enter('pay@example.com'), id = (await call('buy', { product: 'pack5' }, c)).url.split('=')[1];
  const ev = { id: 'e1', type: 'paid', order: id, cents: PRODUCTS.pack5.cents, currency: 'usd', ref: 'r1' };
  await assert.rejects(pay.emit({ ...ev, id: 'e0', cents: 1 }), /amount/);
  await Promise.all([1, 2, 3, 4, 5].map((n) => pay.emit({ ...ev, id: n > 2 ? `e${n}` : 'e1' })));
  assert.equal((await call('me', undefined, c)).left, 1800 + 18000);
  assert.equal((await fetch(`${U}/api/hook`, { method: 'POST', body: JSON.stringify(ev), headers: { 'x-mock-signature': 'f'.repeat(64) } })).status, 400);
  await pay.emit({ id: 'e9', type: 'refunded', order: id }); await pay.emit({ ...ev, id: 'e10' });
  assert.equal((await call('me', undefined, c)).left, 1800);
});
test('refund that arrives before the payment notice gives no time', async () => {
  const c = await enter('order@example.com'), id = (await call('buy', { product: 'pack5' }, c)).url.split('=')[1];
  await pay.emit({ id: 'x1', type: 'refunded', order: id }); await pay.emit({ id: 'x2', type: 'paid', order: id, cents: PRODUCTS.pack5.cents, currency: 'usd', ref: 'x' });
  assert.equal((await call('me', undefined, c)).left, 1800);
});
test('monthly plan: renews, unused hours expire, cancel stops it', async () => {
  const c = await enter('sub@example.com'), id = (await call('buy', { product: 'month' }, c)).url.split('=')[1];
  assert.equal((await call(`orders/${id}/pretend`, { ok: true }, c)).status, 200);
  assert.equal((await call('me', undefined, c)).left, 1800 + PRODUCTS.month.seconds);
  assert.equal((await call('buy', { product: 'month' }, c)).error, 'subscribed');
  const age = () => q("with u as (select id from users where email='sub@example.com'), s as (update subs set period_end = now() - interval '1 minute' where user_id in (select id from u)) update grants set expires_at = now() - interval '1 minute' where source='month' and user_id in (select id from u)");
  await age(); await Promise.all([pay.renewals(), pay.renewals()]);
  assert.equal((await call('me', undefined, c)).left, 1800 + PRODUCTS.month.seconds);
  await call('sub', { cancel: true }, c);
  assert.equal((await call('me', undefined, c)).sub.cancel, true);
  await age(); await pay.renewals();
  const m = await call('me', undefined, c); assert.ok(!m.sub); assert.equal(m.left, 1800);
});
test('memory: kept, readable, and erased for good even while being written', async () => {
  const c = await enter('mem@example.com'), p = await join(c);
  const say = async (x) => { x.up.ws.send(JSON.stringify({ type: 'conversation.item.input_audio_transcription.completed', transcript: 'I love vans' })); x.line.ws.send(JSON.stringify({ type: 'tell', text: '(Reply.)' })); assert.ok(await until(async () => (await one('select count(*)::int n from lines where play_id=$1', [x.play])).n === 2)); };
  await say(p); await call(`plays/${p.play}/end`, {}, c);
  assert.ok(await until(async () => (await call('history', undefined, c)).memory?.player?.[0] === 'Loves vans'));
  assert.equal((await call('copy', undefined, c)).talk.length, 2);
  ai.delay = 400; const p2 = await join(c); await say(p2); await call(`plays/${p2.play}/end`, {}, c);
  await call('forget', {}, c); await new Promise((r) => setTimeout(r, 900)); ai.delay = 0;
  const h = await call('history', undefined, c); assert.equal(h.lines.length, 0); assert.ok(!h.memory?.player?.length);
});
test('pages are served with a strict policy, and odd paths are refused', async () => {
  const r = await fetch(U); assert.equal(r.status, 200); assert.match(r.headers.get('content-security-policy'), /script-src 'self'/); assert.match(await r.text(), /app\.js\?v=/);
  for (const p of ['/terms', '/privacy', '/pay', '/app.js']) assert.equal((await fetch(U + p)).status, 200, p);
  for (const p of ['/../server/config.js', '/..%2fpackage.json', '/server/main.js', '/api/none']) assert.equal((await fetch(U + p)).status, 404, p);
});

test('every guide page has a search vector and none is left over', async () => {
  const fs = await import('node:fs'), { lib } = await import('../server/brain.js');
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(new URL('../guide/gta6.vectors.json', import.meta.url)))).sort(), lib.docs.map((d) => d.r.id).sort());
});