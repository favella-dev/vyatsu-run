// Небольшие математические и текстовые помощники без зависимостей.

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export const lerp = (a, b, t) => a + (b - a) * t;

export const easeOutCubic = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);

export const easeInOutQuad = (t) => {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
};

export const wrap = (value, period) => ((value % period) + period) % period;

export const distanceBetween = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);

/** Быстрый детерминированный ГПСЧ (mulberry32) — удобно для тестов. */
export function createSeededRng(seed = 1) {
  let state = seed >>> 0 || 1;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function pick(array, rng = Math.random) {
  return array[Math.min(array.length - 1, Math.floor(rng() * array.length))];
}

export function randomBetween(min, max, rng = Math.random) {
  return min + (max - min) * rng();
}

/** Русское склонение после числа: plural(5, 'балл', 'балла', 'баллов') → «баллов». */
export function plural(value, one, few, many) {
  const n = Math.abs(Math.trunc(Number(value) || 0)) % 100;
  const last = n % 10;
  if (n >= 11 && n <= 14) return many;
  if (last === 1) return one;
  if (last >= 2 && last <= 4) return few;
  return many;
}

let numberFormatter = null;

/** 1250 → «1 250». Использует локализованные пробелы, если Intl доступен. */
export function formatNumber(value) {
  const n = Math.max(0, Math.round(Number.isFinite(value) ? value : 0));
  try {
    if (!numberFormatter) numberFormatter = new Intl.NumberFormat('ru-RU');
    return numberFormatter.format(n).replace(/[\u00a0\u202f]/g, '\u202f');
  } catch {
    return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  }
}
