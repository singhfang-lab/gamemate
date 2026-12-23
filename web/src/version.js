// 页面自带的版本号就是 app.js 地址里的指纹
const find = (html) => html.match(/app\.js\?v=(\w+)/)?.[1] ?? '';
export const mine = find(document.querySelector('script[type=module]')?.src ?? '');
/** 网站上是不是有更新的版本。同一个新版本只换一次，避免来回刷新 */
export async function newer() {
  try {
    const live = find(await (await fetch(`./?t=${Date.now()}`, { cache: 'no-store' })).text());
    if (!live || !mine || live === mine || sessionStorage.getItem('gamemate.tried') === live) return false;
    sessionStorage.setItem('gamemate.tried', live);
    return true;
  } catch { return false; }
}
