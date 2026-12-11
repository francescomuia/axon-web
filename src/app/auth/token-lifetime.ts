// Decisione di progetto: durata numerica, finita e strettamente positiva.
export function isValidTokenLifetime(seconds: unknown): seconds is number {
  return typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0;
}
