import { Observable, Subject, of, throwError } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RefreshCoordinator } from './refresh-coordinator.experimental';

describe('RefreshCoordinator prototipo isolato', () => {
  afterEach(() => vi.useRealTimers());
  it('unisce chiamate concorrenti e consente un successivo ciclo', async () => {
    const result = new Subject<boolean>();
    const start = vi.fn().mockReturnValueOnce(result).mockReturnValueOnce(of(true));
    const quarantine = vi.fn();
    const coordinator = new RefreshCoordinator(start, quarantine, 1000);
    const a = coordinator.refresh();
    const b = coordinator.refresh();
    expect(a).toBe(b);
    expect(start).toHaveBeenCalledOnce();
    result.next(true);
    expect(await a).toBe(true);
    expect(await coordinator.refresh()).toBe(true);
    expect(start).toHaveBeenCalledTimes(2);
    expect(quarantine).not.toHaveBeenCalled();
  });
  it('nega a tutti e non riprova dopo errore', async () => {
    const start = vi.fn(() => throwError(() => new Error('dato-fittizio')));
    const quarantine = vi.fn();
    const coordinator = new RefreshCoordinator(start, quarantine, 1000);
    expect(await coordinator.refresh()).toBe(false);
    expect(await coordinator.refresh()).toBe(false);
    expect(coordinator.isActive).toBe(false);
    expect(start).toHaveBeenCalledOnce();
    expect(quarantine).toHaveBeenCalledOnce();
  });
  it('revoca subito e nega risultato tardivo anche se unsubscribe fallisce', async () => {
    const result = new Subject<boolean>();
    const start = vi.fn(
      () =>
        new Observable<boolean>((sub) => {
          const inner = result.subscribe(sub);
          return () => {
            inner.unsubscribe();
            throw new Error('teardown-fittizio');
          };
        }),
    );
    const quarantine = vi.fn();
    const coordinator = new RefreshCoordinator(start, quarantine, 1000);
    const pending = coordinator.refresh();
    coordinator.revoke();
    result.next(true);
    expect(await pending).toBe(false);
    expect(coordinator.isActive).toBe(false);
    expect(coordinator.cleanupFailed).toBe(true);
    expect(quarantine).toHaveBeenCalledOnce();
    expect(await coordinator.refresh()).toBe(false);
    expect(start).toHaveBeenCalledOnce();
  });
  it('timeout revoca, esaurisce attese e non riprova', async () => {
    vi.useFakeTimers();
    const start = vi.fn(() => new Observable<boolean>(() => undefined));
    const quarantine = vi.fn();
    const coordinator = new RefreshCoordinator(start, quarantine, 1000);
    const pending = coordinator.refresh();
    await vi.advanceTimersByTimeAsync(1000);
    expect(await pending).toBe(false);
    expect(coordinator.isActive).toBe(false);
    expect(quarantine).toHaveBeenCalledOnce();
    expect(await coordinator.refresh()).toBe(false);
    expect(start).toHaveBeenCalledOnce();
  });
  it('indica errore di quarantena senza esporne i dettagli', async () => {
    const coordinator = new RefreshCoordinator(
      () => of(false),
      () => {
        throw new Error('segreto-fittizio');
      },
      1000,
    );
    expect(await coordinator.refresh()).toBe(false);
    expect(coordinator.cleanupFailed).toBe(true);
    expect(coordinator.isActive).toBe(false);
  });
});

it('un teardown sincrono fallito non deve essere riconosciuto come successo', async () => {
  const coordinator = new RefreshCoordinator(
    () =>
      new Observable<boolean>((subscriber) => {
        subscriber.next(true);
        return () => {
          throw new Error('teardown-fittizio');
        };
      }),
    () => undefined,
    1000,
  );
  expect(await coordinator.refresh()).toBe(false);
  expect(coordinator.isActive).toBe(false);
  expect(coordinator.cleanupFailed).toBe(true);
});

it('non riconosce successo se il teardown fallisce dopo un completamento sincrono', async () => {
  const coordinator = new RefreshCoordinator(
    () =>
      new Observable<boolean>((subscriber) => {
        subscriber.next(true);
        subscriber.complete();
        return () => {
          throw new Error('teardown-completamento-fittizio');
        };
      }),
    () => undefined,
    1000,
  );
  expect(await coordinator.refresh()).toBe(false);
  expect(coordinator.cleanupFailed).toBe(true);
});
