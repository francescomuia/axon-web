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
      // Un precedente tentativo non completato non va riutilizzato.
      this.storage.clearTransaction();
      return;
    }

    try {
      // I metadati discovery sono in memoria e vanno ricaricati
      // dopo il redirect dal provider.
      const result = await firstValueFrom(
        this.oidc.preloadAuthWellKnownDocument().pipe(switchMap(() => this.oidc.checkAuth())),
      );

      if (result.isAuthenticated) {
        this.status = 'authenticated';
      } else {
        this.storage.clear();
        this.status = 'callback-error';
      }
    } catch {
      this.storage.clear();
      this.status = 'callback-error';
    } finally {
      this.storage.clearTransaction();
      this.removeCallbackParameters();
    }
  }

  startLogin(): void {
    this.storage.clear();
    this.status = 'idle';

    try {
      this.oidc.authorize();
    } catch {
      this.storage.clear();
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
