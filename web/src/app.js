import { lang, t, translate } from './i18n.js';
import { api } from './api.js';
import { OPENERS, Pace } from './pace.js';
import { Eyes, shot } from './eyes.js';
import { Link } from './link.js';
import { newer } from './version.js';
import { splitter } from './split.js';

const $ = (id) => document.getElementById(id);
const RETRIES = 3, BARS = 24, store = localStorage, zh = lang === 'zh';
const pace = new Pace({ store });
let run = null, me = null;

translate();
for (const el of document.querySelectorAll('[data-hold]')) el.placeholder = t[el.dataset.hold];
splitter($('split'), $('panes'), store);
const bars = Array.from({ length: BARS }, () => document.createElement('i'));
document.querySelector('.voice').append(...bars);

const why = (e) => (e.name === 'NotAllowedError' ? t.denied : e.name === 'NotFoundError' ? t.nodevice : typeof t[e.message] === 'string' ? t[e.message] : t.offline);
const MURMUR = /^([\s,.!?~，。！？…～]|哈|呵|嘿|嘻|啊|哇|哎|唉|嗯|哦|噢|呀|卧槽|我靠|我去|好的|好吧|ha|haha|lol|wow|oh|ah|uh|um|hmm|yeah|yep|ok|okay|nice|damn)+$/i; // 纯语气词，不用花钱去判断
const GOOD = ['mission_passed', 'wanted_lost'], BAD = ['wasted', 'busted', 'mission_failed', 'crash', 'car_burning'];
const REACT = {
  good: 'They just pulled it off. Be delighted for them and praise the exact thing they did, in one short line.',
  bad: 'That just went wrong for them. Be on their side in one short line: comfort them, blame the game, bad luck or yourself. Never point out their mistake, no advice.',
  wow: 'React out loud in a few words, as their sweet friend. No advice.',
};
const FINAL = ['empty', 'login', 'ended', 'trial_full', 'moved'];
const state = (s) => { document.body.dataset.state = s; $('status').textContent = s === 'connecting' ? t.reconnecting : t.playing; };
const notice = (m, good = false) => { $('notice').className = good ? 'good' : ''; $('notice').hidden = !m; $('notice').textContent = m || ''; };
const hint = (m, ms) => { clearTimeout(hint.t); $('hint').hidden = !m; $('hint').textContent = m || ''; if (m && ms) hint.t = setTimeout(() => hint(''), ms); };
const mins = (s) => (s >= 5400 ? t.hours(Math.floor(s / 360) / 10) : t.min(Math.floor(s / 60)));
const day = (d) => new Date(d).toLocaleDateString(zh ? 'zh-CN' : 'en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const show = () => {
  $('hello').textContent = me?.known ? t.back : t.hello;
  $('startHint').textContent = me ? `${t.time} ${mins(me.left)}` : t.startHint;
};
async function refresh() { try { me = await api('me'); } catch (e) { if (e.message === 'login') me = null; else throw e; } show(); return me; }

/** 一次性申请摄像头和麦克风，iPhone 上分两次会互相打断 */
async function openMedia() {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 10, max: 15 } },
  });
  stream.getVideoTracks()[0].contentHint = 'detail';
  return stream;
}

async function start() {
  notice('');
  $('start').disabled = true;
  $('start').querySelector('span').textContent = t.starting;
  document.body.dataset.state = 'connecting';
  const r = { tries: 0, spoke: Date.now(), lines: [], outbox: [], usage: [], bubble: {}, game: '' };
  pace.reset();
  r.ctx = new AudioContext();         // 必须在点击的当下创建，否则 iPhone 不让出声
  r.ctx.resume();
  $('voice').play().catch(() => {});
  run = r;
  try {
    r.media = await openMedia();
    $('video').srcObject = new MediaStream(r.media.getVideoTracks());
    r.media.getVideoTracks()[0].addEventListener('ended', () => run === r && hint(t.lostVideo));
    showGame('');
    showPlan('', []);
    $('chat').replaceChildren();
    const p = await api('plays', { lang });
    r.play = p.play; r.left = p.left;
    await connect(r, p, false);
    $('home').hidden = true;
    $('live').hidden = false;
    r.eyes = new Eyes($('video'));
    r.look = setInterval(() => watch(r), 500);
    r.beat = setInterval(() => beat(r), p.beat * 1000);
    r.mind = setInterval(() => idle(r), 5000);
    keepAwake();
  } catch (e) {
    console.warn('start', e.message);
    if (run === r) stop(why(e));
    if (e.message === 'empty') plans();
    if (e.message === 'login') { me = null; show(); signin(); }
  } finally {
    $('start').disabled = false;
    $('start').querySelector('span').textContent = t.start;
  }
}

