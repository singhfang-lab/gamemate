const MIN = 20, MAX = 75;

/** 画面和文字之间的分隔条：竖屏上下拖，横屏左右拖，两种方向各自记住 */
export function splitter(bar, panes, store) {
  const wide = matchMedia('(min-aspect-ratio: 1/1)');
  const key = () => (wide.matches ? 'split-wide' : 'split-tall');
  const get = () => Number(store.getItem(key())) || (wide.matches ? 60 : 42);
  const set = (v, save = true) => {
    v = Math.round(Math.max(MIN, Math.min(MAX, v)) * 10) / 10;
    panes.style.setProperty('--split', `${v}%`);
    bar.setAttribute('aria-valuenow', Math.round(v));
    bar.setAttribute('aria-orientation', wide.matches ? 'vertical' : 'horizontal');
    if (save) store.setItem(key(), v);
  };
  bar.addEventListener('pointerdown', (e) => { bar.setPointerCapture(e.pointerId); bar.classList.add('drag'); });
  bar.addEventListener('pointermove', (e) => {
    if (!bar.hasPointerCapture(e.pointerId)) return;
    const b = panes.getBoundingClientRect(), half = 11;
    set(wide.matches ? ((e.clientX - half - b.left) / b.width) * 100 : ((e.clientY - half - b.top) / b.height) * 100);
  });
  for (const end of ['pointerup', 'pointercancel']) bar.addEventListener(end, () => bar.classList.remove('drag'));
  bar.addEventListener('keydown', (e) => {
    const step = { ArrowUp: -5, ArrowLeft: -5, ArrowDown: 5, ArrowRight: 5 }[e.key];
    if (step) { e.preventDefault(); set(get() + step); }
  });
  wide.addEventListener('change', () => set(get(), false));
  set(get(), false);
}
