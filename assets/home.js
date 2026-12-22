// Home page: the line between Glass and Liquid Glass.
const root = document.querySelector('.r');
const range = document.querySelector('.a-r');
let frame = 0;
const set = (v) => root.style.setProperty('--v', String(v));

range.addEventListener('input', () => {
  cancelAnimationFrame(frame);
  set(range.value / 100);
});

// The arrow keys move the line in clear steps.
range.addEventListener('keydown', (event) => {
  const step = { ArrowLeft: -5, ArrowDown: -5, ArrowRight: 5, ArrowUp: 5 }[event.key];
  if (!step) return;
  event.preventDefault();
  cancelAnimationFrame(frame);
  range.value = Number(range.value) + step;
  set(range.value / 100);
});

// On opening, the line settles once from the frost side to the middle.
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
  const start = performance.now();
  const step = (now) => {
    const k = Math.min(1, (now - start - 250) / 1500);
    if (k > 0) {
      const v = 0.74 - 0.24 * (1 - Math.pow(1 - k, 4));
      set(v);
      range.value = v * 100;
    }
    if (k < 1) frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);
}
