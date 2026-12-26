// Тонкая обёртка над официальным MAX Bridge (https://st.max.ru/js/max-web-app.js).
// Все вызовы необязательны: если игра открыта в обычном браузере, она просто работает
// как веб-страница, а методы MAX аккуратно пропускаются.
//
// Что используем в MAX:
//  • ready() — сообщаем клиенту, что мини-приложение готово;
//  • BackButton — «назад» ставит игру на паузу / возвращает в меню;
//  • disableVerticalSwipes + enableClosingConfirmation — защита от случайного свайпа
//    во время бега; в меню возвращаем обычное поведение;
//  • HapticFeedback — редкие мягкие отклики (только если игрок включил вибрацию);
//  • initDataUnsafe.user.first_name — приветствие по имени. initDataUnsafе НЕ используется
//    для авторизации, а данные никуда не отправляются.

export class MaxBridge {
  constructor(win = window) {
    this.win = win;
    this.wa = null;
    this.bound = false;
    this.inMax = false;
    this.screen = 'menu';
    this.onBack = null;
    this.onBind = null;
    this.backHandler = () => {
      if (typeof this.onBack === 'function') this.onBack();
    };
  }

  attach() {
    if (this.bound) return;
    const existing = this.win.WebApp;
    if (existing) {
      this.bind(existing);
      return;
    }

    const doc = this.win.document;
    const script = doc && doc.querySelector('script[src*="max-web-app.js"]');
    if (script) {
      script.addEventListener('load', () => this.bind(this.win.WebApp), { once: true });
      script.addEventListener('error', () => this.bind(null), { once: true });
    }

    // Страховка: если скрипт уже загрузился, но событие load мы пропустили.
    this.win.setTimeout(() => {
      if (!this.bound && this.win.WebApp) this.bind(this.win.WebApp);
    }, 2500);
  }

  bind(webApp) {
    if (this.bound) return;
    this.bound = true;
    this.wa = webApp || null;
    if (!this.wa) return;

    this.inMax = this.detectMax();
    this.safe(() => this.wa.ready && this.wa.ready());

    if (this.inMax) {
      this.safe(() => this.wa.BackButton && this.wa.BackButton.onClick(this.backHandler));
    }

    if (typeof this.onBind === 'function') this.onBind(this);
    this.applyScreen();
  }

  detectMax() {
    const wa = this.wa;
    if (!wa) return false;
    const unsafe = wa.initDataUnsafe || {};
    if (unsafe.user || unsafe.query_id || unsafe.start_param || unsafe.chat) return true;
    if (typeof wa.platform === 'string' && wa.platform.length > 0) return true;
    return typeof wa.initData === 'string' && wa.initData.length > 0;
  }

  safe(fn) {
    try {
      const result = fn();
      if (result && typeof result.catch === 'function') result.catch(() => {});
      return result;
    } catch {
      return undefined;
    }
  }

  setBackHandler(handler) {
    this.onBack = handler;
  }

  setScreen(screen) {
    this.screen = screen;
    if (this.bound) this.applyScreen();
  }

  applyScreen() {
    const wa = this.wa;
    if (!this.inMax || !wa) return;

    if (this.screen === 'menu') {
      this.safe(() => wa.enableVerticalSwipes && wa.enableVerticalSwipes());
      this.safe(() => wa.disableClosingConfirmation && wa.disableClosingConfirmation());
      this.safe(() => wa.BackButton && wa.BackButton.hide());
    } else {
      this.safe(() => wa.disableVerticalSwipes && wa.disableVerticalSwipes());
      this.safe(() => wa.enableClosingConfirmation && wa.enableClosingConfirmation());
      this.safe(() => wa.BackButton && wa.BackButton.show());
    }
  }

  getUserFirstName() {
    try {
      const user = this.wa && this.wa.initDataUnsafe && this.wa.initDataUnsafe.user;
      return user && typeof user.first_name === 'string' ? user.first_name : '';
    } catch {
      return '';
    }
  }

  /** Вид отклика: 'bump' — предупреждение, 'milestone' | 'record' — успех. */
  haptic(kind) {
    if (!this.inMax || !this.wa) return;
    const area = this.wa.HapticFeedback;
    if (!area) return;
    this.safe(() => {
      if (kind === 'bump') return area.notificationOccurred('warning');
      return area.notificationOccurred('success');
    });
  }
}
