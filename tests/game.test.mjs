// Юнит-тесты чистой логики ВЯТГУ RUN. Запуск: `node --test tests/*.test.mjs` (нужен Node 18+).
// Здесь нет DOM и canvas — проверяются правила игры, генерация, бонусы, достижения,
// рекорд, статистика и настройки.

import test from 'node:test';
import assert from 'node:assert/strict';

import { GAME, PHRASES, POWER_LABELS, TEMPO_INFO, buildGreeting, normalizeTempo } from '../js/config.js';
import { Game, generateRow } from '../js/game.js';
import {
  ACHIEVEMENTS,
  buildAchievementEntries,
  countUnlocked,
  evaluateAchievements,
} from '../js/achievements.js';
import { createSeededRng, formatNumber, plural, wrap } from '../js/utils.js';
import {
  loadAchievements,
  loadBest,
  loadSettings,
  loadStats,
  normalizeAchievements,
  normalizeBest,
  normalizeSettings,
  normalizeStats,
  saveAchievements,
  saveBest,
  saveSettings,
  saveStats,
} from '../js/storage.js';

class FakeStorage {
  constructor() {
    this.map = new Map();
  }
  getItem(key) {
    return this.map.has(key) ? this.map.get(key) : null;
  }
  setItem(key, value) {
    this.map.set(key, String(value));
  }
}

function makeGame(tempo = 'brisk', seed = 42) {
  return new Game({ tempo, rng: createSeededRng(seed) });
}

/** Останавливает автоматический спавн и подставляет ровно те объекты, что нужно тесту. */
function isolate(game, entities) {
  game.entities = entities;
  game.nextRowZ = 1e9;
}

function simulate(game, seconds, onStep) {
  const dt = 1 / 120;
  const steps = Math.round(seconds / dt);
  for (let i = 0; i < steps; i += 1) {
    onStep?.(game, i);
    game.update(dt);
  }
}

const STAT_FIELDS = [
  'totalDistance',
  'totalCoins',
  'totalJumps',
  'totalClears',
  'totalArcCoins',
  'totalBumps',
  'totalMilestones',
  'totalMagnets',
  'totalDoubles',
  'recordsBeaten',
  'maxRun',
  'maxRunCoins',
  'maxRunClears',
  'maxClean',
  'bestCalm',
  'bestBrisk',
  'bestStorm',
];

function makeStats(overrides = {}) {
  const stats = {};
  for (const field of STAT_FIELDS) stats[field] = 0;
  return { ...stats, ...overrides };
}

// ── Генерация рядов ─────────────────────────────────────────────

test('тихий темп: всегда ровно одно препятствие, а монеты и бонусы — не в его полосе', () => {
  const rng = createSeededRng(7);
  for (let i = 0; i < 300; i += 1) {
    const z = 30 + i * 20;
    const { entities, nextId } = generateRow({ z, tempo: 'calm', rng, nextId: 1 });
    const obstacles = entities.filter((e) => e.kind === 'obstacle');
    const coins = entities.filter((e) => e.kind === 'coin');
    const powers = entities.filter((e) => e.kind === 'power');

    assert.equal(obstacles.length, 1, 'в тихом темпе препятствие всегда одно');
    assert.ok(coins.length + powers.length >= 1, 'в ряду всегда есть монеты или бонус');
    assert.equal(nextId, 1 + entities.length);

    const occupied = new Set(obstacles.map((o) => o.lane));
    assert.ok([-1, 0, 1].includes(obstacles[0].lane));
    assert.ok(['books', 'barrier', 'fence'].includes(obstacles[0].type));
    const booksLane = obstacles[0].type === 'books' ? obstacles[0].lane : null;
    for (const coin of coins) {
      if (coin.high) {
        assert.equal(coin.lane, booksLane, 'высокая монета висит только над стопкой учебников');
      } else {
        assert.ok(!occupied.has(coin.lane), 'монеты не должны лежать в занятой полосе');
      }
      assert.ok([-1, 0, 1].includes(coin.lane));
    }
    for (const power of powers) {
      assert.ok(!occupied.has(power.lane), 'бонус не должен лежать в занятой полосе');
    }
    assert.equal(new Set(entities.map((e) => e.id)).size, entities.length, 'id уникальны');
  }
});

test('бодрый и огненный темп: занято не больше двух полос, бывают двойные ряды', () => {
  for (const tempo of ['brisk', 'storm']) {
    const rng = createSeededRng(tempo === 'brisk' ? 99 : 101);
    let doubles = 0;
    let triples = 0;
    for (let i = 0; i < 500; i += 1) {
      const { entities } = generateRow({ z: 30 + i * 15, tempo, rng, nextId: 1 });
      const obstacles = entities.filter((e) => e.kind === 'obstacle');
      const lanes = new Set(obstacles.map((o) => o.lane));
      const coins = entities.filter((e) => e.kind === 'coin');
      const powers = entities.filter((e) => e.kind === 'power');

      if (obstacles.length === 2) doubles += 1;
      if (obstacles.length >= 3 || lanes.size >= 3) triples += 1;
      assert.ok(obstacles.length >= 1 && obstacles.length <= 2);
      assert.equal(lanes.size, obstacles.length, 'два препятствия стоят в разных полосах');
      assert.ok(obstacles.length === 1 || Math.abs(obstacles[0].z - obstacles[1].z) < 1e-9);
      const booksLanes = new Set(obstacles.filter((o) => o.type === 'books').map((o) => o.lane));
      for (const coin of coins) {
        if (coin.high) assert.ok(booksLanes.has(coin.lane), 'высокая монета — только над учебниками');
        else assert.ok(!lanes.has(coin.lane));
      }
      for (const power of powers) assert.ok(!lanes.has(power.lane));
    }
    assert.equal(triples, 0, 'все три полосы не перекрываются никогда');
    assert.ok(doubles > 100, `двойные ряды должны встречаться часто (${tempo}: ${doubles})`);
  }
});

