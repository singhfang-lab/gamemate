const SEND = 20, KEEP = 300; // 每次只带最近 20 句给搭子，手机上多留一些方便回看

/** 最近聊过的话只存在这台手机上，下次开始时带给搭子，让它接得上 */
export class Memory {
  constructor(store) {
    this.store = store;
    try { this.lines = JSON.parse(store.getItem('chat')) ?? []; } catch { this.lines = []; }
  }
  get empty() { return !this.lines.length; }
  add(role, text, fresh) {
    const line = !fresh && this.lines.findLast((l) => l.role === role);
    if (line) line.text += text;
    else this.lines.push({ role, text, at: Date.now() });
    if (this.lines.length > KEEP) this.lines.splice(0, this.lines.length - KEEP);
  }
  last(role) { return this.lines.findLast((l) => l.role === role)?.text.trim() ?? ''; }
  recent() { return this.lines.slice(-SEND).map(({ role, text }) => ({ role, text: text.slice(0, 400) })); }
  save() { this.store.setItem('chat', JSON.stringify(this.lines)); }
  clear() { this.lines = []; this.store.removeItem('chat'); }
}
