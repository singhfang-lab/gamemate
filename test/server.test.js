import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
// 假的 Google：只在测试里用
const google = { calls: [], fail: {}, live: 0 };
const fake = http.createServer(async (q, r) => {
  let raw = ''; for await (const c of q) raw += c;
  const body = raw ? JSON.parse(raw) : {}; google.calls.push({ url: q.url, body, headers: q.headers });
  const send = (o, s = 200) => { r.statusCode = s; r.setHeader('content-type', 'application/json'); r.end(JSON.stringify(o)); };
  if (q.url.endsWith('/cancel')) return google.fail.cancel ? send({ error: { message: 'boom' } }, 500) : send({});
  if (q.url.endsWith('/auth_tokens')) return send({ auth_token: `auth_tokens/${'b'.repeat(64)}` });
  if (q.url.endsWith('/interactions')) return google.fail.open ? send({ error: { message: 'down' } }, 500) : send({ id: `int_${++google.live}` });
  if (q.url.endsWith('/embeddings')) return send({ data: body.input.map(() => ({ embedding: Array.from({ length: 256 }, () => 0.1) })) });
  if (google.delay) await new Promise((ok) => setTimeout(ok, google.delay));
  const sys = body.messages[0].content, o = /You read a photo/.test(sys) ? google.see : /shared memory/.test(sys) ? { player: ['Loves vans'], moments: [], open: [] } : google.answer;
  send({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(o) } }], usage: { prompt_tokens: 1000, completion_tokens: 100, total_tokens: 1100 } });
});
await new Promise((r) => fake.listen(0, r));
const PORT = 18000 + Math.floor(Math.random() * 2000);
Object.assign(process.env, { PORT: String(PORT), GEMINI_URL: `http://localhost:${fake.address().port}`, DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgres://gamemate:gamemate@localhost/gamemate_test', ADMINS: 'boss@example.com', APP_SECRET: 'test', TRIAL_MINUTES: '30' });
const { pool, q, one } = await import('../server/db.js');
await q('drop schema public cascade'); await q('create schema public');
const { PRODUCTS } = await import('../server/config.js');
const { boot } = await import('../server/main.js'), { outbox } = await import('../server/auth.js'), plays = await import('../server/plays.js'), pay = await import('../server/pay.js');
let app;
before(async () => { app = await boot(); });
after(async () => { await app.stop(); fake.close(); fake.closeAllConnections(); });

const U = `http://localhost:${PORT}`;
const call = async (path, body, cookie = '', headers = {}) => { const r = await fetch(`${U}/api/${path}`, { method: body === undefined ? 'GET' : 'POST', headers: { cookie, ...(body !== undefined && { origin: U, 'x-gamemate': '1', 'content-type': 'application/json' }), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, cookie: r.headers.get('set-cookie')?.split(';')[0], ...(await r.json()) }; };
const enter = async (email) => { await q('delete from limits'); assert.equal((await call('code', { email })).status, 200); const r = await call('login', { email, code: outbox.at(-1).code, adult: true, terms: true, lang: 'zh' }); assert.equal(r.status, 200); return r.cookie; };
const join = async (c) => { const p = await call('plays', { lang: 'zh' }, c); assert.equal(p.status, 200, JSON.stringify(p)); await call(`plays/${p.play}/beat`, { joined: true, call: p.call }, c); return p; };
const back = (id, s) => q("update plays set charged_at = charged_at - $2 * interval '1 second', started_at = started_at - $2 * interval '1 second' where id=$1", [id, s]);
const until = async (f) => { for (let i = 0; i < 60; i++) { if (await f()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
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
test('time runs on the server clock, only after the call connects', async () => {
  const c = await enter('time@example.com'), p = await call('plays', {}, c);
  await q("update plays set created_at = created_at - interval '40 seconds' where id=$1", [p.play]);
  assert.equal((await call('me', undefined, c)).left, 1800);
  await call(`plays/${p.play}/beat`, { joined: true, call: p.call }, c);
  await back(p.play, 600);
  const b = await call(`plays/${p.play}/beat`, { seconds: 1 }, c);
  assert.ok(Math.abs(b.left - 1200) <= 2, String(b.left));
  const e = await call(`plays/${p.play}/end`, {}, c);
  assert.ok(Math.abs(e.left - 1200) <= 3);
  assert.equal((await call(`plays/${p.play}/beat`, {}, c)).error, 'ended');
  assert.ok(await until(() => google.calls.some((x) => x.url.endsWith(`/${p.call}/cancel`))), 'google call is hung up');
  assert.equal((await one('select sum(seconds)::int n from ledger l join users u on u.id=l.user_id where email=$1', ['time@example.com'])).n, e.left);
});
test('time cannot go below zero, and the call ends when it runs out', async () => {
  const c = await enter('zero@example.com'), p = await join(c);
  await back(p.play, 5000);
  const rs = await Promise.all([1, 2, 3, 4].map(() => call(`plays/${p.play}/beat`, {}, c)));
  assert.ok(rs.some((r) => r.ended === 'empty'));
  assert.equal((await call('me', undefined, c)).left, 0);
  assert.equal((await call('plays', {}, c)).error, 'empty');
});
test('a phone that vanishes is hung up and not billed for the silence', async () => {
  const c = await enter('gone@example.com'), p = await join(c);
  await q("update plays set charged_at = now() - interval '300 seconds', last_beat = now() - interval '280 seconds' where id=$1", [p.play]);
  await plays.sweep();
  const left = (await call('me', undefined, c)).left;
  assert.ok(left >= 1768 && left <= 1772, String(left));
  assert.equal((await one('select reason from plays where id=$1', [p.play])).reason, 'lost');
});
test('one session per person: a second phone takes over, a race leaves one', async () => {
  const c = await enter('two@example.com'), p = await join(c), p2 = await join(c);
  assert.equal((await call(`plays/${p.play}/beat`, {}, c)).error, 'ended');
  await call(`plays/${p2.play}/end`, {}, c);
  await Promise.all([1, 2, 3].map(() => call('plays', {}, c)));
  assert.ok((await one("select count(*)::int n from plays p join users u on u.id=p.user_id where email='two@example.com' and state <> 'ended'")).n <= 1);
});
test('hanging up is retried until it works', async () => {
  const c = await enter('stuck@example.com'), p = await join(c);
  google.fail.cancel = true;
  await call(`plays/${p.play}/end`, {}, c);
  assert.ok(await until(async () => (await one('select tries from hangups where call_id=$1', [p.call]))?.tries > 0));
  google.fail.cancel = false;
  assert.ok(await until(async () => { await q('update hangups set next_at = now() where call_id=$1', [p.call]); await plays.drain(); return !await one('select 1 from hangups where call_id=$1', [p.call]); }), 'hung up once Google answers again');
});
test('no charge when Google cannot open the call', async () => {
  const c = await enter('down@example.com'); google.fail.open = true;
  assert.equal((await call('plays', {}, c)).error, 'voice'); google.fail.open = false;
  assert.equal((await call('me', undefined, c)).left, 1800);
  assert.equal((await call('plays', {}, c)).status, 200);
});
test('nobody can touch another person’s session, order or data', async () => {
  const a = await enter('own1@example.com'), b = await enter('own2@example.com'), p = await join(a);
  for (const x of ['beat', 'ask', 'renew', 'token', 'know']) assert.equal((await call(`plays/${p.play}/${x}`, { said: 'x' }, b)).status, 410, x);
  assert.equal((await call(`plays/${p.play}/see`, { jpeg: JPEG }, b)).status, 410);
  assert.equal((await call(`plays/${p.play}/end`, {}, b)).status, 404);
  const { url } = await call('buy', { product: 'pack5' }, a), id = url.split('=')[1];
  assert.equal((await call(`orders/${id}`, undefined, b)).status, 404);
  assert.equal((await call(`orders/${id}/pretend`, { ok: true }, b)).status, 404);
});
test('renewing the call keeps the old one until the new one is joined', async () => {
  const c = await enter('renew@example.com'), p = await join(c), r = await call(`plays/${p.play}/renew`, {}, c);
  assert.notEqual(r.call, p.call);
  assert.ok(!google.calls.some((x) => x.url.endsWith(`/${p.call}/cancel`)));
  await call(`plays/${p.play}/beat`, { joined: true, call: r.call }, c);
  assert.ok(await until(() => google.calls.some((x) => x.url.endsWith(`/${p.call}/cancel`))));
});
test('a phone that never says it joined cannot talk for free', async () => {
  const c = await enter('sneaky@example.com');
  for (let i = 0; i < 5; i++) {
    const p = await call('plays', {}, c); assert.equal(p.status, 200);
    await q("update plays set created_at = created_at - interval '61 seconds' where id=$1", [p.play]);
    await call(`plays/${p.play}/beat`, {}, c); await plays.sweep();
    assert.equal((await call(`plays/${p.play}/beat`, {}, c)).error, 'ended');
    assert.ok(await until(() => google.calls.some((x) => x.url.endsWith(`/${p.call}/cancel`))));
  }
  assert.equal((await call('plays', {}, c)).status, 429);
});
test('an old line is dropped even if the phone never confirms the new one', async () => {
  const c = await enter('double@example.com'), p = await join(c); await call(`plays/${p.play}/renew`, {}, c);
  await plays.sweep(); assert.ok(!google.calls.some((x) => x.url.endsWith(`/${p.call}/cancel`)));
  await q("update plays set renewed_at = now() - interval '61 seconds' where id=$1", [p.play]); await plays.sweep();
  assert.ok(await until(() => google.calls.some((x) => x.url.endsWith(`/${p.call}/cancel`))));
  assert.equal((await call(`plays/${p.play}/beat`, {}, c)).status, 200);
});
test('every guide page has a search vector and none is left over', async () => {
  const fs = await import('node:fs'), { lib } = await import('../server/brain.js');
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(new URL('../guide/gta6.vectors.json', import.meta.url)))).sort(), lib.docs.map((d) => d.r.id).sort());
});
test('screen reading: a game counts after two looks, mission and card come back', async () => {
  const c = await enter('see@example.com'), p = await join(c);
  google.see = { game: 'Grand Theft Auto VI', mode: 'on_foot', event: 'none', stars: 0, star_look: '', text: 'Security Expert', mission: 'Security Expert', place: '', wow: 0, scene: 'Lucia in a bank' };
  assert.equal((await call(`plays/${p.play}/see`, { jpeg: JPEG }, c)).game, undefined);
  const s = await call(`plays/${p.play}/see`, { jpeg: JPEG }, c);
  assert.equal(s.game, 'Grand Theft Auto VI'); assert.equal(s.at.chapter, 3); assert.ok(s.at.steps.length); assert.match(s.know, /Leonida/);
  google.see = { ...google.see, text: '', mission: '', event: 'wasted', feat: 'drove into the canal' };
  { const s2 = await call(`plays/${p.play}/see`, { jpeg: JPEG }, c); assert.ok(s2.card); assert.equal(s2.feat, 'drove into the canal'); }
  assert.equal((await call(`plays/${p.play}/see`, { jpeg: 'javascript:1' }, c)).status, 400);
  google.answer = { kind: 'game', found: true, answer: '7777', question: 'code?', source: 'x' };
  assert.equal((await call(`plays/${p.play}/ask`, { said: '密码多少' }, c)).answer, '7777');
  assert.match(google.calls.findLast((x) => /game expert/.test(x.body.messages?.[0].content)).body.messages[1].content.at(-1).text, /chapter 3/);
  assert.ok(await until(async () => (await one("select count(*)::int n from lines where role='look'")).n === 1));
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
test('soonest-expiring time is used first', async () => {
  const c = await enter('first@example.com'), id = (await call('buy', { product: 'pack5' }, c)).url.split('=')[1]; await call(`orders/${id}/pretend`, { ok: true }, c);
  const p = await join(c); await back(p.play, 1000); await call(`plays/${p.play}/end`, {}, c);
  assert.equal((await one("select left_seconds n from grants g join users u on u.id=g.user_id where email='first@example.com' and source='pack'")).n, 18000);
});
test('memory: kept, readable, and erased for good even while being written', async () => {
  const c = await enter('mem@example.com'), p = await join(c), talk = { lines: [{ role: 'user', text: 'I love vans' }, { role: 'ai', text: 'Of course' }] };
  await call(`plays/${p.play}/beat`, talk, c); await call(`plays/${p.play}/end`, {}, c);
  assert.ok(await until(async () => (await call('history', undefined, c)).memory?.player?.[0] === 'Loves vans'));
  assert.equal((await call('copy', undefined, c)).talk.length, 2);
  google.delay = 400; const p2 = await join(c); await call(`plays/${p2.play}/beat`, talk, c); await call(`plays/${p2.play}/end`, {}, c);
  await call('forget', {}, c); await new Promise((r) => setTimeout(r, 900)); google.delay = 0;
  const h = await call('history', undefined, c); assert.equal(h.lines.length, 0); assert.ok(!h.memory?.player?.length);
});
test('the real key never reaches the browser; reported usage only counts as cost', async () => {
  const c = await enter('key@example.com'), p = await join(c);
  assert.ok(!JSON.stringify(p).includes('proxy-injected')); assert.match(p.token, /^auth_tokens\//);
  await call(`plays/${p.play}/beat`, { usage: [{ total_input_tokens: 1e12, total_output_tokens: -5 }, null, 'x'], lines: 'nope' }, c);
  assert.ok((await one("select max(micros) n from costs where kind='live'")).n <= 6e6);
  assert.ok((await call('me', undefined, c)).left >= 1795);
});
test('pages are served with a strict policy, and odd paths are refused', async () => {
  const r = await fetch(U); assert.equal(r.status, 200); assert.match(r.headers.get('content-security-policy'), /script-src 'self'/); assert.match(await r.text(), /app\.js\?v=/);
  for (const p of ['/terms', '/privacy', '/pay', '/app.js']) assert.equal((await fetch(U + p)).status, 200, p);
  for (const p of ['/../server/config.js', '/..%2fpackage.json', '/server/main.js', '/api/none']) assert.equal((await fetch(U + p)).status, 404, p);
});