test('особые рисунки рядов: дуги над учебниками, змейки монет и бонусы', () => {
  const stats = { arc: 0, zigzag: 0, power: 0, books: 0 };
  const rng = createSeededRng(2024);
  for (let i = 0; i < 700; i += 1) {
    const row = generateRow({ z: 30 + i * 12, tempo: 'brisk', rng, nextId: 1 });
    const obstacles = row.entities.filter((e) => e.kind === 'obstacle');
    const coins = row.entities.filter((e) => e.kind === 'coin');
    const powers = row.entities.filter((e) => e.kind === 'power');
    const obstacleLanes = new Set(obstacles.map((o) => o.lane));

    if (row.pattern === 'arc') {
      stats.arc += 1;
      const books = obstacles.find((o) => o.type === 'books');
      assert.ok(books, 'дуга бывает только над стопкой учебников');
      assert.equal(coins.length, 3);
      assert.ok(coins.every((c) => c.lane === books.lane && c.high === true));
      assert.deepEqual(coins.map((c) => c.arc).sort(), [-1, 0, 1]);
      assert.ok(obstacles.length >= 1 && obstacles.length <= 2);
    }
    if (row.pattern === 'zigzag') {
      stats.zigzag += 1;
      assert.equal(powers.length, 0);
      assert.ok(coins.length === 3 || coins.length === 4);
      const lanes = new Set(coins.map((c) => c.lane));
      assert.equal(lanes.size, 2);
      for (const coin of coins) assert.ok(!obstacleLanes.has(coin.lane));
      for (let k = 1; k < coins.length; k += 1) {
        assert.notEqual(coins[k].lane, coins[k - 1].lane, 'монеты змейки чередуют полосы');
      }
    }
    if (powers.length) {
      stats.power += 1;
      assert.equal(powers.length, 1);
      assert.ok(['magnet', 'double'].includes(powers[0].power));
      assert.ok(!obstacleLanes.has(powers[0].lane));
    }
    for (const coin of coins) {
      if (coin.high) {
        const books = obstacles.find((o) => o.type === 'books' && o.lane === coin.lane);
        assert.ok(books, 'высокая монета всегда висит над учебниками в своей полосе');
      } else {
        assert.ok(!obstacleLanes.has(coin.lane));
      }
    }
    assert.equal(new Set(row.entities.map((e) => e.id)).size, row.entities.length);
    assert.equal(row.nextId, 1 + row.entities.length);
  }
  assert.ok(stats.arc > 20, `дуги должны встречаться (${stats.arc})`);
  assert.ok(stats.zigzag > 10, `змейки должны встречаться (${stats.zigzag})`);
  assert.ok(stats.power > 5, `бонусы должны встречаться (${stats.power})`);
  assert.ok(stats.arc + stats.zigzag + stats.power < 700);
});

test('«слалом»: второй ряд ставит одно препятствие в другой полосе и монеты мимо него', () => {
  const rng = createSeededRng(31);
  for (let i = 0; i < 200; i += 1) {
    const blockLane = [-1, 0, 1][i % 3];
    const row = generateRow({
      z: 50 + i,
      tempo: 'storm',
      rng,
      nextId: 10,
      blockLane,
      follow: true,
    });
    const obstacles = row.entities.filter((e) => e.kind === 'obstacle');
    const coins = row.entities.filter((e) => e.kind === 'coin');
    assert.equal(row.single, true);
    assert.equal(row.pattern, 'line');
    assert.equal(obstacles.length, 1);
    assert.notEqual(obstacles[0].lane, blockLane, 'второе препятствие не в той же полосе');
    assert.ok(['books', 'barrier', 'fence'].includes(obstacles[0].type));
    assert.ok(coins.length === 2 || coins.length === 3);
    for (const coin of coins) {
      assert.notEqual(coin.lane, obstacles[0].lane);
      assert.equal(coin.high, false);
    }
  }
});

test('в рядах встречаются все три вида препятствий: учебники, перекладина и ограждение', () => {
  for (const tempo of ['calm', 'brisk', 'storm']) {
    const counts = { books: 0, barrier: 0, fence: 0 };
    const rng = createSeededRng(303);
    let rows = 0;
    for (let i = 0; i < 800; i += 1) {
      const { entities } = generateRow({ z: 30 + i * 12, tempo, rng, nextId: 1 });
      rows += 1;
      for (const entity of entities) {
        if (entity.kind === 'obstacle') counts[entity.type] += 1;
      }
    }
    assert.ok(counts.books > counts.barrier, `${tempo}: учебники встречаются чаще перекладин`);
    assert.ok(counts.barrier > 40, `${tempo}: перекладины встречаются регулярно (${counts.barrier})`);
    assert.ok(counts.fence > 30, `${tempo}: ограждения встречаются регулярно (${counts.fence})`);
    assert.ok(counts.books + counts.barrier + counts.fence >= rows);
  }
});

test('в спокойном темпе ряды разрежены: интервал не меньше gapMin * startSpeed', () => {
  const game = makeGame('calm', 5);
  const rows = [...new Set(game.entities.filter((e) => e.kind === 'obstacle').map((e) => e.z))].sort(
    (a, b) => a - b,
  );
  const gaps = rows.slice(1).map((z, i) => z - rows[i]);
  assert.ok(gaps.length >= 1, 'впереди уже сгенерированы ряды');
  const minGap = GAME.tempos.calm.gapMin * GAME.tempos.calm.startSpeed;
  for (const gap of gaps) {
    assert.ok(gap >= minGap - 1e-6, `слишком тесный ряд: ${gap}`);
  }
});

// ── Движение и прыжок ───────────────────────────────────────────

test('бегун не выходит за три полосы', () => {
  const game = makeGame();
  isolate(game, []);
  assert.equal(game.move(-1), true);
  assert.equal(game.move(-1), false, 'левее крайней полосы не уйти');
  assert.equal(game.move(1), true);
  assert.equal(game.move(1), true);
  assert.equal(game.player.targetLane, 1);
  assert.equal(game.move(1), false, 'правее крайней полосы не уйти');
  assert.equal(game.move(0), false);

  simulate(game, 0.25);
  assert.equal(game.player.lanePos, 1, 'перестроение плавно доезжает до цели');
});

test('прыжок один: второго прыжка в воздухе нет', () => {
  const game = makeGame();
  isolate(game, []);
  assert.equal(game.jump(), true);
  simulate(game, 0.1);
  assert.equal(game.jump(), false);
  assert.ok(game.player.jumpHeight > 0);
  simulate(game, GAME.jumpDuration + 0.05);
  assert.equal(game.player.jumpHeight, 0, 'после приземления высота снова ноль');
  assert.equal(game.jump(), true, 'на земле прыгать можно снова');
});

