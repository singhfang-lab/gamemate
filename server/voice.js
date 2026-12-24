// 嘴：手机 ⇄ 我们的服务器 ⇄ 语音模型。Key 不出服务器；计时、记录、挂断都由服务器掌握
import fs from 'node:fs';
import WebSocket, { WebSocketServer } from 'ws';
import { config } from './config.js';
import { one, q } from './db.js';
import { who } from './auth.js';
import { cost } from './gemini.js';
import { prompt } from './prompt.js';
import * as plays from './plays.js';

const live = new Map(); // 一局 → 这一局的通话
const wss = new WebSocketServer({ noServer: true, maxPayload: 400_000 });
const parse = (raw) => { try { return JSON.parse(raw.toString()); } catch { return null; } };
const PRICE = { text: 0.45, audio: 3.71, out: 14.71 }; // 每百万 token 的美元价（qwen3.5-omni-flash-realtime）
const item = (text) => ({ type: 'conversation.item.create', item: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] } });

/** 产品里给语音模型的设置。实验台也用这一份，测的就是线上的样子 */
export const session = (instructions, voice) => ({ modalities: ['text', 'audio'], voice, instructions, input_audio_format: 'pcm', output_audio_format: 'pcm', input_audio_transcription: { model: 'qwen3-asr-flash-realtime' }, turn_detection: config.pauseMs ? { type: 'server_vad', threshold: 0.5, silence_duration_ms: config.pauseMs } : { type: 'semantic_vad' } });

/** 拨通语音模型。ready 在对方确认设置后完成 */
export function dial({ instructions, voice, onEvent, onClose }) {
  const ws = new WebSocket(`${config.voiceUrl}?model=${encodeURIComponent(config.models.live)}`, { headers: { authorization: `Bearer ${config.aiKey}` }, handshakeTimeout: 10_000 });
  let up = false;
  const ready = new Promise((ok, no) => {
    const t = setTimeout(() => no(new Error('timeout')), 15_000), end = (f, v) => { clearTimeout(t); f(v); };
    ws.on('open', () => ws.send(JSON.stringify({ type: 'session.update', session: session(instructions, voice) })));
    ws.on('message', (raw) => {
      const m = parse(raw);
      if (!m) return;
      if (!up && m.type === 'session.updated') { up = true; end(ok); } else if (!up && m.type === 'error') end(no, new Error(String(m.error?.message ?? 'refused').slice(0, 200)));
      onEvent(m);
    });
    ws.on('error', (e) => end(no, e));
    ws.on('close', (code) => { end(no, new Error(`closed ${code}`)); if (up) onClose?.(code); });
  });
  ready.catch(() => { try { ws.terminate(); } catch { /* 已经断了 */ } });
  return { ws, ready, send: (o) => { if (ws.readyState === 1) ws.send(JSON.stringify(o)); }, close: () => { up = false; try { ws.close(); } catch { /* 已经断了 */ } } };
}

function usage(play, u) {
  if (!u) return;
  const i = u.input_tokens_details ?? {}, known = i.text_tokens != null || i.audio_tokens != null;
  const micros = (known ? (i.text_tokens ?? 0) * PRICE.text + (i.image_tokens ?? 0) * PRICE.text + (i.audio_tokens ?? 0) * PRICE.audio : (u.input_tokens ?? 0) * PRICE.audio) + (u.output_tokens ?? 0) * PRICE.out;
  cost(micros, { play, kind: 'live', model: config.models.live, tokens: { in: u.input_tokens ?? 0, cached: i.cached_tokens ?? 0, out: u.output_tokens ?? 0 } });
}

