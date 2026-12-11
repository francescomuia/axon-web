import { Observable, map } from 'rxjs';
import { guardRefreshResult } from './guard-refresh-result.experimental';
import { type ClockSample, type LifetimeWindowExperiment } from './lifetime-window.experimental';
import { createRefreshWindowExperiment } from './refresh-policy.experimental';
import { RefreshCoordinator } from './refresh-coordinator.experimental';
import { RefreshTimerExperiment } from './refresh-timer.experimental';

// Candidata sperimentale, abilitata esclusivamente dai test. Non autorizza il deploy.
export class IntegratedRefreshExperiment {
  private state: 'new' | 'active' | 'refreshing' | 'revoked' = 'new';
  private epoch = 0;
  private window: LifetimeWindowExperiment | null = null;
  private timer: RefreshTimerExperiment | null = null;
  private pendingDuration: unknown = undefined;
  private readonly coordinator: RefreshCoordinator;

  constructor(
    private readonly now: () => ClockSample,
    startRefresh: () => Observable<unknown>,
    private readonly readToken: () => Promise<string>,
    quarantine: () => void,
    timeoutMs: number,
    private readonly onRevoked: () => void = () => undefined,
    private readonly storageAvailable: () => boolean = () => true,
  ) {
    this.coordinator = new RefreshCoordinator(
      () => {
        this.pendingDuration = undefined;
        return guardRefreshResult(startRefresh()).pipe(
          map((duration) => {
            // Un numero viene validato nuovamente costruendo la nuova finestra.
            this.pendingDuration = duration;
            return typeof duration === 'number' && Number.isFinite(duration) && duration >= 30;
          }),
        );
      },
      quarantine,
      timeoutMs,
    );
  }

  get isActive(): boolean {
    return this.state === 'active';
  }

  start(duration: unknown, anchor: ClockSample): void {
    if (this.state !== 'new') throw new Error('Sessione già utilizzata');
    this.state = 'active';
    this.install(duration, anchor);
  }

  async getAccessToken(): Promise<string> {
    if (this.state !== 'active' || !this.storageAvailable() || !this.checkWindow()) return '';
    const epoch = this.epoch;
    try {
      const token = await this.readToken();
      if (
        this.state !== 'active' ||
        epoch !== this.epoch ||
        !this.storageAvailable() ||
        !this.checkWindow()
      )
        return '';
      return token;
    } catch {
      this.revoke();
      return '';
    }
  }

  recheck(): void {
    if (this.state === 'active') this.timer?.recheck();
    else if (this.state === 'refreshing') this.checkWindow();
  }

  revoke(): void {
    if (this.state === 'revoked') return;
    this.state = 'revoked';
    this.epoch++;
    this.timer?.stop();
    this.timer = null;
    this.window = null;
    this.coordinator.revoke();
    this.onRevoked();
  }

  private checkWindow(): boolean {
    if (!this.window) {
      this.revoke();
      return false;
    }
    let phase;
    try {
      phase = this.window.evaluate(this.now());
    } catch {
      this.revoke();
      return false;
    }
    if (phase === 'expired' || phase === 'invalid') {
      this.revoke();
      return false;
    }
    if (phase === 'renew' && this.state === 'active') {
      this.begin();
      return false;
    }
    return phase === 'valid';
  }

  private install(duration: unknown, anchor: ClockSample): void {
    try {
      const window = createRefreshWindowExperiment(duration, anchor);
      if (window.evaluate(this.now()) !== 'valid') {
        this.revoke();
        return;
      }
      this.window = window;
      this.state = 'active';
      const timer = new RefreshTimerExperiment(
        window,
        this.now,
        () => this.begin(),
        () => this.revoke(),
      );
      this.timer = timer;
      timer.start();
    } catch {
      this.revoke();
    }
  }

  private begin(): void {
    if (this.state !== 'active' || !this.window) return;
    const previous = this.window;
    let anchor: ClockSample;
    try {
      anchor = this.now();
      const phase = previous.evaluate(anchor);
      if (phase === 'invalid' || phase === 'expired') {
        this.revoke();
        return;
      }
    } catch {
      this.revoke();
      return;
    }
    this.state = 'refreshing';
    this.epoch++;
    this.timer?.stop();
    this.timer = null;
    const epoch = this.epoch;
    void this.coordinator.refresh().then(
      (valid) => {
        if (this.state !== 'refreshing' || this.epoch !== epoch) return;
        if (!valid || !this.storageAvailable()) {
          this.revoke();
          return;
        }
        try {
          const phase = previous.evaluate(this.now());
          if (phase === 'invalid' || phase === 'expired') {
            this.revoke();
            return;
          }
          this.install(this.pendingDuration, anchor);
        } catch {
          this.revoke();
        }
      },
      () => this.revoke(),
    );
  }
}
