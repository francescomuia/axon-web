import { Observable, Subject, firstValueFrom, of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { RefreshCoordinator } from './refresh-coordinator.experimental';
import { RefreshSessionExperiment } from './refresh-session.experimental';
import { validatedRefreshExperiment } from './validated-refresh.experimental';

describe('validazione sperimentale durata refresh', () => {
  it.each([undefined, null, 0, -1, NaN, Infinity, '300'])(
    'nega durata non valida %s',
    async (duration) => {
      const quarantine = vi.fn();
      const coordinator = new RefreshCoordinator(
        () =>
          validatedRefreshExperiment(
            () => of(true),
            () => of({ expires_in: duration }),
          ),
        quarantine,
        1000,
      );
      const session = new RefreshSessionExperiment(coordinator, async () => 'token-fittizio');
      expect(await session.refresh()).toBe(false);
      expect(await session.getAccessToken()).toBe('');
      expect(await session.refresh()).toBe(false);
      expect(quarantine).toHaveBeenCalledOnce();
    },
  );
  it('accetta durata positiva e non mostra oggetto con token', async () => {
    const result = await firstValueFrom(
      validatedRefreshExperiment(
        () => of(true),
        () => of({ expires_in: 120, access_token: 'token-fittizio' }),
      ),
    );
    expect(result).toBe(true);
  });
  it('non legge risultato se refresh non autenticato', async () => {
    const read = vi.fn(() => of({ expires_in: 120 }));
    expect(await firstValueFrom(validatedRefreshExperiment(() => of(false), read))).toBe(false);
    expect(read).not.toHaveBeenCalled();
  });
  it('errore di lettura provoca revoca senza riprovare', async () => {
    const quarantine = vi.fn();
    const coordinator = new RefreshCoordinator(
      () =>
        validatedRefreshExperiment(
          () => of(true),
          () => throwError(() => new Error('dato-fittizio')),
        ),
      quarantine,
      1000,
    );
    expect(await coordinator.refresh()).toBe(false);
    expect(await coordinator.refresh()).toBe(false);
    expect(quarantine).toHaveBeenCalledOnce();
  });
  it('revoca mentre durata è pendente nega risultato tardivo', async () => {
    const duration = new Subject<{ expires_in: number }>();
    const quarantine = vi.fn();
    const coordinator = new RefreshCoordinator(
      () =>
        validatedRefreshExperiment(
          () => of(true),
          () => duration,
        ),
      quarantine,
      1000,
    );
    const pending = coordinator.refresh();
    coordinator.revoke();
    duration.next({ expires_in: 120 });
    expect(await pending).toBe(false);
    expect(quarantine).toHaveBeenCalledOnce();
  });
  it('lettura durata che non termina è soggetta al timeout del coordinatore', async () => {
    vi.useFakeTimers();
    try {
      const quarantine = vi.fn();
      const coordinator = new RefreshCoordinator(
        () =>
          validatedRefreshExperiment(
            () => of(true),
            () => new Observable(() => undefined),
          ),
        quarantine,
        1000,
      );
      const result = coordinator.refresh();
      await vi.advanceTimersByTimeAsync(1000);
      expect(await result).toBe(false);
      expect(quarantine).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });
});
