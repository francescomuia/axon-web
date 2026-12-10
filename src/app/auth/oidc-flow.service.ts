import { inject, Injectable } from '@angular/core';
import { OAuthService } from 'angular-oauth2-oidc';

import { OidcStorage } from './oidc-storage';

export type OidcFlowStatus = 'idle' | 'authenticated' | 'callback-error';

@Injectable({ providedIn: 'root' })
export class OidcFlowService {
  status: OidcFlowStatus = 'idle';
  private readonly oauth = inject(OAuthService);
  private readonly storage = inject(OidcStorage);

  /**
   * Da chiamare all'avvio della SPA nelle sole modalità OIDC reali.
   */
  async initialize(): Promise<void> {
    const url = new URL(window.location.href);
    const isCallback = url.searchParams.has('code') || url.searchParams.has('error');

    if (!isCallback) {
      this.storage.clearTransaction();
      return;
    }

    try {
      await this.oauth.loadDiscoveryDocument();
      await this.oauth.tryLogin();

      if (!this.oauth.hasValidAccessToken() || !this.oauth.hasValidIdToken()) {
        throw new Error('Callback OIDC senza token validi');
      }

      this.status = 'authenticated';
    } catch {
      this.storage.clearMemory();
      this.status = 'callback-error';
    } finally {
      this.storage.clearTransaction();
      this.removeCallbackParameters();
    }
  }

  /**
   * Avvia il login interattivo. Non chiamare in modalità mock.
   */
  async startLogin(): Promise<void> {
    // Elimina una transazione precedente prima di crearne una nuova.
    this.storage.clearTransaction();
    this.storage.clearMemory();
    this.status = 'idle';

    try {
      await this.oauth.loadDiscoveryDocument();
      this.oauth.initLoginFlow();
    } catch {
      this.storage.clearTransaction();
      this.storage.clearMemory();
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