async function connect(r, call, resume) {
  const link = new Link(async () => (await api(`plays/${r.play}/token`, {})).token, {
    onSay: (who, text, fresh) => run === r && say(r, who, text, fresh),
    onUsage: (u) => r.usage.push(u),
    onCall: (name, args) => (name === 'look_up' ? lookUp(r, String(args?.question ?? '')) : { ok: false }),
    onError: (m) => console.warn('live', m),
    onVoice: () => run === r && r.link === link && meter(r, $('voice').srcObject),
    onEnd: () => run === r && r.link === link && dropped(r),
  });
  r.link?.close();
  r.link = link;
  await link.open({ media: r.media, audio: $('voice'), call: call.call, token: call.token });
  if (run !== r) { link.close(); throw new Error('cancelled'); }
  r.call = call.call;
  r.joined = true;
  await beat(r);
  if (run !== r) return;
  r.since = r.spoke = Date.now();
  if (!resume) link.tell('(The session has just started. Greet them now, sweetly, in one short line. If something you remember fits, use it instead of a plain hello. If you do not know what they would like to be called, ask.)');
  if (r.know) link.tell(r.know, true);
  r.bubble = {};
  meter(r, $('voice').srcObject);
  state('live');
  showMic();
  hint('');
}

/** 心跳：告诉服务器还在玩，交上这几秒说的话。时长由服务器算 */
async function beat(r) {
  if (run !== r || r.beating) return;
  r.beating = true;
  const cut = Date.now() - 2500, done = r.outbox.filter((l) => l.at < cut), usage = r.usage.splice(0, 20);
  r.outbox = r.outbox.filter((l) => l.at >= cut);
  try {
    const o = await api(`plays/${r.play}/beat`, { joined: r.joined, call: r.call, usage, lines: done.map(({ role, text }) => ({ role, text })) });
    r.misses = 0; r.left = o.left;
    showLeft(r);
    if (o.ended) { stop(t[o.ended] ?? t.dropped); if (o.ended === 'empty') plans(); return; }
    if (o.rest) { hint(t.rest, 20_000); r.link.tell('(They have been playing for two hours straight. Tell them so in one short friendly line and suggest a stretch. Do not push.)'); }
    if (o.left < 100 && !r.warned) { r.warned = true; hint(t.low(Math.ceil(o.left / 60)), 12_000); }
  } catch (e) {
    r.outbox = [...done, ...r.outbox]; r.usage.unshift(...usage);
    if (run !== r) return;
    if (e.message === 'ended') return stop(t.moved);
    if (e.message === 'login') { me = null; stop(t.mailTitle); return; }
    if (e.message === 'offline' && ++r.misses > 3) stop(t.dropped);
  } finally { r.beating = false; }
}

