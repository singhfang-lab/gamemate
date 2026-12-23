// 模拟付款页。接入真实支付后，用户会去支付平台自己的页面，这一页就不用了
import { api } from './api.js';
import { lang, t } from './i18n.js';
const $ = (id) => document.getElementById(id), zh = lang === 'zh', id = new URLSearchParams(location.search).get('order') ?? '';
document.documentElement.lang = zh ? 'zh-CN' : 'en';
$('title').textContent = zh ? '模拟付款' : 'Test payment';
$('warn').textContent = zh ? '这是测试页，不会扣钱，也不需要填任何卡号。' : 'This is a test page. No money is taken and no card is needed.';
$('ok').textContent = zh ? '模拟付款成功' : 'Pretend it worked';
$('no').textContent = zh ? '模拟付款失败' : 'Pretend it failed';
const bad = (e) => { $('bad').textContent = typeof t[e.message] === 'string' ? t[e.message] : t.server; };
try {
  const o = await api(`orders/${id}`);
  $('what').textContent = `${o.product === 'month' ? `${t.monthly} · ` : ''}${t.hours(o.seconds / 3600)}`;
  $('price').textContent = new Intl.NumberFormat(zh ? 'zh-CN' : 'en-US', { style: 'currency', currency: o.currency, currencyDisplay: 'narrowSymbol' }).format(o.cents / 100);
  for (const b of ['ok', 'no']) $(b).onclick = async () => { $('ok').disabled = $('no').disabled = true; try { await api(`orders/${id}/pretend`, { ok: b === 'ok' }); location.replace(`/?paid=${b === 'ok' ? 1 : 0}`); } catch (e) { bad(e); $('ok').disabled = $('no').disabled = false; } };
} catch (e) { bad(e); $('ok').hidden = $('no').hidden = true; }
