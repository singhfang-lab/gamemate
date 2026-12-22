// 从攻略库里挑出跟问题有关的几页，不用每次都把整个库发给模型
const SIZE = 5000;
const STOP = new Set('the a an and or of to in on at is are do does how what where when i my me it this that for with from you they he she can get go find best game gta player now next need should want tell about there here'.split(' '));

function words(s) {
  const out = [];
  for (const w of s.toLowerCase().replace(/['’]/g, '').match(/[a-z0-9]+|[\u3400-\u9fff]+/g) ?? []) {
    if (w.charCodeAt(0) >= 0x3400) { for (let i = 0; i < w.length - 1; i++) out.push(w.slice(i, i + 2)); }
    else if (!STOP.has(w)) out.push(w.length > 4 ? w.replace(/(ies|es|s|ing|ed)$/, '') : w.length > 3 ? w.replace(/s$/, '') : w);
  }
  return out;
}

/** 按标题切页；太长的一节再切开，每页都带上所在的标题 */
export function split(library) {
  const pages = [];
  let path = [], lines = [], size = 0;
  const flush = () => { const body = lines.join('\n').trim(); if (body) pages.push({ title: path.filter(Boolean).join(' > '), body }); lines = []; size = 0; };
  for (const line of library.split('\n')) {
    const h = line.match(/^(#{1,4}) (.+)/);
    if (h) { flush(); path = path.slice(0, h[1].length - 1); path[h[1].length - 1] = h[2]; continue; }
    if (size + line.length > SIZE) flush();
    lines.push(line); size += line.length + 1;
  }
  flush();
  const seen = new Map();
  for (const p of pages) {
    p.head = new Set(words(p.title));
    p.count = new Map();
    const all = words(p.body);
    for (const w of all) p.count.set(w, (p.count.get(w) ?? 0) + 1);
    p.length = all.length + 20;
    for (const w of new Set([...p.head, ...p.count.keys()])) seen.set(w, (seen.get(w) ?? 0) + 1);
  }
  const average = pages.reduce((n, p) => n + p.length, 0) / (pages.length || 1);
  return { pages, average, rarity: (w) => Math.log(1 + pages.length / ((seen.get(w) ?? 0) + 0.5)) };
}

/** queries: [[文字, 权重], …]，问题权重最高，当前任务和最近对话次之 */
export function pick({ pages, average, rarity }, queries, limit = 36_000) {
  const weight = new Map();
  for (const [q, k] of queries) for (const w of new Set(words(q))) weight.set(w, Math.max(weight.get(w) ?? 0, k));
  const scored = pages.map((p) => {
    let score = 0;
    for (const [w, k] of weight) {
      const n = p.count.get(w) ?? 0;
      if (n) score += k * rarity(w) * (n * 2.2) / (n + 1.2 * (0.25 + 0.75 * p.length / average));
      if (p.head.has(w)) score += k * rarity(w) * 2;
    }
    return { p, score };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score);
  let left = limit;
  const out = [];
  for (const { p } of scored) { const n = p.title.length + p.body.length + 6; if (n > left) continue; left -= n; out.push(`## ${p.title}\n${p.body}`); if (left < 800) break; }
  return out.join('\n\n');
}
