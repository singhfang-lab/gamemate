export class Fail extends Error { constructor(code, status = 0, extra = {}) { super(code); Object.assign(this, { status, extra }); } }
/** 跟我们自己的服务器说话 */
export async function api(path, body, { ms = 20_000, keepalive = false } = {}) {
  let r;
  try { r = await fetch(`/api/${path}`, { method: body === undefined ? 'GET' : 'POST', keepalive, signal: AbortSignal.timeout(ms), headers: body === undefined ? {} : { 'content-type': 'application/json', 'x-gamemate': '1' }, body: body === undefined ? undefined : JSON.stringify(body) }); } catch { throw new Fail('offline'); }
  const o = await r.json().catch(() => ({ error: 'server' }));
  if (!r.ok) throw new Fail(o.error ?? 'server', r.status, o);
  return o;
}
