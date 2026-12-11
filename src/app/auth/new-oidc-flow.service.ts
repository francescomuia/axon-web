import { DestroyRef, inject, Injectable, InjectionToken } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { OidcSecurityService } from 'angular-auth-oidc-client';
import { BehaviorSubject, firstValueFrom, switchMap } from 'rxjs';
import { AuthSecurityStorage } from './auth-security-storage';

export const OIDC_NAVIGATE = new InjectionToken<(url: string) => void>('OIDC_NAVIGATE', {
  providedIn: 'root',
  factory: () => (url) => window.location.assign(url),
});
export type NewOidcFlowStatus = 'idle' | 'authenticated' | 'callback-error';
@Injectable()
export class NewOidcFlowService {
  status: NewOidcFlowStatus = 'idle';
  private readonly oidc = inject(OidcSecurityService);
  private readonly storage = inject(AuthSecurityStorage);
  private readonly navigate = inject(OIDC_NAVIGATE);
  private readonly destroyRef = inject(DestroyRef);
  private readonly authenticatedState = new BehaviorSubject(false);
  // Informazione UI: guard e interceptor devono usare getAccessToken(),
  // che ricontrolla scadenza e stato prima di concedere un token.
  readonly authenticated$ = this.authenticatedState.asObservable();
  private epoch = 0;
  private busy = false;
  constructor() {
    this.oidc.isAuthenticated$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (result) => {
        if (!result.isAuthenticated) this.revoke();
      },
      error: () => this.failClosed(),
    });
  }
  private revoke(): void {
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
      try {
        const result = await firstValueFrom(
          this.oidc.preloadAuthWellKnownDocument().pipe(switchMap(() => this.oidc.checkAuth())),
        );
        authenticated = false;
        if (result.isAuthenticated) {
          // L'oggetto può contenere token: leggere solo la durata, mai loggarlo.
          const epoch = this.epoch;
          const authResult = await firstValueFrom(this.oidc.getAuthenticationResult());
          const duration = authResult?.expires_in;
          authenticated =
            epoch === this.epoch &&
            typeof duration === 'number' &&
            Number.isFinite(duration) &&
            duration > 0;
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
