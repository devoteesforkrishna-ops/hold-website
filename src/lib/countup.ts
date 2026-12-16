const fmt = (value: number, format: string) => {
  switch (format) {
    case 'usd':
      return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(value);
    case 'usdCompact':
      return new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: 'USD',
        notation: 'compact',
        maximumFractionDigits: 1,
      }).format(value);
    case 'percent':
      return `${value.toFixed(1).replace(/\.0$/, '')}%`;
    default:
      return new Intl.NumberFormat('en-US').format(Math.round(value));
  }
};

const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

function animate(el: HTMLElement) {
  const target = Number(el.dataset.value);
  const format = el.dataset.format ?? 'number';
  const duration = 1600;
  const start = performance.now();
  const tick = (now: number) => {
    const t = Math.min(1, (now - start) / duration);
    el.textContent = fmt(target * easeOut(t), format);
    if (t < 1) requestAnimationFrame(tick);
    else el.textContent = fmt(target, format);
  };
  requestAnimationFrame(tick);
}

export function initCountUps() {
  const els = document.querySelectorAll<HTMLElement>('[data-countup]');
  if (!els.length) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window)) return;

  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        animate(entry.target as HTMLElement);
        io.unobserve(entry.target);
      }
    },
    { threshold: 0.4 },
  );

  els.forEach((el) => {
    el.textContent = fmt(0, el.dataset.format ?? 'number');
    io.observe(el);
  });
}