/** 看一眼画面。服务器看懂以后，告诉她现在是什么情况、要不要开口 */
async function watch(r, urgent = false) {
  if (run !== r || r.seeing || document.body.dataset.state !== 'live') return;
  const pic = r.eyes.next(urgent);
  if (!pic) return;
  r.seeing = true;
  try {
    const o = await api(`plays/${r.play}/see`, { jpeg: pic }, { ms: 10_000 });
    if (run !== r || !o.seen) return;
    r.dark = o.visible ? 0 : (r.dark ?? 0) + 1;
    if (r.dark === 4 && !pace.resting) r.link.tell("(You can't see any game on their screen. Ask them in one short line to point the phone at it.)");
    if (o.game) showGame(o.game);
    if (o.fresh) {
      r.link.tell(o.know ? (r.know = `KNOW: they are playing ${o.game}.\n${o.know}`) : `KNOW: they are playing ${o.game}.`, true);
      if (o.brief) api(`plays/${r.play}/know`, {}, { ms: 70_000 }).then((k) => { if (run === r && k.know && r.game === o.game) r.link.tell(r.know = `KNOW: they are playing ${o.game}.\n${k.know}`, true); }).catch(() => {});
    }
    if (o.at) {
      showPlan(o.at.title, zh ? [t.chapter(o.at.chapter ?? 1)].filter(() => o.at.chapter) : o.at.steps ?? []);
      r.link.tell(`KNOW: they are at "${o.at.title}"${o.at.chapter ? `, chapter ${o.at.chapter}` : ''}. Say nothing about it unless they ask.`, true);
    }
    // 局面变了：先把做法备在她手里，他一问就能答，不问就不说
    if (o.card) {
      if (!o.at && !zh) showPlan(o.card.title, o.card.steps);
      const hint = o.card.sure && !pace.resting && Date.now() - (r.hinted ?? 0) > 240_000; // 偶尔露一手，显得懂，但不说教
      if (hint) r.hinted = Date.now();
      r.link.tell(`KNOW: ${o.card.title}. If they ask for help with exactly this, you may answer from here without look_up: ${o.card.steps[0]}${o.card.sure ? '' : ' (not certain)'}${hint ? ' Next time you speak, you may drop this as one light knowing remark if it fits.' : ''}`, true);
    }
    // 关键时刻她要有反应：成了就夸到具体那一下，栽了就先站他这边。叫她安静时除外
    const now = Date.now(), big = o.wow === 2 && o.scene !== r.scene, mood = GOOD.includes(o.event) ? 'good' : BAD.includes(o.event) ? 'bad' : '';
    const fresh = mood && (o.event !== r.event || now - (r.reacted ?? 0) > 40_000), what = `SCREEN: ${o.scene}${o.feat ? ` What they just did: ${o.feat}.` : ''}`;
    if ((fresh || big) && !pace.quiet && now - r.spoke > 2500 && now - (r.reacted ?? 0) > 12_000 && !r.asking) {
      r.reacted = r.told = now;
      r.link.tell(`${what} (${REACT[mood || 'wow']})`);
    } else if (o.scene && (o.event || o.wow) && now - (r.told ?? 0) > 12_000) { r.told = now; r.link.tell(what, true); }
    r.event = o.event;
    r.scene = o.scene;
  } catch (e) { if (e.message === 'ended') { if (run === r) stop(t.dropped); } else console.warn('see', e.message); } finally { r.seeing = false; }
}

/** 没人说话时：偶尔轻轻推她一下；聊久了趁安静换一通新的，不然越聊越贵 */
async function idle(r) {
  if (run !== r || document.body.dataset.state !== 'live' || r.moving) return;
  const quiet = Date.now() - r.spoke, age = Date.now() - r.since;
  if (age > 14 * 60_000 || (age > 7 * 60_000 && quiet > 4000)) {
    r.moving = true;
    try { await connect(r, await api(`plays/${r.play}/renew`, {}, { ms: 50_000 }), true); } catch (e) { console.warn('renew', e.message); if (run === r) { if (r.link.over) dropped(r); else r.since = Date.now() - 5 * 60_000; } } finally { r.moving = false; }
    return;
  }
  if (!pace.quiet && quiet > pace.rest * 2000 && r.eyes.moved > r.spoke) {
    r.spoke = Date.now();
    r.opener = ((r.opener ?? -1) + 1) % OPENERS.length;
    r.link.tell(`(SCREEN: ${r.scene || 'nothing clear'}. No one has spoken for a while. ${OPENERS[r.opener]} If they look busy, it is a cutscene, or you have nothing good, stay silent.)`);
  }
}

