// 收款。真实支付平台接进来只要实现 checkout() 和 verify()，后面的入账、退款、续费都不用动
import { createHmac, timingSafeEqual } from 'node:crypto';
import { config, CURRENCY, PRODUCTS } from './config.js';
import { one, q, tx } from './db.js';
import { limit, Oops } from './http.js';
import { sign } from './auth.js';
import { grant, revoke } from './wallet.js';

const mac = (raw) => createHmac('sha256', sign('pay', 'mock')).update(raw).digest('hex');
/** 模拟支付：不扣钱，但走的是和真支付一样的“对方通知我们 → 验签 → 入账” */
const mock = {
  name: 'mock',
  checkout: (order) => ({ url: `/pay?order=${order.id}` }),
  verify(headers, raw) {
    const a = Buffer.from(String(headers['x-mock-signature'] ?? '')), b = Buffer.from(mac(raw));
    if (a.length !== b.length || !timingSafeEqual(a, b)) throw new Oops(400, 'signature');
    return JSON.parse(raw);
  },
};
const provider = { mock }[config.pay];
if (!provider) throw new Error(`unknown PAY: ${config.pay}`);
const testing = provider.name === 'mock';
export const canPay = (user) => !testing || !config.prod || config.open || user.tester; // 模拟支付等于白送时长，正式环境只给测试账号

export const products = () => Object.entries(PRODUCTS).map(([id, p]) => ({ id, kind: p.kind, hours: p.seconds / 3600, cents: p.cents, currency: CURRENCY, days: p.days }));

export async function buy({ user, body }) {
  const p = Object.hasOwn(PRODUCTS, body.product) && PRODUCTS[body.product];
  if (!p) throw new Oops(400, 'product');
  if (!canPay(user)) throw new Oops(403, 'soon');
  await limit(`buy:${user.id}`, 20, 3600);
  if (p.kind === 'sub' && await one("select 1 from subs where user_id=$1 and state='active'", [user.id])) throw new Oops(409, 'subscribed');
  const order = await one('insert into orders (user_id, product, cents, currency, seconds, provider) values ($1,$2,$3,$4,$5,$6) returning id', [user.id, body.product, p.cents, CURRENCY, p.seconds, provider.name]);
  return provider.checkout(order);
}
const orderOf = async (user, id) => { const o = /^[0-9a-f-]{36}$/.test(id) && await one('select id, product, cents, currency, seconds, state, provider from orders where id=$1 and user_id=$2', [id, user.id]); if (!o) throw new Oops(404, 'order'); return o; };
export const order = ({ user, params }) => orderOf(user, params.id);

/** 模拟付款页上的两个按钮：相当于支付平台给我们发通知 */
export async function pretend({ user, params, body }) {
  if (!testing || !canPay(user)) throw new Oops(404, 'not_found');
  const o = await orderOf(user, params.id);
  if (o.state !== 'pending') throw new Oops(409, 'done');
  return emit({ id: `evt_${o.id}_${body.ok === true ? 'paid' : 'failed'}`, type: body.ok === true ? 'paid' : 'failed', order: o.id, cents: o.cents, currency: o.currency, ref: `mock_${o.id}`, period_end: new Date(Date.now() + PRODUCTS[o.product].days * 86400_000).toISOString() });
}
export async function emit(event) { const raw = JSON.stringify(event); return hook({ req: { headers: { 'x-mock-signature': mac(raw) } }, raw }); }

/** 支付平台的通知。可能重复、可能乱序，所以每个事件只处理一次，入账也只认订单号 */
export async function hook({ req, raw }) {
  const ev = provider.verify(req.headers, raw);
  if (typeof ev.id !== 'string' || !ev.id) throw new Oops(400, 'event');
  await tx(async (run, first) => {
    if (!await first('insert into events (id, provider, type) values ($1,$2,$3) on conflict do nothing returning id', [ev.id, provider.name, String(ev.type)])) return;
    if (ev.type === 'renewed' || ev.type === 'ended') {
      const s = await first('select * from subs where provider_ref=$1 for update', [ev.ref]);
      if (!s) throw new Oops(409, 'order_first'); // 首单还没到：不认，让平台稍后重发
      if (ev.type === 'ended') return run("update subs set state='ended' where provider_ref=$1", [ev.ref]);
      const p = PRODUCTS[s.product];
      if (ev.cents !== p.cents || ev.currency !== CURRENCY) throw new Oops(400, 'amount');
      const o = await first("insert into orders (user_id, product, cents, currency, seconds, provider, provider_ref, state, paid_at) values ($1,$2,$3,$4,$5,$6,$7,'paid',now()) returning id", [s.user_id, s.product, ev.cents, ev.currency, p.seconds, provider.name, ev.id]);
      await grant(run, first, { user: s.user_id, source: 'month', ref: `order:${o.id}`, seconds: p.seconds, until: ev.period_end });
      return run("update subs set state='active', period_end=greatest(period_end, $2::timestamptz) where provider_ref=$1", [ev.ref, ev.period_end]);
    }
    const o = await first('select * from orders where id=$1 for update', [ev.order]);
    if (!o) throw new Oops(400, 'order');
    if (ev.type === 'paid') {
      if (o.state === 'refunded' || o.state === 'paid') return;
      if (ev.cents !== o.cents || ev.currency !== o.currency) throw new Oops(400, 'amount');
      await run("update orders set state='paid', paid_at=now(), provider_ref=$2 where id=$1", [o.id, ev.ref]);
      if (!o.user_id) return; // 付款途中删了号：留下已付订单，由人工退款
      const p = PRODUCTS[o.product];
      await grant(run, first, { user: o.user_id, source: p.kind === 'sub' ? 'month' : 'pack', ref: `order:${o.id}`, seconds: o.seconds, days: p.days, until: p.kind === 'sub' ? ev.period_end : null });
      if (p.kind === 'sub') await run("insert into subs (user_id, product, provider, provider_ref, state, period_end) values ($1,$2,$3,$4,'active',$5) on conflict (user_id) do update set product=$2, provider=$3, provider_ref=$4, state='active', period_end=$5, cancel=false", [o.user_id, o.product, provider.name, ev.ref, ev.period_end]);
    } else if (ev.type === 'failed') await run("update orders set state='failed' where id=$1 and state='pending'", [o.id]);
    else if (ev.type === 'refunded') {
      await run("update orders set state='refunded' where id=$1", [o.id]);
      await revoke(run, first, `order:${o.id}`);
      await run("update subs set state='ended' where provider_ref=$1", [o.provider_ref]);
    }
  });
  return { ok: true };
}
hook.webhook = true;

/** 取消续费：已付的这一期照用到期 */
export async function cancel({ user, body }) {
  const s = await one("update subs set cancel=$2 where user_id=$1 and state='active' returning 1", [user.id, body.cancel !== false]);
  if (!s) throw new Oops(404, 'no_sub');
}
/** 模拟续费：真支付由平台自己扣款，这里定时补上，好把整条路走通 */
export async function renewals() {
  if (!testing) return;
  for (const s of await q("select * from subs where provider='mock' and state='active' and period_end < now() limit 50")) {
    const end = new Date(+s.period_end + PRODUCTS[s.product].days * 86400_000).toISOString();
    await emit(s.cancel ? { id: `end_${s.provider_ref}_${+s.period_end}`, type: 'ended', ref: s.provider_ref } : { id: `renew_${s.provider_ref}_${+s.period_end}`, type: 'renewed', ref: s.provider_ref, cents: PRODUCTS[s.product].cents, currency: CURRENCY, period_end: end });
  }
}
