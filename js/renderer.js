// Отрисовка сцены на Canvas 2D. Только векторные примитивы: ни картинок, ни шрифтов,
// ни тяжёлых фильтров — сцена легко рисуется даже на слабом телефоне.

import { COLORS, GAME } from './config.js';
import { clamp, wrap } from './utils.js';

const TAU = Math.PI * 2;
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';

const TRACK_HALF = 1.6;
const SIDEWALK_HALF = 1.76;
const SCENERY_X = 2.14;
const SCENERY_STEP = 11;
const DASH_PERIOD = 6;
const DASH_LENGTH = 2.25;

function rr(ctx, x, y, w, h, r) {
  const rad = Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function fillRR(ctx, x, y, w, h, r, fill) {
  rr(ctx, x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
}

function circle(ctx, x, y, r) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
}

function ellipse(ctx, x, y, rx, ry) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, TAU);
}

function clamp01(value) {
  return clamp(value, 0, 1);
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.w = 0;
    this.h = 0;
    this.dpr = 1;
    this.layout = null;
    this.dprCap = 2; // при просадке кадров снижаем до 1.5 / 1.0
    this.resize();
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.round(rect.width) || this.w || 390;
    const h = Math.round(rect.height) || this.h || 760;
    const dpr = Math.min(window.devicePixelRatio || 1, this.dprCap);
    const pixelW = Math.round(w * dpr);
    const pixelH = Math.round(h * dpr);

    if (this.canvas.width !== pixelW || this.canvas.height !== pixelH) {
      this.canvas.width = pixelW;
      this.canvas.height = pixelH;
    }

    this.w = w;
    this.h = h;
    this.dpr = dpr;

    const horizonY = Math.max(92, Math.round(h * 0.265));
    const baseY = Math.max(horizonY + 140, h - Math.max(96, Math.min(112, h * 0.14)));
    const unit = clamp(Math.min(w * 0.255, h * 0.205), 56, 132);
    const laneSpacing = Math.min(w * 0.225, unit * 1.12);
    const pBottom = (h - horizonY) / (baseY - horizonY);

    this.layout = {
      w,
      h,
      horizonY,
      baseY,
      unit,
      laneSpacing,
      cx: w / 2,
      pBottom,
      spanY: baseY - horizonY,
    };
  }

  /** Аварийное снижение чёткости, если устройство не тянет 60 FPS. */
  reduceQuality() {
    if (this.dprCap <= 1) return false;
    this.dprCap = Math.max(1, this.dprCap - 0.5);
    this.resize();
    return true;
  }

  project(d, xWorld = 0) {
    const L = this.layout;
    const p = 1 / (1 + d * GAME.perspK);
    return {
      p,
      x: L.cx + xWorld * L.laneSpacing * p,
      y: L.horizonY + L.spanY * p,
      s: L.unit * p,
    };
  }

  draw(state, time = 0) {
    const ctx = this.ctx;
    const L = this.layout;
    if (!L) return;

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.lineJoin = 'round';

    this.drawSky(ctx, time);
    this.drawBackdrop(ctx);
    this.drawHaze(ctx);
    this.drawGround(ctx, state);
    this.drawScenery(ctx, state);
    this.drawAuras(ctx, state, time);
    this.drawEntities(ctx, state, time);
    this.drawPlayer(ctx, state);
    this.drawParticles(ctx, state);
    this.drawLeaves(ctx, time);

    ctx.globalAlpha = 1;
  }

  // ── Небо и дальний план ────────────────────────────────────────

  drawSky(ctx, time) {
    const { w, h, horizonY, unit } = this.layout;

    const sky = ctx.createLinearGradient(0, 0, 0, horizonY + 24);
    sky.addColorStop(0, '#2e70b2');
    sky.addColorStop(0.48, '#78bdea');
    sky.addColorStop(0.84, '#c8e7f7');
    sky.addColorStop(1, '#ffe4bd');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, horizonY + 30);

    // Солнце и мягкое свечение над корпусами.
    const sunX = w * 0.76;
    const sunY = horizonY * 0.34;
    const glowR = unit * 2.7;
    const glow = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, glowR);
    glow.addColorStop(0, 'rgba(255, 239, 188, 0.72)');
    glow.addColorStop(0.45, 'rgba(255, 230, 165, 0.22)');
    glow.addColorStop(1, 'rgba(255, 230, 165, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(sunX - glowR, sunY - glowR, glowR * 2, glowR * 2);

    ctx.fillStyle = 'rgba(255, 247, 218, 0.78)';
    circle(ctx, sunX, sunY, unit * 0.25);
    ctx.fill();
    ctx.fillStyle = '#fff9e8';
    circle(ctx, sunX, sunY, unit * 0.18);
    ctx.fill();

    // Мягкие солнечные лучи расходятся от солнца к краям неба.
    ctx.fillStyle = 'rgba(255, 246, 220, 0.075)';
    ctx.beginPath();
    ctx.moveTo(sunX, sunY);
    ctx.lineTo(0, horizonY * 0.1);
    ctx.lineTo(0, horizonY * 0.42);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(sunX, sunY);
    ctx.lineTo(w * 0.38, horizonY * 1.04);
    ctx.lineTo(w * 0.56, horizonY * 1.04);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 246, 220, 0.055)';
    ctx.beginPath();
    ctx.moveTo(sunX, sunY);
    ctx.lineTo(w * 0.72, horizonY * 1.04);
    ctx.lineTo(w * 0.84, horizonY * 1.04);
    ctx.closePath();
    ctx.fill();

    // Облака: медленно плывут, поэтому сцена не выглядит застывшей.
    const clouds = [
      [0.12, 0.14, 0.78, 5],
      [0.56, 0.2, 0.56, 8],
      [0.86, 0.1, 0.92, 4],
      [0.34, 0.34, 0.44, 7],
    ];
    for (let i = 0; i < clouds.length; i += 1) {
      const [cx, cy, size, speed] = clouds[i];
      const span = w + 180;
      const x = wrap(cx * w + time * speed, span) - 90;
      const y = horizonY * cy;
      this.drawCloud(ctx, x, y, unit * 0.62 * size, 0.7 - i * 0.08);
    }

    // Птицы неспешно тянутся вдоль аллеи.
    ctx.strokeStyle = 'rgba(30, 62, 94, 0.4)';
    ctx.lineWidth = Math.max(1.1, unit * 0.017);
    ctx.lineCap = 'round';
    const birdSpan = w + 60;
    for (let i = 0; i < 3; i += 1) {
      const bx = wrap(i * 0.31 * w + time * (5 + i * 2.2), birdSpan) - 30;
      const by = horizonY * (0.34 + i * 0.11) + Math.sin(time * 1.3 + i * 2.1) * 3;
      const bs = unit * (0.065 + i * 0.012);
      const flap = Math.sin(time * 4.6 + i * 1.9) * 0.35;
      ctx.beginPath();
      ctx.moveTo(bx - bs, by - bs * (0.22 + flap));
      ctx.quadraticCurveTo(bx - bs * 0.42, by - bs * 0.36, bx, by);
      ctx.quadraticCurveTo(bx + bs * 0.42, by - bs * 0.36, bx + bs, by - bs * (0.22 + flap));
      ctx.stroke();
    }
  }

  drawCloud(ctx, x, y, s, alpha) {
    ctx.globalAlpha = clamp01(alpha);
    ctx.fillStyle = '#ffffff';
    fillRR(ctx, x - s * 1.15, y - s * 0.26, s * 2.3, s * 0.55, s * 0.27, '#ffffff');
    circle(ctx, x - s * 0.46, y - s * 0.38, s * 0.46);
    ctx.fill();
    circle(ctx, x + s * 0.08, y - s * 0.58, s * 0.62);
    ctx.fill();
    circle(ctx, x + s * 0.62, y - s * 0.34, s * 0.4);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  drawBackdrop(ctx) {
    const L = this.layout;
    const { w, h, horizonY, unit, cx } = L;

    // Дальние городские силуэты.
    const city = [
      [0.0, 0.055, 0.05],
      [0.075, 0.07, 0.085],
      [0.165, 0.05, 0.045],
      [0.79, 0.065, 0.06],
      [0.88, 0.05, 0.09],
      [0.95, 0.04, 0.055],
    ];
    ctx.fillStyle = 'rgba(105, 143, 184, 0.55)';
    for (const [x, bw, bh] of city) {
      const bx = x * w;
      const bWidth = bw * w;
      const bHeight = bh * h;
      ctx.fillRect(bx, horizonY - bHeight, bWidth, bHeight + 4);
      ctx.fillStyle = 'rgba(105, 143, 184, 0.42)';
      ctx.fillRect(bx + bWidth * 0.28, horizonY - bHeight - 7, bWidth * 0.44, 7);
      ctx.fillStyle = 'rgba(105, 143, 184, 0.55)';
    }

    // Главный корпус ВятГУ: узнаваемый портик с колоннами и вывеской.
    const bw = Math.min(w * 0.76, unit * 5.6);
    const bh = clamp(h * 0.16, 70, 136);
    const baseB = horizonY + 4;
    const wingW = bw * 0.3;
    const wingH = bh * 0.5;
    const leftWing = cx - bw * 0.5;
    const rightWing = cx + bw * 0.2;
    const cream = '#f4ead6';
    const creamShade = '#dfd0b6';
    const roof = '#1d446f';
    const windowBlue = '#4c80b3';

    // Боковые крылья.
    for (const wx of [leftWing, rightWing]) {
      ctx.fillStyle = cream;
      ctx.fillRect(wx, baseB - wingH, wingW, wingH);
      ctx.fillStyle = creamShade;
      ctx.fillRect(wx, baseB - bh * 0.07, wingW, bh * 0.07);
      fillRR(ctx, wx - 3, baseB - wingH - bh * 0.06, wingW + 6, bh * 0.075, 2.5, roof);

      const winW = wingW * 0.15;
      const winH = wingH * 0.2;
      for (let row = 0; row < 2; row += 1) {
        for (let col = 0; col < 3; col += 1) {
          const x = wx + wingW * (0.13 + col * 0.28);
          const y = baseB - wingH + wingH * (0.2 + row * 0.36);
          ctx.fillStyle = windowBlue;
          fillRR(ctx, x, y, winW, winH, winW * 0.2, windowBlue);
          ctx.fillStyle = 'rgba(219, 240, 255, 0.5)';
          ctx.fillRect(x + winW * 0.12, y + winH * 0.14, winW * 0.32, winH * 0.3);
          ctx.fillStyle = cream;
          ctx.fillRect(x + winW / 2 - 0.6, y, 1.2, winH);
        }
      }
    }

    // Центральный ризалит: стена, портик с колоннами, синий фриз с надписью и фронтон.
    const centerW = bw * 0.4;
    const centerX = cx - centerW / 2;
    const friezeTop = baseB - bh * 0.88;
    const friezeBottom = baseB - bh * 0.7;
    const colBottom = baseB - bh * 0.22;
    const apexY = baseB - bh * 1.04;

    // Стена ризалита и лёгкие тени по краям.
    ctx.fillStyle = '#e9dcc5';
    ctx.fillRect(centerX, friezeTop, centerW, baseB - friezeTop);
    ctx.fillStyle = 'rgba(255, 241, 208, 0.3)';
    ctx.fillRect(centerX + centerW * 0.86, friezeTop, centerW * 0.14, baseB - friezeTop);
    ctx.fillStyle = 'rgba(120, 98, 70, 0.16)';
    const edgeW = Math.max(2, centerW * 0.04);
    ctx.fillRect(centerX, friezeTop, edgeW, baseB - friezeTop);
    ctx.fillRect(centerX + centerW - edgeW, friezeTop, edgeW, baseB - friezeTop);

    // Тёмный портал в глубине колоннады.
    const portalW = centerW * 0.2;
    fillRR(ctx, cx - portalW / 2, baseB - bh * 0.34, portalW, bh * 0.34, portalW * 0.45, '#31577f');

    // Колоннада: тёмная ниша и светлые колонны.
    const nicheW = centerW * 0.84;
    ctx.fillStyle = '#31577f';
    ctx.fillRect(cx - nicheW / 2, friezeBottom, nicheW, colBottom - friezeBottom);

    const colCount = 6;
    const colW = Math.max(2.6, nicheW * 0.075);
    const step = (nicheW - colW) / (colCount - 1);
    const capH = Math.max(2, bh * 0.028);
    for (let i = 0; i < colCount; i += 1) {
      const colX = cx - nicheW / 2 + i * step;
      ctx.fillStyle = '#fbf4e6';
      ctx.fillRect(colX, friezeBottom, colW, colBottom - friezeBottom);
      ctx.fillStyle = '#d9c9ae';
      ctx.fillRect(colX + colW * 0.68, friezeBottom, colW * 0.32, colBottom - friezeBottom);
      ctx.fillStyle = '#fbf4e6';
      ctx.fillRect(colX - colW * 0.16, friezeBottom - capH * 0.35, colW * 1.32, capH);
      ctx.fillRect(colX - colW * 0.16, colBottom - capH * 0.65, colW * 1.32, capH);
    }

    // Треугольный фронтон.
    ctx.beginPath();
    ctx.moveTo(cx, apexY);
    ctx.lineTo(cx + centerW * 0.58, friezeTop);
    ctx.lineTo(cx - centerW * 0.58, friezeTop);
    ctx.closePath();
    ctx.fillStyle = '#f8f0e1';
    ctx.fill();
    ctx.strokeStyle = roof;
    ctx.lineWidth = Math.max(2, bh * 0.035);
    ctx.stroke();

    // Синий фриз с названием университета — над колоннами, под фронтоном.
    const friezeH = friezeBottom - friezeTop;
    fillRR(ctx, cx - centerW * 0.53, friezeTop, centerW * 1.06, friezeH + 1.5, 2, roof);
    const friezeTextSize = Math.max(8, Math.round(Math.min(friezeH * 0.68, centerW * 0.2)));
    ctx.fillStyle = '#ffffff';
    ctx.font = `900 ${friezeTextSize}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('ВЯТГУ', cx, (friezeTop + friezeBottom) / 2 + 0.5);

    // Карниз фронтона.
    fillRR(ctx, cx - centerW * 0.62, friezeTop - 1, centerW * 1.24, Math.max(2.5, bh * 0.035), 2, roof);

    // Круглый медальон во фронтоне.
    const medalY = apexY + (friezeTop - apexY) * 0.62;
    ctx.fillStyle = '#2f78bd';
    circle(ctx, cx, medalY, Math.max(3.5, bh * 0.045));
    ctx.fill();
    ctx.fillStyle = '#ffd66b';
    circle(ctx, cx, medalY, Math.max(1.4, bh * 0.018));
    ctx.fill();

    // Ступени к главному входу.
    fillRR(ctx, cx - centerW * 0.64, baseB - bh * 0.075, centerW * 1.28, bh * 0.075, 1.5, '#f6efe1');
    fillRR(ctx, cx - centerW * 0.26, baseB - bh * 0.15, centerW * 0.52, bh * 0.08, 1, '#efe4d0');
    fillRR(ctx, cx - centerW * 0.12, baseB - bh * 0.22, centerW * 0.24, bh * 0.08, 1, '#fbf4e6');

    // Деревья у горизонта обрамляют здание.
    const treeS = Math.min(w, h) * 0.086;
    const horizonTrees = [
      [w * 0.045, 0],
      [w * 0.135, 1],
      [w * 0.855, 2],
      [w * 0.95, 0],
    ];
    for (const [tx, variant] of horizonTrees) {
      this.drawTree(ctx, tx, horizonY + 5, treeS, variant);
    }
  }

  /** Тёплая дымка у линии горизонта смягчает здание и дальние деревья. */
  drawHaze(ctx) {
    const { w, horizonY, h } = this.layout;
    const top = horizonY - Math.min(64, h * 0.08);
    const haze = ctx.createLinearGradient(0, top, 0, horizonY + 2);
    haze.addColorStop(0, 'rgba(255, 242, 214, 0)');
    haze.addColorStop(0.72, 'rgba(255, 242, 214, 0.2)');
    haze.addColorStop(1, 'rgba(255, 242, 214, 0.34)');
    ctx.fillStyle = haze;
    ctx.fillRect(0, top, w, horizonY + 2 - top);
  }

  // ── Земля, дорожка и разметка ──────────────────────────────────

  drawGround(ctx, state) {
    const L = this.layout;
    const { w, h, horizonY, cx, laneSpacing, pBottom } = L;

    // Газон.
    const lawn = ctx.createLinearGradient(0, horizonY, 0, h);
    lawn.addColorStop(0, '#a7cfb1');
    lawn.addColorStop(0.45, '#86b99b');
    lawn.addColorStop(1, '#6da78c');
    ctx.fillStyle = lawn;
    ctx.fillRect(0, horizonY, w, h - horizonY);

    // Мягкая тень у подножия здания и деревьев.
    ctx.fillStyle = 'rgba(38, 84, 66, 0.18)';
    ellipse(ctx, cx, horizonY + Math.max(6, h * 0.012), w * 0.46, Math.max(7, h * 0.022));
    ctx.fill();

    // Солнечные полосы на траве (мягкие конусы от точки схода).
    ctx.fillStyle = 'rgba(255, 246, 220, 0.09)';
    ctx.beginPath();
    ctx.moveTo(cx, horizonY);
    ctx.lineTo(-w * 0.05, h);
    ctx.lineTo(w * 0.16, h);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cx, horizonY);
    ctx.lineTo(w * 0.86, h);
    ctx.lineTo(w * 1.06, h);
    ctx.closePath();
    ctx.fill();

    const band = (xLeft, xRight, pNear, color) => {
      const yNear = horizonY + (L.baseY - horizonY) * pNear;
      ctx.beginPath();
      ctx.moveTo(cx, horizonY);
      ctx.lineTo(cx + xRight * laneSpacing * pNear, yNear);
      ctx.lineTo(cx + xLeft * laneSpacing * pNear, yNear);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
    };

    // Тротуар вокруг дорожки.
    band(-SIDEWALK_HALF, SIDEWALK_HALF, pBottom, '#eadfca');
    // Три полосы дорожки чуть отличаются оттенком.
    band(-TRACK_HALF, -0.5, pBottom, '#d4dfe9');
    band(-0.5, 0.5, pBottom, '#dfe8ef');
    band(0.5, TRACK_HALF, pBottom, '#d4dfe9');

    // Тёплый солнечный отблеск вдоль дорожки к горизонту.
    const yTrack = horizonY + (L.baseY - horizonY) * pBottom;
    const trackSheen = ctx.createLinearGradient(0, horizonY, 0, L.baseY);
    trackSheen.addColorStop(0, 'rgba(255, 244, 214, 0.34)');
    trackSheen.addColorStop(0.35, 'rgba(255, 244, 214, 0.09)');
    trackSheen.addColorStop(1, 'rgba(255, 244, 214, 0)');
    ctx.fillStyle = trackSheen;
    ctx.beginPath();
    ctx.moveTo(cx, horizonY);
    ctx.lineTo(cx + TRACK_HALF * laneSpacing * pBottom, yTrack);
    ctx.lineTo(cx - TRACK_HALF * laneSpacing * pBottom, yTrack);
    ctx.closePath();
    ctx.fill();

    // Бордюры по краям дорожки.
    const edge = (x, width, color) => {
      const yNear = horizonY + (L.baseY - horizonY) * pBottom;
      ctx.beginPath();
      ctx.moveTo(cx, horizonY);
      ctx.lineTo(cx + (x + width / 2) * laneSpacing * pBottom, yNear);
      ctx.lineTo(cx + (x - width / 2) * laneSpacing * pBottom, yNear);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
    };
    edge(-TRACK_HALF, 0.075, 'rgba(255, 251, 240, 0.92)');
    edge(TRACK_HALF, 0.075, 'rgba(255, 251, 240, 0.92)');
    edge(-SIDEWALK_HALF, 0.045, 'rgba(129, 111, 86, 0.28)');
    edge(SIDEWALK_HALF, 0.045, 'rgba(129, 111, 86, 0.28)');

    // Лёгкая тень от бегуна на дорожке.
    const p = state.player || { lanePos: 0 };
    const laneX = cx + p.lanePos * laneSpacing;
    const shade = ctx.createRadialGradient(laneX, L.baseY + 3, 4, laneX, L.baseY + 3, laneSpacing * 0.95);
    shade.addColorStop(0, 'rgba(42, 83, 123, 0.16)');
    shade.addColorStop(1, 'rgba(42, 83, 123, 0)');
    ctx.fillStyle = shade;
    ellipse(ctx, laneX, L.baseY + 3, laneSpacing * 0.95, laneSpacing * 0.22);
    ctx.fill();

    // Пунктирные разделители дорожек.
    const dist = state.distance || 0;
    const dashW = 0.065;
    const first = Math.floor((dist - 3.4) / DASH_PERIOD);
    const last = Math.floor((dist + GAME.farDistance) / DASH_PERIOD) + 1;

    for (const xWorld of [-0.5, 0.5]) {
      for (let n = first; n <= last; n += 1) {
        let dNear = n * DASH_PERIOD - dist;
        let dFar = dNear + DASH_LENGTH;
        if (dFar < -3.4 || dNear > GAME.farDistance + 2) continue;
        dNear = Math.max(dNear, -3.4);
        dFar = Math.min(dFar, GAME.farDistance + 2);
        if (dFar <= dNear) continue;

        const pNear = 1 / (1 + dNear * GAME.perspK);
        const pFar = 1 / (1 + dFar * GAME.perspK);
        const yNear = horizonY + (L.baseY - horizonY) * pNear;
        const yFar = horizonY + (L.baseY - horizonY) * pFar;
        const xNearL = cx + (xWorld - dashW) * laneSpacing * pNear;
        const xNearR = cx + (xWorld + dashW) * laneSpacing * pNear;
        const xFarL = cx + (xWorld - dashW) * laneSpacing * pFar;
        const xFarR = cx + (xWorld + dashW) * laneSpacing * pFar;

        ctx.beginPath();
        ctx.moveTo(xFarL, yFar);
        ctx.lineTo(xFarR, yFar);
        ctx.lineTo(xNearR, yNear);
        ctx.lineTo(xNearL, yNear);
        ctx.closePath();
        ctx.fillStyle = 'rgba(255, 255, 255, 0.86)';
        ctx.fill();
      }
    }

    this.drawFallenLeaves(ctx, state);
  }

  /** Опавшие листья у бордюров: привязаны к дистанции, поэтому не «плывут» под ногами. */
  drawFallenLeaves(ctx, state) {
    const L = this.layout;
    const { cx, horizonY, baseY, laneSpacing, unit } = L;
    const dist = state.distance || 0;
    const palette = ['#f2b13f', '#e8883a', '#d9b24c', '#f07a4a'];
    const step = 2.8;
    const first = Math.floor((dist - 3.2) / step);
    const last = Math.floor((dist + GAME.farDistance) / step) + 1;

    for (let n = first; n <= last; n += 1) {
      for (const side of [-1, 1]) {
        const seed = side > 0 ? 4.14 : 78.23;
        const h1 = Math.abs(Math.sin(n * 12.9898 + seed) * 43758.5453) % 1;
        const h2 = Math.abs(Math.sin(n * 39.346 + seed * 3.7) * 24634.6345) % 1;
        const d = n * step - dist + (h1 - 0.5) * 1.5;
        if (d < -3.2 || d > GAME.farDistance) continue;
        const p = 1 / (1 + d * GAME.perspK);
        const s = unit * p;
        if (s < 2) continue;
        const x = cx + side * (1.6 + h2 * 0.55) * laneSpacing * p;
        const y = horizonY + (baseY - horizonY) * p + (h2 - 0.5) * 0.05 * s;
        ctx.save();
        ctx.globalAlpha = clamp01((GAME.farDistance - d) / 12) * 0.88;
        ctx.translate(x, y);
        ctx.rotate(h1 * TAU);
        ctx.fillStyle = palette[Math.floor(h2 * 4) % 4];
        ctx.beginPath();
        ctx.ellipse(0, 0, Math.max(1.1, s * 0.07), Math.max(0.55, s * 0.028), 0, 0, TAU);
        ctx.fill();
        ctx.restore();
      }
    }
    ctx.globalAlpha = 1;
  }

  // ── Деревья и фонари вдоль аллеи ───────────────────────────────

  drawScenery(ctx, state) {
    const L = this.layout;
    const { cx, horizonY, baseY, laneSpacing, unit } = L;
    const dist = state.distance || 0;
    const first = Math.floor((dist - 1.0) / SCENERY_STEP);
    const last = first + 12;
    const items = [];

    for (let i = first; i <= last; i += 1) {
      const d = i * SCENERY_STEP - dist - 2.2;
      if (d < -3 || d > GAME.farDistance) continue;
      for (const side of [-1, 1]) {
        const type = (i + (side === 1 ? 1 : 0)) % 2 === 0 ? 'tree' : 'lamp';
        items.push({ d, side, type, seed: i, order: Math.floor(i / 2) });
      }
    }

    items.sort((a, b) => b.d - a.d);
    for (const item of items) {
      const p = 1 / (1 + item.d * GAME.perspK);
      const x = cx + item.side * SCENERY_X * laneSpacing * p;
      const y = horizonY + (baseY - horizonY) * p;
      const s = unit * p;
      ctx.globalAlpha = clamp01((GAME.farDistance - item.d) / 10);
      if (item.type === 'tree') {
        this.drawTree(ctx, x, y, s, item.seed);
      } else {
        this.drawLamp(ctx, x, y, s, item.side, item.order);
      }
    }
    ctx.globalAlpha = 1;
  }

  drawTree(ctx, x, y, s, variant) {
    const palettes = [
      ['#f0b13f', '#d98a2c', '#ffd56e'],
      ['#e8923a', '#c86e2c', '#f7bb5f'],
      ['#d8b14a', '#b8923a', '#f0d37b'],
    ];
    const [main, dark, light] = palettes[((variant % 3) + 3) % 3];

    ctx.fillStyle = 'rgba(22, 64, 48, 0.2)';
    ellipse(ctx, x, y + s * 0.02, s * 0.55, s * 0.13);
    ctx.fill();

    ctx.strokeStyle = '#6b4a35';
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(1.6, s * 0.085);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + s * 0.02, y - s * 0.95);
    ctx.stroke();

    ctx.lineWidth = Math.max(1.2, s * 0.05);
    ctx.beginPath();
    ctx.moveTo(x + s * 0.01, y - s * 0.72);
    ctx.lineTo(x - s * 0.22, y - s * 1.05);
    ctx.moveTo(x + s * 0.02, y - s * 0.86);
    ctx.lineTo(x + s * 0.24, y - s * 1.12);
    ctx.stroke();

    ctx.fillStyle = dark;
    circle(ctx, x - s * 0.25, y - s * 1.18, s * 0.35);
    ctx.fill();
    circle(ctx, x + s * 0.27, y - s * 1.2, s * 0.36);
    ctx.fill();
    circle(ctx, x + s * 0.02, y - s * 1.02, s * 0.31);
    ctx.fill();

    ctx.fillStyle = main;
    circle(ctx, x, y - s * 1.36, s * 0.43);
    ctx.fill();
    circle(ctx, x - s * 0.32, y - s * 1.35, s * 0.28);
    ctx.fill();
    circle(ctx, x + s * 0.3, y - s * 1.41, s * 0.3);
    ctx.fill();

    ctx.fillStyle = light;
    ctx.globalAlpha *= 0.86;
    circle(ctx, x + s * 0.07, y - s * 1.51, s * 0.2);
    ctx.fill();
    circle(ctx, x - s * 0.22, y - s * 1.45, s * 0.12);
    ctx.fill();
    ctx.globalAlpha /= 0.86;

    // Пара опавших листьев у корней.
    ctx.fillStyle = light;
    ellipse(ctx, x + s * 0.28, y + s * 0.03, s * 0.08, s * 0.034);
    ctx.fill();
    ellipse(ctx, x - s * 0.22, y + s * 0.08, s * 0.07, s * 0.03);
    ctx.fill();
  }

  drawLamp(ctx, x, y, s, side, order = 0) {
    const towardTrack = -side;

    ctx.fillStyle = 'rgba(22, 64, 48, 0.18)';
    ellipse(ctx, x, y + s * 0.02, s * 0.3, s * 0.09);
    ctx.fill();

    // Основание и столб.
    fillRR(ctx, x - s * 0.12, y - s * 0.14, s * 0.24, s * 0.14, s * 0.04, '#173b63');
    ctx.strokeStyle = '#173b63';
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(2, s * 0.075);
    ctx.beginPath();
    ctx.moveTo(x, y - s * 0.1);
    ctx.lineTo(x, y - s * 2.08);
    ctx.stroke();

    // Кронштейн фонаря, направленный к дорожке.
    const lampX = x + towardTrack * s * 0.4;
    ctx.lineWidth = Math.max(1.5, s * 0.055);
    ctx.beginPath();
    ctx.moveTo(x, y - s * 2.02);
    ctx.lineTo(lampX, y - s * 2.02);
    ctx.stroke();

    // Тёплое свечение и плафон.
    ctx.fillStyle = 'rgba(255, 225, 153, 0.22)';
    circle(ctx, lampX, y - s * 1.98, s * 0.38);
    ctx.fill();
    fillRR(ctx, lampX - s * 0.11, y - s * 2.0, s * 0.22, s * 0.13, s * 0.055, '#ffe3a1');
    fillRR(ctx, lampX - s * 0.14, y - s * 2.07, s * 0.28, s * 0.06, s * 0.025, '#173b63');

    // Синий флажок с «В» — только на каждом четвёртом столбе, чтобы аллея не рябила.
    const rareFlag = s > 20 && ((order % 4) + 4) % 4 === 0;
    if (rareFlag) {
      const bx = x + towardTrack * s * 0.22;
      const by = y - s * 1.76;
      const bw = s * 0.42;
      const bh = s * 0.58;
      ctx.strokeStyle = '#173b63';
      ctx.lineWidth = Math.max(1.5, s * 0.04);
      ctx.beginPath();
      ctx.moveTo(x, by + s * 0.04);
      ctx.lineTo(x + towardTrack * s * 0.12, by + s * 0.04);
      ctx.stroke();
      fillRR(ctx, bx - bw / 2, by, bw, bh, s * 0.055, '#2c73b8');
      fillRR(ctx, bx - bw / 2, by + bh * 0.76, bw, bh * 0.12, s * 0.02, '#f7fbff');
      if (s > 26) {
        ctx.fillStyle = '#ffffff';
        ctx.font = `900 ${Math.round(s * 0.27)}px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('В', bx, by + bh * 0.4);
      }
    }
  }

  // ── Препятствия и монеты ───────────────────────────────────────

  drawEntities(ctx, state, time) {
    const L = this.layout;
    const { cx, horizonY, baseY, laneSpacing, unit } = L;
    const dist = state.distance || 0;
    const entities = state.entities || [];
    const sorted = entities.slice().sort((a, b) => b.z - a.z);

    for (const entity of sorted) {
      const d = entity.z - dist;
      if (d < -4.4 || d > GAME.farDistance + 4) continue;
      const p = 1 / (1 + d * GAME.perspK);
      const x = cx + entity.lane * laneSpacing * p;
      const y = horizonY + (baseY - horizonY) * p;
      const s = unit * p;
      const fade = clamp01((GAME.farDistance - d) / 8);

      ctx.globalAlpha = fade * (entity.hit ? 0.5 : 1);
      if (entity.kind === 'coin') {
        // Монеты из дуги над стопкой учебников висят выше — их берут в прыжке.
        const lift = entity.high ? (1.02 - 0.2 * Math.abs(entity.arc || 0)) * s : 0;
        this.drawCoin(ctx, x, y - lift, s, time, entity.id, Boolean(entity.high));
      } else if (entity.kind === 'power') {
        if (!entity.taken) this.drawPower(ctx, x, y, s, time, entity.id, entity.power);
      } else if (entity.type === 'books') {
        this.drawBooks(ctx, x, y, s);
      } else if (entity.type === 'barrier') {
        this.drawBarrier(ctx, x, y, s, time);
      } else {
        this.drawFence(ctx, x, y, s);
      }
    }
    ctx.globalAlpha = 1;
  }

  /** Кольца на земле вокруг бегуна: магнитный радиус и золотой ×2. */
  drawAuras(ctx, state, time) {
    const L = this.layout;
    const p = state.player;
    if (!p) return;
    const magnet = (state.magnetTime || 0) > 0;
    const doubled = (state.doubleTime || 0) > 0;
    if (!magnet && !doubled) return;

    const { baseY, laneSpacing, unit: u, cx } = L;
    const x = cx + (p.lanePos || 0) * laneSpacing;

    if (magnet) {
      const pulse = 0.65 + 0.25 * Math.sin(time * 5.2);
      const rx = laneSpacing * 1.05 + 0.03 * u * Math.sin(time * 4.1);
      const ry = rx * 0.26;
      ctx.save();
      ctx.globalAlpha = pulse;
      ctx.strokeStyle = '#53d6a4';
      ctx.lineWidth = Math.max(1.5, 0.035 * u);
      ellipse(ctx, x, baseY + 0.015 * u, rx, ry);
      ctx.stroke();
      ctx.globalAlpha = pulse * 0.5;
      ctx.strokeStyle = '#bff6e2';
      ctx.lineWidth = Math.max(1, 0.018 * u);
      ellipse(ctx, x, baseY + 0.015 * u, rx * 0.82, ry * 0.82);
      ctx.stroke();
      ctx.restore();
    }

    if (doubled) {
      const rx = laneSpacing * 0.5 + 0.025 * u * Math.sin(time * 6.3);
      const ry = rx * 0.3;
      ctx.save();
      ctx.globalAlpha = 0.8;
      ctx.strokeStyle = '#ffd66b';
      ctx.lineWidth = Math.max(1.5, 0.035 * u);
      ctx.setLineDash([0.13 * u, 0.09 * u]);
      ctx.lineDashOffset = -time * 0.9 * u;
      ellipse(ctx, x, baseY + 0.015 * u, rx, ry);
      ctx.stroke();
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  drawCoin(ctx, x, y, s, time, seed, high = false) {
    const bob = 0.62 + 0.06 * Math.sin(time * 2.6 + seed * 1.7);
    const cy = y - bob * s;
    const r = 0.215 * s;

    ctx.fillStyle = 'rgba(6, 22, 43, 0.16)';
    ellipse(ctx, x, y - 0.01 * s, r * 0.95, r * 0.36);
    ctx.fill();

    ctx.fillStyle = high ? 'rgba(83, 214, 164, 0.24)' : 'rgba(255, 208, 96, 0.22)';
    circle(ctx, x, cy, r * 1.5);
    ctx.fill();

    const spin = Math.cos(time * 3.2 + seed * 1.3);
    const squash = Math.max(0.18, Math.abs(spin));

    ctx.save();
    ctx.translate(x, cy);
    ctx.scale(squash, 1);

    ctx.fillStyle = '#c97c13';
    circle(ctx, 0, r * 0.09, r);
    ctx.fill();
    ctx.fillStyle = '#ffc33c';
    circle(ctx, 0, 0, r);
    ctx.fill();
    ctx.fillStyle = '#ffe17b';
    circle(ctx, 0, 0, r * 0.8);
    ctx.fill();

    ctx.strokeStyle = 'rgba(153, 90, 8, 0.42)';
    ctx.lineWidth = Math.max(1, s * 0.018);
    circle(ctx, 0, 0, r * 0.64);
    ctx.stroke();

    if (high) {
      // Монеты из дуги чуть крупнее и с бирюзовой каймой — видно, что за ними прыгают.
      ctx.strokeStyle = '#53d6a4';
      ctx.lineWidth = Math.max(1.2, s * 0.03);
      circle(ctx, 0, 0, r);
      ctx.stroke();
    }

    if (r > 6) {
      ctx.fillStyle = '#8a5208';
      ctx.font = `900 ${Math.round(r * 1.02)}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Б', 0, r * 0.05);
    }
    ctx.restore();

    if (high) {
      // Маленькая звёздочка-искра рядом.
      const spark = 0.55 + 0.45 * Math.sin(time * 5 + seed);
      if (spark > 0.2) {
        ctx.save();
        ctx.globalAlpha *= spark;
        this.drawSparkle(ctx, x + r * 1.25, cy - r * 0.95, r * 0.42, '#c8fbe9');
        ctx.restore();
      }
    }
  }

  /** Бонусы: «Магнит» (бирюзовый жетон) и «×2 балла» (золотой жетон). */
  drawPower(ctx, x, y, s, time, seed, power) {
    const bob = 0.68 + 0.075 * Math.sin(time * 2.8 + seed * 1.3);
    const cy = y - bob * s;
    const magnet = power === 'magnet';
    const accent = magnet ? '#53d6a4' : '#ffc857';
    const R = 0.31 * s;

    ctx.fillStyle = 'rgba(6, 22, 43, 0.2)';
    ellipse(ctx, x, y, R * 1.12, R * 0.4);
    ctx.fill();

    const pulse = 1 + 0.07 * Math.sin(time * 4 + seed);
    ctx.fillStyle = magnet ? 'rgba(83, 214, 164, 0.22)' : 'rgba(255, 208, 96, 0.24)';
    circle(ctx, x, cy, R * 1.55 * pulse);
    ctx.fill();

    ctx.save();
    ctx.translate(x, cy);
    // Лёгкое покачивание жетона.
    ctx.rotate(Math.sin(time * 2.2 + seed) * 0.09);

    ctx.fillStyle = accent;
    circle(ctx, 0, 0, R);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.lineWidth = Math.max(1, 0.024 * s);
    circle(ctx, 0, 0, R * 0.86);
    ctx.stroke();

    if (magnet) {
      ctx.fillStyle = '#0e3f3a';
      circle(ctx, 0, 0, R * 0.68);
      ctx.fill();
      // Подкова магнита рожками вверх.
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 0.085 * s;
      ctx.lineCap = 'butt';
      ctx.beginPath();
      ctx.arc(0, 0.02 * s, 0.1 * s, 0, Math.PI);
      ctx.lineTo(-0.1 * s, -0.09 * s);
      ctx.moveTo(0.1 * s, 0.02 * s);
      ctx.lineTo(0.1 * s, -0.09 * s);
      ctx.stroke();
      ctx.fillStyle = '#ff6b5a';
      ctx.fillRect(-0.145 * s, -0.14 * s, 0.09 * s, 0.06 * s);
      ctx.fillRect(0.055 * s, -0.14 * s, 0.09 * s, 0.06 * s);
    } else {
      ctx.fillStyle = '#ffe9b0';
      circle(ctx, 0, 0, R * 0.7);
      ctx.fill();
      ctx.fillStyle = '#0a2240';
      ctx.font = `900 ${Math.round(0.27 * s)}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('×2', 0, 0.012 * s);
    }
    ctx.restore();

    const spark = 0.5 + 0.5 * Math.sin(time * 4.6 + seed * 2.1);
    if (spark > 0.3) {
      ctx.save();
      ctx.globalAlpha *= spark;
      this.drawSparkle(ctx, x + R * 1.15, cy - R * 0.95, 0.05 * s, magnet ? '#c8fbe9' : '#fff2c4');
      ctx.restore();
    }
  }

  drawBooks(ctx, x, y, s) {
    ctx.save();
    ctx.translate(x, y);

    ctx.fillStyle = 'rgba(6, 22, 43, 0.22)';
    ellipse(ctx, 0, 0.01 * s, 0.5 * s, 0.13 * s);
    ctx.fill();

    const book = (cx, top, w, h, cover, pages, tilt) => {
      ctx.save();
      ctx.translate(cx, top);
      ctx.rotate(tilt);
      fillRR(ctx, -w / 2, 0, w, h, 0.035 * s, cover);
      ctx.fillStyle = pages;
      ctx.fillRect(-w * 0.25, h * 0.26, w * 0.56, h * 0.36);
      ctx.fillStyle = cover;
      ctx.fillRect(-w / 2 - 0.025 * s, h * 0.06, w * 0.09, h * 0.88);
      ctx.fillRect(w / 2 - w * 0.05, h * 0.1, w * 0.065, h * 0.8);
      ctx.restore();
    };

    book(0, -0.34 * s, 0.86 * s, 0.125 * s, '#e75f4f', '#fff0e1', -0.03);
    book(-0.02 * s, -0.46 * s, 0.76 * s, 0.115 * s, '#2d6eae', '#e9f2fb', 0.035);
    book(0.03 * s, -0.575 * s, 0.64 * s, 0.105 * s, '#f2b33e', '#fff4db', -0.045);

    // Закладка, выглядывающая из верхнего учебника.
    ctx.save();
    ctx.translate(0.17 * s, -0.565 * s);
    ctx.rotate(-0.045);
    fillRR(ctx, -0.025 * s, 0, 0.05 * s, 0.2 * s, 0.015 * s, '#ff6b5a');
    ctx.restore();

    ctx.restore();
  }

  drawFence(ctx, x, y, s) {
    ctx.save();
    ctx.translate(x, y);

    ctx.fillStyle = 'rgba(6, 22, 43, 0.22)';
    ellipse(ctx, 0, 0.02 * s, 0.56 * s, 0.14 * s);
    ctx.fill();

    // Ножки и стойки.
    fillRR(ctx, -0.49 * s, -0.11 * s, 0.24 * s, 0.13 * s, 0.04 * s, '#153658');
    fillRR(ctx, 0.25 * s, -0.11 * s, 0.24 * s, 0.13 * s, 0.04 * s, '#153658');
    fillRR(ctx, -0.43 * s, -0.9 * s, 0.085 * s, 0.83 * s, 0.03 * s, '#173b63');
    fillRR(ctx, 0.345 * s, -0.9 * s, 0.085 * s, 0.83 * s, 0.03 * s, '#173b63');

    ctx.fillStyle = '#ffc857';
    circle(ctx, -0.3875 * s, -0.9 * s, 0.058 * s);
    ctx.fill();
    circle(ctx, 0.3875 * s, -0.9 * s, 0.058 * s);
    ctx.fill();

    // Полосатая перекладина-ограждение.
    const boardX = -0.5 * s;
    const boardY = -0.86 * s;
    const boardW = 1.0 * s;
    const boardH = 0.43 * s;

    ctx.save();
    rr(ctx, boardX, boardY, boardW, boardH, 0.075 * s);
    ctx.clip();
    ctx.fillStyle = '#e75848';
    ctx.fillRect(boardX, boardY, boardW, boardH);
    ctx.fillStyle = '#fff3e6';
    for (let i = -2; i < 6; i += 1) {
      const sx = boardX + i * 0.26 * s;
      ctx.beginPath();
      ctx.moveTo(sx, boardY);
      ctx.lineTo(sx + 0.095 * s, boardY);
      ctx.lineTo(sx - 0.15 * s, boardY + boardH);
      ctx.lineTo(sx - 0.245 * s, boardY + boardH);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    rr(ctx, boardX, boardY, boardW, boardH, 0.075 * s);
    ctx.strokeStyle = 'rgba(6, 22, 43, 0.28)';
    ctx.lineWidth = Math.max(1, 0.028 * s);
    ctx.stroke();

    // Круглый знак по центру.
    ctx.fillStyle = '#fff7ec';
    circle(ctx, 0, boardY + boardH * 0.5, 0.125 * s);
    ctx.fill();
    ctx.strokeStyle = '#173b63';
    ctx.lineWidth = Math.max(1, 0.022 * s);
    circle(ctx, 0, boardY + boardH * 0.5, 0.125 * s);
    ctx.stroke();
    ctx.fillStyle = '#173b63';
    ctx.font = `900 ${Math.round(0.19 * s)}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('!', 0, boardY + boardH * 0.52);

    ctx.restore();
  }

  /** Низкая перекладина с мигающими огоньками: под ней проезжают в приседе. */
  drawBarrier(ctx, x, y, s, time = 0) {
    ctx.save();
    ctx.translate(x, y);

    ctx.fillStyle = 'rgba(6, 22, 43, 0.22)';
    ellipse(ctx, 0, 0.02 * s, 0.58 * s, 0.13 * s);
    ctx.fill();

    // Короткие стойки и их основания.
    fillRR(ctx, -0.53 * s, -0.05 * s, 0.21 * s, 0.1 * s, 0.035 * s, '#153658');
    fillRR(ctx, 0.32 * s, -0.05 * s, 0.21 * s, 0.1 * s, 0.035 * s, '#153658');
    fillRR(ctx, -0.5 * s, -0.98 * s, 0.1 * s, 0.94 * s, 0.04 * s, '#173b63');
    fillRR(ctx, 0.4 * s, -0.98 * s, 0.1 * s, 0.94 * s, 0.04 * s, '#173b63');

    // Мигающие огоньки на верхушках стоек.
    const blink = 0.5 + 0.5 * Math.sin(time * 6.5);
    for (const lx of [-0.45 * s, 0.45 * s]) {
      ctx.fillStyle = `rgba(255, 208, 96, ${0.2 + 0.24 * blink})`;
      circle(ctx, lx, -1.0 * s, 0.16 * s);
      ctx.fill();
      ctx.fillStyle = '#ffc857';
      circle(ctx, lx, -1.0 * s, 0.075 * s);
      ctx.fill();
      ctx.fillStyle = '#fff3c9';
      circle(ctx, lx - 0.018 * s, -1.022 * s, 0.028 * s);
      ctx.fill();
    }

    // Перекладина в сине-белую полоску — заметно ниже, чем ограждение.
    const bx = -0.56 * s;
    const by = -0.92 * s;
    const bw = 1.12 * s;
    const bh = 0.19 * s;
    ctx.save();
    rr(ctx, bx, by, bw, bh, 0.07 * s);
    ctx.clip();
    ctx.fillStyle = '#2f78bd';
    ctx.fillRect(bx, by, bw, bh);
    ctx.fillStyle = '#f7fbff';
    for (let i = -1; i < 7; i += 1) {
      const sx = bx + i * 0.21 * s;
      ctx.beginPath();
      ctx.moveTo(sx, by);
      ctx.lineTo(sx + 0.075 * s, by);
      ctx.lineTo(sx - 0.075 * s, by + bh);
      ctx.lineTo(sx - 0.15 * s, by + bh);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    rr(ctx, bx, by, bw, bh, 0.07 * s);
    ctx.strokeStyle = 'rgba(6, 22, 43, 0.3)';
    ctx.lineWidth = Math.max(1, 0.028 * s);
    ctx.stroke();

    // Круглый значок со стрелкой вниз: подсказка «пригнись».
    const signY = by + bh * 0.5;
    ctx.fillStyle = '#fff7ec';
    circle(ctx, 0, signY, 0.115 * s);
    ctx.fill();
    ctx.strokeStyle = 'rgba(6, 22, 43, 0.28)';
    ctx.lineWidth = Math.max(1, 0.02 * s);
    circle(ctx, 0, signY, 0.115 * s);
    ctx.stroke();
    ctx.strokeStyle = '#173b63';
    ctx.lineWidth = Math.max(1.4, 0.04 * s);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(-0.05 * s, signY - 0.035 * s);
    ctx.lineTo(0, signY + 0.025 * s);
    ctx.lineTo(0.05 * s, signY - 0.035 * s);
    ctx.stroke();

    ctx.restore();
  }

  // ── Бегун ──────────────────────────────────────────────────────

  drawPlayer(ctx, state) {
    const L = this.layout;
    const { baseY, laneSpacing, unit: u, cx } = L;
    const p = state.player;
    if (!p) return;

    const x = cx + p.lanePos * laneSpacing;
    const lift = clamp01(p.jumpHeight || 0);
    const slide = clamp01(p.slideAmount || 0);
    const phase = (p.runPhase || 0) * TAU;
    const swing = Math.sin(phase);
    const inAir = lift > 0.02;
    const sliding = slide > 0.05;

    // Тень на земле: в приседе бегун становится шире.
    const shadowScale = 1 - 0.36 * lift;
    ctx.fillStyle = `rgba(6, 22, 43, ${0.24 - 0.09 * lift})`;
    ellipse(
      ctx,
      x,
      baseY + 0.015 * u,
      0.43 * u * shadowScale * (1 + 0.28 * slide),
      0.125 * u * shadowScale,
    );
    ctx.fill();

    // Наклон при перестроении и мягкое покачивание после столкновения.
    const lean = (p.targetLane - p.lanePos) * 0.24;
    let wobble = 0;
    if (p.bumpTime < GAME.bumpRecover) {
      const decay = 1 - p.bumpTime / GAME.bumpRecover;
      wobble = Math.sin((p.bumpTime / GAME.bumpRecover) * TAU * 2) * 0.11 * decay;
    }
    const bob = inAir || sliding ? 0 : -Math.abs(Math.sin(phase)) * 0.022 * u;

    // Лёгкие «полосы скорости» по бокам, пока бегун присел.
    if (sliding) {
      ctx.save();
      ctx.globalAlpha = 0.34 * slide;
      ctx.strokeStyle = '#fff7e6';
      ctx.lineCap = 'round';
      ctx.lineWidth = 0.045 * u;
      ctx.beginPath();
      ctx.moveTo(x - 0.56 * u, baseY - 0.3 * u);
      ctx.lineTo(x - (0.84 + 0.08 * slide) * u, baseY - 0.3 * u);
      ctx.moveTo(x + 0.56 * u, baseY - 0.3 * u);
      ctx.lineTo(x + (0.84 + 0.08 * slide) * u, baseY - 0.3 * u);
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    ctx.translate(x, baseY - lift * 1.04 * u + bob);
    ctx.rotate(lean + wobble + slide * 0.07);
    if (slide > 0.001) {
      // Присед: бегун становится ниже и чуть шире, ноги остаются на земле.
      ctx.scale(1 + 0.2 * slide, 1 - 0.56 * slide);
    }

    const skin = '#f0c197';
    const skinShade = '#dba77c';
    const hoodie = '#2f78bd';
    const hoodieDark = '#25639f';
    const pants = '#1b3a60';

    // Ноги.
    const leftLift = inAir ? 0.22 * u : Math.max(0, swing) * 0.16 * u;
    const rightLift = inAir ? 0.16 * u : Math.max(0, -swing) * 0.16 * u;
    const legs = [
      { side: -1, lift: leftLift },
      { side: 1, lift: rightLift },
    ];
    for (const leg of legs) {
      const hipX = leg.side * 0.105 * u;
      const footX = leg.side * (0.115 + (inAir ? 0.035 : 0)) * u;
      const footY = -0.06 * u - leg.lift;

      ctx.strokeStyle = pants;
      ctx.lineCap = 'round';
      ctx.lineWidth = 0.118 * u;
      ctx.beginPath();
      ctx.moveTo(hipX, -0.5 * u);
      if (inAir) {
        ctx.quadraticCurveTo(leg.side * 0.19 * u, -0.3 * u, footX, footY);
      } else {
        ctx.lineTo(footX, footY);
      }
      ctx.stroke();

      // Кроссовок.
      fillRR(ctx, footX - 0.09 * u, footY - 0.025 * u, 0.18 * u, 0.085 * u, 0.04 * u, '#f8f3e8');
      ctx.fillStyle = '#173b63';
      ctx.fillRect(footX - 0.075 * u, footY + 0.045 * u, 0.15 * u, 0.018 * u);
      ctx.fillStyle = '#ff6b5a';
      ctx.fillRect(footX - 0.015 * u, footY - 0.02 * u, 0.03 * u, 0.045 * u);
    }

    // Руки.
    for (const side of [-1, 1]) {
      const shoulderX = side * 0.245 * u;
      const shoulderY = -0.93 * u;
      const handX = side * (inAir ? 0.45 : 0.385) * u;
      const handY = inAir ? -0.84 * u : (-0.66 + side * swing * 0.035) * u;
      ctx.strokeStyle = side < 0 ? hoodieDark : hoodie;
      ctx.lineCap = 'round';
      ctx.lineWidth = 0.125 * u;
      ctx.beginPath();
      ctx.moveTo(shoulderX, shoulderY);
      ctx.lineTo(handX, handY);
      ctx.stroke();

      ctx.fillStyle = skin;
      circle(ctx, handX, handY, 0.06 * u);
      ctx.fill();
      ctx.fillStyle = skinShade;
      circle(ctx, handX + side * 0.012 * u, handY + 0.018 * u, 0.035 * u);
      ctx.fill();
    }

    // Худи.
    fillRR(ctx, -0.29 * u, -1.05 * u, 0.58 * u, 0.59 * u, 0.16 * u, hoodie);
    ctx.fillStyle = 'rgba(10, 34, 64, 0.16)';
    rr(ctx, 0.12 * u, -0.99 * u, 0.15 * u, 0.45 * u, 0.07 * u);
    ctx.fill();

    // Лямки рюкзака.
    ctx.strokeStyle = '#173b63';
    ctx.lineCap = 'round';
    ctx.lineWidth = 0.055 * u;
    ctx.beginPath();
    ctx.moveTo(-0.19 * u, -1.03 * u);
    ctx.quadraticCurveTo(-0.28 * u, -0.95 * u, -0.27 * u, -0.82 * u);
    ctx.moveTo(0.19 * u, -1.03 * u);
    ctx.quadraticCurveTo(0.28 * u, -0.95 * u, 0.27 * u, -0.82 * u);
    ctx.stroke();

    // Рюкзак.
    ctx.strokeStyle = '#c88821';
    ctx.lineWidth = 0.045 * u;
    ctx.beginPath();
    ctx.moveTo(-0.075 * u, -1.0 * u);
    ctx.quadraticCurveTo(0, -1.085 * u, 0.075 * u, -1.0 * u);
    ctx.stroke();

    fillRR(ctx, -0.23 * u, -1.0 * u, 0.46 * u, 0.49 * u, 0.14 * u, '#f2b13a');
    ctx.fillStyle = '#d99627';
    rr(ctx, -0.23 * u, -0.67 * u, 0.46 * u, 0.16 * u, 0.08 * u);
    ctx.fill();
    fillRR(ctx, -0.145 * u, -0.73 * u, 0.29 * u, 0.17 * u, 0.055 * u, '#ffd166');
    ctx.strokeStyle = 'rgba(122, 74, 10, 0.5)';
    ctx.lineWidth = 0.022 * u;
    ctx.beginPath();
    ctx.moveTo(-0.105 * u, -0.665 * u);
    ctx.lineTo(0.105 * u, -0.665 * u);
    ctx.stroke();

    ctx.fillStyle = '#f7fbff';
    circle(ctx, 0, -0.845 * u, 0.072 * u);
    ctx.fill();
    if (u > 64) {
      ctx.fillStyle = '#2b6fb3';
      ctx.font = `900 ${Math.round(0.1 * u)}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('В', 0, -0.84 * u);
    }

    // Шея и капюшон.
    fillRR(ctx, -0.065 * u, -1.18 * u, 0.13 * u, 0.15 * u, 0.04 * u, skinShade);
    fillRR(ctx, -0.2 * u, -1.105 * u, 0.4 * u, 0.125 * u, 0.06 * u, '#3b86cf');

    // Шарф: хвостик развевается на бегу.
    ctx.save();
    ctx.translate(-0.15 * u, -1.075 * u);
    ctx.rotate((inAir ? 0.45 : 0.14 + Math.sin(phase) * 0.12));
    fillRR(ctx, -0.075 * u, 0, 0.1 * u, 0.27 * u, 0.04 * u, '#fff1df');
    ctx.fillStyle = '#2f78bd';
    ctx.fillRect(-0.075 * u, 0.15 * u, 0.1 * u, 0.035 * u);
    ctx.restore();

    fillRR(ctx, -0.175 * u, -1.135 * u, 0.35 * u, 0.1 * u, 0.05 * u, '#fff1df');
    ctx.fillStyle = 'rgba(47, 120, 189, 0.75)';
    ctx.fillRect(-0.05 * u, -1.135 * u, 0.045 * u, 0.1 * u);
    ctx.fillRect(0.055 * u, -1.135 * u, 0.035 * u, 0.1 * u);

    // Голова, уши, волосы.
    ctx.fillStyle = skin;
    circle(ctx, -0.205 * u, -1.255 * u, 0.052 * u);
    ctx.fill();
    circle(ctx, 0.205 * u, -1.255 * u, 0.052 * u);
    ctx.fill();

    ctx.fillStyle = '#3a2a24';
    circle(ctx, 0, -1.28 * u, 0.205 * u);
    ctx.fill();

    // Синяя шапка с белой полосой и золотым помпоном.
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, -1.3 * u, 0.218 * u, Math.PI, 0);
    ctx.lineTo(0.218 * u, -1.275 * u);
    ctx.lineTo(-0.218 * u, -1.275 * u);
    ctx.closePath();
    ctx.fillStyle = '#3f8fd8';
    ctx.fill();
    ctx.clip();
    ctx.fillStyle = '#f7fbff';
    ctx.fillRect(-0.24 * u, -1.385 * u, 0.48 * u, 0.045 * u);
    ctx.restore();

    fillRR(ctx, -0.234 * u, -1.3 * u, 0.468 * u, 0.095 * u, 0.048 * u, '#2f78bd');

    ctx.fillStyle = '#f2b13a';
    circle(ctx, 0, -1.555 * u, 0.078 * u);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.32)';
    circle(ctx, -0.026 * u, -1.58 * u, 0.028 * u);
    ctx.fill();

    // Искры после собранной монеты.
    if (p.coinFlash > 0) {
      const a = clamp01(p.coinFlash / 0.22);
      ctx.globalAlpha = a;
      this.drawSparkle(ctx, -0.38 * u, -0.95 * u, 0.075 * u, '#ffe38a');
      this.drawSparkle(ctx, 0.37 * u, -0.72 * u, 0.06 * u, '#fff7dc');
      this.drawSparkle(ctx, 0.3 * u, -1.15 * u, 0.05 * u, '#ffc857');
      ctx.globalAlpha = 1;
    }

    ctx.restore();
  }

  drawSparkle(ctx, x, y, r, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    for (let i = 0; i < 8; i += 1) {
      const angle = (i * Math.PI) / 4;
      const rad = i % 2 === 0 ? r : r * 0.3;
      const px = x + Math.cos(angle) * rad;
      const py = y + Math.sin(angle) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  }

  // ── Всплывающие очки и листья ──────────────────────────────────

  drawParticles(ctx, state) {
    const L = this.layout;
    const { cx, horizonY, baseY, laneSpacing, unit } = L;
    const dist = state.distance || 0;
    const size = Math.round(clamp(unit * 0.19, 14, 24));

    ctx.font = `900 ${size}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';

    for (const particle of state.particles || []) {
      const progress = clamp01(particle.age / particle.life);
      const d = particle.z - dist;
      const p = 1 / (1 + Math.max(d, -6) * GAME.perspK);
      const x = cx + particle.x * laneSpacing * p;
      const y = horizonY + (baseY - horizonY) * p - particle.age * 54 - 8;

      ctx.globalAlpha = 1 - progress * progress;
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(6, 22, 43, 0.52)';
      ctx.strokeText(particle.text, x, y);
      ctx.fillStyle = particle.color;
      ctx.fillText(particle.text, x, y);
    }
    ctx.globalAlpha = 1;
  }

  drawLeaves(ctx, time) {
    const { w, h } = this.layout;
    const colors = ['#f2b13f', '#e8883a', '#ffd66b', '#d9b24c', '#f07a4a'];
    for (let i = 0; i < 5; i += 1) {
      const speed = 14 + i * 4;
      const x = wrap(i * 0.193 * w + Math.sin(time * 0.55 + i * 1.7) * w * 0.055 + time * (5 + i * 2), w + 24) - 12;
      const y = wrap(i * 0.237 * h + 30 + time * speed, h + 24) - 12;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(time * (0.6 + i * 0.17) + i);
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = colors[i % colors.length];
      ctx.beginPath();
      ctx.ellipse(0, 0, 5.2, 2.4, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }
}