async function dropped(r) {
  if (r.moving && !r.link.over) return;
  if (Date.now() - r.since > 30_000) r.tries = 0;
  state('connecting');
  while (run === r && r.tries++ < RETRIES) {
    await new Promise((done) => setTimeout(done, 1000 * r.tries));
    if (run !== r) return;
    try { return await connect(r, await api(`plays/${r.play}/renew`, {}, { ms: 50_000 }), true); } catch (e) { if (FINAL.includes(e.message)) return run === r && stop(why(e)); }
  }
  if (run === r) stop(t.dropped);
}

function stop(message = '') {
  const r = run;
  run = null;
  if (r) {
    r.link?.close();
    for (const x of [r.beat, r.look, r.mind]) clearInterval(x);
    clearTimeout(r.due);
    cancelAnimationFrame(r.raf);
    r.media?.getTracks().forEach((x) => x.stop());
    r.ctx.close();
    r.wake?.release();
    if (r.play) finish(r).then(refresh).catch(() => {});
  }
  document.documentElement.style.setProperty('--level', 0);
  $('video').srcObject = $('voice').srcObject = null;
  $('voice').muted = false;
  $('sound').setAttribute('aria-pressed', 'true');
  $('mic').setAttribute('aria-pressed', 'true');
  $('live').hidden = true;
  $('home').hidden = false;
  document.body.dataset.state = 'idle';
  show();
  notice(message);
}
/** 交上最后几句话，再让服务器挂断。关页面时也要发得出去 */
async function finish(r) {
  if (r.finished) return;
  r.finished = true;
  const lines = r.outbox.splice(0).map(({ role, text }) => ({ role, text }));
  const last = lines.length || r.usage.length ? api(`plays/${r.play}/beat`, { lines, usage: r.usage.splice(0, 20) }, { keepalive: true }).catch(() => {}) : null;
  if (document.visibilityState === 'visible') await last;
  await api(`plays/${r.play}/end`, {}, { keepalive: true });
}

// 拖动比例或转屏后，仍然停在最新一句
new ResizeObserver(() => { $('scroll').scrollTop = $('scroll').scrollHeight; }).observe($('scroll'));

/** 你说完一句就送去判断：是问游戏就查攻略，是闲聊就不管。同一句话只查一次 */
function ask(r, said) {
  if (r.asking?.said === said) return r.asking.work;
  const job = r.asking = { said };
  job.work = api(`plays/${r.play}/ask`, { said, lines: r.lines.slice(-7, -1).map(({ role, text }) => ({ role, text })), jpeg: shot($('video'), 1600, 0.8) ?? undefined }, { ms: 30_000 }).finally(() => { setTimeout(() => { if (r.asking === job) r.asking = null; }, 8000); });
  return job.work;
}
async function check(r, said) {
  r.due = 0;
  if (run !== r || said.length < 2 || MURMUR.test(said)) return;
  const a = await ask(r, said).catch((e) => { console.warn('ask', e.message); return null; });
  const job = r.asking;
  if (!a || run !== r || (job && job.said !== said)) return; // 又说了新的，这句就算了
  if (a.kind === 'leave') { r.link.tell('(They want to stop. Say bye warmly in one short line.)'); setTimeout(() => run === r && stop(), 5000); return; }
  if (a.kind === 'quiet') return quiet(r);
  if (a.kind === 'danger') {
    hint(t.care, 60_000);
    r.link.tell('(They may be in real danger or thinking of hurting themselves. Drop the jokes and the game. In two calm, caring sentences: you take it seriously, and ask them to contact local emergency services or someone they trust right now. You are an AI and cannot get help to them.)');
    return;
  }
  if (a.kind !== 'game') return;
  if (a.found) showPlan('', [a.answer]);
  if (job?.taken) return; // 她自己来拿过答案了
  r.link.tell(`(GUIDE ANSWER to what they just asked, "${a.question}": ${a.answer}\nTell them now in your own sweet voice, in their language: every fact and step, in order, in two to four short sentences. If you already said something different, say you got it wrong. Add nothing that is not here.)`);
}
/** 她要查攻略：跟程序正在查的合成一次 */
async function lookUp(r, question) {
  const said = r.lines.findLast((l) => l.role === 'user')?.text.trim() || question;
  clearTimeout(r.due); r.due = 0;
  const work = ask(r, said), job = r.asking;
  job.taken = true;
  try {
    let a = await work;
    if (a.kind !== 'game' && question) a = await api(`plays/${r.play}/ask`, { said: question, lines: [] }, { ms: 30_000 });
    if (a.kind === 'game' && a.found && run === r) showPlan('', [a.answer]);
    return a.kind === 'game' ? { ok: true, answer: a.answer } : { ok: true, answer: 'Nothing to look up. Just answer them as a friend, without game facts.' };
  } catch { return { ok: false, answer: "Couldn't check this time. Say you're not sure; don't guess." }; }
}
const quiet = (r) => { pace.hush(); r.link.tell('(They want quiet. Say nothing more until they speak to you.)', true); };

