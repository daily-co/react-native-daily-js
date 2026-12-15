import {
  AndroidBackgroundTimer,
  BackgroundTimerEventEmitter,
  BackgroundTimerNativeModule,
  EVENT_BACKGROUND_TIMER_TIMEOUT,
} from '../src/AndroidBackgroundTimer';

function createHarness() {
  const listeners = new Map<string, Set<(id: number) => void>>();
  const scheduled: Array<{ id: number; timeout: number }> = [];
  const cleared: number[] = [];

  const nativeModule: BackgroundTimerNativeModule = {
    setBackgroundTimer: jest.fn((id: number, timeout: number) => {
      scheduled.push({ id, timeout });
    }),
    clearBackgroundTimer: jest.fn((id: number) => {
      cleared.push(id);
    }),
  };

  const eventEmitter: BackgroundTimerEventEmitter = {
    addListener: jest.fn((eventType: string, listener: (id: number) => void) => {
      let set = listeners.get(eventType);
      if (!set) {
        set = new Set();
        listeners.set(eventType, set);
      }
      set.add(listener);
      return {
        remove: () => {
          set?.delete(listener);
        },
      };
    }),
  };

  const emitTimeout = (id: number) => {
    listeners.get(EVENT_BACKGROUND_TIMER_TIMEOUT)?.forEach((fn) => fn(id));
  };

  const timer = new AndroidBackgroundTimer(nativeModule, eventEmitter);

  return { timer, nativeModule, eventEmitter, scheduled, cleared, emitTimeout };
}

describe('AndroidBackgroundTimer', () => {
  it('fires a setTimeout callback once with forwarded arguments', () => {
    const { timer, nativeModule, emitTimeout } = createHarness();
    const cb = jest.fn();

    const id = timer.setTimeout(cb, 250, 'hello', 42);
    expect(nativeModule.setBackgroundTimer).toHaveBeenCalledWith(id, 250);

    emitTimeout(id);
    expect(cb).toHaveBeenCalledTimes(1);
    expect(cb).toHaveBeenCalledWith('hello', 42);

    // A duplicate event for the same timeout ID does not re-fire
    emitTimeout(id);
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it('cancels a pending timeout on clearTimeout and notifies native', () => {
    const { timer, nativeModule, emitTimeout } = createHarness();
    const cb = jest.fn();

    const id = timer.setTimeout(cb, 500);
    timer.clearTimeout(id);

    expect(nativeModule.clearBackgroundTimer).toHaveBeenCalledWith(id);
    emitTimeout(id);
    expect(cb).not.toHaveBeenCalled();
  });

  it('ignores clearTimeout for undefined or unknown IDs', () => {
    const { timer, nativeModule } = createHarness();
    timer.clearTimeout(undefined);
    timer.clearTimeout(999);
    expect(nativeModule.clearBackgroundTimer).not.toHaveBeenCalled();
  });

  it('normalises negative or NaN delays to 0', () => {
    const { timer, nativeModule } = createHarness();
    const id1 = timer.setTimeout(() => {}, -100);
    const id2 = timer.setTimeout(() => {}, Number.NaN);
    expect(nativeModule.setBackgroundTimer).toHaveBeenNthCalledWith(1, id1, 0);
    expect(nativeModule.setBackgroundTimer).toHaveBeenNthCalledWith(2, id2, 0);
  });

  it('reschedules setInterval until clearInterval is called', () => {
    const { timer, nativeModule, emitTimeout } = createHarness();
    const cb = jest.fn();

    const id = timer.setInterval(cb, 1000, 'tick');
    expect(nativeModule.setBackgroundTimer).toHaveBeenCalledTimes(1);

    emitTimeout(id);
    expect(cb).toHaveBeenCalledTimes(1);
    expect(cb).toHaveBeenLastCalledWith('tick');
    expect(nativeModule.setBackgroundTimer).toHaveBeenCalledTimes(2);

    emitTimeout(id);
    expect(cb).toHaveBeenCalledTimes(2);
    expect(nativeModule.setBackgroundTimer).toHaveBeenCalledTimes(3);

    timer.clearInterval(id);
    expect(nativeModule.clearBackgroundTimer).toHaveBeenCalledWith(id);

    emitTimeout(id);
    expect(cb).toHaveBeenCalledTimes(2);
  });

  it('stops rescheduling when clearInterval is called inside its own callback', () => {
    const { timer, nativeModule, emitTimeout } = createHarness();
    let count = 0;
    const id = timer.setInterval(() => {
      count += 1;
      timer.clearInterval(id);
    }, 500);

    expect(nativeModule.setBackgroundTimer).toHaveBeenCalledTimes(1);
    emitTimeout(id);
    expect(count).toBe(1);
    expect(nativeModule.setBackgroundTimer).toHaveBeenCalledTimes(1);
    expect(nativeModule.clearBackgroundTimer).toHaveBeenCalledWith(id);
  });

  it('clears all pending timers and unsubscribes on dispose()', () => {
    const { timer, nativeModule, emitTimeout } = createHarness();
    const cb1 = jest.fn();
    const cb2 = jest.fn();

    const id1 = timer.setTimeout(cb1, 100);
    const id2 = timer.setInterval(cb2, 200);

    timer.dispose();
    expect(nativeModule.clearBackgroundTimer).toHaveBeenCalledWith(id1);
    expect(nativeModule.clearBackgroundTimer).toHaveBeenCalledWith(id2);

    emitTimeout(id1);
    emitTimeout(id2);
    expect(cb1).not.toHaveBeenCalled();
    expect(cb2).not.toHaveBeenCalled();
  });
});
