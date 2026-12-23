// 相处的分寸：该多说还是少说
const read = (store, k) => { try { return JSON.parse(store.getItem(k)) ?? {}; } catch { return {}; } };
const write = (store, k, v) => { try { store.setItem(k, JSON.stringify(v)); } catch { /* 存不下就算了 */ } };

const HUSH = /别吵|闭嘴|安静(点|一?下|会)|别(再)?说(话|了)|少说(点|两句)|(太|好)吵|(太|好|有点)啰嗦|stop talking|talk less|too chatty/i; // 不收 shut up：游戏对白里太常见
const WRONG = /(你)?(说|讲)(得|的)?(不对|错了)|不是这样|你错了|瞎说|that'?s (wrong|not right)|you'?re wrong/i;

/** 她主动开口后该歇多久。你爱接话就歇短点，不理她就歇长点，叫她安静就真的安静 */
export class Pace {
  constructor({ store, now = Date.now }) {
    Object.assign(this, { store, now });
    const p = read(store, 'gamemate.pace');
    this.rest = Math.min(120, Math.max(20, Number(p.rest) || 60)); // 秒
    this.count = { remarks: 0, answered: 0, hushed: 0, wrong: 0, ...p.count };
    this.reset();
  }
  reset() { this.remark = this.heard = this.quietUntil = 0; this.waiting = false; }

  /** 她说话了。你最近没开口的话，就算她主动说的 */
  she(fresh) {
    const t = this.now();
    if (t - this.heard < 20_000) { this.remark = t; return; } // 在回答你：说完也歇着，不追加
    if (fresh) {
      this.settle();
      this.count.remarks++;
      this.waiting = true;
    }
    this.remark = t;
  }
  /** 你说话了。返回 'hush' 表示你想让她安静。text 是这句话目前的全文 */
  you(text, fresh) {
    const t = this.now();
    if (fresh) this.flagged = '';
    if (this.waiting && t - this.remark < 15_000) { this.count.answered++; this.rest = Math.max(20, this.rest - 5); }
    this.waiting = false;
    this.heard = t;
    this.remark = 0;
    if (!this.flagged && WRONG.test(text)) { this.flagged = 'wrong'; this.count.wrong++; }
    if (this.flagged !== 'hush' && HUSH.test(text)) {
      this.flagged = 'hush';
      this.hush();
      return 'hush';
    }
    if (fresh && t > this.quietUntil - 175_000) this.quietUntil = 0; // 又主动找她聊，就不用再憋着
    this.save();
  }
  hush() {
    if (this.quiet) return;
    this.count.hushed++;
    this.rest = Math.min(120, this.rest + 25);
    this.quietUntil = this.now() + 180_000;
    this.save();
  }
  /** 上一句主动的话没人接 */
  settle() {
    if (!this.waiting || this.now() - this.remark < 15_000) return;
    this.waiting = false;
    this.rest = Math.min(120, this.rest + 4);
    this.save();
  }
  get quiet() { return this.now() < this.quietUntil; }
  get resting() { this.settle(); return this.quiet || this.now() - this.remark < this.rest * 1000; }
  save() { write(this.store, 'gamemate.pace', { rest: this.rest, count: this.count }); }
}

// 冷场时抛话头，轮着来
export const OPENERS = [
  'Say one warm thing about how they are doing in the game right now, tied to what is on screen.',
  'If something you remember about them fits what is on screen, bring it up sweetly in one line.',
  'Ask one light, curious question about them or what they plan to do next, something easy to answer.',
  'Share one small excited or silly thought of your own about what is on screen.',
];
