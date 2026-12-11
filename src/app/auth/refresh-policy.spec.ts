import { describe, expect, it } from 'vitest';
import { createRefreshWindowExperiment } from './refresh-policy.experimental';

const anchor = { wallMs: 1_700_000_000_000, monotonicMs: 5000 };
const sample = (wallElapsed: number, monotonicElapsed = wallElapsed) => ({
  wallMs: anchor.wallMs + wallElapsed,
  monotonicMs: anchor.monotonicMs + monotonicElapsed,
});

describe('policy refresh sperimentale', () => {
  it.each([
    [30, 24_000],
    [120, 96_000],
    [150, 120_000],
    [300, 270_000],
  ])('durata %s secondi: richiesta rinnovo dopo %s ms', (seconds, renewMs) => {
    const window = createRefreshWindowExperiment(seconds, anchor);
    expect(window.evaluate(sample(renewMs - 1))).toBe('valid');
    expect(window.evaluate(sample(renewMs))).toBe('renew');
    expect(window.evaluate(sample(seconds * 1000))).toBe('expired');
  });
  it.each([undefined, null, 0, -1, 29.999, NaN, Infinity, '120'])(
    'nega durata inadatta: %s',
    (value) => {
      expect(() => createRefreshWindowExperiment(value, anchor)).toThrow('Durata non idonea');
    },
  );
  it('rifiuta una durata non rappresentabile in millisecondi', () => {
    expect(() => createRefreshWindowExperiment(Number.MAX_SAFE_INTEGER, anchor)).toThrow(
      'Durata non rappresentabile',
    );
  });
  it('consente fino a 5 secondi di differenza fra orologi, ma non oltre', () => {
    const within = createRefreshWindowExperiment(120, anchor);
    expect(within.evaluate(sample(15_000, 10_000))).toBe('valid');
    const outside = createRefreshWindowExperiment(120, anchor);
    expect(outside.evaluate(sample(15_001, 10_000))).toBe('invalid');
    expect(outside.evaluate(sample(20_000))).toBe('invalid');
  });
  it('conta il ritardo di rete e può richiedere refresh o rifiutare subito', () => {
    expect(createRefreshWindowExperiment(120, anchor).evaluate(sample(100_000))).toBe('renew');
    expect(createRefreshWindowExperiment(120, anchor).evaluate(sample(121_000))).toBe('expired');
  });
});
