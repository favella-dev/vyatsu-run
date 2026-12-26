// Игровая логика ВЯТГУ RUN. Не зависит от DOM и canvas — её можно запускать в Node.
//
// Главный принцип: здесь нет проигрыша. Столкновение лишь на секунду сбавляет темп
// и вызывает доброе сообщение, а очки и пройденный путь остаются с игроком.
//
// Динамика: три темпа (calm / brisk / storm), двойные ряды, «слалом» из двух близких
// рядов, дуги монет над учебниками (берутся в прыжке), змейки монет и бонусы:
//   • magnet — 8 секунд монеты собираются и из соседних полос;
//   • double — 8 секунд монеты и вехи дают ×2 балла;
//   • после каждой вехи (500 м) — короткий «разгон» +12% скорости на 3,2 с.
//
// Препятствия: стопку учебников перепрыгивают, под низкой перекладиной проезжают
// в приседе, ограждение можно только обойти.

import { GAME, PHRASES, normalizeTempo } from './config.js';
import { clamp, easeOutCubic, lerp, pick, randomBetween } from './utils.js';

/** Перемешивает полосы алгоритмом Фишера — Йетса на переданном ГПСЧ. */
function shuffledLanes(rng) {
  const order = [...GAME.lanes];
  for (let i = order.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

function coin(id, lane, z, extra = {}) {
  return { id, kind: 'coin', lane, z, collected: false, high: false, arc: 0, ...extra };
}

/** Тип препятствия по вероятностям темпа: учебники — прыжок, перекладина — присед, ограждение — объезд. */
function pickObstacleType(cfg, rng) {
  const roll = rng();
  if (roll < cfg.lowChance) return 'books';
  if (roll < cfg.lowChance + cfg.barrierChance) return 'barrier';
  return 'fence';
}

/**
 * Генерирует один ряд препятствий, монет и бонусов на позиции z.
 *
 * Гарантии:
 *  • занято не больше двух дорожек из трёх — свободная полоса есть всегда;
 *  • монеты и бонусы никогда не лежат в занятой полосе;
 *  • дуга высоких монет бывает только над стопкой учебников (её берут прыжком);
 *  • follow-ряд (вторая половина «слалома») содержит ровно одно препятствие
 *    в полосе, отличной от blockLane.
 *
 * Возвращает { entities, nextId, single, obstacleLane, pattern, z }.
 */
export function generateRow({
  z,
  tempo = 'brisk',
  rng = Math.random,
  nextId = 1,
  blockLane = null,
  follow = false,
}) {
  const cfg = GAME.tempos[normalizeTempo(tempo)];
  let id = nextId;
  const entities = [];
  const order = shuffledLanes(rng);

  // ── Вторая половина «слалома» ────────────────────────────────
  if (follow) {
    const lane = order.find((candidate) => candidate !== blockLane) ?? order[0];
    const type = pickObstacleType(cfg, rng);
    entities.push({ id: id++, kind: 'obstacle', type, lane, z, hit: false, cleared: false });

    const free = GAME.lanes.filter((candidate) => candidate !== lane);
    const coinLane = pick(free, rng);
    const coinCount = 2 + Math.floor(rng() * 2);
    const startZ = z - ((coinCount - 1) * GAME.coinSpacing) / 2;
    for (let i = 0; i < coinCount; i += 1) {
      entities.push(coin(id++, coinLane, startZ + i * GAME.coinSpacing));
    }
    return { entities, nextId: id, single: true, obstacleLane: lane, pattern: 'line', z };
  }

  // ── Обычный ряд ──────────────────────────────────────────────
  const useDouble = cfg.doubleChance > 0 && rng() < cfg.doubleChance;
  const blocked = order.slice(0, useDouble ? 2 : 1);
  let booksLane = null;
  for (const lane of blocked) {
    const type = pickObstacleType(cfg, rng);
    if (type === 'books' && booksLane === null) booksLane = lane;
    entities.push({ id: id++, kind: 'obstacle', type, lane, z, hit: false, cleared: false });
  }
  const free = order.slice(blocked.length);
  const single = blocked.length === 1;
  const obstacleLane = single ? blocked[0] : null;
  const pattern = (name) => ({ entities, nextId: id, single, obstacleLane, pattern: name, z });

  // Дуга монет над стопкой учебников: чтобы собрать, нужно перепрыгнуть.
  const useArc = booksLane !== null && rng() < cfg.arcChance;
  if (useArc) {
    for (let i = -1; i <= 1; i += 1) {
      entities.push(coin(id++, booksLane, z + i * GAME.coinSpacing, { high: true, arc: i }));
    }
    return pattern('arc');
  }

  // Бонус (магнит или ×2) встречается вместо линии монет.
  if (rng() < cfg.powerChance) {
    const powerLane = pick(free, rng);
    const power = rng() < 0.5 ? 'magnet' : 'double';
    entities.push({ id: id++, kind: 'power', power, lane: powerLane, z, taken: false });
    return pattern('power');
  }

  // Монеты: «змейка» между двумя свободными полосами или обычная линия.
  const coinCount = 2 + Math.floor(rng() * 2);
  const startZ = z - ((coinCount - 1) * GAME.coinSpacing) / 2;

  if (free.length >= 2 && cfg.zigzagChance > 0 && rng() < cfg.zigzagChance) {
    const lanes = free.slice(0, 2);
    const flip = rng() < 0.5 ? 1 : 0;
    for (let i = 0; i < coinCount + 1; i += 1) {
      entities.push(coin(id++, lanes[(i + flip) % 2], startZ + (i - 0.5) * GAME.coinSpacing));
    }
    return pattern('zigzag');
  }

  const coinLane = pick(free, rng);
  for (let i = 0; i < coinCount; i += 1) {
    entities.push(coin(id++, coinLane, startZ + i * GAME.coinSpacing));
  }
  return pattern('line');
}

export class Game {
  constructor({ tempo = 'brisk', rng = Math.random } = {}) {
    this.rng = rng;
    this.tempo = normalizeTempo(tempo);
    this.reset({ tempo: this.tempo });
  }

  reset({ tempo = this.tempo } = {}) {
    this.tempo = normalizeTempo(tempo);
    const tier = this.tier;

    this.distance = 0;
    this.coins = 0;
    this.bonusPoints = 0;
    this.milestones = 0;
    this.time = 0;

    // Счётчики пробежки (для статистики и достижений).
    this.bumpCount = 0;
    this.jumps = 0;
    this.clears = 0;
    this.arcCoins = 0;
    this.powerUps = 0;
    this.magnets = 0;
    this.doubles = 0;
    this.cleanDistance = 0;
    this.maxClean = 0; // лучшая «чистая» дистанция за эту пробежку

    // Активные бонусы.
    this.magnetTime = 0;
    this.doubleTime = 0;
    this.surgeTime = 0;

    this.speed = tier.startSpeed;

    this.entities = [];
    this.particles = [];
    this.events = [];
    this.nextId = 1;
    this.nextRowZ = GAME.firstRowZ;

    this.player = {
      lanePos: 0,
      targetLane: 0,
      fromLane: 0,
      laneT: 1,
      jumpTime: -1,
      jumpHeight: 0,
      slideTime: -1,
      slideAmount: 0,
      bumpTime: 99,
      invuln: 0,
      runPhase: 0,
      coinFlash: 0,
    };

    this.spawnAhead();
  }

  get tier() {
    return GAME.tempos[this.tempo] || GAME.tempos.brisk;
  }

  /** Баллы: 1 за метр пути + бонусы (монеты и вехи, с учётом ×2). */
  get score() {
    return Math.floor(this.distance) + this.bonusPoints;
  }

  get speedTarget() {
    const cfg = this.tier;
    const progress = clamp(this.distance / cfg.rampDistance, 0, 1);
    return cfg.startSpeed + (cfg.maxSpeed - cfg.startSpeed) * progress;
  }

  /** Множитель скорости после столкновения: 0.55 → плавно 1.0 за 0.85 с. */
  get bumpFactor() {
    const t = this.player.bumpTime / GAME.bumpRecover;
    return t >= 1 ? 1 : lerp(GAME.bumpSlowFactor, 1, easeOutCubic(t));
  }

  /** Короткий разгон после вехи. */
  get surgeFactor() {
    return this.surgeTime > 0 ? GAME.surgeFactor : 1;
  }

  get effectiveSpeed() {
    return this.speed * this.bumpFactor * this.surgeFactor;
  }

  /** Настройка темпа может измениться прямо во время бега. */
  setTempo(tempo) {
    this.tempo = normalizeTempo(tempo);
  }

  emit(type, payload = {}) {
    this.events.push({ type, ...payload });
  }

  takeEvents() {
    const events = this.events;
    this.events = [];
    return events;
  }

  addFloat(text, x, z, color = '#ffd66b', life = 0.85) {
    this.particles.push({ text, x, z, color, age: 0, life });
  }

  spawnAhead() {
    const cfg = this.tier;
    const limit = GAME.farDistance + GAME.spawnBuffer;
    let guard = 0;

    while (this.nextRowZ - this.distance <= limit && guard < 96) {
      guard += 1;
      const z = this.nextRowZ;
      const speedNow = Math.max(cfg.startSpeed, this.speed);

      const row = generateRow({
        z,
        tempo: this.tempo,
        rng: this.rng,
        nextId: this.nextId,
      });
      this.entities.push(...row.entities);
      this.nextId = row.nextId;
      let rowEndZ = z;

      // «Слалом»: через долю секунды после одиночного препятствия — второе,
      // в другой полосе. Придётся быстро перестроиться.
      const slalom =
        row.single &&
        row.pattern !== 'arc' &&
        cfg.slalomChance > 0 &&
        this.rng() < cfg.slalomChance;

      if (slalom) {
        const gapTimeB = randomBetween(cfg.slalomGapMin, cfg.slalomGapMax, this.rng);
        const zB = z + speedNow * gapTimeB;
        const second = generateRow({
          z: zB,
          tempo: this.tempo,
          rng: this.rng,
          nextId: this.nextId,
          blockLane: row.obstacleLane,
          follow: true,
        });
        this.entities.push(...second.entities);
        this.nextId = second.nextId;
        rowEndZ = zB;
      }

      const gapTime = randomBetween(cfg.gapMin, cfg.gapMax, this.rng);
      this.nextRowZ = rowEndZ + speedNow * gapTime;
    }
  }

  /** Сдвинуть бегуна на одну дорожку: dir = -1 (влево) или +1 (вправо). */
  move(dir) {
    const step = Math.sign(dir);
    if (!step) return false;
    const p = this.player;
    const next = clamp(p.targetLane + step, -1, 1);
    if (next === p.targetLane) return false;
    p.fromLane = p.lanePos;
    p.targetLane = next;
    p.laneT = 0;
    this.emit('lane', { direction: step, lane: next });
    return true;
  }

  /** Прыжок. Повторное нажатие в воздухе игнорируется — никакого двойного прыжка. */
  jump() {
    const p = this.player;
    if (p.jumpTime >= 0) return false;
    if (p.slideTime >= 0) {
      // Из приседа можно сразу выпрыгнуть — так проще, если присел случайно.
      p.slideTime = -1;
      p.slideAmount = 0;
    }
    p.jumpTime = 0;
    p.jumpHeight = 0;
    this.jumps += 1;
    this.emit('jump');
    return true;
  }

  /** Присед: помогает проехать под низкой перекладиной. В воздухе не срабатывает. */
  slide() {
    const p = this.player;
    if (p.jumpTime >= 0 || p.slideTime >= 0) return false;
    p.slideTime = 0;
    p.slideAmount = 0;
    this.emit('slide');
    return true;
  }

  /** Один шаг симуляции. dt в секундах; слишком большой шаг обрезается. */
  update(dt) {
    if (!Number.isFinite(dt) || dt < 0) return;
    const step = Math.min(dt, 0.05);
    const p = this.player;
    this.time += step;

    // Плавный разгон к целевому темпу.
    const delta = clamp(this.speedTarget - this.speed, -GAME.speedApproach * step, GAME.speedApproach * step);
    this.speed += delta;

    // Таймеры бонусов.
    this.magnetTime = Math.max(0, this.magnetTime - step);
    this.doubleTime = Math.max(0, this.doubleTime - step);
    this.surgeTime = Math.max(0, this.surgeTime - step);

    const eff = this.effectiveSpeed;
    this.distance += eff * step;
    this.cleanDistance += eff * step;

    // Анимация бега.
    p.runPhase = (p.runPhase + step * (0.75 + eff * 0.05)) % 1;

    // Перестроение между дорожками.
    if (p.laneT < 1) {
      p.laneT = Math.min(1, p.laneT + step / GAME.laneSwitchTime);
      p.lanePos = lerp(p.fromLane, p.targetLane, easeOutCubic(p.laneT));
      if (p.laneT >= 1) p.lanePos = p.targetLane;
    } else {
      p.lanePos = p.targetLane;
    }

    // Полёт.
    if (p.jumpTime >= 0) {
      p.jumpTime += step;
      if (p.jumpTime >= GAME.jumpDuration) {
        p.jumpTime = -1;
        p.jumpHeight = 0;
      } else {
        p.jumpHeight = Math.sin((Math.PI * p.jumpTime) / GAME.jumpDuration);
      }
    }

    // Присед: быстро пригнуться, немного проехать и плавно выпрямиться.
    if (p.slideTime >= 0) {
      p.slideTime += step;
      if (p.slideTime >= GAME.slideDuration) {
        p.slideTime = -1;
        p.slideAmount = 0;
      } else {
        const t = p.slideTime / GAME.slideDuration;
        p.slideAmount = clamp(Math.min(t / 0.14, (1 - t) / 0.22), 0, 1);
      }
    }

    p.invuln = Math.max(0, p.invuln - step);
    p.bumpTime = Math.min(99, p.bumpTime + step);
    p.coinFlash = Math.max(0, p.coinFlash - step);

    this.collide();
    if (this.cleanDistance > this.maxClean) this.maxClean = this.cleanDistance;

    // Вехи каждые 500 метров: бонус (×2 при активном «Отличнике») и короткий разгон.
    const reached = Math.floor(this.distance / GAME.milestoneStep);
    if (reached > this.milestones) {
      const first = this.milestones + 1;
      this.milestones = reached;
      for (let m = first; m <= reached; m += 1) {
        const doubled = this.doubleTime > 0;
        const bonus = GAME.milestoneBonus * (doubled ? 2 : 1);
        this.bonusPoints += bonus;
        this.surgeTime = GAME.surgeTime;
        this.addFloat(`+${bonus}`, p.lanePos + 0.5, this.distance, '#ffd66b', 1.1);
        this.emit('milestone', {
          meters: m * GAME.milestoneStep,
          bonus,
          base: GAME.milestoneBonus,
          doubled,
        });
      }
    }

    this.spawnAhead();

    // Убираем то, что осталось далеко позади.
    this.entities = this.entities.filter(
      (entity) =>
        entity.z - this.distance > -5 &&
        !(entity.kind === 'coin' && entity.collected) &&
        !(entity.kind === 'power' && entity.taken),
    );
    for (const particle of this.particles) particle.age += step;
    this.particles = this.particles.filter((particle) => particle.age < particle.life);
  }

  collide() {
    const p = this.player;
    const magnet = this.magnetTime > 0;

    for (const entity of this.entities) {
      const d = entity.z - this.distance;

      // ── Монеты ────────────────────────────────────────────────
      if (entity.kind === 'coin') {
        if (entity.collected) continue;
        if (Math.abs(d) > GAME.coinZ) continue;

        const laneDist = Math.abs(p.lanePos - entity.lane);
        const byMagnet = magnet && laneDist <= GAME.magnetLaneRadius;
        if (laneDist > GAME.coinLaneRadius && !byMagnet) continue;

        // Монету из дуги над учебниками нужно поймать в прыжке (или магнитом).
        if (entity.high && !byMagnet && p.jumpHeight < GAME.arcJumpMin) continue;

        entity.collected = true;
        this.coins += 1;
        if (entity.high) this.arcCoins += 1;

        const value = GAME.coinValue * (this.doubleTime > 0 ? 2 : 1);
        this.bonusPoints += value;
        p.coinFlash = 0.22;
        this.addFloat(`+${value}`, entity.lane, entity.z, entity.high ? '#8ff0c4' : '#ffd66b', 0.8);
        this.emit('coin', {
          lane: entity.lane,
          total: this.coins,
          high: Boolean(entity.high),
          value,
          byMagnet: byMagnet && laneDist > GAME.coinLaneRadius,
        });
        continue;
      }

      // ── Бонусы ────────────────────────────────────────────────
      if (entity.kind === 'power') {
        if (entity.taken) continue;
        if (Math.abs(d) > GAME.coinZ) continue;
        if (Math.abs(p.lanePos - entity.lane) > GAME.powerLaneRadius) continue;

        entity.taken = true;
        this.powerUps += 1;
        p.coinFlash = 0.34;

        if (entity.power === 'magnet') {
          this.magnetTime = GAME.magnetTime;
          this.magnets += 1;
          this.addFloat('Магнит!', entity.lane, entity.z, '#8ff0c4', 1.0);
        } else {
          this.doubleTime = GAME.doubleTime;
          this.doubles += 1;
          this.addFloat('×2 балла!', entity.lane, entity.z, '#ffd66b', 1.0);
        }
        this.emit('power', { power: entity.power, lane: entity.lane });
        continue;
      }

      // ── Препятствия ───────────────────────────────────────────
      if (entity.kind !== 'obstacle' || entity.hit || entity.cleared) continue;
      if (Math.abs(d) > GAME.collideZ) continue;
      if (Math.abs(p.lanePos - entity.lane) > GAME.laneHitRadius) continue;

      // Стопку учебников перепрыгивают, под низкой перекладиной проезжают в приседе.
      // Ограждение нельзя ни перепрыгнуть, ни проехать — только обойти.
      let passed = false;
      if (entity.type === 'books' && p.jumpHeight >= GAME.jumpClearHeight) passed = true;
      if (entity.type === 'barrier' && p.slideAmount >= GAME.slideClearHeight) passed = true;
      if (passed) {
        entity.cleared = true;
        if (entity.type === 'books') this.clears += 1;
        this.addFloat(entity.type === 'books' ? 'Прыжок!' : 'Проехали!', entity.lane, entity.z, '#a9d7ff', 0.8);
        this.emit('clear', { lane: entity.lane, obstacle: entity.type });
        continue;
      }

      // После столкновения даём короткую передышку, чтобы не «ловить» одно и то же дважды.
      if (p.invuln > 0) continue;

      entity.hit = true;
      this.bumpCount += 1;
      this.cleanDistance = 0;
      p.bumpTime = 0;
      p.invuln = GAME.invulnTime;

      let phrases = PHRASES.bumpFence;
      if (entity.type === 'books') phrases = PHRASES.bumpBooks;
      else if (entity.type === 'barrier') phrases = PHRASES.bumpBarrier;
      this.emit('bump', {
        obstacle: entity.type,
        lane: entity.lane,
        message: pick(phrases, this.rng),
      });
      this.addFloat(entity.type === 'fence' ? 'Обойдёмся!' : 'Ой!', entity.lane, entity.z, '#ffffff', 0.9);
    }
  }
}
