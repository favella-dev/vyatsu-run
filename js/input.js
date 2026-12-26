// Клавиатура, свайпы и большие экранные кнопки.
// В игре четыре действия: влево, вправо, прыжок и присед.

const SWIPE_X = 26;
const SWIPE_Y = 28;
const TAP_DISTANCE = 14;

function actionFromKey(event) {
  const code = event.code || '';
  if (code === 'ArrowLeft' || code === 'KeyA') return 'left';
  if (code === 'ArrowRight' || code === 'KeyD') return 'right';
  if (code === 'ArrowUp' || code === 'KeyW' || code === 'Space') return 'jump';
  if (code === 'ArrowDown' || code === 'KeyS') return 'slide';

  const key = (event.key || '').toLowerCase();
  if (key === 'arrowleft' || key === 'a' || key === 'ф') return 'left';
  if (key === 'arrowright' || key === 'd' || key === 'в') return 'right';
  if (key === 'arrowup' || key === 'w' || key === 'ц' || key === ' ') return 'jump';
  if (key === 'arrowdown' || key === 's' || key === 'ы') return 'slide';
  return null;
}

function isPauseKey(event) {
  const code = event.code || '';
  const key = (event.key || '').toLowerCase();
  if (code === 'Escape' || code === 'KeyP' || key === 'escape' || key === 'p' || key === 'з') return 'toggle';
  return null;
}

export class InputController {
  constructor({ canvas, controls, getScreen, onAction, onStart, onEscape, onPause }) {
    this.canvas = canvas;
    this.controls = controls;
    this.getScreen = getScreen;
    this.onAction = onAction;
    this.onStart = onStart;
    this.onEscape = onEscape;
    this.onPause = onPause;
    this.gesture = null;
    this.pressedButtons = new WeakSet();

    this.onKeyDown = this.onKeyDown.bind(this);
    this.onPointerDown = this.onPointerDown.bind(this);
    this.onPointerUp = this.onPointerUp.bind(this);
    this.onPointerCancel = this.onPointerCancel.bind(this);
    this.onContextMenu = this.onContextMenu.bind(this);

    window.addEventListener('keydown', this.onKeyDown, { passive: false });
    canvas.addEventListener('pointerdown', this.onPointerDown, { passive: false });
    canvas.addEventListener('pointerup', this.onPointerUp, { passive: false });
    canvas.addEventListener('pointercancel', this.onPointerCancel);
    canvas.addEventListener('contextmenu', this.onContextMenu);

    this.bindControls();
  }

  bindControls() {
    if (!this.controls) return;
    const buttons = this.controls.querySelectorAll('[data-action]');

    buttons.forEach((button) => {
      const action = button.dataset.action;

      button.addEventListener('pointerdown', (event) => {
        if (this.getScreen() !== 'playing') return;
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        event.preventDefault();
        this.pressedButtons.add(button);
        button.classList.add('is-pressed');
        this.onAction(action);
      });

      const release = () => {
        if (!this.pressedButtons.has(button)) return;
        this.pressedButtons.delete(button);
        button.classList.remove('is-pressed');
      };
      button.addEventListener('pointerup', release);
      button.addEventListener('pointercancel', release);
      button.addEventListener('pointerleave', release);

      // Клик с клавиатуры (Enter/Space на кнопке в фокусе). Мышиные и сенсорные клики игнорируем:
      // для них действие уже сработало на pointerdown.
      button.addEventListener('click', (event) => {
        if (event.detail !== 0) return;
        if (this.getScreen() !== 'playing') return;
        this.onAction(action);
      });
    });
  }

  onKeyDown(event) {
    if (event.repeat) return;
    const screen = this.getScreen();

    if (event.code === 'Escape' || event.key === 'Escape') {
      event.preventDefault();
      this.onEscape?.();
      return;
    }

    if (isPauseKey(event) && (screen === 'playing' || screen === 'paused')) {
      event.preventDefault();
      this.onPause?.();
      return;
    }

    if (screen === 'playing') {
      const action = actionFromKey(event);
      if (!action) return;
      event.preventDefault();
      this.onAction(action);
      return;
    }

    if (screen === 'menu' && (event.code === 'Enter' || event.code === 'Space' || event.key === ' ')) {
      const target = event.target;
      const interactive = target && target.closest && target.closest('button, input, a, textarea, select');
      if (interactive) return; // не мешаем нажимать кнопки с клавиатуры
      event.preventDefault();
      this.onStart?.();
    }
  }

  onPointerDown(event) {
    if (this.getScreen() !== 'playing') return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (!event.isPrimary) return;
    event.preventDefault();
    this.gesture = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      time: performance.now(),
    };
    try {
      this.canvas.setPointerCapture(event.pointerId);
    } catch {
      /* некоторые webview не поддерживают capture — не страшно */
    }
  }

  onPointerUp(event) {
    const gesture = this.gesture;
    if (!gesture || gesture.id !== event.pointerId) return;
    this.gesture = null;
    if (this.getScreen() !== 'playing') return;
    event.preventDefault();

    const dx = event.clientX - gesture.x;
    const dy = event.clientY - gesture.y;
    const elapsed = performance.now() - gesture.time;
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);

    if (absX >= SWIPE_X && absX > absY * 1.15) {
      this.onAction(dx > 0 ? 'right' : 'left');
    } else if (absY >= SWIPE_Y && absY > absX * 1.05) {
      this.onAction(dy < 0 ? 'jump' : 'slide'); // свайп вверх — прыжок, вниз — присед
    } else if (Math.hypot(dx, dy) <= TAP_DISTANCE && elapsed < 450) {
      this.onAction('jump'); // короткий тап по сцене — прыжок
    }
  }

  onPointerCancel(event) {
    if (this.gesture && this.gesture.id === event.pointerId) this.gesture = null;
  }

  onContextMenu(event) {
    event.preventDefault();
  }
}
