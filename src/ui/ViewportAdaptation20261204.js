import './ViewportAdaptation20261204.css';

const PATCH_FLAG = Symbol.for('clbwzzz.viewportAdaptation20261204');

function clampNumber(value, min, max) {
  return Math.max(min, Math.min(max, Number(value) || min));
}

function applyViewportClasses() {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const vv = window.visualViewport;
  const width = Math.max(1, Math.round(vv?.width || window.innerWidth || root.clientWidth || 1));
  const height = Math.max(1, Math.round(vv?.height || window.innerHeight || root.clientHeight || 1));
  const dpr = clampNumber(window.devicePixelRatio || 1, 1, 3);
  const aspect = width / height;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches || Number(navigator.maxTouchPoints) > 0;
  // 手机横屏如 844×390：宽度虽然超过 720，但触屏 + 低高度仍按手机处理。
  const phone = width < 720 || (coarse && height < 560);

  root.style.setProperty('--app-vw', `${width}px`);
  root.style.setProperty('--app-vh', `${height}px`);
  root.style.setProperty('--app-dpr', String(dpr));
  root.classList.toggle('vp-mobile', phone);
  root.classList.toggle('vp-tablet', !phone && width < 1100);
  root.classList.toggle('vp-desktop', width >= 1100);
  root.classList.toggle('vp-portrait', height > width);
  root.classList.toggle('vp-landscape', width >= height);
  root.classList.toggle('vp-wide', aspect >= 1.72);
  root.classList.toggle('vp-ultrawide', aspect >= 2.05);
  root.classList.toggle('vp-short', height < 700);
  root.classList.toggle('vp-touch', coarse);
  root.dataset.viewport = phone ? 'mobile' : width < 1100 ? 'tablet' : 'desktop';
  root.dataset.viewportAspect = aspect.toFixed(4);
}

export function installViewportAdaptation20261204() {
  if (typeof window === 'undefined' || globalThis[PATCH_FLAG]) return;
  globalThis[PATCH_FLAG] = true;

  let raf = 0;
  const schedule = () => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      applyViewportClasses();
    });
  };

  applyViewportClasses();
  window.addEventListener('resize', schedule, { passive: true });
  window.visualViewport?.addEventListener('resize', schedule, { passive: true });
  window.visualViewport?.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('orientationchange', () => {
    schedule();
    requestAnimationFrame(schedule);
  }, { passive: true });
  window.screen?.orientation?.addEventListener?.('change', schedule);

  // 部分移动浏览器在地址栏动画期间不会及时触发 window.resize。
  const observer = new ResizeObserver(schedule);
  if (document.body) observer.observe(document.body);
  globalThis.__viewportAdaptation20261204 = {
    refresh: applyViewportClasses,
    disconnect: () => observer.disconnect(),
  };
}