test('присед: срабатывает на земле, не запускается в воздухе и отменяется прыжком', () => {
  const game = makeGame('calm', 5);
  isolate(game, []);
  assert.equal(game.slide(), true);
  assert.equal(game.slide(), false, 'повторный присед не продлевает');
  assert.equal(game.takeEvents().filter((e) => e.type === 'slide').length, 1);
  simulate(game, GAME.slideDuration * 0.3);
  assert.ok(game.player.slideAmount > 0.99, 'в середине приседа бегун полностью пригнулся');
  simulate(game, GAME.slideDuration * 0.55);
  assert.ok(game.player.slideAmount > 0, 'к концу приседа бегун плавно выпрямляется');
  simulate(game, GAME.slideDuration * 0.3);
  assert.equal(game.player.slideTime, -1);
  assert.equal(game.player.slideAmount, 0, 'после приседа поза обычная');

  // В воздухе присед не запускается...
  assert.equal(game.jump(), true);
  assert.equal(game.slide(), false);
  simulate(game, GAME.jumpDuration + 0.02);
  // ...а из приседа можно сразу выпрыгнуть.
  assert.equal(game.slide(), true);
  simulate(game, 0.15);
  assert.ok(game.player.slideAmount > 0.99);
  assert.equal(game.jump(), true, 'прыжок отменяет присед');
  assert.equal(game.player.slideTime, -1);
  assert.equal(game.player.slideAmount, 0);
  assert.ok(game.player.jumpTime >= 0);
  game.takeEvents();
});

// ── Столкновения без проигрыша ──────────────────────────────────

test('стопку учебников можно перепрыгнуть', () => {
  const game = makeGame('calm', 42);
  isolate(game, [{ id: 1, kind: 'obstacle', type: 'books', lane: 0, z: 10, hit: false }]);
  let jumped = false;
  simulate(game, 1.1, (g) => {
    if (!jumped && g.distance >= 6.1) jumped = g.jump();
  });
  assert.equal(jumped, true);
  assert.equal(game.bumpCount, 0, 'перепрыгнули — столкновения нет');
  assert.equal(game.entities[0].hit, false);
  assert.equal(game.entities[0].cleared, true);
  assert.equal(game.clears, 1);
  assert.equal(game.takeEvents().some((e) => e.type === 'bump'), false);
});

test('под низкой перекладиной проезжают в приседе — без столкновения', () => {
  const game = makeGame('calm', 42);
  const barrier = { id: 1, kind: 'obstacle', type: 'barrier', lane: 0, z: 10, hit: false, cleared: false };
  isolate(game, [barrier]);
  let slid = false;
  const events = [];
  simulate(game, 1.5, (g) => {
    if (!slid && g.distance >= 6.0) slid = g.slide();
    events.push(...g.takeEvents());
  });
  assert.equal(slid, true);
  assert.equal(game.bumpCount, 0, 'в приседе перекладина не мешает');
  assert.equal(barrier.hit, false);
  assert.equal(barrier.cleared, true);
  assert.equal(game.clears, 0, 'счётчик перепрыгнутых учебников не меняется');
  const clear = events.find((e) => e.type === 'clear');
  assert.ok(clear && clear.obstacle === 'barrier');
  assert.equal(events.some((e) => e.type === 'bump'), false);
  assert.equal(game.player.slideTime, -1);
  assert.equal(game.player.slideAmount, 0, 'после приседа бегун снова выпрямился');
});

test('низкая перекладина не перепрыгивается: без приседа — доброе сообщение', () => {
  const jumper = makeGame('calm', 42);
  isolate(jumper, [{ id: 1, kind: 'obstacle', type: 'barrier', lane: 0, z: 10, hit: false, cleared: false }]);
  let jumped = false;
  simulate(jumper, 1.1, (g) => {
    if (!jumped && g.distance >= 6.1) jumped = g.jump();
  });
  assert.equal(jumped, true);
  assert.equal(jumper.bumpCount, 1, 'в прыжке перекладина всё равно мешает');
  const bump = jumper.takeEvents().find((e) => e.type === 'bump');
  assert.ok(bump && bump.obstacle === 'barrier');
  assert.ok(PHRASES.bumpBarrier.includes(bump.message));
  assert.equal(jumper.entities[0].cleared, false);
  assert.ok(jumper.distance > 9, 'бег продолжился');
});

test('ограждение нельзя перепрыгнуть, но проигрыша всё равно нет', () => {
  const game = makeGame('calm', 42);
  isolate(game, [{ id: 1, kind: 'obstacle', type: 'fence', lane: 0, z: 10, hit: false }]);
  let jumped = false;
  simulate(game, 1.1, (g) => {
    if (!jumped && g.distance >= 6.1) jumped = g.jump();
  });
  assert.equal(jumped, true);
  assert.equal(game.bumpCount, 1, 'высокое препятствие не перепрыгивается');
  const events = game.takeEvents();
  const bump = events.find((e) => e.type === 'bump');
  assert.ok(bump, 'пришло доброе сообщение вместо проигрыша');
  assert.equal(bump.obstacle, 'fence');
  assert.ok(PHRASES.bumpFence.includes(bump.message));
  assert.equal(game.entities[0].hit, true);
  assert.ok(game.distance > 9, 'бег продолжился');
});

test('после столкновения темп мягко снижается и восстанавливается', () => {
  const game = makeGame('calm', 42);
  isolate(game, [{ id: 1, kind: 'obstacle', type: 'books', lane: 0, z: 10, hit: false }]);
  simulate(game, 0.86);
  assert.equal(game.bumpCount, 1);
  assert.ok(game.bumpFactor < 0.85, 'сразу после столкновения скорость ниже');
  assert.ok(game.effectiveSpeed < game.speed);

  const slowFactor = game.bumpFactor;
  simulate(game, 0.2);
  assert.ok(game.bumpFactor > slowFactor, 'скорость плавно возвращается');
  simulate(game, 1.0);
  assert.equal(game.bumpFactor, 1, 'через bumpRecover темп полностью восстановлен');
});

test('передышка после столкновения не даёт «поймать» два препятствия подряд', () => {
  const game = makeGame('calm', 42);
  const first = { id: 1, kind: 'obstacle', type: 'fence', lane: 0, z: 10, hit: false };
  const second = { id: 2, kind: 'obstacle', type: 'fence', lane: 0, z: 12, hit: false };
  const third = { id: 3, kind: 'obstacle', type: 'fence', lane: 0, z: 20, hit: false };
  isolate(game, [first, second, third]);
  simulate(game, 2.0);
  // Первое и второе препятствия приходятся на период неуязвимости, третье — уже после.
  assert.equal(game.bumpCount, 2);
  assert.equal(first.hit, true);
  assert.equal(second.hit, false);
  assert.equal(third.hit, true);
});

test('баллы никогда не уменьшаются — проигрыша нет', () => {
  const game = makeGame('brisk', 3);
  let previousScore = 0;
  let previousDistance = 0;
  simulate(game, 12, (g) => {
    // Хаотичные действия: играем «как получится».
    if (g.time > 0 && Math.floor(g.time * 60) % 23 === 0) g.jump();
    if (Math.floor(g.time * 60) % 37 === 0) g.move(Math.random() < 0.5 ? -1 : 1);
    const score = g.score;
    assert.ok(score >= previousScore, 'очки не отнимаются');
    assert.ok(g.distance >= previousDistance, 'путь не уменьшается');
    previousScore = score;
    previousDistance = g.distance;
  });
  assert.ok(game.distance > 100);
  game.takeEvents();
});

