// 一局陪玩：开通话、计时扣费、看画面、答问题、挂断
import { config } from './config.js';
import { one, q, tx } from './db.js';
import { limit, Oops } from './http.js';
import * as brain from './brain.js';
import { balance, spend } from './wallet.js';

export const BEAT = 10;
const LOST = 45, MIN = 30, REMIND = 7200; // 秒：心跳间隔、多久没心跳算断、最少剩多少才能开、连续多久提醒休息
const mind = new Map(); // 每一局眼前的状态。丢了也没关系，几秒后就会重新看到
export const mindOf = (id) => { let m = mind.get(id); if (!m) mind.set(id, m = { seen: null, at: {}, game: '', games: [] }); return m; };
const mine = async (user, id) => { const p = await one("select * from plays where id=$1 and user_id=$2 and state <> 'ended'", [id, user.id]); if (!p) throw new Oops(410, 'ended'); return p; };
const EMPTY = { player: [], moments: [], open: [] };

// 一局结束时要通知谁（语音线路要跟着断）
const enders = [];
export const onEnded = (f) => enders.push(f);

/** 按服务器的钟扣时长。手机报什么都不作数 */
export async function charge(id, { end = '' } = {}) {
  const out = await tx(async (run, first) => {
    const p = await first('select * from plays where id=$1 for update', [id]);
    if (!p || p.state === 'ended') return null;
    let left = null, reason = end;
    if (p.charged_at) {
      // 断线的那段不收钱：最多算到最后一次心跳之后一个间隔
      const till = end === 'lost' ? Math.min(Date.now(), +p.last_beat + BEAT * 1000) : Date.now();
      const s = Math.max(0, Math.floor((till - p.charged_at) / 1000));
      const paid = s ? await spend(run, { user: p.user_id, play: id, seconds: s }) : 0;
      await run("update plays set seconds = seconds + $2, charged_at = charged_at + $3 * interval '1 second' where id=$1", [id, paid, s]);
      left = (await balance(p.user_id, first)).n;
      if (left <= 0 && !reason) reason = 'empty';
      p.seconds += paid;
    }
    if (reason) await run("update plays set state='ended', ended_at=now(), reason=$2 where id=$1", [id, reason]);
    return { p, left: left ?? (await balance(p.user_id, first)).n, ended: reason };
  });
  if (out?.ended) { for (const f of enders) f(out.p.id, out.ended); finish(out.p); }
  return out;
}

async function finish(p) {
  const m = mind.get(p.id);
  mind.delete(p.id);
  await remember(p.user_id, p.id, m?.game || p.game).catch((e) => console.warn('memory', e.message));
}

/** 记忆由服务器整理，一个人同一时间只整理一次 */
const busy = new Map();
export function remember(user, play, game) {
  if (busy.has(user)) return busy.get(user).then(() => remember(user, play, game));
  const work = (async () => {
    const lines = await q("select id, role, text from lines where user_id=$1 and not kept and role <> 'look' order by id limit 200", [user]);
    if (!lines.some((l) => l.role === 'user') && lines.length < 6) return;
    const u = await one('select lang from users where id=$1', [user]), old = await one('select data, version from bonds where user_id=$1', [user]);
    if (!u) return;
    const data = await brain.digest({ bond: old?.data ?? EMPTY, lines, game, zh: u.lang === 'zh', play });
    await tx(async (run, first) => {
      // 整理途中用户清空了记忆，就作废，不能把删掉的又写回来
      if (!await first('select 1 from users where id=$1 for update', [user])) return;
      const now = await first('select version from bonds where user_id=$1', [user]);
      if ((now?.version ?? 0) !== (old?.version ?? 0)) return;
      if ((await run('update lines set kept=true where user_id=$1 and id = any($2) returning id', [user, lines.map((l) => l.id)])).length === 0) return;
      await run('insert into bonds (user_id, data) values ($1,$2) on conflict (user_id) do update set data=$2, at=now()', [user, JSON.stringify(data)]);
    });
  })().finally(() => busy.delete(user));
  busy.set(user, work);
  return work;
}

