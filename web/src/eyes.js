// 眼睛：画面在动就每 5 秒看一张，没怎么变就少看，省钱
const EVERY = 5000, STILL = 30_000;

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
    this.last = t;
    return shot(this.video, 1280, 0.72, this.canvas);
  }
}

/** 当前画面的一张截图（JPEG，base64） */
export function shot(v, size = 1920, quality = 0.85, c = document.createElement('canvas')) {
  if (!v.videoWidth) return null;
  const k = Math.min(1, size / Math.max(v.videoWidth, v.videoHeight));
  c.width = v.videoWidth * k; c.height = v.videoHeight * k;
  c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', quality).split(',')[1];
}
