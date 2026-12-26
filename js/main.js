// Точка входа ВЯТГУ RUN: связывает логику, отрисовку, ввод, звук, достижения и MAX Bridge.
// Анимация запускается только во время пробежки. В меню и на паузе кадры не крутятся —
// это главный способ не тратить батарею и процессор впустую.

import {
  GAME,
  POWER_LABELS,
  TEMPO_INFO,
  buildGreeting,
  normalizeTempo,
} from './config.js';
import { Game } from './game.js';
import { Renderer } from './renderer.js';
import { InputController } from './input.js';
import { SoundKit } from './audio.js';
import { MaxBridge } from './max.js';
import {
  loadAchievements,
  loadBest,
  loadSettings,
  loadStats,
  saveAchievements,
  saveBest,
  saveSettings,
  saveStats,
} from './storage.js';
import {
  achievementSummary,
  buildAchievementEntries,
  evaluateAchievements,
} from './achievements.js';
import { formatNumber, plural } from './utils.js';

const $ = (id) => document.getElementById(id);

const els = {
  app: $('app'),
  canvas: $('scene'),
  hud: $('hud'),
  hudScore: $('hud-score'),
  hudDistance: $('hud-distance'),
  runPowers: $('run-powers'),
  hudMagnet: $('hud-magnet'),
  hudMagnetTime: $('hud-magnet-time'),
  hudDouble: $('hud-double'),
  hudDoubleTime: $('hud-double-time'),
  hudSurge: $('hud-surge'),
  hudSurgeTime: $('hud-surge-time'),
  controls: $('controls'),
  banner: $('run-banner'),
  screenStart: $('screen-start'),
  screenPause: $('screen-pause'),
  screenAchievements: $('screen-achievements'),
  btnPlay: $('btn-play'),
  btnOpenSettings: $('btn-open-settings'),
  btnOpenSettingsSecond: $('btn-open-settings-second'),
  btnOpenAchievements: $('btn-open-achievements'),
  btnPause: $('btn-pause'),
  btnResume: $('btn-resume'),
  btnRestart: $('btn-restart'),
  btnFinish: $('btn-finish'),
  btnPauseSettings: $('btn-pause-settings'),
  btnPauseAchievements: $('btn-pause-achievements'),
  pauseLead: $('pause-lead'),
  pauseScore: $('pause-score'),
  pauseDistance: $('pause-distance'),
  pauseCoins: $('pause-coins'),
  pauseRecord: $('pause-record'),
  heroLead: $('hero-lead'),
  bestLine: $('best-line'),
  achBadge: $('ach-badge'),
  achCount: $('ach-count'),
  achPercent: $('ach-percent'),
  achProgress: $('ach-progress'),
  achProgressFill: $('ach-progress-fill'),
  achList: $('ach-list'),
  btnAchievementsClose: $('btn-achievements-close'),
  btnAchievementsDone: $('btn-achievements-done'),
  sheet: $('sheet-settings'),
  btnSettingsDone: $('btn-settings-done'),
  optSound: $('opt-sound'),
  optHaptics: $('opt-haptics'),
  hapticsHint: $('haptics-hint'),
  tempoHintStart: $('tempo-hint-start'),
  tempoHintSettings: $('tempo-hint-settings'),
};

const HAPTICS_IN_MAX = 'Лёгкий отклик в MAX: только на препятствия, рекорды, бонусы и каждые 500 метров.';
const HAPTICS_OUTSIDE_MAX = 'Доступна только в приложении MAX — в обычном браузере вибрации нет.';
const PAUSE_LEAD_MANUAL = 'Можно выдохнуть. Никто не гонится.';
const PAUSE_LEAD_AUTO = 'Игра сама встала на паузу. Продолжим, когда будет удобно.';
const TEMPO_LOCKED_HINT = 'Темп выбран на эту пробежку. Новый темп — в меню или после «Заново».';
const TEMPO_STAT_FIELD = { calm: 'bestCalm', brisk: 'bestBrisk', storm: 'bestStorm' };

const state = {
  mode: 'menu', // 'menu' | 'playing' | 'paused'
  settings: loadSettings(), // { tempo, sound, haptics }
  best: loadBest(),
  stats: loadStats(), // накопленная статистика за всё время (для достижений)
  unlocked: loadAchievements(), // { id: ISO-дата }
  runActive: false, // идёт ли пробежка (включая паузу внутри неё)
  runBase: null, // снимок stats на начало пробежки
  runStartBest: 0,
  recordBeaten: false,
  recordBannerShown: false,
  achievementsOpener: null,
  settingsOpener: null,
  banner: { timer: 0, queue: [] },
};
state.runBase = { ...state.stats };

