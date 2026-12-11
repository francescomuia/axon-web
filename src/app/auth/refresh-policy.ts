import { LifetimeWindow, type ClockSample } from './lifetime-window';
import { isValidTokenLifetime } from './token-lifetime';

// Approved policy parameters; activation remains release-gated.
const MINIMUM_LIFETIME_SECONDS = 30;
const MAXIMUM_MARGIN_MS = 30_000;
const RENEW_MARGIN_FRACTION = 0.2;
const CLOCK_TOLERANCE_MS = 5_000;

export function createRefreshWindow(
  durationSeconds: unknown,
  requestStartedAt: ClockSample,
): LifetimeWindow {
  if (!isValidTokenLifetime(durationSeconds) || durationSeconds < MINIMUM_LIFETIME_SECONDS) {
    throw new Error('Durata non idonea al refresh');
  }
  const durationMs = durationSeconds * 1000;
  if (!Number.isSafeInteger(durationMs)) throw new Error('Durata non rappresentabile');
  const margin = Math.min(MAXIMUM_MARGIN_MS, durationMs * RENEW_MARGIN_FRACTION);
  return new LifetimeWindow(durationSeconds, requestStartedAt, margin, CLOCK_TOLERANCE_MS);
}
