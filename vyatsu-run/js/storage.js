// Безопасное локальное хранилище настроек, рекорда, статистики и достижений.
// Данные не покидают устройство и не отправляются ни в MAX, ни на сервер.

import { DEFAULT_SETTINGS, STORAGE_KEYS, TEMPO_IDS } from './config.js';

export function getDefaultStorage() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null; // приватный режим или запрет хранилища — играем без сохранения
  }
}

function readJson(storage, key) {
  if (!storage) return null;
  try {
    const raw = storage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeJson(storage, key, value) {
  if (!storage) return false;
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function boolOr(value, fallback) {
  return typeof value === 'boolean' ? value : fallback;
}

// ── Настройки ───────────────────────────────────────────────────

export function normalizeSettings(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};

  let tempo = DEFAULT_SETTINGS.tempo;
  if (TEMPO_IDS.includes(source.tempo)) {
    tempo = source.tempo;
  } else if (typeof source.calm === 'boolean') {
    // Миграция со старой версии, где была одна галочка «Тихий темп».
    tempo = source.calm ? 'calm' : 'brisk';
  }

  return {
    tempo,
    sound: boolOr(source.sound, DEFAULT_SETTINGS.sound),
    haptics: boolOr(source.haptics, DEFAULT_SETTINGS.haptics),
  };
}

export function loadSettings(storage = getDefaultStorage()) {
  return normalizeSettings(readJson(storage, STORAGE_KEYS.settings));
}

export function saveSettings(settings, storage = getDefaultStorage()) {
  return writeJson(storage, STORAGE_KEYS.settings, normalizeSettings(settings));
}

// ── Рекорд ──────────────────────────────────────────────────────

export function normalizeBest(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const score = Math.max(0, Math.floor(Number.isFinite(source.score) ? source.score : 0));
  const distance = Math.max(0, Math.floor(Number.isFinite(source.distance) ? source.distance : 0));
  const date = typeof source.date === 'string' ? source.date : null;
  return { score, distance, date };
}

export function loadBest(storage = getDefaultStorage()) {
  return normalizeBest(readJson(storage, STORAGE_KEYS.best));
}

export function saveBest(best, storage = getDefaultStorage()) {
  return writeJson(storage, STORAGE_KEYS.best, normalizeBest(best));
}

// ── Статистика за всё время (для достижений и прогресса) ────────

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

export function normalizeStats(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const result = {};
  for (const field of STAT_FIELDS) {
    const value = Number(source[field]);
    result[field] = Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
  }
  return result;
}

export function loadStats(storage = getDefaultStorage()) {
  return normalizeStats(readJson(storage, STORAGE_KEYS.stats));
}

export function saveStats(stats, storage = getDefaultStorage()) {
  return writeJson(storage, STORAGE_KEYS.stats, normalizeStats(stats));
}

// ── Достижения: { [id]: ISO-дата открытия } ─────────────────────

export function normalizeAchievements(raw) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const result = {};
  for (const [id, date] of Object.entries(source)) {
    if (typeof id !== 'string' || !id) continue;
    result[id] = typeof date === 'string' && date ? date : new Date(0).toISOString();
  }
  return result;
}

export function loadAchievements(storage = getDefaultStorage()) {
  return normalizeAchievements(readJson(storage, STORAGE_KEYS.achievements));
}

export function saveAchievements(achievements, storage = getDefaultStorage()) {
  return writeJson(storage, STORAGE_KEYS.achievements, normalizeAchievements(achievements));
}