// ── Монеты, бонусы и баллы ──────────────────────────────────────

test('монеты собираются только в своей полосе и ровно один раз', () => {
  const game = makeGame('calm', 42);
  const near = { id: 4, kind: 'coin', lane: 1, z: 6, collected: false };
  isolate(game, [
    { id: 1, kind: 'coin', lane: 0, z: 5, collected: false },
    { id: 2, kind: 'coin', lane: 0, z: 7, collected: false },
    { id: 3, kind: 'coin', lane: 0, z: 9, collected: false },
    near,
  ]);
  const events = [];
  simulate(game, 1.05, (g) => {
    events.push(...g.takeEvents());
  });
  assert.equal(game.coins, 3, 'монета в соседней полосе не собрана');
  assert.equal(events.filter((e) => e.type === 'coin').length, 3);
  assert.equal(near.collected, false);
  assert.equal(game.score, Math.floor(game.distance) + 3 * GAME.coinValue);
});

test('монета из дуги над учебниками берётся только в прыжке (или магнитом)', () => {
  // На земле — не собирается.
  const ground = makeGame('calm', 2);
  isolate(ground, [{ id: 1, kind: 'coin', lane: 0, z: 10, collected: false, high: true, arc: 0 }]);
  simulate(ground, 1.0);
  assert.equal(ground.coins, 0, 'без прыжка высокая монета недоступна');
  assert.equal(ground.arcCoins, 0);

  // В прыжке — собирается и считается «дуговой».
  const jumper = makeGame('calm', 2);
  isolate(jumper, [{ id: 1, kind: 'coin', lane: 0, z: 10, collected: false, high: true, arc: 0 }]);
  let jumped = false;
  const events = [];
  simulate(jumper, 1.2, (g) => {
    if (!jumped && g.distance >= 9.05) {
      jumped = g.jump();
    }
    events.push(...g.takeEvents());
  });
  assert.equal(jumped, true);
  assert.equal(jumper.coins, 1);
  assert.equal(jumper.arcCoins, 1);
  assert.equal(jumper.bonusPoints, GAME.coinValue);
  const coinEvent = events.find((e) => e.type === 'coin');
  assert.ok(coinEvent && coinEvent.high === true && coinEvent.byMagnet === false);

  // С активным магнитом — достаётся без прыжка.
  const magnet = makeGame('calm', 2);
  isolate(magnet, [{ id: 1, kind: 'coin', lane: 0, z: 10, collected: false, high: true, arc: 0 }]);
  magnet.magnetTime = 5;
  const magnetEvents = [];
  simulate(magnet, 1.0, (g) => magnetEvents.push(...g.takeEvents()));
  assert.equal(magnet.coins, 1);
  assert.equal(magnet.arcCoins, 1, 'дуговая монета остаётся дуговой и при сборе магнитом');
  const magnetCoin = magnetEvents.find((e) => e.type === 'coin');
  assert.ok(magnetCoin && magnetCoin.high === true, 'магнит подобрал именно высокую монету');
});

test('магнит собирает монеты из соседней полосы, но не через две', () => {
  // Без магнита соседняя полоса не собирается.
  const plain = makeGame('calm', 5);
  isolate(plain, [{ id: 1, kind: 'coin', lane: 1, z: 8, collected: false, high: false, arc: 0 }]);
  simulate(plain, 0.8);
  assert.equal(plain.coins, 0);

  // С магнитом — собирается.
  const magnet = makeGame('calm', 5);
  isolate(magnet, [{ id: 1, kind: 'coin', lane: 1, z: 8, collected: false, high: false, arc: 0 }]);
  magnet.magnetTime = 5;
  const events = [];
  simulate(magnet, 0.8, (g) => events.push(...g.takeEvents()));
  assert.equal(magnet.coins, 1);
  assert.equal(magnet.bonusPoints, GAME.coinValue);
  const coinEvent = events.find((e) => e.type === 'coin');
  assert.ok(coinEvent && coinEvent.byMagnet === true);
  assert.equal(magnet.magnetTime < 5, true, 'таймер магнита тикает');

  // Через две полосы магнит не достаёт: игрок в -1, монета в +1.
  const far = makeGame('calm', 5);
  isolate(far, [{ id: 1, kind: 'coin', lane: 1, z: 9, collected: false, high: false, arc: 0 }]);
  far.move(-1);
  far.magnetTime = 5;
  simulate(far, 1.0);
  assert.equal(far.player.lanePos, -1);
  assert.equal(far.coins, 0, 'радиус магнита — одна соседняя полоса');
});

test('бонус ×2 удваивает монеты, вехи и не уменьшает очки после окончания', () => {
  const game = makeGame('calm', 8);
  isolate(game, [{ id: 1, kind: 'coin', lane: 0, z: 6, collected: false, high: false, arc: 0 }]);
  game.doubleTime = 8;
  const events = [];
  simulate(game, 0.6, (g) => events.push(...g.takeEvents()));
  assert.equal(game.coins, 1);
  assert.equal(game.bonusPoints, GAME.coinValue * 2, 'монета при ×2 стоит 20 баллов');
  assert.equal(events.find((e) => e.type === 'coin').value, GAME.coinValue * 2);
  assert.ok(game.doubleTime < 8 && game.doubleTime > 7, 'таймер ×2 тикает');

  // Ждём, пока ×2 закончится, и проверяем обычную монету.
  isolate(game, []);
  game.takeEvents();
  simulate(game, 7.6);
  assert.equal(game.doubleTime, 0);
  const before = game.bonusPoints;
  isolate(game, [{ id: 2, kind: 'coin', lane: 0, z: game.distance + 5, collected: false, arc: 0 }]);
  simulate(game, 0.6);
  assert.equal(game.coins, 2);
  assert.equal(game.bonusPoints - before, GAME.coinValue, 'после ×2 монета снова обычная');
  assert.ok(game.score >= before, 'очки не уменьшились');
});