const renderer = new Renderer(els.canvas);
const sound = new SoundKit();
sound.enabled = state.settings.sound; // контекст создадим только по жесту игрока
const bridge = new MaxBridge(window);
const game = new Game({ tempo: state.settings.tempo });

let rafId = 0;
let lastFrame = 0;
const lastHud = { score: -1, distance: -1 };
const lastPower = { magnet: '', double: '', surge: '' };
const perf = { acc: 0, frames: 0 };
let dateFormatter = null;

// ── Отрисовка вне пробежки ──────────────────────────────────────

const idleScene = {
  distance: 0,
  entities: [],
  particles: [],
  player: {
    lanePos: 0,
    targetLane: 0,
    jumpHeight: 0,
    slideAmount: 0,
    runPhase: 0.18,
    bumpTime: 99,
    coinFlash: 0,
  },
  magnetTime: 0,
  doubleTime: 0,
};

function renderIdle() {
  renderer.draw(idleScene, 0);
}

function renderCurrentFrame() {
  if (state.mode === 'menu') renderIdle();
  else renderer.draw(game, game.time);
}

// ── Режимы и экраны ─────────────────────────────────────────────

function setMode(mode) {
  state.mode = mode;
  els.app.dataset.mode = mode;
  els.screenStart.hidden = mode !== 'menu';
  els.screenPause.hidden = mode !== 'paused';
  els.hud.hidden = mode !== 'playing';
  els.controls.hidden = mode !== 'playing';
  if (mode !== 'playing') closeBanner();
}

function blurActive() {
  const active = document.activeElement;
  if (active && typeof active.blur === 'function') active.blur();
}

// ── HUD ─────────────────────────────────────────────────────────

function setChip(chip, timeEl, key, timeLeft) {
  const active = timeLeft > 0;
  if (chip.hidden === active) chip.hidden = !active;
  if (!active) {
    lastPower[key] = '';
    return;
  }
  const shown = Math.max(0.1, Math.ceil(timeLeft * 10) / 10);
  const text = `${shown.toFixed(1).replace('.', ',')} с`;
  if (text !== lastPower[key]) {
    lastPower[key] = text;
    timeEl.textContent = text;
  }
}

function syncPowerChips() {
  setChip(els.hudMagnet, els.hudMagnetTime, 'magnet', game.magnetTime);
  setChip(els.hudDouble, els.hudDoubleTime, 'double', game.doubleTime);
  setChip(els.hudSurge, els.hudSurgeTime, 'surge', game.surgeTime);
  const any = game.magnetTime > 0 || game.doubleTime > 0 || game.surgeTime > 0;
  if (els.runPowers.hidden === any) els.runPowers.hidden = !any;
}

function updateHud(force = false) {
  const score = game.score;
  const meters = Math.floor(game.distance);
  if (force || score !== lastHud.score) {
    els.hudScore.textContent = formatNumber(score);
    lastHud.score = score;
  }
  if (force || meters !== lastHud.distance) {
    els.hudDistance.textContent = `${formatNumber(meters)} м`;
    lastHud.distance = meters;
  }
  syncPowerChips();
}

// ── Статистика и достижения ─────────────────────────────────────

/**
 * Статистика «как есть сейчас»: сохранённые значения плюс текущая пробежка.
 * Ничего не изменяет и не сохраняет — можно звать хоть каждый кадр.
 */
function effectiveStats() {
  const base = state.runBase;
  if (!state.runActive) return { ...base };

  const dist = Math.floor(game.distance);
  const next = { ...base };
  next.totalDistance = base.totalDistance + dist;
  next.totalCoins = base.totalCoins + game.coins;
  next.totalJumps = base.totalJumps + game.jumps;
  next.totalClears = base.totalClears + game.clears;
  next.totalArcCoins = base.totalArcCoins + game.arcCoins;
  next.totalBumps = base.totalBumps + game.bumpCount;
  next.totalMilestones = base.totalMilestones + game.milestones;
  next.totalMagnets = base.totalMagnets + game.magnets;
  next.totalDoubles = base.totalDoubles + game.doubles;
  next.recordsBeaten = base.recordsBeaten + (state.recordBeaten ? 1 : 0);
  next.maxRun = Math.max(base.maxRun, dist);
  next.maxRunCoins = Math.max(base.maxRunCoins, game.coins);
  next.maxRunClears = Math.max(base.maxRunClears, game.clears);
  next.maxClean = Math.max(base.maxClean, Math.floor(game.maxClean));
  const field = TEMPO_STAT_FIELD[game.tempo];
  if (field) next[field] = Math.max(base[field], dist);
  return next;
}

