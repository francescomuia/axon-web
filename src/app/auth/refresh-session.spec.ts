import { Observable, Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { RefreshCoordinator } from './refresh-coordinator.experimental';
import { RefreshSessionExperiment } from './refresh-session.experimental';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('RefreshSessionExperiment', () => {
  it('nega letture pendenti o nuove durante refresh e le consente solo dopo successo', async () => {
    const input = new Subject<boolean>();
    const oldRead = deferred<string>();
    const read = vi
      .fn()
      .mockReturnValueOnce(oldRead.promise)
      .mockResolvedValue('token-nuovo-fittizio');
    const coordinator = new RefreshCoordinator(
      () => input,
      () => undefined,
      1000,
    );
    const session = new RefreshSessionExperiment(coordinator, read);
    const old = session.getAccessToken();
    const renewal = session.refresh();
    expect(await session.getAccessToken()).toBe('');
    oldRead.resolve('token-precedente-fittizio');
    expect(await old).toBe('');
    input.next(true);
    expect(await renewal).toBe(true);
    expect(await session.getAccessToken()).toBe('token-nuovo-fittizio');
    expect(read).toHaveBeenCalledTimes(2);
  });
  it('condivide refresh e nega tutti i token dopo errore', async () => {
    const input = new Subject<boolean>();
    const start = vi.fn(() => input);
    const quarantine = vi.fn();
    const read = vi.fn().mockResolvedValue('token-fittizio');
    const session = new RefreshSessionExperiment(
      new RefreshCoordinator(start, quarantine, 1000),
      read,
    );
    const first = session.refresh();
    const second = session.refresh();
    expect(first).toBe(second);
    input.error(new Error('errore-fittizio'));
    expect(await first).toBe(false);
    expect(await session.getAccessToken()).toBe('');
    expect(await session.refresh()).toBe(false);
    expect(start).toHaveBeenCalledOnce();
    expect(quarantine).toHaveBeenCalledOnce();
    expect(read).not.toHaveBeenCalled();
  });
  it('revoca invalida una lettura pendente e un refresh tardivo', async () => {
    const input = new Subject<boolean>();
    const read = deferred<string>();
    const session = new RefreshSessionExperiment(
      new RefreshCoordinator(
        () => input,
        () => undefined,
        1000,
      ),
      () => read.promise,
    );
    const token = session.getAccessToken();
    const renewal = session.refresh();
    session.revoke();
    input.next(true);
    read.resolve('token-fittizio');
    expect(await token).toBe('');
    expect(await renewal).toBe(false);
    expect(await session.getAccessToken()).toBe('');
  });
  it('errore di lettura causa revoca e non rivela il dettaglio', async () => {
    const quarantine = vi.fn();
    const session = new RefreshSessionExperiment(
      new RefreshCoordinator(() => new Observable<boolean>(() => undefined), quarantine, 1000),
      async () => {
        throw new Error('dato-fittizio');
      },
    );
    expect(await session.getAccessToken()).toBe('');
    expect(await session.refresh()).toBe(false);
    expect(quarantine).toHaveBeenCalledOnce();
  });
});