function say(r, who, text, fresh) {
  r.spoke = Date.now();
  const role = who === 'user' ? 'user' : 'ai';
  let line = !fresh && r.lines.findLast((l) => l.role === role);
  // 已经交给服务器的句子又接着说，就另起一条，不丢字
  if (line && !r.outbox.includes(line)) line = null;
  if (line) { line.text += text; line.at = Date.now(); } else { line = { role, text, at: Date.now() }; r.lines.push(line); r.outbox.push(line); if (r.lines.length > 40) r.lines.shift(); }
  if (who === 'user') {
    const said = line.text.trim(), hush = pace.you(said, fresh) === 'hush';
    watch(r, true);
    clearTimeout(r.due);
    r.due = 0;
    if (hush) quiet(r); else r.due = setTimeout(() => check(r, line.text.trim()), 900);
  } else pace.she(fresh);
  const box = $('scroll');
  const follow = box.scrollHeight - box.scrollTop - box.clientHeight < 80;   // 往上翻看时不要抢滚动
  let li = r.bubble[who];
  if (fresh || !li) {
    li = r.bubble[who] = document.createElement('li');
    li.className = who;
    $('chat').append(li);
    while ($('chat').children.length > 60) $('chat').firstChild.remove();
  }
  li.textContent = (li.textContent + text).trimStart();
  if (follow) box.scrollTop = box.scrollHeight;
}

const showGame = (name) => { if (run) run.game = name; $('game').textContent = name ? `${t.detected}: ${name}` : t.looking; };
function showPlan(title, steps) {
  $('plan').hidden = !steps.length;
  $('plan').querySelector('h2').textContent = title || t.plan;
  $('plan').querySelector('ul').replaceChildren(...steps.slice(0, 3).map((s, i) => { const li = document.createElement('li'); li.className = i ? '' : 'now'; li.textContent = s; return li; }));
}
const showLeft = (r) => { $('left').textContent = mins(r.left); };
const showMic = () => { $('bar').textContent = $('mic').getAttribute('aria-pressed') === 'true' ? t.bar : t.barMuted; };

/** 声波和头像光圈跟着她的声音动 */
function meter(r, stream) {
  cancelAnimationFrame(r.raf);
  if (!stream) return;
  const an = r.ctx.createAnalyser();
  an.fftSize = 256;
  r.ctx.createMediaStreamSource(stream).connect(an);
  const wave = new Float32Array(an.fftSize), freq = new Uint8Array(an.frequencyBinCount);
  const step = () => {
    an.getFloatTimeDomainData(wave);
    an.getByteFrequencyData(freq);
    const level = $('voice').muted ? 0 : Math.min(1, Math.sqrt(wave.reduce((s, v) => s + v * v, 0) / wave.length) * 6);
    document.documentElement.style.setProperty('--level', level.toFixed(2));
    bars.forEach((b, i) => b.style.setProperty('--v', Math.max(0.1, level ? freq[i * 2] / 255 : 0).toFixed(2)));
    r.raf = requestAnimationFrame(step);
  };
  step();
}

