import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { config, TRIAL } from './config.js';
import { one, q, tx } from './db.js';
import { limit, Oops } from './http.js';

const DAYS = 60, NAME = config.prod ? '__Host-gm' : 'gm';
export const sign = (what, s) => createHmac('sha256', config.secret).update(`${what}:${s}`).digest('hex');
const same = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const clean = (s) => { const m = String(s ?? '').trim().toLowerCase(); if (m.length > 200 || !/^[^\s@<>",;:\\]+@[^\s@<>",;:\\]+\.[a-z0-9-]{2,}$/.test(m)) throw new Oops(400, 'email'); return m; };
/** 同一个邮箱的别名写法（加号、Gmail 的点）只算一个，免得反复领试用 */
export const root = (mail) => { let [n, d] = mail.split('@'); n = n.split('+')[0]; if (d === 'googlemail.com') d = 'gmail.com'; if (d === 'gmail.com') n = n.replaceAll('.', ''); return `${n}@${d}`; };
const cookie = (v, age) => `${NAME}=${v}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${config.prod ? '; Secure' : ''}`;

export const outbox = []; // 本机测试时，验证码写在这里
async function mail(to, code, zh) {
  if (!config.mailKey) { if (config.prod) throw new Error('mail'); outbox.push({ to, code }); if (outbox.length > 50) outbox.shift(); console.log(`[local test] login code for ${to}: ${code}`); return; }
  const r = await fetch('https://api.resend.com/emails', { method: 'POST', signal: AbortSignal.timeout(10_000), headers: { authorization: `Bearer ${config.mailKey}`, 'content-type': 'application/json' }, body: JSON.stringify({ from: config.mailFrom, to: [to], subject: zh ? `${code} 是你的 GameMate 登录码` : `${code} is your GameMate code`, text: zh ? `登录码：${code}\n10 分钟内有效。不是你本人操作的话，忽略这封邮件就好。` : `Your code: ${code}\nIt works for 10 minutes. If this wasn't you, ignore this email.` }) });
  if (!r.ok) { console.error('mail', r.status); throw new Oops(502, 'mail'); }
}

export async function sendCode({ body, ip }) {
  const email = clean(body.email);
  await limit(`code-ip:${sign('ip', ip)}`, 20, 3600);
  await limit(`code:${sign('mail', email)}`, 5, 3600);
  const last = await one("select 1 from codes where email=$1 and sent_at > now() - interval '40 seconds'", [email]);
  if (last) throw new Oops(429, 'slow_down');
  const fixed = !config.mailKey && config.testerCode && config.testers.includes(email); // 内测：还没接邮件，名单里的人用固定码
  const code = fixed ? config.testerCode : String(randomInt(1_000_000)).padStart(6, '0');
  await q("insert into codes values ($1,$2,0,now(),now() + interval '10 minutes') on conflict (email) do update set hash=$2, tries=0, sent_at=now(), expires_at=now() + interval '10 minutes'", [email, sign('code', `${email}:${code}`)]);
  if (!fixed) await mail(email, code, body.lang === 'zh');
  return { ok: true };
}

export async function login(ctx) {
  const { body, ip } = ctx, email = clean(body.email), code = String(body.code ?? '').replace(/\D/g, '');
  await limit(`login-ip:${sign('ip', ip)}`, 60, 3600);
  if (body.adult !== true || body.terms !== true) throw new Oops(400, 'agree');
  const c = await one('update codes set tries = tries + 1 where email=$1 and expires_at > now() returning hash, tries', [email]);
  if (!c || c.tries > 5 || !same(c.hash, sign('code', `${email}:${code}`))) throw new Oops(400, 'code');
  const token = randomBytes(32).toString('base64url');
  const user = await tx(async (run, first) => {
    if (!await first('delete from codes where email=$1 and hash=$2 returning 1', [email, c.hash])) throw new Oops(400, 'code'); // 一个码只能用一次
    let u = await first('select id from users where email=$1', [email]);
    if (!u) {
      u = await first('insert into users (email, lang, adult_at, terms_at, terms_version) values ($1,$2,now(),now(),$3) on conflict (email) do update set lang=$2 returning id', [email, body.lang === 'zh' ? 'zh' : 'en', config.termsVersion]);
      const fresh = await first('insert into trials (hash) values ($1) on conflict do nothing returning 1', [sign('trial', root(email))]);
      if (fresh) {
        const g = await first("insert into grants (user_id, source, ref, seconds, left_seconds, expires_at) values ($1,'trial',$2,$3,$3,now() + $4 * interval '1 day') returning id", [u.id, `trial:${u.id}`, TRIAL.seconds, TRIAL.days]);
        await run("insert into ledger (user_id, grant_id, seconds, reason) values ($1,$2,$3,'trial')", [u.id, g.id, TRIAL.seconds]);
      }
    }
    await run("insert into logins (hash, user_id, expires_at) values ($1,$2,now() + $3 * interval '1 day')", [sign('login', token), u.id, DAYS]);
    return u;
  });
  ctx.headers['set-cookie'] = cookie(token, DAYS * 86400);
  return { ok: true, id: user.id };
}
const read = (req) => (req.headers.cookie ?? '').split(/;\s*/).find((c) => c.startsWith(`${NAME}=`))?.slice(NAME.length + 1);
export async function who(req) {
  const t = read(req);
  if (!t) return null;
  const u = await one('select u.* from logins l join users u on u.id = l.user_id where l.hash=$1 and l.expires_at > now()', [sign('login', t)]);
  if (u) Object.assign(u, { admin: config.admins.includes(u.email), tester: u.tester || config.testers.includes(u.email) || config.testers.includes('*') });
  return u;
}
export async function logout(ctx) {
  await q('delete from logins where hash=$1', [sign('login', read(ctx.req) ?? '')]);
  ctx.headers['set-cookie'] = cookie('', 0);
}
export const bye = (ctx) => { ctx.headers['set-cookie'] = cookie('', 0); };
