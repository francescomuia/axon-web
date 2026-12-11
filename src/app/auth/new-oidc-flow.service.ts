import { DestroyRef, inject, Injectable, InjectionToken } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { OidcSecurityService } from 'angular-auth-oidc-client';
import { BehaviorSubject, firstValueFrom, switchMap, map, of } from 'rxjs';
import { AuthSecurityStorage } from './auth-security-storage';
import { isValidTokenLifetime } from './token-lifetime';
import { IntegratedRefreshExperiment } from './refresh-integration.experimental';
import { type ClockSample } from './lifetime-window.experimental';
import { RefreshRetryGate } from './no-refresh-retry.interceptor';

export const OIDC_NAVIGATE = new InjectionToken<(url: string) => void>('OIDC_NAVIGATE', {
  providedIn: 'root',
  factory: () => (url) => window.location.assign(url),
});
// Solo per test di integrazione: nessun provider applicativo abilita il refresh.
export const EXPERIMENTAL_REFRESH = new InjectionToken<boolean>('EXPERIMENTAL_REFRESH', {
  providedIn: 'root',
  factory: () => false,
});
export const REFRESH_CLOCK = new InjectionToken<() => ClockSample>('REFRESH_CLOCK', {
  providedIn: 'root',
  factory: () => () => ({ wallMs: Date.now(), monotonicMs: performance.now() }),
});
export type NewOidcFlowStatus = 'idle' | 'authenticated' | 'callback-error';
@Injectable()
export class NewOidcFlowService {
  status: NewOidcFlowStatus = 'idle';
  private readonly oidc = inject(OidcSecurityService);
  private readonly storage = inject(AuthSecurityStorage);
  private readonly navigate = inject(OIDC_NAVIGATE);
  private readonly destroyRef = inject(DestroyRef);
  private readonly refreshEnabled = inject(EXPERIMENTAL_REFRESH);
  private readonly clock = inject(REFRESH_CLOCK);
  private readonly refreshRetryGate = inject(RefreshRetryGate);
  private refreshSession: IntegratedRefreshExperiment | null = null;
  private readonly authenticatedState = new BehaviorSubject(false);
  // Informazione UI: guard e interceptor devono usare getAccessToken(),
  // che ricontrolla scadenza e stato prima di concedere un token.
  readonly authenticated$ = this.authenticatedState.asObservable();
  private epoch = 0;
  private busy = false;
  constructor() {
    const recheck = () => this.refreshSession?.recheck();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') recheck();
    };
    if (this.refreshEnabled) {
      document.addEventListener('visibilitychange', onVisibility);
      window.addEventListener('pageshow', recheck);
    }
    this.destroyRef.onDestroy(() => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pageshow', recheck);
      this.revoke();
    });
    this.storage.quarantine$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      // Nega subito la UI; non annullare la subscription OIDC rientrando nel suo teardown.
      this.epoch++;
      this.authenticatedState.next(false);
      this.status = 'callback-error';
      queueMicrotask(() => this.refreshSession?.revoke());
    });
    this.oidc.isAuthenticated$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (result) => {
        if (!result.isAuthenticated) this.revoke();
      },
      error: () => this.failClosed(),
    });
  }
  private revoke(): void {
    const session = this.refreshSession;
    this.refreshSession = null;
    session?.revoke();
    this.epoch++;
    this.authenticatedState.next(false);
    if (this.status === 'authenticated') this.status = 'idle';
  }
  private failClosed(): void {
    this.revoke();
    this.storage.quarantine();
    this.status = 'callback-error';
  }
  async getAccessToken(): Promise<string> {
    if (!this.authenticatedState.value || this.storage.isQuarantined || this.busy) return '';
    if (this.refreshEnabled) return this.refreshSession?.getAccessToken() ?? '';
    return this.readAccessToken();
  }
  private async readAccessToken(): Promise<string> {
    const epoch = this.epoch;
    try {
      const result = await firstValueFrom(this.oidc.checkAuth());
      if (epoch !== this.epoch || !this.authenticatedState.value || this.storage.isQuarantined)
        return '';
      if (!result.isAuthenticated || !result.accessToken) {
        this.revoke();
        return '';
      }
      return result.accessToken;
    } catch {
      this.failClosed();
      return '';
    }
  }
  async initialize(): Promise<void> {
    this.refreshRetryGate.reset();
    if (this.busy) throw new Error('Operazione OIDC già in corso');
    this.busy = true;
    try {
      this.revoke();
      if (this.storage.isQuarantined) {
        this.status = 'callback-error';
        this.removeCallbackParameters();
        return;
      }
      const url = new URL(window.location.href);
      const isCallback = url.searchParams.has('code') || url.searchParams.has('error');
      if (!isCallback) {
        try {
          this.storage.clearTransaction();
        } catch {
          this.failClosed();
        }
        return;
      }
      let authenticated: boolean;
      let duration: unknown;
      let anchor: ClockSample | undefined;
      try {
        if (this.refreshEnabled) anchor = this.clock();
        const result = await firstValueFrom(
          this.oidc.preloadAuthWellKnownDocument().pipe(switchMap(() => this.oidc.checkAuth())),
        );
        authenticated = false;
        if (result.isAuthenticated) {
          // L'oggetto può contenere token: leggere solo la durata, mai loggarlo.
          const epoch = this.epoch;
          const authResult = await firstValueFrom(this.oidc.getAuthenticationResult());
          duration = authResult?.expires_in;
          authenticated = epoch === this.epoch && isValidTokenLifetime(duration);
        }
      } catch {
        authenticated = false;
      } finally {
        try {
          this.storage.clearTransaction();
        } catch {
          authenticated = false;
        } finally {
          this.removeCallbackParameters();
        }
      }
      if (authenticated && !this.storage.isQuarantined) {
        if (this.refreshEnabled) {
          if (!anchor) {
            this.failClosed();
            return;
          }
          const session = new IntegratedRefreshExperiment(
            this.clock,
            () =>
              this.oidc.forceRefreshSession().pipe(
                switchMap((result) =>
                  result.isAuthenticated ? this.oidc.getAuthenticationResult() : of(null),
                ),
                map((result) => result?.expires_in),
              ),
            () => this.readAccessToken(),
            () => this.storage.quarantine(),
            10_000,
            () => {
              this.epoch++;
              this.authenticatedState.next(false);
              this.status = 'callback-error';
            },
            () => !this.storage.isQuarantined,
          );
          this.refreshSession = session;
          session.start(duration, anchor);
          if (!session.isActive) {
            session.revoke();
            return;
          }
        }
        this.status = 'authenticated';
        this.authenticatedState.next(true);
        return;
      }
      this.failClosed();
      try {
        this.storage.clear();
      } catch {
        /* Nessun fallback. */
      }
    } finally {
      this.busy = false;
    }
  }
  async startLogin(): Promise<void> {
    this.refreshRetryGate.reset();
    if (this.busy) throw new Error('Operazione OIDC già in corso');
    this.busy = true;
    this.revoke();
    try {
      if (this.storage.isQuarantined) throw new Error('Storage OIDC non disponibile');
      this.storage.clear();
      this.status = 'idle';
      const url = await firstValueFrom(
        this.oidc.preloadAuthWellKnownDocument().pipe(switchMap(() => this.oidc.getAuthorizeUrl())),
      );
      if (!url || this.storage.isQuarantined) throw new Error('URL OIDC non disponibile');
      this.navigate(url);
    } catch {
      this.failClosed();
      try {
        this.storage.clear();
      } catch {
        /* Nessun fallback. */
      }
      throw new Error('Impossibile avviare il login OIDC');
    } finally {
      this.busy = false;
    }
  }
  private removeCallbackParameters(): void {
    const url = new URL(window.location.href);
    for (const key of [
      'code',
      'state',
      'session_state',
      'scope',
      'error',
      'error_description',
      'error_uri',
      'iss',
    ])
      url.searchParams.delete(key);
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  }
}