async function attach(client, user, play, voice) {
  live.get(play.id)?.end('moved'); // 同一局又连进来：旧的那条让位
  const S = { id: play.id, client, know: [], responding: false, at: 0, pending: null, said: '', open: false, spoke: Date.now(), since: Date.now(), tells: 0, tries: 0, over: false };
  live.set(S.id, S);
  const tell = (o) => { if (client.readyState === 1) client.send(JSON.stringify(o)); };
  const line = (role, text) => q('insert into lines (user_id, play_id, role, text, kept) values ($1,$2,$3,$4,$5)', [user.id, S.id, role, text.replaceAll('\0', '').trim().slice(0, 1000), role === 'look']).catch((e) => console.error('line', e.message));
  const say = (text, loud) => { S.up.send(item(text)); if (loud) { S.up.send({ type: 'response.create' }); S.responding = true; S.at = Date.now(); } };
  const keep = () => { if (S.said.trim()) line('ai', S.said); S.said = ''; };
  S.end = (reason) => {
    if (S.over) return;
    S.over = true;
    clearInterval(S.timer);
    S.up?.close();
    if (live.get(S.id) === S) live.delete(S.id);
    if (reason !== 'gone') { tell({ type: 'end', reason }); client.close(); }
  };

  const onEvent = (m) => {
    switch (m.type) {
      case 'response.created': S.responding = true; S.at = Date.now(); S.open = false; keep(); break;
      case 'response.audio.delta':
        if (S.stopAt) { line('look', `🗣 说完后 ${((Date.now() - S.stopAt) / 1000).toFixed(1)} 秒她开口`); S.stopAt = 0; }
        if (m.delta && client.readyState === 1) client.send(Buffer.from(m.delta, 'base64'));
        break;
      case 'input_audio_buffer.speech_stopped': S.stopAt = Date.now(); S.heard = false; break; // 这一句收走了：下一张画面要等新的声音
      case 'response.audio_transcript.delta': if (m.delta) { tell({ type: 'say', who: 'ai', text: m.delta, fresh: !S.open }); S.open = true; S.said += m.delta; } break;
      case 'response.done':
        S.responding = false; S.spoke = Date.now();
        keep();
        usage(S.id, m.response?.usage);
        if (S.pending) { const p = S.pending; S.pending = null; say(p, true); }
        break;
      case 'conversation.item.input_audio_transcription.completed': {
        const text = String(m.transcript ?? '').trim();
        if (text) { S.spoke = Date.now(); line('user', text); tell({ type: 'say', who: 'user', text, fresh: true }); }
        break;
      }
      // 他开口了：她立刻停。被打断的那句，对方不一定再发“说完了”
      case 'input_audio_buffer.speech_started': S.spoke = Date.now(); S.responding = false; keep(); tell({ type: 'stop' }); break;
      case 'error':
        if (/image before/i.test(m.error?.message ?? '')) break; // 画面早到了一步，丢一张不要紧
        console.warn(JSON.stringify({ voice: 'error', detail: String(m.error?.message ?? '').slice(0, 200) })); S.responding = false; break;
    }
  };
  const connect = async (resume) => {
    const memo = await plays.notes(user, S.id, resume);
    const instructions = [prompt(user.lang === 'zh'), memo && `# What you remember and where things stand\n${memo}`, S.know.length && `# What you know right now\n${S.know.join('\n')}`].filter(Boolean).join('\n\n');
    const up = dial({ instructions, voice, onEvent: (m) => { if (S.up === up) onEvent(m); }, onClose: () => { if (S.up === up && !S.over) redial(); } });
    await up.ready;
    if (S.over) return up.close();
    const old = S.up;
    Object.assign(S, { up, since: Date.now(), responding: false });
    old?.close();
  };
  // 对方那头断了：自己重拨，手机这边不用管
  const redial = async () => {
    if (S.over) return;
    if (S.tries++ >= 3) return S.end('dropped');
    try { await connect(true); } catch (e) { console.warn(JSON.stringify({ voice: 'redial', error: e.message })); setTimeout(redial, 1500); }
  };

  client.on('close', () => S.end('gone'));
  client.on('error', () => S.end('gone'));
  client.on('message', (data, binary) => {
    if (S.over || !S.up) return;
    if (binary) { if (data.length <= 16_000 && S.up.ws.bufferedAmount < 500_000) { S.heard = true; S.up.send({ type: 'input_audio_buffer.append', audio: data.toString('base64') }); } return; }
    const m = parse(data);
    // 她的眼睛：画面直接给语音模型看，每秒最多两张。模型要求先有声音再有画面
    if (m?.type === 'frame') { if (config.sight && S.heard && typeof m.jpeg === 'string' && m.jpeg.startsWith('/9j/') && m.jpeg.length <= 300_000 && Date.now() - (S.frameAt ?? 0) >= 450 && S.up.ws.bufferedAmount < 500_000) { S.frameAt = Date.now(); S.up.send({ type: 'input_image_buffer.append', image: m.jpeg }); } return; }
    if (m?.type !== 'tell' || typeof m.text !== 'string' || ++S.tells > 30) return;
    const text = m.text.replaceAll('\0', '').slice(0, 6000);
    if (!text.trim()) return;
    if (m.silent) {
      // 这些是她眼下该知道的事；换线时要带过去
      if (text.startsWith('KNOW:')) S.know = [...S.know.filter((k) => k.slice(0, 50) !== text.slice(0, 50)), text].slice(-6);
      say(text, false);
    } else if (S.responding && Date.now() - S.at < 30_000) S.pending = text; // 她正在说话：等这句说完再说
    else say(text, true);
  });

  try { await connect(false); } catch (e) {
    console.error(JSON.stringify({ alert: 'cannot open the voice line', error: e.message }));
    S.end('voice');
    if (play.state === 'opening') plays.charge(S.id, { end: 'failed' }).catch(() => {});
    return;
  }
  if (S.over) return;
  if (!await plays.join(S.id)) return S.end('ended');
  S.tick = async () => {
    S.tells = 0;
    if (Date.now() - S.since > 60_000) S.tries = 0;
    const t = await plays.tick(S.id);
    if (t.ended || S.over) return t; // 结束时 onEnded 已经把线路收掉
    tell({ type: 'left', left: t.left, rest: t.rest });
    const m = plays.mindOf(S.id), swap = config.swapMinutes * 60_000;
    if (Date.now() - (m.digested ??= Date.now()) > 6 * 60_000) { m.digested = Date.now(); plays.remember(user.id, S.id, m.game).catch((e) => console.warn('memory', e.message)); }
    if (swap && Date.now() - S.since > swap && Date.now() - S.spoke > 4000 && !S.responding && !S.swapping) {
      S.swapping = true;
      try { await plays.remember(user.id, S.id, m.game).catch(() => {}); await connect(true); } catch (e) { console.warn(JSON.stringify({ voice: 'swap', error: e.message })); S.since = Date.now() - swap + 120_000; } finally { S.swapping = false; }
    }
    return t;
  };
  S.timer = setInterval(() => S.tick().catch((e) => console.error('tick', e.message)), plays.BEAT * 1000);
  tell({ type: 'ready', left: (await S.tick())?.left });
}
plays.onEnded((id, reason) => live.get(id)?.end(reason));

