import { inject, Injectable } from '@angular/core';
import { OidcSecurityService } from 'angular-auth-oidc-client';
import { firstValueFrom, switchMap } from 'rxjs';

import { AuthSecurityStorage } from './auth-security-storage';

export type NewOidcFlowStatus = 'idle' | 'authenticated' | 'callback-error';

@Injectable()
export class NewOidcFlowService {
  status: NewOidcFlowStatus = 'idle';

  private readonly oidc = inject(OidcSecurityService);
  private readonly storage = inject(AuthSecurityStorage);

  async initialize(): Promise<void> {
    const url = new URL(window.location.href);
    const isCallback = url.searchParams.has('code') || url.searchParams.has('error');

    if (!isCallback) {
      try {
        this.storage.clearTransaction();
      } catch {
        this.status = 'callback-error';
      }
      return;
    }

    let authenticated: boolean;

    try {
      const result = await firstValueFrom(
        this.oidc.preloadAuthWellKnownDocument().pipe(switchMap(() => this.oidc.checkAuth())),
      );

      authenticated = result.isAuthenticated;
    } catch {
      authenticated = false;
    } finally {
      try {
        this.storage.clearTransaction();
      } catch {
        authenticated = false;
      } finally {
        // Deve essere eseguito anche se la pulizia dello storage fallisce.
        this.removeCallbackParameters();
      }
    }

    if (authenticated) {
      this.status = 'authenticated';
      return;
    }

    this.status = 'callback-error';

    try {
      this.storage.clear();
    } catch {
      // Nessun fallback su un altro storage e nessun dato sensibile nel log.
    }
  }

  startLogin(): void {
    this.status = 'idle';

    try {
      this.storage.clear();
      this.oidc.authorize();
    } catch {
      this.status = 'callback-error';

      try {
        this.storage.clear();
      } catch {
        // Non usare storage alternativi.
      }

      throw new Error('Impossibile avviare il login OIDC');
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
    ]) {
      url.searchParams.delete(key);
    }

    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  }
}
