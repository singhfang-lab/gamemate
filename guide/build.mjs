// 把 guide/gta6/*.md 变成一条条结构化记录：章节 → 任务 → 步骤，连同中英文名字和别名
import fs from 'node:fs';
const DIR = new URL('./gta6/', import.meta.url), OUT = new URL('../data/gta6.json', import.meta.url);
const read = (f) => fs.readFileSync(new URL(f, DIR), 'utf8');
const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.md') && f !== '04-chinese-names.md').sort();
const slug = (s) => s.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
const HAN = /[\u3400-\u9fff]/;
const LABELS = { Start: 'start', Steps: 'steps', Way: 'way', What: 'what', 'Way in': 'way', 'Fails / stuck': 'stuck', Choices: 'choices', Missable: 'choices', 'Choices / missable': 'choices', Extra: 'extra', Tip: 'extra', Also: 'extra', Next: 'next', 'Key valuables': 'valuables', 'Key valuable': 'valuables', Hazard: 'stuck', WARNING: 'stuck', 'Before you start': 'start' };
const SIZE = 3500;

const names = new Map(); // 英文名 → 中文名
for (const line of read('04-chinese-names.md').split('\n')) {
  const c = line.split('|').map((x) => x.trim());
  if (c.length < 5 || c[1] === 'English' || /^-+$/.test(c[1])) continue;
  const zh = c.slice(2, 4).flatMap((x) => x.split(/\s*[/／]\s*/)).filter((x) => HAN.test(x)).map((x) => x.replace(/\s*\(.*?\)/g, ''));
  if (zh.length) names.set(slug(c[1].replace(/\(.*?\)/g, '')), zh);
}

const numbered = (s) => {
  const out = [];
  for (const raw of s.split('\n').flatMap((l) => (/^\s*1\)/.test(l) ? l.split(/\s+(?=\d+\)\s)/) : [l]))) {
    const l = raw.trim();
    if (!l) continue;
    if (/^(\d+[.)]|-)\s/.test(l)) out.push(l.replace(/^(\d+[.)]|-)\s+/, ''));
    else if (out.length) out[out.length - 1] += ` ${l}`; else out.push(l);
  }
  return out;
};

function fields(body) {
  const f = {};
  let key = 'about';
  for (const line of body.split('\n')) {
    const m = line.match(/^\**([A-Z][A-Za-z /]{2,24}?)\**:\**\s*(.*)$/);
    if (m && LABELS[m[1].trim()]) { key = LABELS[m[1].trim()]; f[key] = [f[key], m[2]].filter(Boolean).join('\n'); } else f[key] = `${f[key] ?? ''}\n${line}`;
  }
  for (const k of Object.keys(f)) { f[k] = f[k].trim(); if (!f[k]) delete f[k]; }
  if (f.steps) f.steps = numbered(f.steps);
  return f;
}

/** 标题里有英文名、[中文名]、(地图上的名字)、— Ch.3 */
function heading(h) {
  const chapter = h.match(/Ch\.\s?(\d)/)?.[1];
  const zh = [...h.matchAll(/\[([^\]]+)\]/g)].flatMap((m) => m[1].split(/\s*[/／]\s*/)).map((x) => x.replace(/^[简繁]\s*/, '').replace(/\(.*?\)/g, '').replace(/\s*\d+[–-]\d+$/, '').trim()).filter((x) => HAN.test(x));
  let en = h.replace(/\[[^\]]+\]/g, ' ').replace(/\*\*/g, '').replace(/^\d+[a-z]?\.\s*/, '');
  const parts = en.split(/\s+—\s+/);
  const map = [...parts.slice(1).join(' — ').matchAll(/map: ([^—(]+)/g), ...parts[0].matchAll(/\(([^)]+)\)/g)].map((m) => m[1].trim());
  en = parts[0].replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  return { title: en, map, zh, chapter: chapter ? Number(chapter) : /Prologue/.test(h) ? 0 : undefined };
}

