import { lang, t, translate } from './i18n.js';
import { google } from './google.js';
import { Bond, OPENERS, Pace } from './bond.js';
import { Eyes } from './eyes.js';
import { Guide } from './guide.js';
import { Link } from './link.js';
import { Memory } from './memory.js';
import { mine, newer } from './version.js';
import { splitter } from './split.js';

const $ = (id) => document.getElementById(id);
const RETRIES = 3;
const BARS = 24;
const store = localStorage;
const memory = new Memory(store);
memory.zh = lang === 'zh';
const api = google({ store });
const bond = new Bond({ api, store, memory });
const pace = new Pace({ store });
let run = null;

translate();
splitter($('split'), $('panes'), store);
const bars = Array.from({ length: BARS }, () => document.createElement('i'));
document.querySelector('.voice').append(...bars);

const FINAL = ['key', 'quota', 'region', 'google'];   // 重试也没用
const why = (e) => (FINAL.includes(e.message) || e.message === 'rtc' ? [t[e.message], e.detail?.slice(0, 160)].filter(Boolean).join('\n')
  : e.name === 'NotAllowedError' ? t.denied : e.name === 'NotFoundError' ? t.nodevice : t.offline);
const state = (s) => { document.body.dataset.state = s; $('status').textContent = s === 'connecting' ? t.reconnecting : t.playing; };
const notice = (m) => { $('notice').hidden = !m; $('notice').textContent = m || ''; };
const hint = (m) => { $('hint').hidden = !m; $('hint').textContent = m || ''; };
const greet = () => { $('hello').textContent = memory.empty ? t.hello : t.back; };

/** 一次性申请摄像头和麦克风，iPhone 上分两次会互相打断。画面直接发给 Google */
async function openMedia(sharp) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    video: { facingMode: 'environment', width: { ideal: sharp ? 1920 : 1280 }, height: { ideal: sharp ? 1080 : 720 }, frameRate: { ideal: 10, max: 15 } },
  });
  stream.getVideoTracks()[0].contentHint = 'detail';   // 宁可掉帧也要文字清楚
  return stream;
}

async function start() {
  notice('');
  $('start').disabled = true;
  $('start').querySelector('span').textContent = t.starting;
  document.body.dataset.state = 'connecting';
  const r = { tries: 0, spoke: Date.now(), cheap: api.model === 'live1' };
  api.begin();
  pace.reset();
  r.digested = Date.now();
  r.ctx = new AudioContext();         // 必须在点击的当下创建，否则 iPhone 不让出声
  r.ctx.resume();
  $('voice').play().catch(() => {});
  try {
    r.media = await openMedia(r.cheap);
    run = r;
    $('video').srcObject = new MediaStream(r.media.getVideoTracks());
    r.media.getVideoTracks()[0].addEventListener('ended', () => run === r && hint(t.lostVideo));
    r.guide = new Guide({ api, store, zh: lang === 'zh', lines: () => memory.recent(), frame: () => run === r && snap(), onGame: (g) => run === r && showGame(g) });
    showGame('');
    showPlan([]);
    $('chat').replaceChildren();
    await connect(r, false);
    $('home').hidden = true;
    $('live').hidden = false;
    r.clock = setInterval(() => showLeft(r), 1000);
    r.bill = setInterval(() => bill(r), 5000);
    if (r.cheap) { r.eyes = new Eyes($('video')); r.look = setInterval(() => resting(r) || r.link.look(r.eyes.next()), 500); }
    keepAwake();
    learn(r);
  } catch (e) {
    console.error(e);
    stop(why(e));
    if (e.message === 'key' || e.message === 'quota') askCode();
  } finally {
    $('start').disabled = false;
    $('start').querySelector('span').textContent = t.start;
  }
}

