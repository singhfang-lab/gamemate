// 给 app.js 和 style.css 的地址带上内容指纹，更新后手机不会拿旧缓存混用
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
let html = readFileSync('index.html', 'utf8');
for (const f of ['app.js', 'style.css']) html = html.replace(new RegExp(`"${f}(\\?v=\\w+)?"`), `"${f}?v=${createHash('sha1').update(readFileSync(f)).digest('hex').slice(0, 8)}"`);
writeFileSync('index.html', html);
