import { LifetimeWindowExperiment, type ClockSample } from './lifetime-window.experimental';
import { isValidTokenLifetime } from './token-lifetime';

// Valori iniziali approvati per l'esperimento; nessun collegamento runtime.
const MINIMUM_LIFETIME_SECONDS = 30;
const MAXIMUM_MARGIN_MS = 30_000;
const RENEW_MARGIN_FRACTION = 0.2;
const CLOCK_TOLERANCE_MS = 5_000;

export function createRefreshWindowExperiment(
  durationSeconds: unknown,
  requestStartedAt: ClockSample,
): LifetimeWindowExperiment {
  if (!isValidTokenLifetime(durationSeconds) || durationSeconds < MINIMUM_LIFETIME_SECONDS) {
    throw new Error('Durata non idonea al refresh');
  }
  const durationMs = durationSeconds * 1000;
  if (!Number.isSafeInteger(durationMs)) throw new Error('Durata non rappresentabile');
  const margin = Math.min(MAXIMUM_MARGIN_MS, durationMs * RENEW_MARGIN_FRACTION);
  return new LifetimeWindowExperiment(
    durationSeconds,
    requestStartedAt,
    margin,
    CLOCK_TOLERANCE_MS,
  );
}