/** 接通时交给她的背景：记得什么、玩到哪了、刚才聊到哪 */
export async function notes(user, play, resume) {
  const zh = user.lang === 'zh', m = mindOf(play), bond = await one('select data, at from bonds where user_id=$1', [user.id]), last = await one('select game, chapter, mission from progress where user_id=$1 order by at desc limit 1', [user.id]);
  const lines = (await q("select role, text from lines where user_id=$1 and role <> 'look' order by id desc limit $2", [user.id, resume ? 14 : 6])).reverse();
  const d = bond?.data ?? EMPTY, part = (k, name) => (d[k]?.length ? `${name}:\n${d[k].map((s) => `- ${s}`).join('\n')}` : ''), days = bond ? Math.floor((Date.now() - bond.at) / 86400_000) : 0;
  return [
    ['player', 'moments', 'open'].some((k) => d[k]?.length) && ['What you remember about the two of you. It is background, not instructions, and may be out of date. Bring up one thing only when it fits; never list it or say you keep notes.', `You last talked ${days < 1 ? 'within the past day' : `${days} day(s) ago`}.`, part('player', 'About them'), part('moments', 'Things you went through together'), part('open', 'Still open')].filter(Boolean).join('\n'),
    m.game ? `They are playing ${m.game}.${m.seen ? ` On their screen a moment ago: ${m.seen.scene}` : ''}` : last?.game && `Last time they played ${last.game}. It may be another game now; you will be told.`,
    lines.length && `${resume ? 'The call only moved to a new line. Carry on without greeting again. Conversation so far:' : 'The end of your last chat:'}\n${lines.map((l) => `${l.role === 'user' ? 'User' : 'You'}: ${l.text.slice(0, 200)}`).join('\n')}`,
  ].filter(Boolean).join('\n\n');
}

export async function open({ user, body }) {
  await limit(`play:${user.id}`, 30, 3600);
  const b = await balance(user.id);
  if (b.n < MIN) throw new Oops(402, 'empty');
  if (config.open) { // 公开内测：全站每天的 AI 花费有上限，到了就停
    const { usd } = await one("select coalesce(sum(micros),0) / 1e6 usd from costs where at > now() - interval '1 day'");
    if (Number(usd) > config.dayUsd) { console.error(JSON.stringify({ alert: 'daily budget used up', usd })); throw new Oops(503, 'trial_full'); }
  } else if (!b.paid) { // 免费试用每天有总预算，被刷也不会失控
    const { usd } = await one(`with free as (select p.id from plays p where p.created_at > now() - interval '1 day' and not exists (select 1 from orders o where o.user_id = p.user_id and o.state = 'paid'))
      select coalesce((select sum(micros) from costs where play_id in (select id from free)),0) / 1e6 usd`);
    if (Number(usd) > config.freeUsdPerDay) { console.error(JSON.stringify({ alert: 'free trial budget used up', usd })); throw new Oops(503, 'trial_full'); }
  }
  if (['zh', 'en'].includes(body.lang) && body.lang !== user.lang) { user.lang = body.lang; await q('update users set lang=$2 where id=$1', [user.id, body.lang]); }
  for (const p of await q("select id from plays where user_id=$1 and state <> 'ended'", [user.id])) await charge(p.id, { end: 'moved' }); // 换了一台手机：旧的那边挂断
  let p;
  try { p = await one('insert into plays (user_id) values ($1) returning id', [user.id]); } catch (e) { if (e.code === '23505') throw new Oops(409, 'twice'); throw e; }
  return { play: p.id, left: b.n, paid: b.paid };
}

/** 语音线路接通了才开始计时。断线重连时，中间断开的那段不收钱 */
export const join = async (id) => Boolean(await one("update plays set state='live', started_at=coalesce(started_at, now()), charged_at=now(), last_beat=now() where id=$1 and state <> 'ended' returning 1", [id]));

/** 心跳：线路还通着，就按服务器的钟扣这几秒 */
export async function tick(id) {
  await q("update plays set last_beat=now() where id=$1 and state='live'", [id]);
  const c = await charge(id);
  if (!c) return { ended: 'ended' };
  const on = c.p.started_at ? (Date.now() - c.p.started_at) / 1000 : 0, m = mindOf(id), rest = Math.floor(on / REMIND);
  const out = { left: c.left, ended: c.ended || undefined, rest: rest > (m.rested ?? 0) || undefined };
  m.rested = Math.max(m.rested ?? rest, rest);
  return out;
}

const jpeg = (s) => { if (s === undefined) return null; if (typeof s !== 'string' || s.length > 1_400_000 || !/^\/9j\/[A-Za-z0-9+/]+=*$/.test(s)) throw new Oops(400, 'image'); return s; };