function updateAchievementBadge() {
  const summary = achievementSummary(state.unlocked);
  els.achBadge.textContent = `${summary.unlocked} / ${summary.total}`;
}

/** Проверяет достижения, сохраняет новые и (во время бега) показывает баннеры. */
function checkAchievements(announce = state.mode === 'playing') {
  const fresh = evaluateAchievements({ stats: effectiveStats(), unlocked: state.unlocked });
  if (!fresh.length) return fresh;

  const stamp = new Date().toISOString();
  for (const definition of fresh) state.unlocked[definition.id] = stamp;
  saveAchievements(state.unlocked);
  updateAchievementBadge();

  if (announce) {
    sound.play('achievement');
    haptic('achievement');
    for (const definition of fresh) {
      showBanner(`Достижение: «${definition.title}»`, 'achievement', 2200);
    }
  }
  if (!els.screenAchievements.hidden) renderAchievements();
  return fresh;
}

function formatDate(iso) {
  try {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    if (!dateFormatter) {
      dateFormatter = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' });
    }
    return dateFormatter.format(date);
  } catch {
    return '';
  }
}

function renderAchievements() {
  const summary = achievementSummary(state.unlocked);
  const entries = buildAchievementEntries({ stats: effectiveStats(), unlocked: state.unlocked });
  const percent = summary.total ? Math.round((summary.unlocked / summary.total) * 100) : 0;

  els.achBadge.textContent = `${summary.unlocked} / ${summary.total}`;
  els.achCount.textContent = `Открыто ${summary.unlocked} из ${summary.total}`;
  els.achPercent.textContent = `${percent}%`;
  els.achProgress.setAttribute('aria-valuemax', String(summary.total));
  els.achProgress.setAttribute('aria-valuenow', String(summary.unlocked));
  els.achProgressFill.style.width = `${percent}%`;

  const fragment = document.createDocumentFragment();
  for (const entry of entries) {
    const item = document.createElement('li');
    item.className = `ach-item${entry.done ? ' is-done' : ''}`;
    item.dataset.achievement = entry.id;

    const icon = document.createElement('span');
    icon.className = 'ach-item__icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = entry.icon;

    const body = document.createElement('div');
    body.className = 'ach-item__body';

    const head = document.createElement('div');
    head.className = 'ach-item__head';
    const title = document.createElement('strong');
    title.className = 'ach-item__title';
    title.textContent = entry.title;
    const meta = document.createElement('span');
    meta.className = 'ach-item__meta';
    meta.textContent = entry.done ? 'Открыто' : entry.progressText;
    head.append(title, meta);

    const desc = document.createElement('p');
    desc.className = 'ach-item__desc';
    desc.textContent = entry.desc;

    const bar = document.createElement('div');
    bar.className = 'ach-item__bar';
    const fill = document.createElement('span');
    fill.style.width = `${entry.percent}%`;
    bar.append(fill);

    body.append(head, desc, bar);
    if (entry.done) {
      const date = formatDate(entry.date);
      if (date) {
        const dateEl = document.createElement('span');
        dateEl.className = 'ach-item__date';
        dateEl.textContent = date;
        body.append(dateEl);
      }
    }

    item.append(icon, body);
    fragment.append(item);
  }

  els.achList.textContent = '';
  els.achList.append(fragment);
}

function openAchievements() {
  if (!els.screenAchievements.hidden) return;
  if (state.mode === 'playing') return;
  state.achievementsOpener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  renderAchievements();
  els.screenAchievements.hidden = false;
  els.btnAchievementsClose.focus({ preventScroll: true });
}

