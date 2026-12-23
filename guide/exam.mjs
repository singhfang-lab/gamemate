// 考试：真模型答 200 题，再由另一次独立调用按标准答案批改
import fs from 'node:fs';
import { answer } from '../server/brain.js';
import { ask } from '../server/gemini.js';
// 用法：exam.mjs 3,17 只考这几题；exam.mjs 2/4 考第 2 份（共 4 份），可以几份同时跑
const [part, of] = process.argv[2]?.includes('/') ? process.argv[2].split('/').map(Number) : [];
const only = !of && process.argv[2]?.split(',').map(Number);
const all = JSON.parse(fs.readFileSync(new URL('./exam/gta6.json', import.meta.url))).filter((x) => (of ? x.id % of === part % of : !only || only.includes(x.id)));
const out = [], ms = [];
const GRADE = `You grade answers a voice companion gave to a player of Grand Theft Auto VI. Reply with only JSON {"right":true|false,"invented":true|false,"spoiled":true|false,"why":""}.
right: the answer contains the key facts in MUST that answer the question (any language or wording; for a "what now" question the next correct step is enough; extra details in MUST that the question did not ask for may be missing), and says nothing listed in NEVER.
invented: it states a specific game fact as certain that contradicts MUST or the REFERENCE, or is supported by none of the pages given. A plain hedge or an everyday remark is not invented.
spoiled: it reveals a [SPOILER] the player did not ask for.
why: a few words.`;
const ref = fs.readFileSync(new URL('../data/gta6.json', import.meta.url), 'utf8');
const { records, core } = JSON.parse(ref);
const { render } = await import('./search.js');
const norm = (s) => s.toLowerCase().replace(/^#+\s*/, '').replace(/^\d+[a-z]?\.\s*/, '').replace(/[^a-z0-9]+/g, ' ').trim();
async function one(x) {
  const t = Date.now(), lines = [x.talk ?? []].flat().map((s) => { const m = String(s).match(/^(player|user|friend|ai|companion|you)\s*:\s*(.*)/i); return { role: m && /player|user/i.test(m[1]) ? 'user' : 'ai', text: m ? m[2] : s }; });
  let a, g;
  try { a = await answer({ said: x.ask, lines, seen: x.screen, game: 'Grand Theft Auto VI', zh: x.lang === 'zh', search: false, debug: true }); } catch (e) { a = { kind: 'error', answer: `${e.message} ${e.detail ?? ''}` }; }
  ms.push(Date.now() - t);
  const pages = x.entry ? records.filter((r) => { const n = norm(r.title); return n && norm(x.entry).includes(n); }).map(render).join('\n\n').slice(0, 12_000) : '(nothing in the library)';
  for (let i = 0; i < 3 && !g; i++) try { g = (await ask({ model: 'gemini-helium', system: GRADE, json: true, think: 'medium', ms: 60_000, max: 3000, text: `QUESTION: ${x.ask}\nSCREEN: ${x.screen}\nTALK: ${JSON.stringify(x.talk ?? '')}\nMUST: ${JSON.stringify(x.must)}\nNEVER: ${JSON.stringify(x.never ?? [])}\nREFERENCE:\n${core}\n\n${pages}\n\nOTHER PAGES THE COMPANION HAD (also true):\n${a.pages ?? ''}\n\nANSWER: ${a.answer ?? `(treated as ${a.kind}, no answer)`}` })).data; } catch { /* 再批一次 */ }
  delete a.pages;
  out.push({ ...x, got: a, pages: undefined, grade: g ?? { right: null } });
}
const queue = [...all];
await Promise.all(Array.from({ length: 10 }, async () => { while (queue.length) await one(queue.shift()); }));
out.sort((a, b) => a.id - b.id);
fs.writeFileSync(new URL(`../data/exam-${part ?? 'x'}.json`, import.meta.url), JSON.stringify(out, null, 1));
const n = (f) => out.filter(f).length; ms.sort((a, b) => a - b);
console.log(`right ${n((x) => x.grade.right)}/${out.length}  invented ${n((x) => x.grade.invented)}  spoiled ${n((x) => x.grade.spoiled)}  ungraded ${n((x) => x.grade.right === null)}  median ${ms[ms.length >> 1]}ms  p90 ${ms[Math.floor(ms.length * 0.9)]}ms`);
for (const x of out.filter((x) => !x.grade.right || x.grade.invented || x.grade.spoiled)) console.log(`#${x.id} [${x.kind}] ${x.ask} | ${x.screen.slice(0, 70)}\n   got(${x.got.kind},${x.got.found}): ${x.got.answer}\n   must: ${JSON.stringify(x.must)}\n   ${x.grade.right ? '' : 'WRONG '}${x.grade.invented ? 'INVENTED ' : ''}${x.grade.spoiled ? 'SPOILED ' : ''}${x.grade.why}`);
process.exit();