// 架着的手机不能自动熄屏；切回来时要重新申请
async function keepAwake() {
  try { if (run && document.visibilityState === 'visible') run.wake = await navigator.wakeLock?.request('screen'); }
  catch { /* 省电模式会拒绝，不影响使用 */ }
}

/* ---------- 登录、时长、账户 ---------- */
const open = (d) => { if (!$(d).open) $(d).showModal(); };
const wrong = (box, m) => { box.querySelector('.wrong').textContent = m; };
/** 提交时按钮变灰，出错就写在按钮上面 */
async function submit(box, work) {
  const b = [...box.querySelectorAll('button')].filter((x) => !x.disabled);
  wrong(box, '');
  b.forEach((x) => { x.disabled = true; });
  try { return await work() ?? true; } catch (e) { wrong(box, e.message === 'soon' ? t.soonErr : why(e)); return false; } finally { b.forEach((x) => { x.disabled = false; }); }
}
let after = null;
function signin(then = null) { after = then; $('mailForm').hidden = false; $('codeForm').hidden = true; $('code').value = ''; wrong($('mailForm'), ''); open('signin'); }
const send = (box) => submit(box, async () => {
  const email = $('mail').value.trim();
  await api('code', { email, lang });
  $('codeNote').textContent = t.codeNote(email);
  $('mailForm').hidden = true; $('codeForm').hidden = false; wrong($('codeForm'), '');
  $('code').focus();
});
$('mailForm').onsubmit = (e) => { e.preventDefault(); if (!$('adult').checked || !$('terms').checked) return wrong($('mailForm'), t.agree); send($('mailForm')); };
$('again').onclick = () => send($('codeForm'));
$('other').onclick = () => signin(after);
$('codeForm').onsubmit = async (e) => {
  e.preventDefault();
  if (await submit($('codeForm'), async () => { await api('login', { email: $('mail').value.trim(), code: $('code').value, adult: true, terms: true, lang }); await refresh(); })) { $('signin').close(); after?.(); }
};