function closeAchievements() {
  if (els.screenAchievements.hidden) return;
  els.screenAchievements.hidden = true;
  const opener = state.achievementsOpener;
  state.achievementsOpener = null;
  if (opener && document.contains(opener) && !opener.hidden && opener.offsetParent !== null) {
    opener.focus({ preventScroll: true });
  } else if (state.mode === 'paused') {
    els.btnResume.focus({ preventScroll: true });
  } else if (state.mode === 'menu') {
    els.btnPlay.focus({ preventScroll: true });
  }
}

// ── Рекорд ──────────────────────────────────────────────────────

/** Сохраняет рекорд, если текущая пробежка его побила. Возвращает true при обновлении. */
function commitBest() {
  if (!state.runActive) return false;
  const score = game.score;
  if (score <= state.best.score) return false;
  state.best = {
    score,
    distance: Math.floor(game.distance),
    date: new Date().toISOString(),
  };
  saveBest(state.best);
  if (state.runStartBest > 0 && score > state.runStartBest) state.recordBeaten = true;
  return true;
}

function updateBestLine() {
  const { score, distance } = state.best;
  els.bestLine.textContent = '';
  if (score > 0) {
    els.bestLine.append('Личный рекорд: ');
    const strong = document.createElement('strong');
    strong.textContent = `${formatNumber(score)} ${plural(score, 'балл', 'балла', 'баллов')}`;
    els.bestLine.append(strong, ` · ${formatNumber(distance)} м`);
  } else {
    els.bestLine.textContent = 'Личный рекорд появится после первой пробежки';
  }
}

function checkRecordBanner(announce = true) {
  if (!state.runActive) return;
  if (state.runStartBest <= 0 || game.score <= state.runStartBest) return;
  state.recordBeaten = true;
  if (!announce || state.recordBannerShown) return;
  state.recordBannerShown = true;
  showBanner('Новый личный рекорд! Так держать', 'record', 2200);
  sound.play('milestone');
  haptic('record');
}

// ── Сообщения и отклик ──────────────────────────────────────────

function showBannerNow(text, tone, duration) {
  els.banner.hidden = false;
  els.banner.dataset.tone = tone;
  els.banner.textContent = text;
  // Перезапускаем анимацию появления, чтобы новое сообщение «влетало» так же мягко.
  els.banner.style.animation = 'none';
  void els.banner.offsetWidth;
  els.banner.style.animation = '';
  state.banner.timer = setTimeout(() => {
    state.banner.timer = 0;
    els.banner.hidden = true;
    showNextBanner();
  }, duration);
}

/** Показывает сообщение во время бега. Если баннер занят — ставит в небольшую очередь. */
function showBanner(text, tone = 'info', duration = 1900) {
  if (state.mode !== 'playing') return;
  if (state.banner.timer) {
    if (state.banner.queue.length >= 4) state.banner.queue.shift();
    state.banner.queue.push({ text, tone, duration });
    return;
  }
  showBannerNow(text, tone, duration);
}

function showNextBanner() {
  if (state.mode !== 'playing') {
    state.banner.queue.length = 0;
    return;
  }
  const next = state.banner.queue.shift();
  if (next) showBannerNow(next.text, next.tone, next.duration);
}

function closeBanner() {
  if (state.banner.timer) {
    clearTimeout(state.banner.timer);
    state.banner.timer = 0;
  }
  state.banner.queue.length = 0;
  els.banner.hidden = true;
}

function haptic(kind) {
  if (state.settings.haptics) bridge.haptic(kind);
}

function handleEvents(events) {
  let coinSound = false;
  for (const event of events) {
    switch (event.type) {
      case 'lane':
        sound.play('move');
        break;
      case 'jump':
        sound.play('jump');
        break;
      case 'slide':
        sound.play('slide');
        break;
      case 'coin':
        coinSound = true;
        break;
      case 'clear':
        sound.play('clear');
        break;
      case 'power':
        if (event.power === 'magnet') {
          showBanner('Магнит! 8 секунд монеты собираются из соседних полос', 'power-magnet', 2300);
        } else {
          showBanner(`${POWER_LABELS.double}! 8 секунд все награды удваиваются`, 'power-double', 2300);
        }
        sound.play('power');
        haptic('power');
        break;
      case 'bump':
        showBanner(event.message || 'Ничего страшного — бежим дальше!', 'bump', 2100);
        sound.play('bump');
        haptic('bump');
        break;
      case 'milestone':
        showBanner(
          `${formatNumber(event.meters)} м! +${formatNumber(event.bonus)} ${plural(event.bonus, 'балл', 'балла', 'баллов')}${event.doubled ? ' (×2)' : ''} и разгон`,
          'milestone',
          2300,
        );
        sound.play('milestone');
        haptic('milestone');
        break;
      default:
        break;
    }
  }
  if (coinSound) sound.play('coin');
}

