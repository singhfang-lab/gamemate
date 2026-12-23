import { one } from './db.js';
const LIVE = 'left_seconds > 0 and (expires_at is null or expires_at > now())';
export const balance = async (user, first = one) => (await first(`select coalesce(sum(left_seconds),0)::int n, coalesce(bool_or(source <> 'trial'), false) paid from grants where user_id=$1 and ${LIVE}`, [user]));

/** 加时长。ref 相同只会加一次，所以支付平台重复通知也不怕 */
export async function grant(run, first, { user, source, ref, seconds, days, until }) {
  const g = await first("insert into grants (user_id, source, ref, seconds, left_seconds, expires_at) values ($1,$2,$3,$4,$4,coalesce($6::timestamptz, now() + $5 * interval '1 day')) on conflict (ref) do nothing returning id", [user, source, ref, seconds, days ?? null, until ?? null]);
  if (g) await run('insert into ledger (user_id, grant_id, seconds, reason) values ($1,$2,$3,$4)', [user, g.id, seconds, source]);
  return Boolean(g);
}
/** 扣时长，先扣快过期的。返回实际扣了多少秒 */
export async function spend(run, { user, play, seconds }) {
  let need = seconds;
  for (const g of await run(`select id, left_seconds from grants where user_id=$1 and ${LIVE} order by expires_at nulls last, id for update`, [user])) {
    if (need <= 0) break;
    const n = Math.min(need, g.left_seconds);
    await run('update grants set left_seconds = left_seconds - $2 where id=$1', [g.id, n]);
    // 同一局、同一笔来源合并成一行流水
    const [row] = await run("select id from ledger where play_id=$1 and grant_id=$2 and reason='play'", [play, g.id]);
    if (row) await run('update ledger set seconds = seconds - $2, at = now() where id=$1', [row.id, n]);
    else await run("insert into ledger (user_id, grant_id, play_id, seconds, reason) values ($1,$2,$3,$4,'play')", [user, g.id, play, -n]);
    need -= n;
  }
  return seconds - need;
}
/** 退款：收回还没用完的 */
export async function revoke(run, first, ref) {
  const g = await first('select id, user_id, left_seconds from grants where ref=$1 for update', [ref]);
  if (!g?.left_seconds) return;
  await run('update grants set left_seconds=0 where id=$1', [g.id]);
  await run("insert into ledger (user_id, grant_id, seconds, reason) values ($1,$2,$3,'refund')", [g.user_id, g.id, -g.left_seconds]);
}
