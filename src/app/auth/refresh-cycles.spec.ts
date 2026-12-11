import { afterEach, describe, expect, it, vi } from 'vitest';
import { RefreshCyclesExperiment } from './refresh-cycles.experimental';

const base = { wallMs: 1_700_000_000_000, monotonicMs: 1000 };
const at = (elapsed: number) => ({
  wallMs: base.wallMs + elapsed,
  monotonicMs: base.monotonicMs + elapsed,
});

describe('cicli refresh sperimentali', () => {
  afterEach(() => vi.useRealTimers());
  it('due rinnovi sequenziali usano anchor prima della richiesta', async () => {
    vi.useFakeTimers();
    let time = 0;
    const refresh = vi.fn().mockResolvedValue(120);
    const invalid = vi.fn();
    const cycles = new RefreshCyclesExperiment(() => at(time), refresh, invalid);
    cycles.start(120, at(0));
    time = 96_000;
    await vi.advanceTimersByTimeAsync(96_000);
    expect(refresh).toHaveBeenCalledTimes(1);
    time = 192_000;
    await vi.advanceTimersByTimeAsync(96_000);
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(invalid).not.toHaveBeenCalled();
    cycles.stop();
  });
  it('esito tardivo dopo stop non riattiva il timer', async () => {
    vi.useFakeTimers();
    let time = 0,
      resolve!: (v: unknown) => void;
    const refresh = vi.fn(
      () =>
        new Promise<unknown>((r) => {
          resolve = r;
        }),
    );
    const invalid = vi.fn();
    const cycles = new RefreshCyclesExperiment(() => at(time), refresh, invalid);
    cycles.start(120, at(0));
    time = 96_000;
    await vi.advanceTimersByTimeAsync(96_000);
    cycles.stop();
    resolve(120);
    await vi.advanceTimersByTimeAsync(200_000);
    expect(vi.getTimerCount()).toBe(0);
    expect(invalid).not.toHaveBeenCalled();
  });
  it('errore refresh non riprova e invalida', async () => {
    vi.useFakeTimers();
    let time = 0;
    const refresh = vi.fn().mockRejectedValue(new Error('dato fittizio'));
    const invalid = vi.fn();
    const cycles = new RefreshCyclesExperiment(() => at(time), refresh, invalid);
    cycles.start(120, at(0));
    time = 96_000;
    await vi.advanceTimersByTimeAsync(96_000);
    await vi.advanceTimersByTimeAsync(200_000);
    expect(refresh).toHaveBeenCalledOnce();
    expect(invalid).toHaveBeenCalledOnce();
  });
  it('durata nuova invalida nega senza nuovo ciclo', async () => {
    vi.useFakeTimers();
    let time = 0;
    const invalid = vi.fn();
    const cycles = new RefreshCyclesExperiment(
      () => at(time),
      async () => 29,
      invalid,
    );
    cycles.start(120, at(0));
    time = 96_000;
    await vi.advanceTimersByTimeAsync(96_000);
    expect(invalid).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });
  it('risposta dopo scadenza precedente invalida', async () => {
    vi.useFakeTimers();
    let time = 0,
      resolve!: (v: unknown) => void;
    const invalid = vi.fn();
    const cycles = new RefreshCyclesExperiment(
      () => at(time),
      () =>
        new Promise((r) => {
          resolve = r;
        }),
      invalid,
    );
    cycles.start(120, at(0));
    time = 96_000;
    await vi.advanceTimersByTimeAsync(96_000);
    time = 120_000;
    resolve(120);
    await vi.advanceTimersByTimeAsync(0);
    expect(invalid).toHaveBeenCalledOnce();
  });
  it('risposta lenta ma prima della nuova soglia conserva il ciclo', async () => {
    vi.useFakeTimers();
    let time = 0,
      resolve!: (v: unknown) => void;
    const invalid = vi.fn();
    const cycles = new RefreshCyclesExperiment(
      () => at(time),
      () =>
        new Promise((r) => {
          resolve = r;
        }),
      invalid,
    );
    cycles.start(120, at(0));
    time = 96_000;
    await vi.advanceTimersByTimeAsync(96_000);
    time = 119_000;
    resolve(30);
    await vi.advanceTimersByTimeAsync(0);
    // 23 secondi trascorsi: il rinnovo successivo è ancora futuro a 24 secondi.
    expect(invalid).not.toHaveBeenCalled();
    cycles.stop();
  });
  it('risposta oltre la nuova soglia invalida senza refresh immediato ripetuto', async () => {
    vi.useFakeTimers();
    let time = 0,
      resolve!: (v: unknown) => void;
    const invalid = vi.fn();
    const refresh = vi.fn(
      () =>
        new Promise<unknown>((r) => {
          resolve = r;
        }),
    );
    const cycles = new RefreshCyclesExperiment(() => at(time), refresh, invalid);
    cycles.start(300, at(0));
    time = 270_000;
    await vi.advanceTimersByTimeAsync(270_000);
    time = 295_000;
    resolve(30);
    await vi.advanceTimersByTimeAsync(0);
    expect(invalid).toHaveBeenCalledOnce();
    expect(refresh).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });
});