// ── Игровой цикл ────────────────────────────────────────────────

function monitorPerf(dt) {
  // Первые полторы секунды не считаем: там возможны разовые подгрузки и старт кадра.
  if (game.time < 1.5) return;
  perf.acc += dt;
  perf.frames += 1;
  if (perf.frames < 90) return;
  const avg = perf.acc / perf.frames;
  perf.acc = 0;
  perf.frames = 0;
  // Кадры стали тяжелее ~42 FPS — уменьшаем разрешение canvas, не трогая логику.
  if (avg > 1 / 42) renderer.reduceQuality();
}

function frame(now) {
  rafId = 0;
  if (state.mode !== 'playing') return;

  const dt = Math.min(0.05, Math.max(0, (now - lastFrame) / 1000));
  lastFrame = now;

  game.update(dt);
  handleEvents(game.takeEvents());
  checkRecordBanner();
  checkAchievements();
  renderer.draw(game, game.time);
  updateHud();
  monitorPerf(dt);

  rafId = requestAnimationFrame(frame);
}

function startLoop() {
  stopLoop();
  perf.acc = 0;
  perf.frames = 0;
  lastFrame = performance.now();
  rafId = requestAnimationFrame(frame);
}

function stopLoop() {
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = 0;
  }
}

// ── Сценарии пробежки ───────────────────────────────────────────

/** Завершает пробежку: фиксирует рекорд, статистику и достижения. */
function finishRun() {
  if (!state.runActive) return;
  commitBest();
  checkRecordBanner(false);
  state.stats = effectiveStats();
  saveStats(state.stats);
  checkAchievements(false);
  state.runActive = false;
  state.runBase = { ...state.stats };
}

function startRun() {
  if (state.mode === 'playing') return;
  closeSettings();
  closeAchievements();
  if (state.runActive) finishRun(); // «Заново» с паузы: прошлая пробежка уже в статистике

  state.runStartBest = state.best.score;
  state.recordBeaten = false;
  state.recordBannerShown = false;
  state.runActive = true;
  state.runBase = { ...state.stats };

  lastHud.score = -1;
  lastHud.distance = -1;
  lastPower.magnet = '';
  lastPower.double = '';
  lastPower.surge = '';

  game.reset({ tempo: state.settings.tempo });
  game.takeEvents();

  setMode('playing');
  updateHud(true);
  blurActive();
  bridge.setScreen('playing');

  if (state.settings.sound) {
    sound.setEnabled(true);
    sound.play('click');
  }
  startLoop();
}

function pauseRun(auto = false) {
  if (state.mode !== 'playing') return;
  stopLoop();
  commitBest();
  checkRecordBanner(false);
  commitStats();
  checkAchievements(false);
  sound.suspend();

  setMode('paused');
  closeBanner();

  const isRecord = state.recordBeaten && game.score > 0;
  els.pauseLead.textContent = auto ? PAUSE_LEAD_AUTO : PAUSE_LEAD_MANUAL;
  els.pauseScore.textContent = formatNumber(game.score);
  els.pauseDistance.textContent = `${formatNumber(Math.floor(game.distance))} м`;
  els.pauseCoins.textContent = formatNumber(game.coins);
  els.pauseRecord.hidden = !isRecord;

  bridge.setScreen('paused');
  els.btnResume.focus({ preventScroll: true });
}

function resumeRun() {
  if (state.mode !== 'paused') return;
  closeSettings();
  closeAchievements();
  setMode('playing');
  blurActive();
  bridge.setScreen('playing');
  if (state.settings.sound) {
    sound.setEnabled(true);
  }
  startLoop();
}

function goMenu() {
  if (state.mode === 'menu') return;
  stopLoop();
  closeSettings();
  closeAchievements();
  finishRun();
  closeBanner();
  sound.suspend();

  setMode('menu');
  bridge.setScreen('menu');
  renderIdle();
  syncMenuMeta();
  els.btnPlay.focus({ preventScroll: true });
}

function syncMenuMeta() {
  updateBestLine();
  updateAchievementBadge();
  syncTempoUi();
}

