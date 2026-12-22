// 把 guides/<游戏>/*.md 合成一个文件给网页用；来源和缺口留在原文件里
import fs from 'node:fs';
for (const { id } of JSON.parse(fs.readFileSync('guides/index.json', 'utf8'))) {
  const files = fs.readdirSync(`guides/${id}`).filter((f) => f.endsWith('.md') && !f.startsWith('00-')).sort();
  const all = files.map((f) => fs.readFileSync(`guides/${id}/${f}`, 'utf8').replace(/^## (Gaps|Sources)[^]*?(?=^## (?!Gaps|Sources)|(?![^]))/gm, '').replace(/^### \d+[a-z]?\. /gm, '### ').trim()).join('\n\n');
  fs.writeFileSync(`guides/${id}.md`, all);
  fs.copyFileSync(`guides/${id}/00-core.md`, `guides/${id}-core.md`);
  console.log(id, files.length, 'files', all.length, 'chars');
}
