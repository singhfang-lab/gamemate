// 查攻略：先按名字精确定位（任务、地点、中英文别名），再用关键词打分，最后按玩家进度微调
import fs from 'node:fs';

const STOP = new Set('the a an and or of to in on at is are do does how what where when which who i my me it its this that for with from you your they he she can get go find gta player now next need should want tell about there here be did have has was not no so if out up just some any'.split(' '));
const simple = (s) => String(s ?? '').toLowerCase().normalize('NFKC').replace(/['’`]/g, '');

export function words(s) {
  const out = [];
  for (const w of simple(s).match(/[a-z0-9]+|[\u3400-\u9fff]+/g) ?? []) {
    if (w.charCodeAt(0) >= 0x3400) { for (let i = 0; i < w.length - 1; i++) out.push(w.slice(i, i + 2)); }
    else if (!STOP.has(w)) out.push(w.length > 4 ? w.replace(/(ies|es|s|ing|ed)$/, '') : w.length > 3 ? w.replace(/s$/, '') : w);
  }
  return out;
}
const flat = (s) => ` ${simple(s).replace(/[^a-z0-9\u3400-\u9fff]+/g, ' ').trim()} `;

export function render(r) {
  const where = { mission: 'Main mission', side: 'Side mission', gang: 'Gang operation', chapter: 'Chapter overview', topic: 'Guide' }[r.type];
  const line = (name, v) => (v ? `${name}: ${v}` : '');
  return [
    `## ${where}: ${r.title}${r.zh.length ? ` [${r.zh.slice(0, 3).join(' / ')}]` : ''}${r.aliases.length ? ` (on the map: ${r.aliases.join('; ')})` : ''}${r.chapter ? ` — Ch.${r.chapter}` : ''}`,
    r.type === 'topic' && line('Section', r.path.slice(1).join(' > ')),
    r.about, line('What', r.what), line('Start', r.start), line('Way in', r.way),
    r.steps && `Steps:\n${r.steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}`,
    line('Key valuables', r.valuables), line('Fails / stuck', r.stuck), line('Choices / missable', r.choices), line('Extra', r.extra), line('Next', r.next),
    r.after && `Usual order: after ${r.before ?? 'the start'}, before ${r.after}`,
  ].filter(Boolean).join('\n');
}

export function library(data) {
  const docs = data.records.map((r) => {
    const text = render(r), head = new Set(words([r.title, ...r.zh, ...r.aliases, r.type === 'topic' ? r.path.at(-1) : ''].join(' '))), count = new Map(), all = words(text);
    for (const w of all) count.set(w, (count.get(w) ?? 0) + 1);
    // 名字太短、太普通的不当作精确命中
    const names = [r.title, ...r.zh, ...r.aliases, ...r.title.split(/\s*[/:]\s*/)].map(flat).filter((n) => { const t = n.trim(); return /[\u3400-\u9fff]/.test(t) ? t.length >= 2 : t.length >= 6 && (t.includes(' ') || t.length >= 7); });
    return { r, text, head, count, length: all.length + 20, names: r.type === 'topic' ? [] : [...new Set(names)] };
  });
  const seen = new Map();
  for (const d of docs) for (const w of new Set([...d.head, ...d.count.keys()])) seen.set(w, (seen.get(w) ?? 0) + 1);
  const average = docs.reduce((n, d) => n + d.length, 0) / docs.length;
  const rarity = (w) => Math.log(1 + docs.length / ((seen.get(w) ?? 0) + 0.5));
  const byId = new Map(docs.map((d) => [d.r.id, d]));

  /** 文字里点名了哪些任务或地点；长名字优先，被长名字盖住的短名字不算 */
  function named(text) {
    let t = flat(text);
    const hits = [];
    for (const { n, d } of docs.flatMap((d) => d.names.map((n) => ({ n, d }))).sort((a, b) => b.n.length - a.n.length)) {
      const key = /[\u3400-\u9fff]/.test(n) ? n.trim() : n;
      if (t.includes(key)) hits.push(d);
    }
    return [...new Set(hits)];
  }

  /** queries: [[文字, 权重], …]。extra：向量检索给的加分（id → 0..1），没有就不用 */
  function search(queries, { chapter, mission, limit = 12_000, top = 8, extra } = {}) {
    const weight = new Map(), exact = new Map();
    for (const [q, k] of queries) {
      if (!q) continue;
      for (const w of new Set(words(q))) weight.set(w, Math.max(weight.get(w) ?? 0, k));
      named(q).slice(0, 6).forEach((d) => exact.set(d, Math.max(exact.get(d) ?? 0, k)));
    }
    const scored = docs.map((d) => {
      let s = 0;
      for (const [w, k] of weight) {
        const n = d.count.get(w) ?? 0;
        if (n) s += k * rarity(w) * (n * 2.2) / (n + 1.2 * (0.25 + 0.75 * d.length / average));
        if (d.head.has(w)) s += k * rarity(w) * 2;
      }
      s += (exact.get(d) ?? 0) * 25 + (extra?.get(d.r.id) ?? 0) * 25;
      if (s && chapter && d.r.chapter === chapter) s *= 1.08;
      if (mission && d.r.id === mission) s += 12;
      return { d, s };
    }).filter((x) => x.s > 0).sort((a, b) => b.s - a.s);
    const out = [];
    let left = limit;
    for (const { d, s } of scored) {
      if (out.length >= top || (out.length > 2 && s < scored[0].s * 0.12)) break;
      if (d.text.length > left && out.length) continue;
      left -= d.text.length;
      out.push({ id: d.r.id, title: d.r.title, score: s, text: d.text, record: d.r });
    }
    return out;
  }
  return { data, docs, search, named: (t) => named(t).map((d) => d.r), get: (id) => byId.get(id)?.r };
}
export const load = () => library(JSON.parse(fs.readFileSync(new URL('../data/gta6.json', import.meta.url), 'utf8')));

/** 情况卡：看到什么，就提前备好怎么做 */
export function match(cards, seen) {
  const text = simple(seen.text), stars = Number(seen.stars) || 0;
  return cards.map((c) => {
    const w = c.when ?? {};
    let n = 0;
    if (w.event) { if (w.event !== seen.event) return null; n += 2; }
    if (w.mode) { if (w.mode !== seen.mode) return null; n += 1; }
    if (w.star_look) { if (w.star_look !== seen.star_look) return null; n += 2; }
    if (w.stars_min !== undefined) { if (stars < w.stars_min) return null; n += 1; }
    if (w.stars_max !== undefined) { if (stars > w.stars_max) return null; n += 0.5; }
    if (w.text) { const hit = w.text.filter((t) => text.includes(simple(t))); if (!hit.length) return null; n += 3 + Math.max(...hit.map((t) => t.length)) / 40; }
    return n >= 2 ? { card: c, n } : null;
  }).filter(Boolean).sort((a, b) => b.n - a.n).slice(0, 2).map((x) => x.card);
}