/** Сохраняет накопленную статистику текущей пробежки (не завершая её). */
function commitStats() {
  if (!state.runActive) return false;
  state.stats = effectiveStats();
  return saveStats(state.stats);
}

function togglePause() {
  if (!els.sheet.hidden || !els.screenAchievements.hidden) return;
  if (state.mode === 'playing') pauseRun(false);
  else if (state.mode === 'paused') resumeRun();
}

function handleEscape() {
  if (!els.screenAchievements.hidden) {
    closeAchievements();
    return;
  }
  if (!els.sheet.hidden) {
    closeSettings();
    return;
  }
  if (state.mode === 'playing') pauseRun(false);
  else if (state.mode === 'paused') resumeRun();
}

function handleBack() {
  // Кнопка «назад» в MAX: закрыть достижения/настройки, из бега — пауза, с паузы — в меню.
  if (!els.screenAchievements.hidden) {
    closeAchievements();
    return;
  }
  if (!els.sheet.hidden) {
    closeSettings();
    return;
  }
  if (state.mode === 'playing') pauseRun(false);
  else if (state.mode === 'paused') goMenu();
}

// ── Настройки и темп ────────────────────────────────────────────

function tempoLocked() {
  return state.runActive && state.mode !== 'menu';
}

function syncTempoUi() {
  const tempo = state.settings.tempo;
  const info = TEMPO_INFO[tempo] || TEMPO_INFO.brisk;
  const locked = tempoLocked();

  document.querySelectorAll('[data-tempo-set]').forEach((button) => {
    const current = button.dataset.tempoSet === tempo;
    button.setAttribute('aria-checked', current ? 'true' : 'false');
    button.tabIndex = current ? 0 : -1;
  });
  document.querySelectorAll('[data-tempo-group="settings"] [data-tempo-set]').forEach((button) => {
    button.disabled = locked;
  });
  if (els.tempoHintStart) els.tempoHintStart.textContent = info.hint;
  if (els.tempoHintSettings) {
    els.tempoHintSettings.textContent = locked ? TEMPO_LOCKED_HINT : info.hint;
  }
}

function setTempo(value) {
  const tempo = normalizeTempo(value);
  if (tempoLocked() || state.settings.tempo === tempo) return;
  state.settings.tempo = tempo;
  game.setTempo(tempo);
  persistSettings();
  syncTempoUi();
  sound.play('click');
}

function syncSettingsUi() {
  els.optSound.checked = state.settings.sound;
  els.optHaptics.checked = state.settings.haptics;
  const canHaptic = Boolean(bridge.inMax);
  els.optHaptics.disabled = !canHaptic;
  els.hapticsHint.textContent = canHaptic ? HAPTICS_IN_MAX : HAPTICS_OUTSIDE_MAX;
  syncTempoUi();
}

function openSettings() {
  if (!els.sheet.hidden) return;
  state.settingsOpener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  syncSettingsUi();
  els.sheet.hidden = false;
  const checked = els.sheet.querySelector('[data-tempo-set][aria-checked="true"]');
  if (checked && !checked.disabled) checked.focus({ preventScroll: true });
  else els.btnSettingsDone.focus({ preventScroll: true });
}

function closeSettings() {
  if (els.sheet.hidden) return;
  els.sheet.hidden = true;
  const opener = state.settingsOpener;
  state.settingsOpener = null;
  if (opener && document.contains(opener) && !opener.hidden && opener.offsetParent !== null) {
    opener.focus({ preventScroll: true });
  }
}

function persistSettings() {
  saveSettings(state.settings);
}

// ── Привязка интерфейса ─────────────────────────────────────────

function bindTempoPickers() {
  document.querySelectorAll('[data-tempo-set]').forEach((button) => {
    button.addEventListener('click', () => setTempo(button.dataset.tempoSet));
  });
  document.querySelectorAll('.tempo-picker').forEach((group) => {
    group.addEventListener('keydown', (event) => {
      const key = event.key;
      if (key !== 'ArrowRight' && key !== 'ArrowLeft' && key !== 'ArrowDown' && key !== 'ArrowUp') return;
      const buttons = [...group.querySelectorAll('[data-tempo-set]')];
      const current = buttons.findIndex((button) => button.getAttribute('aria-checked') === 'true');
      if (current < 0) return;
      event.preventDefault();
      event.stopPropagation();
      const dir = key === 'ArrowRight' || key === 'ArrowDown' ? 1 : -1;
      for (let step = 1; step <= buttons.length; step += 1) {
        const next = buttons[(current + dir * step + buttons.length * step) % buttons.length];
        if (next.disabled) continue;
        setTempo(next.dataset.tempoSet);
        next.focus();
        break;
      }
    });
  });
}

