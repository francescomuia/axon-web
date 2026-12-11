import { type ClockSample, type LifetimeWindowExperiment } from './lifetime-window.experimental';
import { createRefreshWindowExperiment } from './refresh-policy.experimental';
import { RefreshTimerExperiment } from './refresh-timer.experimental';

// Esperimento di orchestrazione: non legge token e non è collegato all'app.
export class RefreshCyclesExperiment {
  private active = true;
  private started = false;
  private generation = 0;
  private timer: RefreshTimerExperiment | null = null;
  private window: LifetimeWindowExperiment | null = null;

  constructor(
    private readonly now: () => ClockSample,
    private readonly refresh: () => Promise<unknown>,
    private readonly invalidate: () => void,
  ) {}

  start(duration: unknown, requestStartedAt: ClockSample): void {
    if (this.started || !this.active) throw new Error('Esperimento già utilizzato');
    this.started = true;
    this.install(duration, requestStartedAt);
  }

  recheck(): void {
    this.timer?.recheck();
  }

  stop(): void {
    if (!this.active) return;
    this.active = false;
    this.generation++;
    this.timer?.stop();
    this.timer = null;
    this.window = null;
  }

  private fail(): void {
    if (!this.active) return;
    this.stop();
    this.invalidate();
  }

  private install(duration: unknown, anchor: ClockSample): void {
    if (!this.active) return;
    try {
      const window = createRefreshWindowExperiment(duration, anchor);
      // Non avviare una catena immediata se la risposta ha già consumato la soglia.
      if (window.evaluate(this.now()) !== 'valid') return this.fail();
      this.window = window;
      const timer = new RefreshTimerExperiment(
        window,
        this.now,
        () => this.begin(window),
        () => this.fail(),
      );
      this.timer = timer;
      timer.start();
    } catch {
      this.fail();
    }
  }

  private begin(previous: LifetimeWindowExperiment): void {
    if (!this.active || this.window !== previous) return;
    this.timer = null;
    let anchor: ClockSample;
    try {
      anchor = this.now();
      const phase = previous.evaluate(anchor);
      if (phase === 'invalid' || phase === 'expired') return this.fail();
    } catch {
      return this.fail();
    }
    const generation = ++this.generation;
    // La microtask cattura anche l'eccezione sincrona del provider.
    Promise.resolve()
      .then(() => {
        if (!this.active || generation !== this.generation) return undefined;
        return this.refresh();
      })
      .then(
        (duration) => {
          if (!this.active || generation !== this.generation) return;
          try {
            const phase = previous.evaluate(this.now());
            if (phase === 'invalid' || phase === 'expired') return this.fail();
            this.install(duration, anchor);
          } catch {
            this.fail();
          }
        },
        () => {
          if (this.active && generation === this.generation) this.fail();
        },
      );
  }
}
