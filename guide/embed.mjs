// 给每条记录算向量，存成一个小文件；几百条直接在内存里比，不需要另设向量数据库
import fs from 'node:fs';
import { load } from './search.js';
import { embed } from '../server/gemini.js';
const lib = load(), out = {};
const texts = lib.docs.map((d) => `${d.r.path.slice(1).join(' > ')} ${d.text}`.slice(0, 6000));
for (let i = 0; i < texts.length; i += 50) { const v = await embed(texts.slice(i, i + 50), 'RETRIEVAL_DOCUMENT'); v.forEach((x, j) => { out[lib.docs[i + j].r.id] = Buffer.from(Int8Array.from(x, (n) => Math.round(n * 127)).buffer).toString('base64'); }); process.stdout.write('.'); }
fs.writeFileSync(new URL('./gta6.vectors.json', import.meta.url), JSON.stringify(out));
console.log(Object.keys(out).length);
