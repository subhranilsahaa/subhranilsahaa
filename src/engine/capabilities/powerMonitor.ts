export interface PowerState {
  isHidden: boolean;
  lowBattery: boolean;
  wakeLockActive: boolean;
  batteryLevel: number | null;
}

interface BatteryManagerLike {
  level: number;
  charging: boolean;
  addEventListener: (type: string, cb: () => void) => void;
  removeEventListener: (type: string, cb: () => void) => void;
}

export class PowerAndVisibilityMonitor {
  private state: PowerState = {
    isHidden: typeof document !== 'undefined' ? document.visibilityState === 'hidden' : false,
    lowBattery: false,
    wakeLockActive: false,
    batteryLevel: null,
  };
  private listeners = new Set<(state: PowerState) => void>();
  private wakeLockSentinel: { release: () => Promise<void> } | null = null;
  private cleanupFns: Array<() => void> = [];
  private disposed = false;

  start(): void {
    if (typeof document !== 'undefined') {
      const onVisibility = () => {
        this.state = {
          ...this.state,
          isHidden: document.visibilityState === 'hidden',
        };
        this.emit();
      };
      document.addEventListener('visibilitychange', onVisibility);
      this.cleanupFns.push(() => document.removeEventListener('visibilitychange', onVisibility));
    }

    const nav = typeof navigator !== 'undefined' ? (navigator as unknown as { getBattery?: () => Promise<BatteryManagerLike> }) : undefined;
    if (nav?.getBattery) {
      nav
        .getBattery()
        .then((bat) => {
          if (this.disposed) return;
          const update = () => {
            this.state = {
              ...this.state,
              batteryLevel: bat.level,
              lowBattery: !bat.charging && bat.level <= 0.2,
            };
            this.emit();
          };
          update();
          bat.addEventListener('levelchange', update);
          bat.addEventListener('chargingchange', update);
          this.cleanupFns.push(() => {
            bat.removeEventListener('levelchange', update);
            bat.removeEventListener('chargingchange', update);
          });
        })
        .catch(() => {
          // Battery Status API denied or unsupported
        });
    }
  }

  async acquireWakeLock(): Promise<boolean> {
    if (typeof navigator === 'undefined') return false;
    const nav = navigator as unknown as {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
    };
    if (!nav.wakeLock) return false;
    try {
      this.wakeLockSentinel = await nav.wakeLock.request('screen');
      this.state = { ...this.state, wakeLockActive: true };
      this.emit();
      return true;
    } catch {
      return false;
    }
  }

  async releaseWakeLock(): Promise<void> {
    if (this.wakeLockSentinel) {
      try {
        await this.wakeLockSentinel.release();
      } catch {
        // ignore
      }
      this.wakeLockSentinel = null;
    }
    if (this.state.wakeLockActive) {
      this.state = { ...this.state, wakeLockActive: false };
      this.emit();
    }
  }

  getState(): PowerState {
    return this.state;
  }

  subscribe(listener: (state: PowerState) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  dispose(): void {
    this.disposed = true;
    for (const fn of this.cleanupFns) fn();
    this.cleanupFns = [];
    void this.releaseWakeLock();
    this.listeners.clear();
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }
}