async function connect(r, resume) {
  const link = new Link(api, {
    onSay: (who, text, fresh) => run === r && say(r, who, text, fresh),
    onPanel: (p) => { if (run === r) { showGame(r.guide.game || p.game); showPlan(p.steps); } },
    onCall: async (name, args) => {
      if (name !== 'look_up') return r.guide.call(name, args);
      const said = memory.last('user');
      if (r.found?.said === said) return { ok: true, answer: r.found.answer }; // 这句话刚查过
      r.asked = said;
      if (r.due) check(r, said); // 她抢先要查，程序就不再等，马上开始
      const shared = r.guide.pending, out = await r.guide.call(name, args);
      if (!shared) memory.looked(String(args?.question ?? ''), out.answer);
      return out;
    },
    onError: (m) => console.warn('live', m),
    onVoice: () => run === r && r.link === link && meter(r, $('voice').srcObject),
    onEnd: () => run === r && r.link === link && ended(r),
  });
  r.link?.close();
  r.link = link;
  await link.open({ media: r.media, audio: $('voice'), stills: r.cheap, zh: lang === 'zh', history: memory.recent(), resume, notes: [bond.opening, r.guide.opening].filter(Boolean).join('\n\n') });
  if (run !== r) { link.close(); throw new Error('cancelled'); }
  hint('');
  r.since = r.spoke = Date.now();
  if (r.cheap && !resume) link.tell('(The session has just started. Greet them now in one short line. If something you remember fits, use it instead of a plain hello.)');
  r.bubble = {};
  meter(r, $('voice').srcObject);
  state('live');
  showMic();
  showLeft(r);
}

/** 开局就自己认游戏、备资料，之后隔一阵看看有没有换游戏。资料没被取走时，趁没人说话重接一次，让她带着资料回来 */
async function learn(r) {
  await new Promise((done) => setTimeout(done, 2500));
  while (run === r) {
    if (!r.guide.game) await r.guide.study().catch((e) => console.warn('guide', e.message, e.detail ?? ''));
    if (r.cheap) {
      const quiet = Date.now() - r.spoke, age = Date.now() - r.since;
      const notes = document.body.dataset.state === 'live' && r.guide.take();
      if (notes) r.link.tell(notes, true);
      // 太久没人说话而画面在动，轻轻推她一下
      if (!pace.quiet && quiet > pace.rest * 2000 && r.eyes?.moved > r.spoke) {
        r.spoke = Date.now();
        r.opener = ((r.opener ?? -1) + 1) % OPENERS.length;
        r.link.look(r.eyes.next(true));
        r.link.tell(`(No one has spoken for a while. ${OPENERS[r.opener]} If they look busy, it is a cutscene, or you have nothing good, stay silent.)`);
      }
      // 聊得越久，每句话要带的上文越长越贵。隔 8 分钟趁安静换一通新的，记忆和攻略都带过去
      if (age > 14 * 60_000 || (age > 8 * 60_000 && quiet > 4000)) await bond.digest(r.guide.game).then(() => run === r && connect(r, true)).catch(() => run === r && r.link.over && ended(r));
    } else if (r.guide.undelivered) r.waiting = (r.waiting ?? 0) + 1; else r.waiting = 0;
    if (r.waiting > 2 && document.body.dataset.state === 'live' && Date.now() - r.spoke > 4000) {
      r.waiting = 0;
      await connect(r, true).catch(() => run === r && r.link.over && ended(r));
    }
    if (Date.now() - r.digested > 6 * 60_000) { r.digested = Date.now(); bond.digest(r.guide.game); }
    await new Promise((done) => setTimeout(done, 5000));
  }
}

/** 当前画面的一张清晰截图 */
function snap() {
  const v = $('video');
  if (!v.videoWidth) return null;
  const c = document.createElement('canvas'), k = Math.min(1, 1920 / Math.max(v.videoWidth, v.videoHeight));
  c.width = v.videoWidth * k; c.height = v.videoHeight * k;
  c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.85).split(',')[1];
}

/** 边聊边记账，预算用完就挂断 */
function bill(r) {
  if (run !== r) return;
  r.link.tick();
}