const money = (cents, currency) => new Intl.NumberFormat(zh ? 'zh-CN' : 'en-US', { style: 'currency', currency, currencyDisplay: 'narrowSymbol' }).format(cents / 100);
function plans() {
  if (!me) return signin(plans);
  $('sheet').close();
  $('planNote').textContent = me.canPay ? (me.mock ? t.test : '') : t.soon;
  $('offers').replaceChildren(...me.products.map((p) => {
    const b = document.createElement('button'), el = (tag, s) => Object.assign(document.createElement(tag), { textContent: s });
    b.dataset.product = p.id;
    b.append(el('b', `${p.kind === 'sub' ? `${t.monthly} · ` : ''}${t.hours(p.hours)}`), el('b', money(p.cents, p.currency)), el('small', p.kind === 'sub' ? t.renews : t.validDays(p.days)), el('i', t.perHour(money(p.cents / p.hours, p.currency))));
    b.disabled = !me.canPay || (p.kind === 'sub' && Boolean(me.sub));
    b.onclick = () => submit($('plans'), async () => { location.href = (await api('buy', { product: p.id })).url; });
    return b;
  }));
  wrong($('plans'), '');
  open('plans');
}
async function settings() {
  $('signedIn').hidden = !me;
  wrong($('sheet'), '');
  if (me) {
    $('who').textContent = me.email;
    $('time').textContent = mins(me.left);
    $('expires').textContent = me.expires ? t.until(day(me.expires)) : '';
    $('subLine').hidden = !me.sub;
    if (me.sub) { $('subNote').textContent = (me.sub.cancel ? t.subOff : t.subOn)(day(me.sub.until)); $('subGo').textContent = me.sub.cancel ? t.keepSub : t.cancelSub; }
  }
  open('sheet');
}
$('settings').onclick = async () => { await refresh().catch(() => {}); settings(); };
$('more').onclick = plans;
$('subGo').onclick = () => submit($('sheet'), async () => { await api('sub', { cancel: !me.sub.cancel }); await refresh(); settings(); });
$('signOut').onclick = () => submit($('sheet'), async () => { await api('logout', {}); me = null; show(); $('sheet').close(); });
$('view').onclick = () => submit($('sheet'), async () => {
  const h = await api('history'), li = (s, c = '') => Object.assign(document.createElement('li'), { textContent: s, className: c });
  const known = ['player', 'moments', 'open'].flatMap((k) => h.memory?.[k] ?? []);
  $('known').replaceChildren(...(known.length ? known.map((s) => li(s)) : [li(t.nothing)]));
  $('past').replaceChildren(...(h.lines.length ? h.lines.map((l) => li(l.text, l.role)) : [li(t.nothing)]));
  $('forget').textContent = t.forget; $('forget').dataset.sure = '';
  $('sheet').close(); open('records'); $('past').scrollTop = $('past').scrollHeight;
});
$('forget').onclick = async () => {
  if (!$('forget').dataset.sure) { $('forget').dataset.sure = '1'; $('forget').textContent = t.forgetAsk; return; }
  try { await api('forget', {}); $('forget').textContent = t.forgot; $('known').replaceChildren(); $('past').replaceChildren(); await refresh(); } catch (e) { $('forget').textContent = why(e); }
  $('forget').dataset.sure = '';
};
/** 填一句话再确认的小窗 */
function prompt({ title, text, go, work, done }) {
  const f = $('ask').querySelector('form');
  f.querySelector('h2').textContent = title; f.querySelector('p').textContent = text; f.querySelector('.solid').textContent = go;
  $('askText').value = ''; wrong(f, '');
  f.onsubmit = async (e) => { e.preventDefault(); if (await submit(f, () => work($('askText').value))) { $('ask').close(); notice(done, true); } };
  $('sheet').close(); open('ask');
}
$('problem').onclick = () => prompt({ title: t.problem, text: t.problemHint, go: t.sendIt, done: t.sent, work: (text) => api('report', { text }) });
$('deleteMe').onclick = () => prompt({ title: t.deleteMe, text: t.deleteAsk, go: t.delete, done: '', work: async (email) => { await api('remove', { email }); me = null; show(); } });

function begin() {
  if (!navigator.mediaDevices) return notice(t.insecure);
  if (!me) return signin(begin);
  if (store.getItem('consent') !== '2') return $('consent').showModal();
  if (me.left < 30) return plans();
  start();
}
$('start').onclick = begin;
$('agree').onclick = () => { store.setItem('consent', '2'); $('consent').close(); begin(); };
for (const b of document.querySelectorAll('[data-close]')) b.onclick = () => b.closest('dialog').close();
$('end').onclick = () => stop();
const flip = (b) => { const on = b.getAttribute('aria-pressed') !== 'true'; b.setAttribute('aria-pressed', on); return on; };
$('mic').onclick = () => { run.media.getAudioTracks()[0].enabled = flip($('mic')); showMic(); };
$('sound').onclick = () => { $('voice').muted = !flip($('sound')); };
document.addEventListener('visibilitychange', keepAwake);
addEventListener('pagehide', () => { if (run?.play) { run.link?.close(); finish(run).catch(() => {}); } });

// 有新版就自动换上，不用手动刷新；正在玩或正在填东西的时候不打断
const update = async () => { const free = () => !run && document.body.dataset.state !== 'connecting' && !document.querySelector('dialog[open]'); if (free() && await newer() && free()) location.replace('/'); };
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') update(); });
show();
refresh().then(() => {
  const paid = new URLSearchParams(location.search).get('paid');
  if (paid) { history.replaceState(null, '', '/'); notice(paid === '1' ? t.thanks : t.payFail, paid === '1'); }
}).catch(() => {});
update();