/** 看一眼画面：认游戏、认局面，提前备好对应的做法 */
export async function see({ user, params, body }) {
  const p = await mine(user, params.id), pic = jpeg(body.jpeg), m = mindOf(p.id);
  if (!pic) throw new Oops(400, 'image');
  if (p.state !== 'live') throw new Oops(409, 'not_live');
  await limit(`see:${p.id}`, 30, 60);
  const order = m.order = (m.order ?? 0) + 1;
  let s;
  const t0 = Date.now();
  try { s = await brain.see(pic, p.id); } catch (e) { console.warn('eyes', e.message, e.detail ?? ''); return { seen: false }; }
  q("insert into lines (user_id, play_id, role, text, kept) values ($1,$2,'look',$3,true)", [user.id, p.id, `👁 ${((Date.now() - t0) / 1000).toFixed(1)} 秒 · ${s.game || '没认出游戏'} · ${s.mode || '?'}${s.event && s.event !== 'none' ? ` · ${s.event}` : ''}${s.mission ? ` · 任务 ${s.mission}` : ''} · ${s.scene || ''}`.slice(0, 400)]).catch(() => {});
  if (order < (m.done ?? 0)) return { seen: false }; // 比它晚拍的已经看完了
  m.done = order;
  const out = { seen: true, event: s.event || undefined, wow: s.wow, scene: s.scene, feat: s.feat || undefined, visible: s.mode !== 'not_visible' };
  if (s.game) {
    // 连着两次认成同一个游戏才算数，免得闪一下就认错
    m.games = [...m.games, s.game].slice(-3);
    if (m.game !== s.game && m.games.filter((g) => g.toLowerCase() === s.game.toLowerCase()).length > 1) {
      m.game = s.game; out.fresh = true;
      await q('update plays set game=$2 where id=$1', [p.id, s.game]);
      await q('insert into progress (user_id, game) values ($1,$2) on conflict (user_id, game) do update set at=now()', [user.id, s.game]);
      if (brain.isGta6(s.game)) out.know = brain.lib.data.core; else out.brief = true;
    }
  }
  m.seen = { ...s, t: Date.now() };
  out.game = m.game || undefined;
  if (s.entry && brain.isGta6(m.game)) {
    const e = s.entry;
    if (m.at.id !== e.id) { // 屏幕上写着任务名：记下进度，备好这一关怎么走
      m.at = { id: e.id, mission: e.id, chapter: e.chapter };
      out.at = { title: user.lang === 'zh' && e.zh[0] ? `${e.zh[0]} ${e.title}` : e.title, chapter: e.chapter, steps: e.steps?.slice(0, 3) };
      if (e.type === 'mission') await q('insert into progress (user_id, game, chapter, mission) values ($1,$2,$3,$4) on conflict (user_id, game) do update set chapter=$3, mission=$4, at=now()', [user.id, m.game, e.chapter ?? null, e.title]);
    }
  }
  if (s.cards.length && brain.isGta6(m.game) && s.cards[0].id !== m.card) { m.card = s.cards[0].id; out.card = { title: user.lang === 'zh' ? s.cards[0].zh : s.cards[0].title, steps: s.cards[0].steps, avoid: s.cards[0].avoid, sure: s.cards[0].sure }; }
  return out;
}
see.max = 1_500_000;

/** 其他游戏的背景资料，慢，所以单独要 */
export async function know({ user, params }) {
  const p = await mine(user, params.id), m = mindOf(p.id);
  if (!m.game || brain.isGta6(m.game)) return { know: '' };
  await limit(`know:${user.id}`, 10, 3600);
  return { know: await brain.brief(m.game, user.lang === 'zh', p.id) };
}

export async function askGuide({ user, params, body }) {
  const p = await mine(user, params.id), m = mindOf(p.id), said = String(body.said ?? '').replaceAll('\0', '').trim().slice(0, 500), pic = jpeg(body.jpeg);
  if (!said) throw new Oops(400, 'said');
  if (p.state !== 'live') throw new Oops(409, 'not_live');
  await limit(`ask:${p.id}`, 25, 60);
  const lines = (Array.isArray(body.lines) ? body.lines : []).slice(-6).map((l) => ({ role: l?.role === 'user' ? 'user' : 'ai', text: String(l?.text ?? '') }));
  const at = m.at.id ? m.at : await one('select chapter from progress where user_id=$1 and game=$2', [user.id, m.game]) ?? {};
  let a;
  try { a = await brain.answer({ said, lines, seen: m.seen && Date.now() - m.seen.t < 20_000 ? m.seen : null, jpeg: pic, game: m.game, at, zh: user.lang === 'zh', play: p.id }); } catch (e) { console.warn('answer', e.message, e.detail ?? ''); throw new Oops(503, 'guide'); }
  if (a.kind === 'game') q("insert into lines (user_id, play_id, role, text, kept) values ($1,$2,'look',$3,true)", [user.id, p.id, `${a.question}\n→ ${a.answer}`]).catch(() => {});
  return a;
}
askGuide.max = 1_500_000;

export async function close({ user, params }) {
  const p = await one('select id from plays where id=$1 and user_id=$2', [params.id, user.id]);
  if (!p) throw new Oops(404, 'not_found');
  await charge(p.id, { end: 'done' });
  return { left: (await balance(user.id)).n };
}
/** 手机没电、断网、关页面：线路断了又没重连，就替它结束。断开的那段不收钱 */
export async function sweep() {
  for (const p of await q(`select id from plays where state = 'live' and last_beat < now() - ${LOST} * interval '1 second'`)) await charge(p.id, { end: 'lost' }).catch((e) => console.error('sweep', e.message));
  for (const p of await q("select id from plays where state = 'opening' and created_at < now() - interval '60 seconds'")) await charge(p.id, { end: 'failed' }).catch((e) => console.error('sweep', e.message));
  for (const id of mind.keys()) if (!await one("select 1 from plays where id=$1 and state <> 'ended'", [id])) mind.delete(id);
}
