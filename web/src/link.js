// 语音线路：麦克风的声音发给服务器，她的声音和字幕从服务器回来
export class Link {
  constructor(on) { this.on = on; this.over = false; this.playing = new Set(); this.next = 0; }

  async open({ url, ctx, media, audio }) {
    this.ctx = ctx;
    await ctx.audioWorklet.addModule('/mic.js');
    this.out = ctx.createMediaStreamDestination(); // 经过 <audio> 播放，浏览器才好消掉回声
    audio.srcObject = this.out.stream;
    audio.play().catch(() => {});
    const ws = this.ws = new WebSocket(url);
    ws.binaryType = 'arraybuffer';
    await new Promise((ok, no) => {
      const t = setTimeout(() => no(new Error('offline')), 25_000);
      ws.onmessage = (e) => {
        if (typeof e.data !== 'string') return this.play(e.data);
        const m = JSON.parse(e.data);
        if (m.type === 'ready') { clearTimeout(t); ok(); this.on.onLeft?.(m); } else if (m.type === 'say') this.on.onSay?.(m.who, m.text, m.fresh);
        else if (m.type === 'stop') this.hush(); else if (m.type === 'left') this.on.onLeft?.(m); else if (m.type === 'end') this.reason = m.reason;
      };
      ws.onclose = () => { clearTimeout(t); no(new Error(this.reason ?? 'offline')); if (!this.over) { this.over = true; this.on.onEnd?.(this.reason); } };
    });
    this.src = ctx.createMediaStreamSource(new MediaStream(media.getAudioTracks()));
    this.mic = new AudioWorkletNode(ctx, 'mic');
    this.mic.port.onmessage = (e) => { if (ws.readyState === 1 && ws.bufferedAmount < 200_000) ws.send(e.data); };
    this.mute = ctx.createGain(); // 接到输出上，节点才会一直工作；音量为 0，不会听到自己
    this.mute.gain.value = 0;
    this.src.connect(this.mic).connect(this.mute).connect(ctx.destination);
    this.on.onVoice?.();
  }

  /** 她的声音：一小段一小段接着排队播 */
  play(data) {
    const pcm = new Int16Array(data), buf = this.ctx.createBuffer(1, pcm.length, 24000), ch = buf.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i] / 32768;
    const s = this.ctx.createBufferSource(), at = Math.max(this.ctx.currentTime + 0.04, this.next);
    s.buffer = buf;
    s.connect(this.out);
    s.onended = () => this.playing.delete(s);
    s.start(at);
    this.next = at + buf.duration;
    this.playing.add(s);
  }
  /** 你开口了：她马上停 */
  hush() { for (const s of this.playing) { try { s.stop(); } catch { /* 已经播完 */ } } this.playing.clear(); this.next = 0; }

  /** 给她看一眼现在的画面 */
  frame(jpeg) { if (this.ws?.readyState === 1 && this.ws.bufferedAmount < 150_000) this.ws.send(JSON.stringify({ type: 'frame', jpeg })); }
  /** 递纸条。silent 是只让她知道，不用开口 */
  tell(text, silent = false) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify({ type: 'tell', text, silent })); }
  close() { this.over = true; this.hush(); this.ws?.close(); this.mic?.disconnect(); this.src?.disconnect(); }
}
