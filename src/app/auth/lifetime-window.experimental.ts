import { isValidTokenLifetime } from './token-lifetime';

// Esperimento: non collegato all'app e non autorizza l'uso di token.
// L'anchor deve precedere la richiesta che ottiene il token, non la risposta.
export interface ClockSample {
  wallMs: number;
  monotonicMs: number;
}
export type LifetimePhase = 'valid' | 'renew' | 'expired' | 'invalid';

export class LifetimeWindowExperiment {
  private last: ClockSample;
  private terminal: 'expired' | 'invalid' | null = null;
  private readonly durationMs: number;
  private readonly anchor: ClockSample;

  constructor(
    seconds: number,
    anchor: ClockSample,
    private readonly marginMs: number,
    private readonly toleranceMs: number,
  ) {
    const duration = seconds * 1000;
    if (
      !isValidTokenLifetime(seconds) ||
      !Number.isSafeInteger(duration) ||
      !Number.isFinite(marginMs) ||
      marginMs < 0 ||
      marginMs >= duration ||
      !Number.isFinite(toleranceMs) ||
      toleranceMs < 0 ||
      !LifetimeWindowExperiment.isClockValid(anchor)
    ) {
      throw new Error('Finestra temporale non valida');
    }
    this.durationMs = duration;
    this.anchor = { ...anchor };
    this.last = { ...anchor };
  }

  evaluate(now: ClockSample): LifetimePhase {
    if (this.terminal) return this.terminal;
    if (
      !LifetimeWindowExperiment.isClockValid(now) ||
      now.wallMs < this.last.wallMs ||
      now.monotonicMs < this.last.monotonicMs
    )
      return this.fail('invalid');
    const wallElapsed = now.wallMs - this.anchor.wallMs;
    const monotonicElapsed = now.monotonicMs - this.anchor.monotonicMs;
    if (
      !Number.isFinite(wallElapsed) ||
      !Number.isFinite(monotonicElapsed) ||
      Math.abs(wallElapsed - monotonicElapsed) > this.toleranceMs
    )
      return this.fail('invalid');
    this.last = { ...now };
    const elapsed = Math.max(wallElapsed, monotonicElapsed);
    if (elapsed >= this.durationMs) return this.fail('expired');
    if (elapsed >= this.durationMs - this.marginMs) return 'renew';
    return 'valid';
  }

  // Valido solo finché il chiamante usa questo stesso campione per evaluate.
  // Capped per non superare il limite tipico dei timer JavaScript.
  timeUntilRenew(now: ClockSample): number | null {
    if (this.evaluate(now) !== 'valid') return null;
    const elapsed = Math.max(
      now.wallMs - this.anchor.wallMs,
      now.monotonicMs - this.anchor.monotonicMs,
    );
    const remaining = this.durationMs - this.marginMs - elapsed;
    return Math.min(2_147_483_647, Math.max(1, Math.ceil(remaining)));
  }

  private fail(phase: 'expired' | 'invalid'): LifetimePhase {
    this.terminal = phase;
    return phase;
  }

  private static isClockValid(value: ClockSample): boolean {
    return (
      value != null &&
      typeof value === 'object' &&
      Number.isFinite(value.wallMs) &&
      Number.isFinite(value.monotonicMs) &&
      Math.abs(value.wallMs) <= Number.MAX_SAFE_INTEGER &&
      Math.abs(value.monotonicMs) <= Number.MAX_SAFE_INTEGER
    );
  }
}
