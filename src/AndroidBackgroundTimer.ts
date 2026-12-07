export const EVENT_BACKGROUND_TIMER_TIMEOUT = 'EventBackgroundTimerTimeout';

export interface BackgroundTimerNativeModule {
  setBackgroundTimer(id: number, timeout: number): void;
  clearBackgroundTimer(id: number): void;
}

export interface BackgroundTimerEventSubscription {
  remove(): void;
}

export interface BackgroundTimerEventEmitter {
  addListener(
    eventType: string,
    listener: (id: number) => void
  ): BackgroundTimerEventSubscription;
}

interface TimerEntry {
  callback: (...args: unknown[]) => void;
  args: unknown[];
  interval: boolean;
  timeout: number;
}

function normaliseTimeout(ms?: number): number {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) {
    return 0;
  }
  return ms;
}

/**
 * Android background timer backed by DailyNativeUtils's native Handler.
 * Replaces the unmaintained `react-native-background-timer` peer dependency so
 * timers continue firing when an Android app is backgrounded during a call.
 */
export class AndroidBackgroundTimer {
  private uniqueId = 0;
  private readonly callbacks = new Map<number, TimerEntry>();
  private readonly subscription: BackgroundTimerEventSubscription;

  constructor(
    private readonly nativeModule: BackgroundTimerNativeModule,
    eventEmitter: BackgroundTimerEventEmitter
  ) {
    this.subscription = eventEmitter.addListener(
      EVENT_BACKGROUND_TIMER_TIMEOUT,
      (id: number) => {
        const entry = this.callbacks.get(id);
        if (!entry) {
          return;
        }
        if (!entry.interval) {
          this.callbacks.delete(id);
        }
        try {
          entry.callback(...entry.args);
        } finally {
          if (entry.interval && this.callbacks.get(id) === entry) {
            this.nativeModule.setBackgroundTimer(id, entry.timeout);
          }
        }
      }
    );
  }

  setTimeout(
    callback: (...args: unknown[]) => void,
    timeout = 0,
    ...args: unknown[]
  ): number {
    const id = ++this.uniqueId;
    const ms = normaliseTimeout(timeout);
    this.callbacks.set(id, { callback, args, interval: false, timeout: ms });
    this.nativeModule.setBackgroundTimer(id, ms);
    return id;
  }

  clearTimeout(timeoutId?: number): void {
    if (timeoutId === undefined || !this.callbacks.has(timeoutId)) {
      return;
    }
    this.callbacks.delete(timeoutId);
    this.nativeModule.clearBackgroundTimer(timeoutId);
  }

  setInterval(
    callback: (...args: unknown[]) => void,
    timeout = 0,
    ...args: unknown[]
  ): number {
    const id = ++this.uniqueId;
    const ms = normaliseTimeout(timeout);
    this.callbacks.set(id, { callback, args, interval: true, timeout: ms });
    this.nativeModule.setBackgroundTimer(id, ms);
    return id;
  }

  clearInterval(intervalId?: number): void {
    this.clearTimeout(intervalId);
  }

  dispose(): void {
    this.callbacks.forEach((_entry, id) => {
      this.nativeModule.clearBackgroundTimer(id);
    });
    this.callbacks.clear();
    this.subscription.remove();
  }
}
