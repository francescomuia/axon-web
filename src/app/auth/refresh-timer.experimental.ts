import { LifetimeWindowExperiment, type ClockSample } from './lifetime-window.experimental';

// Sperimentale: il chiamante deve rivalutare anche su ritorno in primo piano
// e integrare revoca/sessione; non annulla richieste già arrivate al server.
export class RefreshTimerExperiment {
  private state: 'new' | 'running' | 'done' = 'new';
  private timer: ReturnType<typeof setTimeout> | null = null;
  private generation = 0;

  constructor(
    private readonly window: LifetimeWindowExperiment,
    private readonly now: () => ClockSample,
    private readonly onRenew: () => void,
    private readonly onInvalid: (reason: 'invalid' | 'expired') => void,
  ) {}

  start(): void {
    if (this.state !== 'new') throw new Error('Timer già utilizzato');
    this.state = 'running';
    this.recheck();
  }

  recheck(): void {
    if (this.state !== 'running') return;
    this.clear();
    let sample: ClockSample;
    try {
      sample = this.now();
    } catch {
      this.finishInvalid('invalid');
      return;
    }
    const phase = this.window.evaluate(sample);
    if (phase === 'invalid' || phase === 'expired') {
      this.finishInvalid(phase);
      return;
    }
    if (phase === 'renew') {
      this.state = 'done';
      try {
        this.onRenew();
      } catch {
        this.onInvalid('invalid');
      }
      return;
    }
    const delay = this.window.timeUntilRenew(sample);
    if (delay === null) {
      this.finishInvalid('invalid');
      return;
    }
    const generation = this.generation;
    this.timer = setTimeout(() => {
      if (this.state === 'running' && generation === this.generation) this.recheck();
    }, delay);
  }

  stop(): void {
    if (this.state === 'done') return;
    this.state = 'done';
    this.clear();
  }

  private finishInvalid(reason: 'invalid' | 'expired'): void {
    this.state = 'done';
    this.clear();
    this.onInvalid(reason);
  }

  private clear(): void {
    this.generation++;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }
}
