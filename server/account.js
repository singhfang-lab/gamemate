import { config } from './config.js';
import { one, q, tx } from './db.js';
import { bye } from './auth.js';
import { limit, Oops } from './http.js';
import { balance } from './wallet.js';
import { canPay, products } from './pay.js';
import { close } from './plays.js';

export async function me({ user }) {
  const [b, sub, bond, last, soon] = await Promise.all([
    balance(user.id),
    one("select product, period_end, cancel from subs where user_id=$1 and state='active'", [user.id]),
    one('select data from bonds where user_id=$1', [user.id]),
    one('select 1 from lines where user_id=$1 limit 1', [user.id]),
    one('select expires_at from grants where user_id=$1 and left_seconds > 0 and expires_at > now() order by expires_at limit 1', [user.id]),
  ]);
  return { email: user.email, left: b.n, paid: b.paid, expires: soon?.expires_at, sub: sub && { product: sub.product, until: sub.period_end, cancel: sub.cancel }, known: Boolean(last || bond), admin: user.admin || undefined, products: products(), canPay: canPay(user), mock: config.pay === 'mock', support: config.support };
}
export async function history({ user }) {
  return {
    memory: (await one('select data from bonds where user_id=$1', [user.id]))?.data ?? null,
    lines: (await q('select role, text, at from lines where user_id=$1 order by id desc limit 200', [user.id])).reverse(),
    ledger: await q('select seconds, reason, at from ledger where user_id=$1 order by at desc limit 50', [user.id]),
  };
}
/** 用户能拿走自己的全部数据 */
export async function copy(ctx) {
  const { user } = ctx;
  await limit(`copy:${user.id}`, 10, 3600);
  ctx.headers['content-disposition'] = 'attachment; filename="gamemate-data.json"';
  const all = (t, cols = '*') => q(`select ${cols} from ${t} where user_id=$1`, [user.id]);
  return { account: { email: user.email, created_at: user.created_at, adult_at: user.adult_at, terms_at: user.terms_at, terms_version: user.terms_version }, memory: await all('bonds', 'data, at'), progress: await all('progress', 'game, chapter, mission, at'), talk: await all('lines', 'role, text, at'), sessions: await all('plays', 'game, created_at, ended_at, seconds'), time: await all('ledger', 'seconds, reason, at'), orders: await all('orders', 'product, cents, currency, state, created_at, paid_at'), reports: await all('reports', 'text, at') };
}
/** 忘掉聊过的一切，账户和时长不受影响 */
export async function forget({ user }) {
  await tx(async (run, first) => {
    await first('select 1 from users where id=$1 for update', [user.id]);
    await run('delete from lines where user_id=$1', [user.id]);
    await run('delete from progress where user_id=$1', [user.id]);
    await run("insert into bonds (user_id, data, version) values ($1,'{}',1) on conflict (user_id) do update set data='{}', version = bonds.version + 1, at=now()", [user.id]);
  });
}
export async function remove(ctx) {
  const { user, body } = ctx;
  if (String(body.email ?? '').trim().toLowerCase() !== user.email) throw new Oops(400, 'email');
  // 真支付时要先停掉续费，否则删了号还在扣钱
  if (config.pay !== 'mock' && await one("select 1 from subs where user_id=$1 and state='active' and not cancel", [user.id])) throw new Oops(409, 'cancel_first');
  for (const p of await q("select id from plays where user_id=$1 and state <> 'ended'", [user.id])) await close({ user, params: { id: p.id } });
  await q('delete from codes where email=$1', [user.email]);
  await q('delete from users where id=$1', [user.id]);
  bye(ctx);
}
export async function report({ user, body }) {
  const text = String(body.text ?? '').replaceAll('\0', '').trim().slice(0, 2000);
  if (!text) throw new Oops(400, 'text');
  await limit(`report:${user.id}`, 10, 86400);
  await q('insert into reports (user_id, text) values ($1,$2)', [user.id, text]);
}
export async function admin({ user }) {
  if (!user.admin) throw new Oops(404, 'not_found');
  const [sum, costs, plays, sales, reports, stuck] = await Promise.all([
    one("select (select count(*) from users) users, (select count(distinct user_id) from plays where created_at > now() - interval '1 day') today, (select coalesce(sum(seconds),0) from plays)::float / 3600 hours, (select count(*) from plays where state='live') live"),
    q("select kind, model, count(*) n, sum(micros)::float/1e6 usd, sum((tokens->>'in')::float) tokens_in, sum((tokens->>'cached')::float) cached, sum((tokens->>'out')::float) tokens_out from costs where at > now() - interval '30 days' group by 1,2 order by usd desc"),
    q("select p.created_at, p.game, p.seconds, p.reason, coalesce((select sum(micros) from costs c where c.play_id = p.id),0)::float/1e6 usd from plays p order by p.created_at desc limit 40"),
    q('select product, state, provider, count(*) n, sum(cents) cents from orders group by 1,2,3 order by 1,2'),
    q("select id, text, at from reports where state='open' order by at desc limit 50"),
    q('select tries, error, created_at from hangups where tries > 3 limit 20'),
  ]);
  return { sum, costs, plays, sales, reports, stuck };
}
/** 到期的数据自动清掉：聊天 90 天，登录和验证码过期就删 */
export async function tidy() {
  await q("delete from lines where at < now() - interval '90 days'");
  await q('delete from logins where expires_at < now()');
  await q('delete from codes where expires_at < now()');
  await q('delete from limits where key like \'%/60\' and slot < extract(epoch from now()) / 60 - 5 or key like \'%/600\' and slot < extract(epoch from now()) / 600 - 5 or key like \'%/3600\' and slot < extract(epoch from now()) / 3600 - 3 or key like \'%/86400\' and slot < extract(epoch from now()) / 86400 - 2');
}