function bindUi() {
  els.btnPlay.addEventListener('click', startRun);
  els.btnOpenSettings.addEventListener('click', openSettings);
  els.btnOpenSettingsSecond.addEventListener('click', openSettings);
  els.btnOpenAchievements.addEventListener('click', openAchievements);
  els.btnPauseAchievements.addEventListener('click', openAchievements);
  els.btnAchievementsClose.addEventListener('click', closeAchievements);
  els.btnAchievementsDone.addEventListener('click', closeAchievements);
  els.btnPause.addEventListener('click', () => pauseRun(false));

  els.btnResume.addEventListener('click', resumeRun);
  els.btnRestart.addEventListener('click', () => {
    if (state.mode !== 'paused') return;
    startRun();
  });
  els.btnFinish.addEventListener('click', goMenu);
  els.btnPauseSettings.addEventListener('click', openSettings);

  els.btnSettingsDone.addEventListener('click', closeSettings);
  els.sheet.querySelectorAll('[data-close-settings]').forEach((button) => {
    button.addEventListener('click', closeSettings);
  });

  bindTempoPickers();

  els.optSound.addEventListener('change', () => {
    state.settings.sound = els.optSound.checked;
    sound.setEnabled(state.settings.sound);
    if (state.settings.sound) sound.play('click');
    persistSettings();
  });

  els.optHaptics.addEventListener('change', () => {
    state.settings.haptics = els.optHaptics.checked;
    persistSettings();
    if (state.settings.haptics) bridge.haptic('milestone');
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && state.mode === 'playing') pauseRun(true);
  });

  window.addEventListener('blur', () => {
    if (state.mode === 'playing') pauseRun(true);
  });

  window.addEventListener('pagehide', () => {
    if (!state.runActive) return;
    commitBest();
    commitStats();
  });
}

function bindViewport() {
  const onResize = () => {
    renderer.resize();
    renderCurrentFrame();
    if (state.mode === 'menu') updateBestLine();
  };

  window.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', onResize);
  if (typeof ResizeObserver === 'function') {
    const observer = new ResizeObserver(onResize);
    observer.observe(els.app);
  }
}

function onMaxBind() {
  syncSettingsUi();
  if (bridge.inMax) {
    const name = bridge.getUserFirstName();
    if (name) els.heroLead.textContent = buildGreeting(name);
  }
}

function init() {
  els.app.dataset.mode = 'menu';
  setMode('menu');
  updateBestLine();
  updateAchievementBadge();
  syncSettingsUi();
  // На случай, если после обновления правил уже накопленная статистика даёт достижения.
  checkAchievements(false);

  new InputController({
    canvas: els.canvas,
    controls: els.controls,
    getScreen: () => state.mode,
    onAction(action) {
      if (state.mode !== 'playing') return;
      if (action === 'left') game.move(-1);
      else if (action === 'right') game.move(1);
      else if (action === 'jump') game.jump();
      else if (action === 'slide') game.slide();
      handleEvents(game.takeEvents());
    },
    onStart: () => {
      if (!els.sheet.hidden || !els.screenAchievements.hidden) return;
      startRun();
    },
    onEscape: handleEscape,
    onPause: togglePause,
  });

  bindUi();
  bindViewport();

  bridge.setBackHandler(handleBack);
  bridge.onBind = onMaxBind;
  bridge.attach();

  renderIdle();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init, { once: true });
} else {
  init();
}

// Небольшой отладочный доступ (удобно для автотестов и проверки в консоли).
if (typeof window !== 'undefined') {
  window.__VYATSU_RUN__ = {
    get mode() {
      return state.mode;
    },
    get stats() {
      return effectiveStats();
    },
    get unlocked() {
      return state.unlocked;
    },
    get runActive() {
      return state.runActive;
    },
    game,
    renderer,
    bridge,
    state,
    settings: state.settings,
    get best() {
      return state.best;
    },
    GAME,
    TEMPO_INFO,
  };
}
