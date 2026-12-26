// Достижения ВЯТГУ RUN: определения, проверка условий и прогресс для экрана «Достижения».
// Здесь нет DOM: модуль чисто считается и в браузере, и в Node-тестах.
//
// Каждое достижение описывается так:
//   id      — постоянный ключ для localStorage (не меняйте после релиза);
//   icon    — эмодзи-значок (системный шрифт, без картинок);
//   title   — короткое название;
//   desc    — что нужно сделать;
//   goal    — целевое значение;
//   unit    — единица измерения для прогресса;
//   value(ctx) — текущее значение по накопленной статистике ctx.stats.
//
// Достижения только награждают: они никогда не сгорают и не мешают бегу.

import { formatNumber } from './utils.js';

export const ACHIEVEMENTS = Object.freeze(
  [
    {
      id: 'start',
      icon: '🏃',
      title: 'На старт!',
      desc: 'Пробежать 100 метров за одну пробежку.',
      unit: 'м',
      goal: 100,
      value: (ctx) => ctx.stats.maxRun,
    },
    {
      id: 'half-k',
      icon: '🥉',
      title: 'Полкилометра',
      desc: 'Пробежать 500 метров за одну пробежку.',
      unit: 'м',
      goal: 500,
      value: (ctx) => ctx.stats.maxRun,
    },
    {
      id: 'kilo',
      icon: '🥇',
      title: 'Километр',
      desc: 'Пробежать 1000 метров за одну пробежку.',
      unit: 'м',
      goal: 1000,
      value: (ctx) => ctx.stats.maxRun,
    },
    {
      id: 'two-k',
      icon: '🏆',
      title: 'Два километра',
      desc: 'Пробежать 2000 метров за одну пробежку.',
      unit: 'м',
      goal: 2000,
      value: (ctx) => ctx.stats.maxRun,
    },
    {
      id: 'three-k',
      icon: '👑',
      title: 'Три километра',
      desc: 'Пробежать 3000 метров за одну пробежку.',
      unit: 'м',
      goal: 3000,
      value: (ctx) => ctx.stats.maxRun,
    },
    {
      id: 'coins-15',
      icon: '🪙',
      title: 'Первая стипендия',
      desc: 'Собрать 15 монет за одну пробежку.',
      unit: 'монет',
      goal: 15,
      value: (ctx) => ctx.stats.maxRunCoins,
    },
    {
      id: 'coins-40',
      icon: '💰',
      title: 'Копилка баллов',
      desc: 'Собрать 40 монет за одну пробежку.',
      unit: 'монет',
      goal: 40,
      value: (ctx) => ctx.stats.maxRunCoins,
    },
    {
      id: 'coins-80',
      icon: '🤑',
      title: 'Золотая копилка',
      desc: 'Собрать 80 монет за одну пробежку.',
      unit: 'монет',
      goal: 80,
      value: (ctx) => ctx.stats.maxRunCoins,
    },
    {
      id: 'coins-total-100',
      icon: '🏦',
      title: 'Сто монет',
      desc: 'Собрать 100 монет за всё время.',
      unit: 'монет',
      goal: 100,
      value: (ctx) => ctx.stats.totalCoins,
    },
    {
      id: 'coins-total-500',
      icon: '💎',
      title: 'Кладоискатель',
      desc: 'Собрать 500 монет за всё время.',
      unit: 'монет',
      goal: 500,
      value: (ctx) => ctx.stats.totalCoins,
    },
    {
      id: 'jumps-50',
      icon: '🦘',
      title: 'Прыгун',
      desc: 'Прыгнуть 50 раз за всё время.',
      unit: 'прыжков',
      goal: 50,
      value: (ctx) => ctx.stats.totalJumps,
    },
    {
      id: 'clears-25',
      icon: '🎯',
      title: 'Точно в цель',
      desc: 'Перепрыгнуть стопку учебников 25 раз.',
      unit: 'раз',
      goal: 25,
      value: (ctx) => ctx.stats.totalClears,
    },
    {
      id: 'clears-run-10',
      icon: '🤸',
      title: 'Акробат',
      desc: 'Перепрыгнуть 10 стопок учебников за одну пробежку.',
      unit: 'раз',
      goal: 10,
      value: (ctx) => ctx.stats.maxRunClears,
    },
    {
      id: 'arc-10',
      icon: '⭐',
      title: 'Высший балл',
      desc: 'Собрать 10 монет из дуги над учебниками — их берут в прыжке.',
      unit: 'монет',
      goal: 10,
      value: (ctx) => ctx.stats.totalArcCoins,
    },
    {
      id: 'bumps-10',
      icon: '😅',
      title: 'Оптимист',
      desc: 'Споткнуться 10 раз и каждый раз бежать дальше.',
      unit: 'раз',
      goal: 10,
      value: (ctx) => ctx.stats.totalBumps,
    },
    {
      id: 'milestones-5',
      icon: '🎉',
      title: 'Юбиляр',
      desc: 'Добежать до отметки 500 метров 5 раз.',
      unit: 'раз',
      goal: 5,
      value: (ctx) => ctx.stats.totalMilestones,
    },
    {
      id: 'records-3',
      icon: '📈',
      title: 'Растём',
      desc: 'Побить свой личный рекорд 3 раза.',
      unit: 'раз',
      goal: 3,
      value: (ctx) => ctx.stats.recordsBeaten,
    },
    {
      id: 'storm-500',
      icon: '🔥',
      title: 'Скоростной',
      desc: 'Пробежать 500 метров в темпе «Огонь».',
      unit: 'м',
      goal: 500,
      value: (ctx) => ctx.stats.bestStorm,
    },
    {
      id: 'brisk-1000',
      icon: '💨',
      title: 'На всех парах',
      desc: 'Пробежать 1000 метров в темпе «Бодрый».',
      unit: 'м',
      goal: 1000,
      value: (ctx) => ctx.stats.bestBrisk,
    },
    {
      id: 'calm-500',
      icon: '🧘',
      title: 'Спокойствие — сила',
      desc: 'Пробежать 500 метров в темпе «Тихий».',
      unit: 'м',
      goal: 500,
      value: (ctx) => ctx.stats.bestCalm,
    },
    {
      id: 'magnet-5',
      icon: '🧲',
      title: 'Магнит',
      desc: 'Собрать 5 бонусов-магнитов.',
      unit: 'раз',
      goal: 5,
      value: (ctx) => ctx.stats.totalMagnets,
    },
    {
      id: 'double-5',
      icon: '🚀',
      title: 'Отличник',
      desc: 'Собрать 5 бонусов «×2 балла».',
      unit: 'раз',
      goal: 5,
      value: (ctx) => ctx.stats.totalDoubles,
    },
    {
      id: 'clean-500',
      icon: '🛡️',
      title: 'Чистая сессия',
      desc: 'Пробежать 500 метров без единого столкновения за одну пробежку.',
      unit: 'м',
      goal: 500,
      value: (ctx) => ctx.stats.maxClean,
    },
    {
      id: 'collector-10',
      icon: '🎖️',
      title: 'Коллекционер',
      desc: 'Открыть 10 достижений.',
      unit: 'достижений',
      goal: 10,
      value: (ctx) => ctx.unlockedCount,
    },
  ].map((definition) => Object.freeze(definition)),
);