async function ended(r) {
  memory.save();
  if (Date.now() - r.since > 30_000) r.tries = 0;
  state('connecting');
  while (run === r && r.tries++ < RETRIES) {
    await new Promise((done) => setTimeout(done, 1000 * r.tries));
    if (run !== r) return;
    try { return await connect(r, true); } catch (e) {
      if (FINAL.includes(e.message)) return run === r && stop(why(e));
    }
  }
  if (run === r) stop(t.dropped);
}

function stop(message = '') {
  const r = run;
  run = null;
  if (r) {
    r.link?.close();
    clearInterval(r.clock);
    clearInterval(r.bill);
    clearInterval(r.look);
    clearTimeout(r.due);
    cancelAnimationFrame(r.raf);
    r.media?.getTracks().forEach((x) => x.stop());
    r.ctx.close();
    r.wake?.release();
  }
  memory.save();
  if (r?.guide) bond.digest(r.guide.game, true);
  document.documentElement.style.setProperty('--level', 0);
  $('video').srcObject = $('voice').srcObject = null;
  $('voice').muted = false;
  $('sound').setAttribute('aria-pressed', 'true');
  $('mic').setAttribute('aria-pressed', 'true');
  $('live').hidden = true;
  $('home').hidden = false;
  document.body.dataset.state = 'idle';
  greet();
  notice(message);
}

// 拖动比例或转屏后，仍然停在最新一句
new ResizeObserver(() => { $('scroll').scrollTop = $('scroll').scrollHeight; }).observe($('scroll'));

/** 她主动说过一句后歇一阵不看新画面，也就不会接着念叨；歇多久由 Pace 看你的反应定 */
const resting = (r) => pace.quiet || r.checking || (Date.now() - r.since > 20_000 && pace.resting);

/** 你说完一句，程序就去查；她自己也调了 look_up 的话，答案由那边带回，不再重复递 */
async function check(r, said) {
  clearTimeout(r.due);
  r.due = 0;
  if (run !== r || said.length < 2) return;
  const turn = r.checking = {};
  try {
    const found = await r.guide.hear(said);
    if (!found || run !== r || r.checking !== turn) return;
    memory.looked(found.question, found.answer);
    r.found = { said, answer: found.answer };
    if (r.asked === said) return;
    r.link.tell(`(GUIDE ANSWER to what they just asked, "${found.question}": ${found.answer}\nTell them now in one short sentence, in their language. If you already said something different, say you got it wrong. Add nothing that is not here.)`);
  } catch (e) { console.warn('check', e.message); } finally { if (r.checking === turn) r.checking = null; }
}

