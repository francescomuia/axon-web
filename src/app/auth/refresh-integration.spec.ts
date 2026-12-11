import { Subject } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IntegratedRefreshExperiment } from './refresh-integration.experimental';
const base = { wallMs: 1_700_000_000_000, monotonicMs: 1000 };
const at = (elapsed: number) => ({
  wallMs: base.wallMs + elapsed,
  monotonicMs: base.monotonicMs + elapsed,
});

describe('composizione sperimentale refresh', () => {
  afterEach(() => vi.useRealTimers());
  it('nega letture durante rinnovo e rinnova per due cicli', async () => {
    vi.useFakeTimers();
    let time = 0;
    const requests: Subject<unknown>[] = [];
    const start = vi.fn(() => {
      const s = new Subject<unknown>();
      requests.push(s);
      return s;
    });
    const quarantine = vi.fn();
    const session = new IntegratedRefreshExperiment(
      () => at(time),
      start,
      async () => 'token-fittizio',
      quarantine,
      5000,
    );
    session.start(120, at(0));
    expect(await session.getAccessToken()).toBe('token-fittizio');
    time = 96_000;
    await vi.advanceTimersByTimeAsync(96_000);
    expect(await session.getAccessToken()).toBe('');
    requests[0].next(120);
    requests[0].complete();
    await vi.advanceTimersByTimeAsync(0);
    expect(await session.getAccessToken()).toBe('token-fittizio');
    time = 192_000;
    await vi.advanceTimersByTimeAsync(96_000);
    expect(start).toHaveBeenCalledTimes(2);
    requests[1].next(120);
    requests[1].complete();
    await vi.advanceTimersByTimeAsync(0);
    expect(await session.getAccessToken()).toBe('token-fittizio');
    expect(quarantine).not.toHaveBeenCalled();
    session.revoke();
  });
  it('timeout blocca il token e scarta risposta tardiva', async () => {
    vi.useFakeTimers();
    let time = 0;
    const subject = new Subject<unknown>();
    const quarantine = vi.fn();
    const session = new IntegratedRefreshExperiment(
      () => at(time),
      () => subject,
      async () => 'token-fittizio',
      quarantine,
      1000,
    );
    session.start(120, at(0));
    time = 96_000;
    await vi.advanceTimersByTimeAsync(96_000);
    await vi.advanceTimersByTimeAsync(1000);
    subject.next(120);
    expect(await session.getAccessToken()).toBe('');
    expect(quarantine).toHaveBeenCalledOnce();
  });
  it('lettura vecchia viene negata se nel frattempo inizia il rinnovo', async () => {
    vi.useFakeTimers();
    let time = 0,
      resolve!: (token: string) => void;
    const session = new IntegratedRefreshExperiment(
      () => at(time),
      () => new Subject<unknown>(),
      () =>
        new Promise((r) => {
          resolve = r;
        }),
      vi.fn(),
      1000,
    );
    session.start(120, at(0));
    const pending = session.getAccessToken();
    time = 96_000;
    await vi.advanceTimersByTimeAsync(96_000);
    resolve('token-fittizio');
    expect(await pending).toBe('');
    session.revoke();
  });
  it('più durate o una risposta che non termina invalidano invece di accettare esito ambiguo', async () => {
    vi.useFakeTimers();
    let time = 0;
    const subject = new Subject<unknown>();
    const quarantine = vi.fn();
    const session = new IntegratedRefreshExperiment(
      () => at(time),
      () => subject,
      async () => 'token-fittizio',
      quarantine,
      1000,
    );
    session.start(120, at(0));
    time = 96_000;
    await vi.advanceTimersByTimeAsync(96_000);
    subject.next(120);
    subject.next(120);
    subject.complete();
    await vi.advanceTimersByTimeAsync(0);
    expect(await session.getAccessToken()).toBe('');
    expect(quarantine).toHaveBeenCalledOnce();
  });
  it('divergenza dei clock in lettura invalida la sessione', async () => {
    let skew = 0;
    const quarantine = vi.fn();
    const session = new IntegratedRefreshExperiment(
      () => ({ ...at(0), wallMs: base.wallMs + skew }),
      () => new Subject<unknown>(),
      async () => 'token-fittizio',
      quarantine,
      1000,
    );
    session.start(120, at(0));
    skew = 5001;
    expect(await session.getAccessToken()).toBe('');
    expect(quarantine).toHaveBeenCalledOnce();
  });
  it('durata iniziale troppo breve invalida senza avviare refresh', async () => {
    const quarantine = vi.fn();
    const start = vi.fn(() => new Subject<unknown>());
    const session = new IntegratedRefreshExperiment(
      () => at(0),
      start,
      async () => 'token-fittizio',
      quarantine,
      1000,
    );
    session.start(29, at(0));
    expect(await session.getAccessToken()).toBe('');
    expect(quarantine).toHaveBeenCalledOnce();
    expect(start).not.toHaveBeenCalled();
  });
});