const KNOWN_IDS = new Set(ACHIEVEMENTS.map((definition) => definition.id));

/** Сколько известных игре достижений уже открыто. */
export function countUnlocked(unlocked) {
  if (!unlocked || typeof unlocked !== 'object') return 0;
  let count = 0;
  for (const id of Object.keys(unlocked)) {
    if (KNOWN_IDS.has(id)) count += 1;
  }
  return count;
}

/**
 * Проверяет все достижения и возвращает те, что открылись только что.
 * unlocked — объект { id: датаISO }; функция его не изменяет.
 * Достаточно вызвать повторно, если за один шаг открылось несколько достижений
 * (например, «Коллекционер» догонит только что полученные).
 */
export function evaluateAchievements({ stats, unlocked = {}, unlockedCount = null }) {
  let count = unlockedCount == null ? countUnlocked(unlocked) : unlockedCount;
  const fresh = [];
  for (const definition of ACHIEVEMENTS) {
    if (unlocked[definition.id]) continue;
    const value = definition.value({ stats, unlockedCount: count });
    if (Number.isFinite(value) && value >= definition.goal) {
      fresh.push(definition);
      count += 1; // «Коллекционер» в этом же проходе увидит только что открытые достижения
    }
  }
  return fresh;
}

/**
 * Готовит данные для экрана достижений: все записи по порядку, с прогрессом.
 * Открытые — с датой, закрытые — с прогрессом «сколько / цель».
 */
export function buildAchievementEntries({ stats, unlocked = {} }) {
  const count = countUnlocked(unlocked);
  const ctx = { stats, unlockedCount: count };
  return ACHIEVEMENTS.map((definition) => {
    const done = Boolean(unlocked[definition.id]);
    const raw = definition.value(ctx);
    const current = Number.isFinite(raw) ? Math.max(0, raw) : 0;
    const value = done ? definition.goal : Math.min(current, definition.goal);
    const percent = done ? 100 : Math.min(100, Math.floor((current / definition.goal) * 100));
    const progressText = `${formatNumber(current > definition.goal ? definition.goal : current)} / ${formatNumber(definition.goal)} ${definition.unit}`;
    return {
      ...definition,
      done,
      date: done ? unlocked[definition.id] : null,
      value,
      percent,
      progressText,
    };
  });
}

export function achievementSummary(unlocked = {}) {
  return { unlocked: countUnlocked(unlocked), total: ACHIEVEMENTS.length };
}
