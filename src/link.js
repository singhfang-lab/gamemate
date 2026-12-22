import { GoogleGenAI, InteractionWebRTCTransport } from '@google/genai/web';
import { Fail } from './google.js';

const GAP = 1500; // 毫秒：同一个人停顿超过这么久，算新的一句

/** 和 Gemini Live 的一通对话：麦克风和画面上行，声音下行，字幕和卡片走数据通道 */
export class Link {
  constructor(api, on) {
    Object.assign(this, on);
    this.api = api;
    this.over = false;
    this.last = { user: -Infinity, assistant: -Infinity };
    this.who = new Map();
  }

  /** stills：不接摄像头，改由 look() 一张张发图 */
  async open({ media, audio, stills = false, ...settings }) {
    Object.assign(this, { media, audio, stills });
    try {
      this.call = await this.api.start(settings);
      if (this.over) throw new Fail('cancelled');
      await this.#join();
    } catch (e) { this.close(); throw e; }
    this.#listen();
  }

  async #join() {
    const ai = new GoogleGenAI({ apiKey: this.call.token, apiVersion: 'v1beta' });
    // Live 1 的画面由我们一张张发，才能控制看多勤；Duplex 直接接摄像头
    const media = this.stills ? new MediaStream(this.media.getAudioTracks()) : this.media;
    const transport = new InteractionWebRTCTransport({ mediaStream: media, audioElement: this.audio });
    let session;
    try { session = await ai.interactions.connect(this.call.id, { transport, api_version: 'v1beta' }, { timeout_ms: 20_000 }); } catch (e) { throw new Fail('rtc', e.message); }
    if (this.over) { session.complete?.().catch(() => {}); throw new Fail('cancelled'); }
    this.session = session;
    this.onVoice?.();
  }

  async #listen() {
    for (;;) {
      let move = false;
      try {
        for await (const ev of this.session.receive()) {
          if (this.over) return;
          if (ev.event_type === 'interaction.requires_reconnection') { move = true; break; }
          if (ev.event_type === 'interaction.completed' || ev.event_type === 'interaction.cancelled') break;
          this.#event(ev);
        }
      } catch (e) { this.onError(e.message); }
      if (this.over) return;
      this.session.detach?.();
      if (!move) return this.#end();
      try { await this.#join(); } catch (e) { this.onError(e.message); return this.#end(); } // Google 换机器，同一通接着聊
    }
  }

  #event(ev) {
    if (ev.event_type === 'usage_update') return this.api.used(this.call.id, ev.usage ?? ev);
    if (ev.usage) this.usage = ev.usage;
    switch (ev.event_type) {
      case 'output.transcript.start': this.who.set(ev.transcript_id, ev.source === 'user' ? 'user' : 'assistant'); this.turn = true; return;
      case 'output.transcript.stop': return this.who.delete(ev.transcript_id);
      case 'output.transcript.delta':
        if (ev.text && ev.transcription_type !== 'interim') this.#say(this.who.get(ev.transcript_id) ?? 'assistant', ev.text);
        return;
      case 'function_call': this.#call(ev); return;
      case 'error': this.onError(ev.error?.message ?? 'error');
    }
  }

  async #call({ call_id, name, arguments: args }) {
    const session = this.session;
    let result = { ok: false };
    try {
      const a = typeof args === 'string' ? JSON.parse(args) : args;
      if (name === 'update_panel') {
        this.onPanel({
          game: String(a?.game ?? '').slice(0, 60),
          steps: (Array.isArray(a?.steps) ? a.steps : []).slice(0, 3).map((s) => ({ text: String(s?.text ?? '').slice(0, 120), done: s?.done === true })).filter((s) => s.text),
        });
      }
      result = await this.onCall(name, a);
    } catch (e) { this.onError(e.message); }
    if (this.over || session !== this.session) return;
    session.send({ event_type: 'function_result', call_id, name, is_error: !result.ok, result }).catch((e) => this.onError(e.message));
  }

  #say(who, text) {
    const now = Date.now(), gap = now - this.last[who];
    const fresh = gap > GAP || (this.speaker !== who && (this.turn || gap > GAP / 3));
    this.turn = false;
    this.last[who] = now;
    this.speaker = who;
    this.onSay(who, text, fresh);
  }

  /** 发一张当前画面 */
  look(jpeg) {
    if (this.over || !this.session || !jpeg) return;
    this.api.looked(this.call.id);
    this.session.send({ event_type: 'input.video.append', mime_type: 'image/jpeg', data: jpeg }).catch((e) => this.onError(e.message));
  }

  /** 通话中途递一段文字（只有 Live 1 支持）。silent 只是让她知道，不用回应 */
  tell(text, silent) {
    if (this.over || !this.session) return;
    this.session.send({ event_type: 'input', content: [{ type: 'text', text }], mode: silent ? 'silent' : 'immediate' }).catch((e) => this.onError(e.message));
  }

  /** 记账，返回预算还够聊多少秒 */
  tick() { return this.over || !this.call ? this.api.secondsLeft() : this.api.tick(this.call.id, this.usage); }

  #end() { this.over = true; this.api.end(this.call.id, this.usage); this.onEnd(); }

  close() {
    if (this.over) return;
    this.over = true;
    this.session?.complete?.().catch(() => {});
    if (this.call) this.api.end(this.call.id, this.usage);
  }
}
