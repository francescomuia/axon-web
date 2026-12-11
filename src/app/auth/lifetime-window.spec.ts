import { describe, expect, it } from 'vitest';
import { LifetimeWindowExperiment } from './lifetime-window.experimental';

const anchor = { wallMs: 1_700_000_000_000, monotonicMs: 5000 };
const sample = (wallElapsed: number, monotonicElapsed = wallElapsed) => ({
  wallMs: anchor.wallMs + wallElapsed,
  monotonicMs: anchor.monotonicMs + monotonicElapsed,
});

describe('finestra durata sperimentale', () => {
  it('usa istante precedente alla richiesta e rinnova al margine', () => {
    const window = new LifetimeWindowExperiment(120, anchor, 20_000, 1000);
    expect(window.evaluate(sample(15_000))).toBe('valid');
    expect(window.evaluate(sample(99_999))).toBe('valid');
    expect(window.evaluate(sample(100_000))).toBe('renew');
    expect(window.evaluate(sample(120_000))).toBe('expired');
    expect(window.evaluate(sample(119_000))).toBe('expired');
  });
  it('tempo impiegato dalla richiesta è contato e può scadere prima della risposta', () => {
    const window = new LifetimeWindowExperiment(120, anchor, 20_000, 1000);
    expect(window.evaluate(sample(121_000))).toBe('expired');
  });
  it('usa il maggiore fra tempi elapsed entro la tolleranza', () => {
    const window = new LifetimeWindowExperiment(120, anchor, 20_000, 1000);
    expect(window.evaluate(sample(99_900, 100_100))).toBe('renew');
  });
  it.each([
    [2000, 0],
    [0, 2000],
    [-1, 1],
    [1, -1],
  ])('differenza o arretramento sospetto invalida in modo permanente: %s/%s', (wall, mono) => {
    const window = new LifetimeWindowExperiment(120, anchor, 20_000, 1000);
    expect(window.evaluate(sample(wall, mono))).toBe('invalid');
    expect(window.evaluate(sample(3000))).toBe('invalid');
  });
  it('individua regressioni successive anche se il valore rimane dopo anchor', () => {
    const window = new LifetimeWindowExperiment(120, anchor, 20_000, 1000);
    expect(window.evaluate(sample(5000))).toBe('valid');
    expect(window.evaluate(sample(4999, 5001))).toBe('invalid');
  });
  it.each([0, -1, NaN, Infinity, Number.MAX_SAFE_INTEGER, 0.0001])(
    'rifiuta durata non rappresentabile %s',
    (seconds) => {
      expect(() => new LifetimeWindowExperiment(seconds, anchor, 0, 1000)).toThrow(
        'Finestra temporale non valida',
      );
    },
  );
  it.each([-1, NaN, Infinity, 120_000])('rifiuta margine non applicabile %s', (margin) => {
    expect(() => new LifetimeWindowExperiment(120, anchor, margin, 1000)).toThrow(
      'Finestra temporale non valida',
    );
  });
  it('invalida orologi non validi e mantiene invalido', () => {
    const window = new LifetimeWindowExperiment(120, anchor, 20_000, 1000);
    expect(window.evaluate({ wallMs: NaN, monotonicMs: 10 })).toBe('invalid');
    expect(window.evaluate(sample(100))).toBe('invalid');
  });
  it('non usa riferimenti mutabili del chiamante per anchor e campioni', () => {
    const mutable = { ...anchor };
    const window = new LifetimeWindowExperiment(120, mutable, 20_000, 1000);
    mutable.wallMs += 50_000;
    expect(window.evaluate(sample(1000))).toBe('valid');
    const now = sample(2000);
    expect(window.evaluate(now)).toBe('valid');
    now.wallMs += 60_000;
    expect(window.evaluate(sample(3000))).toBe('valid');
  });
});
