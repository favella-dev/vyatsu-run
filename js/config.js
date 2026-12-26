// Единые настройки игры: меняйте здесь баланс, тексты и палитру.

export const TEMPO_IDS = Object.freeze(['calm', 'brisk', 'storm']);
export const DEFAULT_TEMPO = 'brisk';

export function normalizeTempo(value) {
  return TEMPO_IDS.includes(value) ? value : DEFAULT_TEMPO;
}

export const TEMPO_INFO = Object.freeze({
  calm: {
    label: 'Тихий',
    hint: 'Спокойный бег: одно препятствие в ряду, большие промежутки, скорость до 21 метра в секунду.',
  },
  brisk: {
    label: 'Бодрый',
    hint: 'Динамично: иногда два препятствия в ряду, повороты между полосами, змейки монет и скорость до 28 метров в секунду.',
  },
  storm: {
    label: 'Огонь',
    hint: 'Максимальная сложность: часто по два препятствия в ряду, повороты и скорость до 36 метров в секунду.',
  },
});

export const GAME = {
  lanes: [-1, 0, 1],

  // Мир и перспектива
  firstRowZ: 34,
  farDistance: 80,
  perspK: 0.05,

  // Игрок
  laneSwitchTime: 0.1,
  jumpDuration: 0.64,
  jumpClearHeight: 0.4, // выше этой высоты прыжка стопка учебников считается перепрыгнутой
  arcJumpMin: 0.25, // минимальная высота прыжка, чтобы поймать монету из дуги
  slideDuration: 0.72,
  slideClearHeight: 0.55, // насколько глубоко нужно присесть, чтобы проехать под перекладиной

  // Очки
  coinValue: 10,
  milestoneStep: 500,
  milestoneBonus: 50,
  surgeTime: 3.2, // короткий «разгон» после каждой вехи, секунд
  surgeFactor: 1.12,

  // Столкновения: без проигрыша, только мягкое замедление
  collideZ: 0.95,
  laneHitRadius: 0.6,
  coinZ: 1,
  coinLaneRadius: 0.58,
  magnetLaneRadius: 1.05, // при активном магните монеты собираются и из соседних полос
  powerLaneRadius: 0.62,
  invulnTime: 0.85,
  bumpSlowFactor: 0.55,
  bumpRecover: 0.85,

  // Бонусы
  magnetTime: 8,
  doubleTime: 8,

  // Спавн
  coinSpacing: 2.3,
  spawnBuffer: 0,

  // Темпы: от спокойного к «Огню». Всегда свободна хотя бы одна полоса из трёх.
  tempos: {
    calm: {
      startSpeed: 12.5,
      maxSpeed: 21,
      rampDistance: 750,
      gapMin: 1.3,
      gapMax: 1.65,
      doubleChance: 0, // в тихом темпе препятствие всегда одно
      lowChance: 0.68,
      barrierChance: 0.14,
      slalomChance: 0,
      slalomGapMin: 0,
      slalomGapMax: 0,
      arcChance: 0.22,
      zigzagChance: 0,
      powerChance: 0.05,
    },
    brisk: {
      startSpeed: 16,
      maxSpeed: 28,
      rampDistance: 650,
      gapMin: 1.0,
      gapMax: 1.35,
      doubleChance: 0.45,
      lowChance: 0.62,
      barrierChance: 0.16,
      slalomChance: 0.18,
      slalomGapMin: 0.5,
      slalomGapMax: 0.62,
      arcChance: 0.32,
      zigzagChance: 0.25,
      powerChance: 0.06,
    },
    storm: {
      startSpeed: 20,
      maxSpeed: 36,
      rampDistance: 600,
      gapMin: 0.8,
      gapMax: 1.08,
      doubleChance: 0.7,
      lowChance: 0.56,
      barrierChance: 0.18,
      slalomChance: 0.3,
      slalomGapMin: 0.46,
      slalomGapMax: 0.58,
      arcChance: 0.36,
      zigzagChance: 0.3,
      powerChance: 0.07,
    },
  },
  speedApproach: 0.55, // м/с², плавный разгон и торможение
};

export const DEFAULT_SETTINGS = Object.freeze({
  tempo: DEFAULT_TEMPO,
  sound: false,
  haptics: false,
});

export const STORAGE_KEYS = Object.freeze({
  settings: 'vyatsu-run:settings:v1',
  best: 'vyatsu-run:best:v1',
  stats: 'vyatsu-run:stats:v1',
  achievements: 'vyatsu-run:achievements:v1',
});

export const COLORS = Object.freeze({
  navy950: '#06162c',
  navy900: '#0b223f',
  navy800: '#12345d',
  navy700: '#1a467a',
  blue500: '#3f8fd8',
  blue400: '#6fb6f2',
  blue300: '#a9d7ff',
  gold: '#ffc857',
  goldSoft: '#ffd66b',
  goldDeep: '#ffb62e',
  coral: '#ff6b5a',
  coralDeep: '#e8503f',
  mint: '#53d6a4',
  paper: '#f4f8fc',
  white: '#ffffff',
  ink: '#0a2240',
});

export const PHRASES = Object.freeze({
  bumpBooks: [
    'Учебники рассыпались. Ты — нет!',
    'Ой, стопка учебников! Бежим дальше.',
    'Пыль с конспектов сдули — и дальше.',
    'Учебники в сторону — ты цел, бежим!',
    'Конспекты подождут. Ты молодец!',
  ],
  bumpBarrier: [
    'Низкая перекладина! В следующий раз присядем — и проедем.',
    'Ой, перекладина! Ты в порядке, бежим дальше.',
    'Перекладина задела? Ничего, пригнись в следующий раз!',
    'Под перекладиной нужен присед. Сейчас — просто дальше!',
    'Перекладина не пустила напрямик — присядем в другой раз!',
  ],
  bumpFence: [
    'Ограждение! Обошлось — бежим дальше.',
    'Почти обошёл. Ничего страшного!',
    'Ой, барьер! Ты в порядке.',
    'Ограда не пустила напрямик — обойдём!',
    'Споткнулись? Выдыхаем и бежим дальше.',
  ],
});

export const POWER_LABELS = Object.freeze({
  magnet: 'Магнит',
  double: '×2 балла',
});

// Подсказки на стартовом экране, если в MAX пришло имя пользователя.
export function buildGreeting(firstName) {
  const name = typeof firstName === 'string' ? firstName.trim().slice(0, 24) : '';
  return name ? `${name}, бежим на пару?` : 'Беги на пару по аллее главного корпуса.';
}
