// 打包网页到 web/dist。正式发布时必须填好运营主体和联系方式
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { config } from '../server/config.js';
const at = (p) => new URL(p, import.meta.url).pathname, release = process.argv.includes('--release');
const vars = { OPERATOR: process.env.OPERATOR, SUPPORT: process.env.SUPPORT_EMAIL, TERMS_VERSION: config.termsVersion };
if (release && (!vars.OPERATOR || !vars.SUPPORT)) throw new Error('Set OPERATOR and SUPPORT_EMAIL before a release build');
fs.rmSync(at('dist'), { recursive: true, force: true });
fs.cpSync(at('public'), at('dist'), { recursive: true });
await build({ entryPoints: ['app', 'pay', 'doc', 'admin'].map((f) => at(`src/${f}.js`)), bundle: true, minify: true, format: 'esm', target: 'safari16', outdir: at('dist') });
const mark = (f) => createHash('sha1').update(fs.readFileSync(at(`dist/${f}`))).digest('hex').slice(0, 8);
for (const f of ['index', 'pay', 'terms', 'privacy', 'admin']) {
  let s = fs.readFileSync(at(`${f}.html`), 'utf8').replace(/\{\{(\w+)\}\}/g, (_, k) => (vars[k] ?? `[${k}]`).replace(/[<>&"]/g, ''));
  s = s.replace(/"(\/?)((?:app|pay|doc|admin)\.js|style\.css)"/g, (_, a, b) => `"${a}${b}?v=${mark(b)}"`);
  fs.writeFileSync(at(`dist/${f}.html`), s);
}
console.log('web/dist ready');
