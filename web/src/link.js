import { GoogleGenAI, InteractionWebRTCTransport } from '@google/genai/web';
import { Fail } from './api.js';

const GAP = 1500; // 毫秒：同一个人停顿超过这么久，算新的一句

/** 和 Gemini Live 的一通对话：麦克风上行，声音下行，字幕走数据通道。画面不走这里，发给我们自己的服务器看 */
export class Link {
  /** renew() 换一张通行证，Google 换机器时用 */
  constructor(renew, on) {
    Object.assign(this, on);
    this.renew = renew;
    this.over = false;
    this.last = { user: -Infinity, assistant: -Infinity };
    this.who = new Map();
  }

  async open({ media, audio, call, token }) {
    Object.assign(this, { media, audio, call, token });
    try { await this.#join(); } catch (e) { this.close(); throw e; }
    this.#listen();
  }

  async #join() {
    const ai = new GoogleGenAI({ apiKey: this.token, apiVersion: 'v1beta' });
    const transport = new InteractionWebRTCTransport({ mediaStream: new MediaStream(this.media.getAudioTracks()), audioElement: this.audio });
    let session;
    try { session = await ai.interactions.connect(this.call, { transport, api_version: 'v1beta' }, { timeout_ms: 20_000 }); } catch (e) { throw new Fail('rtc', e.message); }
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
      try { this.token = await this.renew(); await this.#join(); } catch (e) { this.onError(e.message); return this.#end(); } // Google 换机器，同一通接着聊
    }
  }

  #event(ev) {
    if (ev.event_type === 'usage_update') return this.onUsage(ev.usage ?? ev);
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

  /** 通话中途递一段文字。silent 只是让她知道，不用回应 */
  tell(text, silent) {
    if (this.over || !this.session) return;
    this.session.send({ event_type: 'input', content: [{ type: 'text', text }], mode: silent ? 'silent' : 'immediate' }).catch((e) => this.onError(e.message));
  }

  #end() { this.over = true; this.onEnd(); }

  close() {
    if (this.over) return;
    this.over = true;
    this.session?.complete?.().catch(() => {});
  }
}