test('бонус ×2 удваивает веху 500 метров', () => {
  const game = makeGame('calm', 6);
  isolate(game, []);
  game.distance = 496;
  game.speed = 20;
  game.doubleTime = 6;
  const events = [];
  simulate(game, 0.6, (g) => events.push(...g.takeEvents()));
  assert.equal(game.milestones, 1);
  const milestone = events.find((e) => e.type === 'milestone');
  assert.ok(milestone);
  assert.equal(milestone.meters, 500);
  assert.equal(milestone.base, GAME.milestoneBonus);
  assert.equal(milestone.bonus, GAME.milestoneBonus * 2);
  assert.equal(milestone.doubled, true);
  assert.equal(game.bonusPoints, GAME.milestoneBonus * 2);
});

test('бонусы «Магнит» и «×2» подбираются в своей полосе и включают таймер', () => {
  const magnet = makeGame('calm', 9);
  isolate(magnet, [{ id: 1, kind: 'power', power: 'magnet', lane: 0, z: 6, taken: false }]);
  const magnetEvents = [];
  simulate(magnet, 0.6, (g) => magnetEvents.push(...g.takeEvents()));
  assert.equal(magnet.magnets, 1);
  assert.equal(magnet.powerUps, 1);
  assert.equal(magnet.entities.some((e) => e.id === 1), false, 'подобранный бонус убран со сцены');
  assert.equal(magnetEvents.find((e) => e.type === 'power').power, 'magnet');
  assert.ok(magnet.magnetTime > GAME.magnetTime - 1 && magnet.magnetTime <= GAME.magnetTime);

  const doubled = makeGame('calm', 9);
  isolate(doubled, [{ id: 1, kind: 'power', power: 'double', lane: 0, z: 6, taken: false }]);
  const doubleEvents = [];
  simulate(doubled, 0.6, (g) => doubleEvents.push(...g.takeEvents()));
  assert.equal(doubled.doubles, 1);
  assert.equal(doubleEvents.find((e) => e.type === 'power').power, 'double');
  assert.ok(doubled.doubleTime > GAME.doubleTime - 1);

  // Бонус в чужой полосе не подбирается.
  const missed = makeGame('calm', 9);
  isolate(missed, [{ id: 1, kind: 'power', power: 'magnet', lane: 1, z: 6, taken: false }]);
  simulate(missed, 0.7);
  assert.equal(missed.powerUps, 0);
  assert.equal(missed.magnetTime, 0);
});

test('каждые 500 метров дают веху, бонус баллов и короткий разгон', () => {
  const game = makeGame('calm', 11);
  isolate(game, []);
  const events = [];
  let milestone = null;
  const dt = 1 / 120;
  for (let i = 0; i < 120 * 60 && !milestone; i += 1) {
    game.update(dt);
    const stepEvents = game.takeEvents();
    events.push(...stepEvents);
    milestone = stepEvents.find((e) => e.type === 'milestone') || null;
  }
  assert.ok(milestone, 'веха на 500 метрах достигнута');
  assert.ok(game.distance >= 500);
  assert.equal(game.milestones, 1);
  assert.equal(milestone.meters, 500);
  assert.equal(milestone.bonus, GAME.milestoneBonus);
  assert.equal(milestone.doubled, false);
  assert.equal(game.bonusPoints, GAME.milestoneBonus);
  assert.equal(game.score, Math.floor(game.distance) + GAME.milestoneBonus);
  assert.ok(game.surgeTime > 0, 'после вехи включается разгон');

  // Разгон: пока surgeTime > 0, эффективная скорость выше обычной.
  const base = game.speed;
  assert.ok(Math.abs(game.effectiveSpeed - base * GAME.surgeFactor) < 1e-9);
  simulate(game, GAME.surgeTime + 0.2);
  assert.equal(game.surgeTime, 0);
  assert.ok(Math.abs(game.effectiveSpeed - game.speed) < 1e-9, 'после разгона скорость обычная');
  assert.equal(game.milestones, 1, 'за время разгона новая веха не наступает');
});

test('скорость растёт плавно и не превышает максимум своего темпа', () => {
  for (const tempo of ['calm', 'brisk', 'storm']) {
    const cfg = GAME.tempos[tempo];
    const game = makeGame(tempo, 11);
    game.entities = [];
    game.nextRowZ = 1e9;
    assert.equal(game.speed, cfg.startSpeed);
    assert.ok(game.speedTarget <= cfg.maxSpeed + 1e-9);
    let previousSpeed = game.speed;
    for (let i = 0; i < 1400; i += 1) {
      game.update(0.05);
      assert.ok(game.speed <= cfg.maxSpeed + 1e-9);
      assert.ok(game.speed >= previousSpeed - 1e-9, 'разгон без рывков назад');
      previousSpeed = game.speed;
    }
    assert.ok(game.speed > cfg.startSpeed + 3, 'разгон есть');
    assert.ok(Math.abs(game.speed - cfg.maxSpeed) < 0.05, 'разгон упирается в потолок');
  }
  assert.ok(GAME.tempos.calm.maxSpeed < GAME.tempos.brisk.maxSpeed);
  assert.ok(GAME.tempos.brisk.maxSpeed < GAME.tempos.storm.maxSpeed);
});

test('темп можно сменить на лету, сброс начинает новую пробежку', () => {
  const game = makeGame('calm', 12);
  assert.equal(game.tempo, 'calm');
  isolate(game, []);
  simulate(game, 20);
  const calmTarget = game.speedTarget;
  assert.ok(calmTarget > GAME.tempos.calm.startSpeed + 3);

  game.setTempo('storm');
  assert.equal(game.tempo, 'storm');
  const stormTarget = game.speedTarget;
  assert.ok(stormTarget > calmTarget, 'в «Огне» цель быстрее на том же пути');
  assert.ok(stormTarget <= GAME.tempos.storm.maxSpeed + 1e-9);

  game.setTempo('ерунда');
  assert.equal(game.tempo, 'brisk', 'неизвестный темп заменяется на «Бодрый»');

  game.reset({ tempo: 'storm' });
  assert.equal(game.tempo, 'storm');
  assert.equal(game.distance, 0);
  assert.equal(game.score, 0);
  assert.equal(game.speed, GAME.tempos.storm.startSpeed);
  assert.equal(game.player.targetLane, 0);
  assert.equal(game.player.jumpHeight, 0);
  assert.equal(game.milestones, 0);
  assert.equal(game.takeEvents().length, 0);
  assert.equal(normalizeTempo('storm'), 'storm');
  assert.equal(normalizeTempo(undefined), 'brisk');
  assert.equal(makeGame().tempo, 'brisk', 'по умолчанию — «Бодрый»');
});