/** 手机连语音：必须是本站页面、已登录、而且是自己的那一局 */
export function mount(server) {
  server.on('upgrade', async (req, socket, head) => {
    const refuse = (code) => { socket.write(`HTTP/1.1 ${code} Refused\r\nConnection: close\r\n\r\n`); socket.destroy(); };
    try {
      const url = new URL(req.url, 'http://x'), m = url.pathname.match(/^\/api\/plays\/([0-9a-f-]{36})\/voice$/);
      if (!m) return refuse(404);
      if (req.headers.origin !== config.origin) return refuse(403);
      const user = await who(req);
      if (!user) return refuse(401);
      const play = await one("select id, state from plays where id=$1 and user_id=$2 and state <> 'ended'", [m[1], user.id]);
      if (!play) return refuse(410);
      const voice = config.voices.includes(url.searchParams.get('voice')) ? url.searchParams.get('voice') : config.voices[0];
      wss.handleUpgrade(req, socket, head, (ws) => attach(ws, user, play, voice).catch((e) => { console.error('voice', e.message); ws.close(); }));
    } catch (e) { console.error('upgrade', e.message); refuse(500); }
  });
}
export const stop = () => { for (const S of [...live.values()]) S.end('restart'); };
export const tick = (id) => live.get(id)?.tick(); // 测试用：不等 10 秒

