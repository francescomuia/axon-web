import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRefreshWindowExperiment } from './refresh-policy.experimental';
import { RefreshTimerExperiment } from './refresh-timer.experimental';

const anchor = { wallMs: 1_700_000_000_000, monotonicMs: 1000 };
const at = (wallElapsed: number, monoElapsed = wallElapsed) => ({
  wallMs: anchor.wallMs + wallElapsed,
  monotonicMs: anchor.monotonicMs + monoElapsed,
});

describe('timer refresh sperimentale', () => {
  afterEach(() => vi.useRealTimers());
  it('programma un singolo rinnovo a 96 secondi per un token da 120', async () => {
    vi.useFakeTimers();
    let elapsed = 0;
    const now = () => at(elapsed);
    const renew = vi.fn(),
      invalid = vi.fn();
    const timer = new RefreshTimerExperiment(
      createRefreshWindowExperiment(120, anchor),
      now,
      renew,
      invalid,
    );
    timer.start();
    elapsed = 95_999;
    await vi.advanceTimersByTimeAsync(95_999);
    expect(renew).not.toHaveBeenCalled();
    elapsed = 96_000;
    await vi.advanceTimersByTimeAsync(1);
    expect(renew).toHaveBeenCalledOnce();
    timer.recheck();
    await vi.advanceTimersByTimeAsync(100_000);
    expect(renew).toHaveBeenCalledOnce();
    expect(invalid).not.toHaveBeenCalled();
  });
  it('ritorno dopo scadenza invalida invece di rinnovare', () => {
    vi.useFakeTimers();
    let elapsed = 0;
    const renew = vi.fn(),
      invalid = vi.fn();
    const timer = new RefreshTimerExperiment(
      createRefreshWindowExperiment(120, anchor),
      () => at(elapsed),
      renew,
      invalid,
    );
    timer.start();
    elapsed = 121_000;
    timer.recheck();
    expect(invalid).toHaveBeenCalledExactlyOnceWith('expired');
    expect(renew).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
  it('divergenza degli orologi invalida e rimuove il timer', () => {
    vi.useFakeTimers();
    let current = at(0);
    const renew = vi.fn(),
      invalid = vi.fn();
    const timer = new RefreshTimerExperiment(
      createRefreshWindowExperiment(120, anchor),
      () => current,
      renew,
      invalid,
    );
    timer.start();
    current = at(10_001, 5_000);
    timer.recheck();
    expect(invalid).toHaveBeenCalledExactlyOnceWith('invalid');
    expect(renew).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
  it('recheck riprogramma senza duplicare e stop annulla', async () => {
    vi.useFakeTimers();
    let elapsed = 0;
    const renew = vi.fn(),
      invalid = vi.fn();
    const timer = new RefreshTimerExperiment(
      createRefreshWindowExperiment(120, anchor),
      () => at(elapsed),
      renew,
      invalid,
    );
    timer.start();
    elapsed = 20_000;
    timer.recheck();
    timer.recheck();
    expect(vi.getTimerCount()).toBe(1);
    timer.stop();
    await vi.advanceTimersByTimeAsync(200_000);
    expect(renew).not.toHaveBeenCalled();
    expect(invalid).not.toHaveBeenCalled();
    expect(() => timer.start()).toThrow('Timer già utilizzato');
  });
  it('errori di clock o callback rinnovo invalidano senza propagare dettagli', () => {
    const invalid = vi.fn();
    const clockError = new RefreshTimerExperiment(
      createRefreshWindowExperiment(120, anchor),
      () => {
        throw new Error('dato-fittizio');
      },
      vi.fn(),
      invalid,
    );
    clockError.start();
    expect(invalid).toHaveBeenCalledExactlyOnceWith('invalid');
    const failedRenew = new RefreshTimerExperiment(
      createRefreshWindowExperiment(120, anchor),
      () => at(100_000),
      () => {
        throw new Error('dato-fittizio');
      },
      invalid,
    );
    failedRenew.start();
    expect(invalid).toHaveBeenCalledTimes(2);
  });
  it('timer anticipato rivaluta e non rinnova prima della soglia', async () => {
    vi.useFakeTimers();
    let elapsed = 0;
    const renew = vi.fn(),
      invalid = vi.fn();
    const timer = new RefreshTimerExperiment(
      createRefreshWindowExperiment(120, anchor),
      () => at(elapsed),
      renew,
      invalid,
    );
    timer.start();
    elapsed = 90_000;
    await vi.advanceTimersByTimeAsync(96_000);
    expect(renew).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(1);
    elapsed = 96_000;
    await vi.advanceTimersByTimeAsync(6000);
    expect(renew).toHaveBeenCalledOnce();
    expect(invalid).not.toHaveBeenCalled();
  });
  it('ritardi superiori al limite JS sono suddivisi senza overflow', () => {
    const window = createRefreshWindowExperiment(3_000_000, anchor);
    expect(window.timeUntilRenew(at(0))).toBe(2_147_483_647);
  });
  it('ritorno dopo la soglia ma prima della scadenza avvia una volta sola', () => {
    vi.useFakeTimers();
    let elapsed = 0;
    const renew = vi.fn(),
      invalid = vi.fn();
    const timer = new RefreshTimerExperiment(
      createRefreshWindowExperiment(120, anchor),
      () => at(elapsed),
      renew,
      invalid,
    );
    timer.start();
    elapsed = 100_000;
    timer.recheck();
    timer.recheck();
    expect(renew).toHaveBeenCalledOnce();
    expect(invalid).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
  it('un campione runtime nullo invalida anziché lasciare attivo il timer', () => {
    const invalid = vi.fn();
    const timer = new RefreshTimerExperiment(
      createRefreshWindowExperiment(120, anchor),
      () => null as unknown as typeof anchor,
      vi.fn(),
      invalid,
    );
    timer.start();
    expect(invalid).toHaveBeenCalledExactlyOnceWith('invalid');
  });
});