test('чистая серия: столкновение обнуляет текущую, но лучший отрезок не теряется', () => {
  const game = makeGame('calm', 13);
  isolate(game, [
    { id: 1, kind: 'obstacle', type: 'fence', lane: 0, z: 6, hit: false },
    { id: 2, kind: 'obstacle', type: 'fence', lane: 0, z: 12, hit: false },
  ]);
  simulate(game, 0.7);
  assert.equal(game.bumpCount, 1);
  const cleanBefore = game.cleanDistance;
  const maxBefore = game.maxClean;
  assert.ok(cleanBefore < 4, 'после столкновения чистая серия обнулилась');
  assert.ok(maxBefore > 4, 'лучший чистый отрезок запомнился');
  simulate(game, 1.0);
  assert.ok(game.bumpCount === 1, 'второе препятствие пришлось на передышку');
  assert.ok(game.cleanDistance > cleanBefore, 'чистая серия снова растёт');
  assert.ok(game.maxClean >= maxBefore);

  // Без препятствий чистая серия растёт вместе с путём и равна ему.
  const clean = makeGame('calm', 13);
  isolate(clean, []);
  simulate(clean, 3);
  assert.ok(clean.cleanDistance > 30);
  assert.ok(Math.abs(clean.cleanDistance - clean.distance) < 1e-6);
  assert.ok(Math.abs(clean.maxClean - clean.distance) < 1e-6);
});

test('долгая пробежка во всех темпах: ряды не перекрывают три полосы и не ломают инварианты', () => {
  for (const tempo of ['calm', 'brisk', 'storm']) {
    const game = makeGame(tempo, tempo === 'calm' ? 17 : tempo === 'brisk' ? 23 : 29);
    const seen = new Set();
    let previousScore = 0;
    let previousBumps = 0;
    let powerEvents = 0;
    for (let i = 0; i < 3600; i += 1) {
      // Простой «автопилот»: иногда меняет полосу и прыгает.
      if (i % 47 === 0) game.move(game.rng() < 0.5 ? -1 : 1);
      if (i % 61 === 0) game.jump();
      if (i % 89 === 0) game.slide();
      game.update(1 / 30);
      for (const event of game.takeEvents()) {
        seen.add(event.type);
        if (event.type === 'power') powerEvents += 1;
        if (event.type === 'milestone') {
          assert.ok(Number.isFinite(event.bonus) && event.bonus >= GAME.milestoneBonus);
        }
      }

      assert.ok(game.score >= previousScore, 'очки не уменьшаются');
      assert.ok(game.bumpCount >= previousBumps);
      previousScore = game.score;
      previousBumps = game.bumpCount;

      const obstacles = game.entities.filter((e) => e.kind === 'obstacle');
      for (const obstacle of obstacles) {
        assert.ok([-1, 0, 1].includes(obstacle.lane));
        const near = new Set(
          obstacles.filter((o) => Math.abs(o.z - obstacle.z) <= 1.0).map((o) => o.lane),
        );
        assert.ok(near.size <= 2, `в ${tempo}: все три полосы перекрыты на z=${obstacle.z}`);
      }
      for (const entity of game.entities) {
        if (entity.kind === 'coin' && entity.collected) {
          assert.fail('собранные монеты должны вовремя удаляться');
        }
        if (entity.kind === 'power' && entity.taken) {
          assert.fail('подобранные бонусы должны вовремя удаляться');
        }
      }
      assert.ok(game.entities.length < 160, 'сущности позади вовремя удаляются');
      assert.ok(game.particles.length < 60, 'частицы не копятся');
      assert.ok(game.speed <= GAME.tempos[tempo].maxSpeed + 1e-9);
    }
    assert.ok(game.distance > (tempo === 'calm' ? 900 : 1200), `за 2 минуты в ${tempo} пробегаем много`);
    assert.ok(seen.has('bump'), 'столкновения без проигрыша случаются');
    assert.ok(seen.has('slide'), 'присед во время пробежки срабатывает');
    assert.ok(game.entities.length > 0, 'впереди всегда есть что рисовать');
    assert.equal(powerEvents, game.powerUps, 'события бонусов совпадают со счётчиком');
  }
});

// ── Достижения ──────────────────────────────────────────────────

test('достижения: условия открываются по статистике и повторно не выдаются', () => {
  const fresh = evaluateAchievements({ stats: makeStats({ maxRun: 100 }), unlocked: {} });
  assert.deepEqual(fresh.map((d) => d.id), ['start']);

  // Повторно уже открытое не выдаётся.
  const again = evaluateAchievements({
    stats: makeStats({ maxRun: 100 }),
    unlocked: { start: '2026-12-26T10:00:00.000Z' },
  });
  assert.deepEqual(again.map((d) => d.id), []);

  // Порог 500 м открывает и «На старт!», и «Полкилометра» разом.
  const pair = evaluateAchievements({ stats: makeStats({ maxRun: 500 }), unlocked: {} });
  assert.deepEqual(pair.map((d) => d.id), ['start', 'half-k']);

  // «Километр» по maxRun, а не по общей дистанции.
  const km = evaluateAchievements({ stats: makeStats({ maxRun: 1000, totalDistance: 999999 }), unlocked: {} });
  assert.deepEqual(km.map((d) => d.id), ['start', 'half-k', 'kilo']);
  const noKm = evaluateAchievements({ stats: makeStats({ totalDistance: 5000, maxRun: 999 }), unlocked: {} });
  assert.deepEqual(noKm.map((d) => d.id), ['start', 'half-k']);
});

test('достижения за монеты, прыжки, серии, бонусы и темпы считаются по своим полям', () => {
  const stats = makeStats({
    maxRunCoins: 40,
    totalCoins: 100,
    totalJumps: 50,
    totalClears: 25,
    maxRunClears: 10,
    totalArcCoins: 10,
    totalBumps: 10,
    totalMilestones: 5,
    recordsBeaten: 3,
    bestStorm: 500,
    bestBrisk: 1000,
    bestCalm: 500,
    totalMagnets: 5,
    totalDoubles: 5,
    maxClean: 500,
  });
  const ids = evaluateAchievements({ stats, unlocked: {} }).map((d) => d.id);
  const expected = [
    'coins-40',
    'coins-total-100',
    'jumps-50',
    'clears-25',
    'clears-run-10',
    'arc-10',
    'bumps-10',
    'milestones-5',
    'records-3',
    'storm-500',
    'brisk-1000',
    'calm-500',
    'magnet-5',
    'double-5',
    'clean-500',
  ];
  for (const id of expected) assert.ok(ids.includes(id), `должно открыться «${id}»`);
  assert.ok(ids.includes('collector-10'), '15+ достижений обязаны открыть «Коллекционера»');

  // «Коллекционер» не открывается, пока открыто меньше десяти.
  const stamp = '2026-12-26T10:00:00.000Z';
  const eight = {};
  for (const id of ['start', 'half-k', 'kilo', 'two-k', 'three-k', 'coins-15', 'coins-40', 'coins-80']) {
    eight[id] = stamp;
  }
  assert.equal(countUnlocked(eight), 8);
  // Девятое достижение («Сто монет») — «Коллекционер» ещё закрыт.
  const ninth = evaluateAchievements({ stats: makeStats({ totalCoins: 100 }), unlocked: eight });
  assert.deepEqual(ninth.map((d) => d.id), ['coins-total-100']);
  assert.equal(countUnlocked({ ...eight, 'coins-total-100': stamp }), 9);
  assert.equal(
    evaluateAchievements({ stats: makeStats(), unlocked: { ...eight, 'coins-total-100': stamp } }).length,
    0,
    'при девяти открытых «Коллекционер» не выдаётся',
  );
  // А когда в одном проходе набирается десятое достижение — «Коллекционер» догоняет его сразу.
  const tenth = evaluateAchievements({ stats: makeStats({ totalCoins: 500 }), unlocked: { ...eight, 'coins-total-100': stamp } });
  assert.deepEqual(tenth.map((d) => d.id), ['coins-total-500', 'collector-10']);
});