function say(r, who, text, fresh) {
  r.spoke = Date.now();
  memory.add(who, text, fresh);
  if (who === 'user') {
    const hush = pace.you(memory.last('user'), fresh) === 'hush';
    if (r.eyes) r.link.look(r.eyes.next(true));
    clearTimeout(r.due);
    r.due = 0;
    if (!hush && r.cheap) r.due = setTimeout(() => check(r, memory.last('user')), 900);
    if (hush && r.cheap) r.link.tell('(They want quiet. Say nothing more until they speak to you.)', true);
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

const showGame = (name) => { if (name || !run?.link) $('game').textContent = name ? `${t.detected}: ${name}` : t.looking; };

function showPlan(steps) {
  $('plan').hidden = !steps.length;
  const now = Math.max(0, steps.findIndex((s) => !s.done));
  $('plan').querySelector('ul').replaceChildren(...steps.map((s, i) => {
    const li = document.createElement('li');
    li.className = `${s.done ? 'done' : ''} ${i === now ? 'now' : ''}`;
    li.textContent = s.text;
    return li;
  }));
}

const usd = (n) => `$${n.toFixed(2)}`;
const showLeft = () => { $('left').textContent = usd(api.thisGame); };

/** 设置里的两种模型：选用哪个，各花了多少 */
function showModels() {
  for (const b of document.querySelectorAll('[data-model]')) {
    const s = api.stats[b.dataset.model];
    b.setAttribute('aria-pressed', b.dataset.model === api.model);
    b.querySelector('span').textContent = s?.seconds > 20 ? t.spent(Math.max(1, Math.round(s.seconds / 60)), usd(s.usd), usd(s.usd / s.seconds * 3600)) : t.unused;
  }
  $('today').textContent = usd(api.spent);
}
for (const b of document.querySelectorAll('[data-model]')) b.onclick = () => { api.model = b.dataset.model; showModels(); };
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

function askCode() { $('code').value = $('code').placeholder = ''; $('codeBox').showModal(); }
function begin() {
  if (!navigator.mediaDevices) return notice(t.insecure);
  if (store.getItem('consent') !== '1') return $('consent').showModal();
  if (!api.hasKey()) return askCode();
  start();
}
$('start').onclick = begin;
$('agree').onclick = () => { store.setItem('consent', '1'); $('consent').close(); begin(); };
$('codeGo').onclick = () => { const ok = api.saveKey($('code').value); $('code').value = ''; $('code').placeholder = ok ? '' : t.badKey; if (ok) { $('codeBox').close(); begin(); } };
$('code').onkeydown = (e) => { if (e.key === 'Enter') $('codeGo').click(); };
for (const b of document.querySelectorAll('[data-close]')) b.onclick = () => b.closest('dialog').close();
$('end').onclick = () => stop();
const flip = (b) => { const on = b.getAttribute('aria-pressed') !== 'true'; b.setAttribute('aria-pressed', on); return on; };
$('mic').onclick = () => { run.media.getAudioTracks()[0].enabled = flip($('mic')); showMic(); };
$('sound').onclick = () => { $('voice').muted = !flip($('sound')); };
$('settings').onclick = () => {
  $('forget').disabled = memory.empty && bond.empty;
  $('forget').textContent = t.forget;
  showModels();
  $('sheet').showModal();
};
/** 对话和花费的文字版，不含 Key */
const report = () => [
  `GameMate ${mine} ${t.total}: ${usd(api.spent)}`,
  ...Object.entries(api.stats).map(([m, s]) => `${m}: ${Math.round(s.seconds / 60)} min, ${usd(s.usd)}`),
  `Her remarks: ${pace.count.remarks}, answered: ${pace.count.answered}, told to be quiet: ${pace.count.hushed}, told she was wrong: ${pace.count.wrong}, rest: ${pace.rest}s`,
  ...(bond.empty ? [] : ['', 'REMEMBERS', ...['player', 'moments', 'open'].flatMap((k) => bond.data[k].map((s) => `- ${k}: ${s}`))]),
  '', ...[...memory.lines.map((l) => ({ at: l.at, s: `${l.role === 'user' ? 'User' : 'AI'}: ${l.text.trim()}` })), ...memory.looks.map((l) => ({ at: l.at, s: `LOOK-UP: ${l.q}\n  -> ${l.a}` }))]
    .sort((a, b) => (a.at ?? 0) - (b.at ?? 0)).map((l) => `${l.at ? `[${new Date(l.at).toLocaleTimeString('en-GB')}] ` : ''}${l.s}`),
].join('\n');
$('copy').onclick = async () => {
  let ok = true;
  try { await navigator.clipboard.writeText(report()); } catch { ok = false; }
  $('copy').textContent = ok ? t.copied : t.noCopy;
  setTimeout(() => { $('copy').textContent = t.copy; }, 2000);
};
$('forget').onclick = () => { memory.clear(); bond.clear(); $('forget').disabled = true; $('forget').textContent = t.forgot; greet(); };
document.addEventListener('visibilitychange', keepAwake);
addEventListener('pagehide', () => { memory.save(); run?.link?.close(); });
greet();
// 有新版就自动换上，不用手动刷新；正在玩的时候不打断
const update = async () => { if (!run && document.body.dataset.state !== 'connecting' && await newer() && !run && document.body.dataset.state !== 'connecting' && !document.querySelector('dialog[open]')) location.replace(`${location.pathname}?v=${Date.now()}`); };
update();
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') update(); });
