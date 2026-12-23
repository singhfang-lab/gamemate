import { api } from './api.js';
const out = document.getElementById('out'), el = (t, s = '') => Object.assign(document.createElement(t), { textContent: s });
const table = (name, rows) => {
  out.append(el('h2', name));
  if (!rows.length) return out.append(el('p', '–'));
  const box = el('div'), tb = el('table'), keys = Object.keys(rows[0]), head = el('tr');
  box.className = 'scroll'; keys.forEach((k) => head.append(el('th', k))); tb.append(head);
  for (const r of rows) { const tr = el('tr'); keys.forEach((k) => tr.append(el('td', typeof r[k] === 'number' && !Number.isInteger(r[k]) ? r[k].toFixed(3) : /_at$|^at$/.test(k) && r[k] ? new Date(r[k]).toLocaleString() : r[k] ?? ''))); tb.append(tr); }
  box.append(tb); out.append(box);
};
try {
  const d = await api('admin');
  table('Overview', [d.sum]);
  table('Cost, 30 days', d.costs);
  table('Sessions, with cost per hour', d.plays.map((p) => ({ created_at: p.created_at, game: p.game, minutes: p.seconds / 60, reason: p.reason, usd: p.usd, usd_per_hour: p.seconds > 60 ? p.usd / p.seconds * 3600 : null })));
  table('Orders', d.sales); table('Reports', d.reports); table('Calls that would not hang up', d.stuck);
} catch { out.append(el('p', 'Sign in on the home page with an admin email first.')); }