test('все достижения можно открыть разом, id уникальны и описаны', () => {
  assert.equal(new Set(ACHIEVEMENTS.map((d) => d.id)).size, ACHIEVEMENTS.length);
  for (const definition of ACHIEVEMENTS) {
    assert.ok(definition.id && definition.title && definition.desc && definition.icon);
    assert.ok(definition.goal > 0 && Number.isFinite(definition.goal));
    assert.equal(typeof definition.value, 'function');
  }
  assert.equal(ACHIEVEMENTS.length, 24);

  const allStats = makeStats({
    totalDistance: 100000,
    totalCoins: 5000,
    totalJumps: 500,
    totalClears: 500,
    totalArcCoins: 500,
    totalBumps: 500,
    totalMilestones: 500,
    totalMagnets: 500,
    totalDoubles: 500,
    recordsBeaten: 500,
    maxRun: 5000,
    maxRunCoins: 500,
    maxRunClears: 500,
    maxClean: 5000,
    bestCalm: 5000,
    bestBrisk: 5000,
    bestStorm: 5000,
  });
  const fresh = evaluateAchievements({ stats: allStats, unlocked: {} });
  assert.equal(fresh.length, ACHIEVEMENTS.length, 'при огромной статистике открываются все');
  const unlocked = Object.fromEntries(fresh.map((d) => [d.id, '2026-12-26T10:00:00.000Z']));
  assert.equal(countUnlocked(unlocked), ACHIEVEMENTS.length);
  assert.deepEqual(evaluateAchievements({ stats: allStats, unlocked }), []);
  assert.equal(countUnlocked({ unknown: 'x' }), 0, 'неизвестные id не считаются');
  assert.equal(countUnlocked(null), 0);
});

test('экран достижений: прогресс, проценты и подписи', () => {
  const unlocked = { start: '2026-12-26T10:00:00.000Z' };
  const entries = buildAchievementEntries({ stats: makeStats({ maxRun: 150, maxRunCoins: 7 }), unlocked });
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  assert.equal(entries.length, ACHIEVEMENTS.length);

  const start = byId.get('start');
  assert.equal(start.done, true);
  assert.equal(start.percent, 100);
  assert.equal(start.date, '2026-12-26T10:00:00.000Z');
  assert.equal(start.progressText, '100 / 100 м', 'открытое достижение показывает цель, а не перелёт');

  const half = byId.get('half-k');
  assert.equal(half.done, false);
  assert.equal(half.percent, 30);
  assert.equal(half.date, null);
  assert.equal(half.progressText, '150 / 500 м');

  const coins = byId.get('coins-15');
  assert.equal(coins.percent, 46);
  assert.equal(coins.progressText, '7 / 15 монет');

  const unknown = buildAchievementEntries({ stats: makeStats({ totalDistance: 99999 }), unlocked: { nope: 'x' } });
  assert.ok(unknown.every((entry) => entry.done === false || entry.id === 'collector-10'));
});

test('тексты игры — без сокращения «БРС» и с понятными названиями', () => {
  const sources = [
    JSON.stringify(PHRASES),
    JSON.stringify(TEMPO_INFO),
    JSON.stringify(POWER_LABELS),
    ...ACHIEVEMENTS.flatMap((definition) => [definition.title, definition.desc]),
  ];
  for (const source of sources) {
    assert.equal(source.includes('БРС'), false, `встретилось сокращение: ${source}`);
  }
  assert.equal(POWER_LABELS.double, '×2 балла');
  assert.ok(PHRASES.bumpBarrier.length >= 3);
  for (const phrases of Object.values(PHRASES)) {
    for (const phrase of phrases) {
      assert.ok(phrase.length >= 15 && phrase.length <= 70, `неудачная длина фразы: ${phrase}`);
    }
  }
});

// ── Настройки, рекорд, статистика, хранилище ────────────────────

test('настройки: значения по умолчанию, миграция старой галочки и устойчивость к мусору', () => {
  assert.deepEqual(normalizeSettings(null), { tempo: 'brisk', sound: false, haptics: false });
  assert.deepEqual(normalizeSettings({}), { tempo: 'brisk', sound: false, haptics: false });
  assert.deepEqual(normalizeSettings({ tempo: 'storm', sound: 'yes', haptics: 1 }), {
    tempo: 'storm',
    sound: false,
    haptics: false,
  });
  assert.deepEqual(normalizeSettings({ tempo: 'calm', sound: true, haptics: true }), {
    tempo: 'calm',
    sound: true,
    haptics: true,
  });
  assert.deepEqual(normalizeSettings({ tempo: 'unknown' }), { tempo: 'brisk', sound: false, haptics: false });

  // Старая версия хранила только галочку calm: true/false.
  assert.deepEqual(normalizeSettings({ calm: true, sound: false }), { tempo: 'calm', sound: false, haptics: false });
  assert.deepEqual(normalizeSettings({ calm: false, sound: true }), { tempo: 'brisk', sound: true, haptics: false });
  assert.deepEqual(normalizeSettings({ calm: 'yes' }), { tempo: 'brisk', sound: false, haptics: false });
  assert.deepEqual(normalizeSettings('строка'), { tempo: 'brisk', sound: false, haptics: false });

  const storage = new FakeStorage();
  assert.deepEqual(loadSettings(storage), { tempo: 'brisk', sound: false, haptics: false });
  assert.equal(saveSettings({ tempo: 'storm', sound: true, haptics: false }, storage), true);
  assert.deepEqual(loadSettings(storage), { tempo: 'storm', sound: true, haptics: false });

  storage.setItem('vyatsu-run:settings:v1', '{не json');
  assert.deepEqual(loadSettings(storage), { tempo: 'brisk', sound: false, haptics: false });
});