/** 上线后自检：真的拨一次语音模型，看能不能接话、记不记得悄悄话、听不听得懂一句真人问话 */
export async function selftest() {
  const t0 = Date.now(), seen = {}, steps = [], errors = [];
  let cur = null;
  const up = dial({ instructions: prompt(true), voice: config.voices[0], onClose: (code) => errors.push(`closed ${code}`), onEvent: (m) => {
    seen[m.type] = (seen[m.type] ?? 0) + 1;
    if (m.type === 'error' && !/image before/i.test(m.error?.message ?? '')) errors.push(String(m.error?.message ?? '').slice(0, 200));
    if (!cur) return;
    if (m.type === 'response.audio.delta') { cur.first_audio_ms ??= Date.now() - cur.t; cur.audio_bytes += Buffer.from(m.delta ?? '', 'base64').length; }
    if (m.type === 'response.audio_transcript.delta') cur.said += m.delta ?? '';
    if (m.type === 'conversation.item.input_audio_transcription.completed') cur.heard = m.transcript;
    if (m.type === 'response.done') { cur.usage = m.response?.usage; cur.done?.(); }
  } });
  const step = async (name, send, ms = 20_000) => {
    cur = { name, t: Date.now(), said: '', audio_bytes: 0 };
    const done = new Promise((r) => { cur.done = r; setTimeout(r, ms); });
    await send();
    await done;
    const { done: _, t, ...rest } = cur;
    steps.push({ ...rest, total_ms: Date.now() - t });
  };
  try {
    await up.ready;
    const ready_ms = Date.now() - t0;
    await step('silent note, then asked to speak', async () => { up.send(item("KNOW: the player's favourite car is a pink van they call 菠萝号.")); up.send(item('(The session has just started. Greet them in one short line and mention their favourite car by name.)')); up.send({ type: 'response.create' }); });
    await step('a spoken question', async () => {
      const pcm = fs.readFileSync(new URL('./selftest.pcm', import.meta.url)), quiet = Buffer.alloc(3200);
      for (let i = 0; i < pcm.length; i += 3200) { up.send({ type: 'input_audio_buffer.append', audio: pcm.subarray(i, i + 3200).toString('base64') }); await new Promise((r) => setTimeout(r, 100)); }
      cur.t = Date.now(); // 从他说完开始算她多久接话
      for (let i = 0; i < 40 && !cur.first_audio_ms; i++) { up.send({ type: 'input_audio_buffer.append', audio: quiet.toString('base64') }); await new Promise((r) => setTimeout(r, 100)); }
    });
    await step('asked about the screen, with live frames', async () => {
      const pcm = fs.readFileSync(new URL('./selftest-look.pcm', import.meta.url)), jpg = fs.readFileSync(new URL('./selftest.jpg', import.meta.url)).toString('base64'), quiet = Buffer.alloc(3200);
      for (let i = 0, k = 0; i < pcm.length; i += 3200, k++) { up.send({ type: 'input_audio_buffer.append', audio: pcm.subarray(i, i + 3200).toString('base64') }); if (k % 10 === 5) up.send({ type: 'input_image_buffer.append', image: jpg }); await new Promise((r) => setTimeout(r, 100)); }
      cur.t = Date.now();
      for (let i = 0; i < 40 && !cur.first_audio_ms; i++) { up.send({ type: 'input_audio_buffer.append', audio: quiet.toString('base64') }); await new Promise((r) => setTimeout(r, 100)); }
    });
    return { ok: !errors.length && steps.every((s) => s.audio_bytes > 0), model: config.models.live, voice: config.voices[0], pause_ms: config.pauseMs, ready_ms, steps, seen, errors };
  } catch (e) { return { ok: false, error: e.message, seen, errors, steps }; } finally { up.close(); }
}
