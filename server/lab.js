// 实验台：不用手机，服务器自己扮演玩家，按剧本把录音和画面喂给真的语音模型，记下每一步花了多久。
// 模型、设置、提示词都能在请求里换，调参数不用重新部署。只给管理员和内测账号用
import fs from 'node:fs';
import WebSocket from 'ws';
import { config } from './config.js';
import { Oops } from './http.js';
import { prompt } from './prompt.js';
import { session } from './voice.js';
import * as brain from './brain.js';

const jobs = new Map(), file = (n) => fs.readFileSync(new URL(n, import.meta.url));
const CLIPS = { cops: 'selftest.pcm', look: 'selftest-look.pcm' }, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pcm = (a) => (CLIPS[a] ? file(`./${CLIPS[a]}`) : Buffer.from(String(a ?? ''), 'base64'));
const jpg = (f) => (!f || f === 'gta' ? file('./selftest.jpg').toString('base64') : String(f));
const allowed = (user) => { if (!user.admin && !user.tester) throw new Oops(404, 'not_found'); };

async function run(job, b) {
  const t0 = Date.now(), at = () => Date.now() - t0, out = job.result = { model: b.model || config.models.live, steps: [], errors: [], events: [] };
  let cur = null;
  // rawSession：整份设置原样发出去，用来测协议不同的别家模型
  const instructions = b.instructions ?? prompt(b.lang !== 'en'), sess = b.rawSession ?? { ...session(instructions, b.voice || config.voices[0]), ...(b.session ?? {}) };
  out.session = b.rawSession ? 'raw' : { ...sess, instructions: `${instructions.length} chars` };
  const ws = new WebSocket(`${b.url || config.voiceUrl}?model=${encodeURIComponent(out.model)}`, { headers: { authorization: `Bearer ${config.aiKey}` }, handshakeTimeout: 10_000 });
  const send = (o) => { if (ws.readyState === 1) ws.send(JSON.stringify(o)); };
  const ready = new Promise((ok, no) => { ws.on('open', () => send({ type: 'session.update', session: sess })); ws.on('error', no); ws.on('close', (c) => no(new Error(`closed ${c}`))); job.ok = ok; setTimeout(() => no(new Error('timeout')), 15_000); });
  ws.on('message', (raw) => {
    let m; try { m = JSON.parse(raw.toString()); } catch { return; }
    if (m.type === 'session.updated' || (b.rawSession && m.type === 'session.created')) job.ok();
    if (m.type === 'error') out.errors.push({ t: at(), step: out.steps.length, message: String(m.error?.message ?? '').slice(0, 300) });
    if (!/delta$/.test(m.type)) out.events.push([at(), m.type]);
    if (!cur) return;
    const rel = () => Date.now() - cur.from;
    if (m.type === 'input_audio_buffer.speech_started') cur.speech_started_ms ??= rel();
    if (m.type === 'input_audio_buffer.speech_stopped') cur.speech_stopped_ms = rel();
    if (m.type === 'response.created') cur.response_created_ms ??= rel();
    if (/^response\.(output_)?audio\.delta$/.test(m.type)) { // 各家的事件名不一样
      const chunk = Buffer.from(m.delta ?? '', 'base64');
      cur.first_audio_ms ??= rel(); cur.audio_seconds = +(((cur.bytes = (cur.bytes ?? 0) + chunk.length)) / 48000).toFixed(1);
      if (b.keepAudio && cur.bytes < 3_000_000) (cur.pcm ??= []).push(chunk);
    }
    if (/^response\.(output_)?(audio_transcript|text)\.delta$/.test(m.type)) cur.said = (cur.said ?? '') + (m.delta ?? '');
    if (m.type === 'conversation.item.input_audio_transcription.completed') cur.heard = m.transcript;
    if (m.type === 'response.done') { cur.done_ms = rel(); cur.usage = m.response?.usage; cur.responses = (cur.responses ?? 0) + 1; cur.finish?.(); }
  });
  try {
    await ready; out.ready_ms = at();
    for (const s of (b.steps ?? []).slice(0, 20)) {
      if (at() > 150_000) break;
      cur = { kind: s.audio ? 'audio' : s.text ? 'text' : s.send ? 'send' : s.pipeline ? s.pipeline : 'sleep', note: s.note, from: Date.now() };
      const done = (ms) => new Promise((r) => { cur.finish = r; setTimeout(r, ms); });
      if (s.audio) {
        // 像真人一样按真实速度说；画面按设定的频率夹在声音中间
        const a = pcm(s.audio), every = s.fps ? Math.round(10 / s.fps) : 0, image = jpg(s.frame), n = Math.round((s.rate ?? 16000) / 5), quiet = Buffer.alloc(n).toString('base64'); // n：100 毫秒的字节数
        let k = 0; const frame = () => { if (every && k % every === every - 1) { send({ type: 'input_image_buffer.append', image }); cur.frames = (cur.frames ?? 0) + 1; } k++; };
        for (let i = 0; i < a.length; i += n) { send({ type: 'input_audio_buffer.append', audio: a.subarray(i, i + n).toString('base64') }); frame(); await sleep(100); }
        cur.from = Date.now(); // 之后的时间都从“他说完”算起
        const wait = done(s.wait ?? 15_000);
        for (let i = 0; i < (s.tail ?? 4000) / 100 && !cur.done_ms; i++) { send({ type: 'input_audio_buffer.append', audio: quiet }); frame(); await sleep(100); }
        if (sess.turn_detection === null) { send({ type: 'input_audio_buffer.commit' }); send({ type: 'response.create' }); }
        await wait;
      } else if (s.text) {
        send({ type: 'conversation.item.create', item: { type: 'message', role: 'user', content: [{ type: 'input_text', text: s.text }] } });
        if (s.respond !== false) { const wait = done(s.wait ?? 15_000); send({ type: 'response.create' }); await wait; } else await sleep(s.wait ?? 300);
      } else if (s.send) { // 原样发一串事件，再等她说完
        const wait = s.wait === 0 ? null : done(s.wait ?? 15_000);
        for (const e of s.send.slice(0, 50)) send(e);
        await (wait ?? sleep(200));
      } else if (s.pipeline === 'see') { const r = await brain.see(jpg(s.frame), null).catch((e) => ({ error: e.message })); cur.ms = Date.now() - cur.from; cur.result = { game: r.game, mode: r.mode, event: r.event, mission: r.mission, scene: r.scene, error: r.error };
      } else if (s.pipeline === 'ask') { const r = await brain.answer({ said: s.said, lines: [], seen: null, game: s.game ?? 'Grand Theft Auto VI', zh: b.lang !== 'en', play: null }).catch((e) => ({ error: e.message })); cur.ms = Date.now() - cur.from; cur.result = { kind: r.kind, found: r.found, answer: r.answer, error: r.error };
      } else await sleep(Math.min(s.sleep ?? 1000, 20_000));
      const { from, finish, bytes, pcm: kept, ...keep } = cur;
      if (kept) keep.audio = Buffer.concat(kept).toString('base64'); // 她实际说出来的声音，24k 单声道
      out.steps.push(keep);
    }
  } catch (e) { out.errors.push({ t: at(), message: e.message }); } finally { cur = null; ws.close(); out.total_ms = at(); job.done = true; }
}

export async function start({ user, body }) {
  allowed(user);
  if ([...jobs.values()].some((j) => !j.done)) throw new Oops(429, 'busy');
  const id = Math.random().toString(36).slice(2, 10), job = { done: false, at: Date.now() };
  for (const [k, j] of jobs) if (Date.now() - j.at > 3600_000) jobs.delete(k);
  jobs.set(id, job);
  run(job, body).catch((e) => { job.done = true; job.result = { ...(job.result ?? {}), crash: e.message }; });
  return { id };
}
start.max = 4_000_000;
export async function result({ user, params }) {
  allowed(user);
  const j = jobs.get(params.id);
  if (!j) throw new Oops(404, 'not_found');
  return { done: j.done, ...(j.done ? j.result : { steps: j.result?.steps?.length ?? 0 }) };
}