test('рекорд: загрузка, сохранение и нормализация', () => {
  const storage = new FakeStorage();
  assert.deepEqual(loadBest(storage), { score: 0, distance: 0, date: null });
  assert.equal(saveBest({ score: 1234.9, distance: 812.7, date: '2026-12-26T10:00:00.000Z' }, storage), true);
  assert.deepEqual(loadBest(storage), { score: 1234, distance: 812, date: '2026-12-26T10:00:00.000Z' });

  assert.deepEqual(normalizeBest({ score: -50, distance: 'abc', date: 42 }), {
    score: 0,
    distance: 0,
    date: null,
  });
  assert.deepEqual(normalizeBest({ score: Infinity, distance: NaN }), {
    score: 0,
    distance: 0,
    date: null,
  });
  assert.deepEqual(normalizeBest('строка'), { score: 0, distance: 0, date: null });
});

test('статистика: нормализация, сохранение и загрузка', () => {
  const storage = new FakeStorage();
  assert.deepEqual(loadStats(storage), makeStats());
  assert.equal(loadStats(storage).maxRun, 0);

  const raw = normalizeStats({
    totalDistance: 1234.9,
    totalCoins: '50',
    totalJumps: -7,
    maxRun: NaN,
    bestStorm: Infinity,
    лишнее: 999,
  });
  assert.equal(raw.totalDistance, 1234);
  assert.equal(raw.totalCoins, 50);
  assert.equal(raw.totalJumps, 0);
  assert.equal(raw.maxRun, 0);
  assert.equal(raw.bestStorm, 0);
  assert.equal('лишнее' in raw, false);
  assert.deepEqual(Object.keys(raw).sort(), [...STAT_FIELDS].sort());

  assert.equal(saveStats({ ...makeStats(), totalDistance: 777, maxRun: 321 }, storage), true);
  const loaded = loadStats(storage);
  assert.equal(loaded.totalDistance, 777);
  assert.equal(loaded.maxRun, 321);
  assert.equal(loaded.totalCoins, 0);
  assert.deepEqual(normalizeStats(null), makeStats());
  assert.deepEqual(normalizeStats('мусор'), makeStats());
});

test('достижения в хранилище: нормализация, сохранение и загрузка', () => {
  const storage = new FakeStorage();
  assert.deepEqual(loadAchievements(storage), {});
  assert.equal(saveAchievements({ start: '2026-12-26T10:00:00.000Z', kilo: '2026-12-27T11:22:33.000Z' }, storage), true);
  assert.deepEqual(loadAchievements(storage), {
    start: '2026-12-26T10:00:00.000Z',
    kilo: '2026-12-27T11:22:33.000Z',
  });

  assert.deepEqual(normalizeAchievements(null), {});
  assert.deepEqual(normalizeAchievements(['start']), {});
  assert.deepEqual(normalizeAchievements('строка'), {});
  const normalized = normalizeAchievements({ start: 42, other: null, '': 'x' });
  assert.equal(typeof normalized.start, 'string');
  assert.equal(typeof normalized.other, 'string');
  assert.equal('' in normalized, false);

  storage.setItem('vyatsu-run:achievements:v1', '<html>');
  assert.deepEqual(loadAchievements(storage), {});
  storage.setItem('vyatsu-run:stats:v1', '[]');
  assert.deepEqual(loadStats(storage), makeStats());
});

test('хранилище не роняет игру, если запрещено или переполнено', () => {
  const broken = {
    getItem() {
      throw new Error('SecurityError');
    },
    setItem() {
      throw new Error('QuotaExceededError');
    },
  };
  assert.deepEqual(loadSettings(broken), { tempo: 'brisk', sound: false, haptics: false });
  assert.equal(saveSettings({ tempo: 'calm' }, broken), false);
  assert.deepEqual(loadBest(broken), { score: 0, distance: 0, date: null });
  assert.equal(saveBest({ score: 100, distance: 50 }, broken), false);
  assert.deepEqual(loadStats(broken), makeStats());
  assert.equal(saveStats({ maxRun: 5 }, broken), false);
  assert.deepEqual(loadAchievements(broken), {});
  assert.equal(saveAchievements({ start: 'x' }, broken), false);
  assert.deepEqual(loadSettings(null), { tempo: 'brisk', sound: false, haptics: false });
  assert.deepEqual(loadStats(undefined), makeStats());
});

// ── Утилиты и приветствие ───────────────────────────────────────

test('утилиты: формат чисел, склонения, перенос по кругу, детерминированный ГПСЧ', () => {
  assert.equal(formatNumber(0), '0');
  assert.match(formatNumber(1250), /^1\D250$/);
  assert.match(formatNumber(19_000), /^19\D000$/);
  assert.equal(formatNumber(-5), '0');
  assert.equal(formatNumber(NaN), '0');
  assert.equal(plural(0, 'балл', 'балла', 'баллов'), 'баллов');
  assert.equal(plural(1, 'балл', 'балла', 'баллов'), 'балл');
  assert.equal(plural(2, 'балл', 'балла', 'баллов'), 'балла');
  assert.equal(plural(5, 'балл', 'балла', 'баллов'), 'баллов');
  assert.equal(plural(11, 'балл', 'балла', 'баллов'), 'баллов');
  assert.equal(plural(21, 'балл', 'балла', 'баллов'), 'балл');
  assert.equal(plural(112, 'балл', 'балла', 'баллов'), 'баллов');
  assert.equal(plural(1250, 'балл', 'балла', 'баллов'), 'баллов');
  assert.equal(wrap(-1, 10), 9);
  assert.equal(wrap(12, 10), 2);

  const a = createSeededRng(123);
  const b = createSeededRng(123);
  for (let i = 0; i < 20; i += 1) {
    const value = a();
    assert.equal(value, b());
    assert.ok(value >= 0 && value < 1);
  }
});

test('приветствие из MAX использует имя аккуратно', () => {
  assert.equal(buildGreeting(''), 'Беги на пару по аллее главного корпуса.');
  assert.equal(buildGreeting(undefined), 'Беги на пару по аллее главного корпуса.');
  assert.equal(buildGreeting('  Иван  '), 'Иван, бежим на пару?');
  assert.equal(buildGreeting('ОченьДлинноеИмяПользователяКотороеОбрежем').length <= 40, true);
  assert.equal(buildGreeting('<b>'), '<b>, бежим на пару?'); // текст вставляется через textContent
});
