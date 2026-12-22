// Live 1 的眼睛：每 2.5 秒看一张；画面没怎么变就少看，省钱
const EVERY = 2500, STILL = 10_000, LIMIT = 58_000; // 数据通道单条消息上限 64 KB

export class Eyes {
  constructor(video) {
    this.video = video;
    this.canvas = document.createElement('canvas');
    this.small = Object.assign(document.createElement('canvas'), { width: 32, height: 18 });
    this.last = 0;
    this.moved = 0; // 画面上次明显变化的时间
  }

  #changed() {
    const g = this.small.getContext('2d', { willReadFrequently: true });
    g.drawImage(this.video, 0, 0, 32, 18);
    const d = g.getImageData(0, 0, 32, 18).data, now = new Uint8Array(576);
    for (let i = 0; i < 576; i++) now[i] = (d[i * 4] * 3 + d[i * 4 + 1] * 6 + d[i * 4 + 2]) / 10;
    const diff = this.before ? now.reduce((n, v, i) => n + Math.abs(v - this.before[i]), 0) / 576 : 99;
    if (diff > 4) this.before = now;
    return diff > 4;
  }

  /** 该看的时候返回一张 JPEG（base64），不该看返回 null。urgent：玩家正在说话，马上看一眼 */
  next(urgent = false) {
    const t = Date.now(), gap = t - this.last;
    if (!this.video.videoWidth || gap < (urgent ? 1100 : EVERY)) return null;
    const changed = this.#changed();
    if (changed) this.moved = t;
    if (!changed && !urgent && gap < STILL) return null;
    const v = this.video, k = Math.min(1, 1024 / Math.max(v.videoWidth, v.videoHeight));
    this.canvas.width = v.videoWidth * k; this.canvas.height = v.videoHeight * k;
    this.canvas.getContext('2d').drawImage(v, 0, 0, this.canvas.width, this.canvas.height);
    for (const q of [0.75, 0.6, 0.45, 0.3]) {
      const jpeg = this.canvas.toDataURL('image/jpeg', q).split(',')[1];
      if (jpeg.length < LIMIT) { this.last = t; return jpeg; }
    }
    return null;
  }
}
