// Крошечный синтезатор на Web Audio: ни одного аудиофайла, только короткие сигналы.
// По умолчанию звук выключен — включается в настройках.

export class SoundKit {
  constructor() {
    this.enabled = false;
    this.ctx = null;
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
    if (this.enabled) this.unlock();
    else this.suspend();
  }

  unlock() {
    if (!this.enabled) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    try {
      if (!this.ctx) this.ctx = new AudioCtx();
      if (this.ctx.state === 'suspended') {
        const resumed = this.ctx.resume();
        if (resumed && typeof resumed.catch === 'function') resumed.catch(() => {});
      }
    } catch {
      this.ctx = null;
    }
  }

  suspend() {
    try {
      if (this.ctx && this.ctx.state === 'running') {
        const paused = this.ctx.suspend();
        if (paused && typeof paused.catch === 'function') paused.catch(() => {});
      }
    } catch {
      /* звук — необязательная часть */
    }
  }

  tone({ freq, endFreq = freq, duration = 0.08, type = 'sine', gain = 0.03, delay = 0 }) {
    if (!this.enabled || !this.ctx) return;
    try {
      const ctx = this.ctx;
      if (ctx.state === 'suspended') {
        const resumed = ctx.resume();
        if (resumed && typeof resumed.catch === 'function') resumed.catch(() => {});
      }
      const t0 = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const amp = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      if (endFreq !== freq) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + duration);
      }
      amp.gain.setValueAtTime(0.0001, t0);
      amp.gain.exponentialRampToValueAtTime(gain, t0 + Math.min(0.015, duration * 0.3));
      amp.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
      osc.connect(amp);
      amp.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + duration + 0.03);
    } catch {
      /* игнорируем любые сбои аудио */
    }
  }

  play(name) {
    if (!this.enabled || !this.ctx) return;
    switch (name) {
      case 'move':
        this.tone({ freq: 320, endFreq: 410, duration: 0.065, type: 'triangle', gain: 0.022 });
        break;
      case 'jump':
        this.tone({ freq: 360, endFreq: 690, duration: 0.14, type: 'triangle', gain: 0.032 });
        break;
      case 'slide':
        this.tone({ freq: 330, endFreq: 175, duration: 0.13, type: 'triangle', gain: 0.026 });
        break;
      case 'coin':
        this.tone({ freq: 880, endFreq: 880, duration: 0.055, type: 'sine', gain: 0.03 });
        this.tone({ freq: 1245, endFreq: 1245, duration: 0.07, type: 'sine', gain: 0.022, delay: 0.045 });
        break;
      case 'bump':
        this.tone({ freq: 170, endFreq: 92, duration: 0.2, type: 'sine', gain: 0.05 });
        this.tone({ freq: 112, endFreq: 90, duration: 0.12, type: 'triangle', gain: 0.02, delay: 0.03 });
        break;
      case 'clear':
        this.tone({ freq: 620, endFreq: 930, duration: 0.09, type: 'triangle', gain: 0.024 });
        break;
      case 'power':
        this.tone({ freq: 587.33, duration: 0.11, type: 'triangle', gain: 0.03 });
        this.tone({ freq: 880, duration: 0.14, type: 'triangle', gain: 0.028, delay: 0.08 });
        break;
      case 'achievement': {
        const notes = [659.25, 830.61, 987.77, 1318.51];
        notes.forEach((freq, index) => {
          this.tone({ freq, duration: 0.24, type: 'sine', gain: 0.03, delay: index * 0.09 });
        });
        break;
      }
      case 'milestone': {
        const notes = [523.25, 659.25, 783.99, 1046.5];
        notes.forEach((freq, index) => {
          this.tone({ freq, duration: 0.22, type: 'triangle', gain: 0.028, delay: index * 0.085 });
        });
        break;
      }
      case 'click':
      default:
        this.tone({ freq: 520, endFreq: 620, duration: 0.05, type: 'sine', gain: 0.024 });
        break;
    }
  }
}
