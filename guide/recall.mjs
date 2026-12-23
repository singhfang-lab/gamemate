import fs from 'node:fs';
import { load } from './search.js';
import { embed } from '../server/gemini.js';
const lib = load(), exam = JSON.parse(fs.readFileSync(new URL('./exam/gta6.json', import.meta.url))).filter((x) => x.entry);
const vec = Object.entries(JSON.parse(fs.readFileSync(new URL('./gta6.vectors.json', import.meta.url)))).map(([id, b]) => [id, new Int8Array(Uint8Array.from(Buffer.from(b, 'base64')).buffer)]);
const n = (s) => s.toLowerCase().replace(/^#+\s*/, '').replace(/^\d+[a-z]?\.\s*/, '').replace(/[^a-z0-9]+/g, ' ').trim();
const texts = exam.map((x) => [x.talk && [x.talk].flat().join(' '), x.ask, x.screen].filter(Boolean).join('\n')), qs = [];
for (let i = 0; i < texts.length; i += 50) qs.push(...await embed(texts.slice(i, i + 50)));
const scale = (v) => { const s = vec.map(([id, d]) => [id, d.reduce((a, b, i) => a + b * v[i], 0) / 127]).sort((a, b) => b[1] - a[1]).slice(0, 20); const hi = s[0][1], lo = s.at(-1)[1]; return new Map(s.map(([id, x]) => [id, (x - lo) / (hi - lo || 1)])); };
const heads = new Map(lib.docs.map((d) => [d.r.id, d.r]));
const ok = (ids, e) => { const w = n(e); return ids.some((id) => { const r = heads.get(id), t = n(r.title); return w.startsWith(t) || (t && w.includes(t)); }); };
const run = { keyword: (x) => lib.search([[x.ask, 1], [x.screen, 0.6], [[x.talk].flat().join(' '), 0.3]], { limit: 20_000 }).map((r) => r.id), vector: (x, v) => [...scale(v).keys()].slice(0, 8), both: (x, v) => lib.search([[x.ask, 1], [x.screen, 0.6], [[x.talk].flat().join(' '), 0.3]], { extra: scale(v), limit: 20_000 }).map((r) => r.id) };
for (const [name, f] of Object.entries(run)) { const miss = [], by = {}; exam.forEach((x, i) => { const hit = ok(f(x, qs[i]), x.entry); (by[x.lang] ??= [0, 0])[1]++; if (hit) by[x.lang][0]++; else miss.push(x); }); console.log(name, by); if (name === 'both') for (const x of miss) console.log('  miss', x.id, x.ask, '|', x.screen.slice(0, 60), '|', x.entry); }