const records = [];
for (const file of files) {
  const text = read(file), kind = { 10: 'mission', 11: 'mission', 12: 'mission', 21: 'side', 22: 'gang' }[file.slice(0, 2)];
  let path = [], lines = [], chapter;
  const flush = () => {
    const body = lines.join('\n').replace(/^---+$/gm, '').trim();
    lines = [];
    const head = path.filter(Boolean).at(-1) ?? '';
    if (!body || path.some((p) => /^(Gaps|Sources)/.test(p ?? ''))) return;
    const h = heading(head), f = fields(body), entry = kind && (f.steps || f.start || f.way || f.valuables || (kind === 'gang' && f.what && h.title && / — /.test(head)));
    const number = Number(head.match(/^(\d+)[a-z]?\./)?.[1]) || undefined;
    const type = !entry ? 'topic' : kind === 'mission' && !number ? 'side' : kind;
    const base = { type, title: h.title.replace(/\*\*/g, ''), zh: [...new Set([...h.zh, ...(names.get(slug(h.title)) ?? [])])], aliases: h.map, chapter: h.chapter ?? (entry ? chapter : undefined), number: type === 'mission' ? number : undefined, path: path.filter(Boolean).slice(0, -1), file, unsure: /1 source|sources differ|not confirmed/i.test(body), spoiler: /\[SPOILER\]/.test(body) };
    if (entry) return records.push({ ...base, ...f });
    // 说明类：长的按段切开，表格切开后每段都带表头
    const blocks = body.split('\n');
    let part = [], size = 0, table = [];
    const out = [];
    for (const l of blocks) {
      if (/^\|/.test(l)) { if (table.length < 2) table.push(l); } else table = [];
      if (size + l.length > SIZE && part.length) { out.push(part.join('\n')); part = table.length === 2 && !table.includes(l) ? [...table] : []; size = part.join('\n').length; }
      part.push(l); size += l.length + 1;
    }
    out.push(part.join('\n'));
    out.forEach((t, i) => t.trim() && records.push({ ...base, part: out.length > 1 ? i + 1 : undefined, about: t.trim() }));
  };
  for (const line of text.split('\n')) {
    const h = line.match(/^(#{1,4}) (.+)/);
    if (!h) { lines.push(line); continue; }
    flush();
    path = path.slice(0, h[1].length - 1); path[h[1].length - 1] = h[2];
    if (h[1].length < 3) { const c = h[2].match(/chapter (\d)/i); if (c && !/and/i.test(h[2])) chapter = Number(c[1]); }
  }
  flush();
}

const seen = new Map();
for (const r of records) { const b = `${r.type}-${slug(r.title) || slug(r.file)}${r.part ? `-${r.part}` : ''}`, n = (seen.get(b) ?? 0) + 1; seen.set(b, n); r.id = n > 1 ? `${b}--${n}` : b; }

// 每章一条总览：按顺序列出主线，以及做完这条之后开什么
const missions = records.filter((r) => r.type === 'mission').sort((a, b) => a.number - b.number);
const TITLES = ['Prologue', 'Just Like Paradise', 'Paradise Lost', 'Vice City', 'Vice City, Baby', 'The End of the Road'];
const chapters = [0, 1, 2, 3, 4, 5].map((n) => ({ n, title: TITLES[n], missions: missions.filter((m) => m.chapter === n).map((m) => m.id) }));
const main = missions.filter((m) => !/^(Optional|Step|Before)/.test(m.title));
main.forEach((m, i) => { m.before = main[i - 1]?.title; m.after = main[i + 1]?.title; });
for (const c of chapters) {
  if (!c.missions.length) continue;
  const list = c.missions.map((id) => missions.find((m) => m.id === id));
  records.push({ id: `chapter-${c.n}`, type: 'chapter', title: c.n ? `Chapter ${c.n} main missions in order` : 'Prologue', zh: c.n ? [`第${'零一二三四五'[c.n]}章`, `第${c.n}章`] : ['序章'], aliases: [], chapter: c.n, path: [], file: 'index', about: list.map((m) => `${m.number}. ${m.title}${m.zh[0] ? ` [${m.zh[0]}]` : ''}${m.start ? `: ${m.start.split('\n')[0].slice(0, 160)}` : ''}`).join('\n') });
}
const cards = fs.existsSync(new URL('cards.json', DIR)) ? JSON.parse(read('cards.json')) : [];
fs.mkdirSync(new URL('../data/', import.meta.url), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify({ game: 'Grand Theft Auto VI', core: read('00-core.md'), chapters, records, cards }));
const count = {};
for (const r of records) count[r.type] = (count[r.type] ?? 0) + 1;
console.log(count, 'cards', cards.length, chapters.map((c) => `ch${c.n}:${c.missions.length}`).join(' '));
if (process.argv.includes('-v')) console.log(JSON.stringify(records.filter((r) => ['mission', 'side', 'gang'].includes(r.type)).filter((_, i) => [1, 40, 70, 100, 130, 160].includes(i)), null, 1).slice(0, 7000));
const nums = missions.map((m) => m.number), gap = Array.from({ length: 94 }, (_, i) => i + 1).filter((n) => !nums.includes(n));
console.log('missing main numbers', gap, 'no steps', records.filter((r) => ['mission', 'side', 'gang'].includes(r.type) && !r.steps && !r.way).map((r) => r.id), 'no zh', missions.filter((m) => !m.zh.length).length);
