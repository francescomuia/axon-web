import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OAuthService } from 'angular-oauth2-oidc';

import { OidcFlowService } from './oidc-flow.service';
import { OidcStorage } from './oidc-storage';
import { TestBed } from '@angular/core/testing';

describe('OidcFlowService', () => {
  let storage: OidcStorage;
  let oauth: {
    loadDiscoveryDocument: ReturnType<typeof vi.fn>;
    tryLogin: ReturnType<typeof vi.fn>;
    hasValidAccessToken: ReturnType<typeof vi.fn>;
    hasValidIdToken: ReturnType<typeof vi.fn>;
    initLoginFlow: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    window.history.replaceState(null, '', '/');

    storage = new OidcStorage();
    storage.clearTransaction();
    storage.clearMemory();

    oauth = {
      loadDiscoveryDocument: vi.fn().mockResolvedValue(undefined),
      tryLogin: vi.fn().mockResolvedValue(true),
      hasValidAccessToken: vi.fn().mockReturnValue(true),
      hasValidIdToken: vi.fn().mockReturnValue(true),
      initLoginFlow: vi.fn(),
    };
    TestBed.configureTestingModule({
      providers: [
        OidcFlowService,
        { provide: OAuthService, useValue: oauth },
        { provide: OidcStorage, useValue: storage },
      ],
    });
  });

  function createFlow(): OidcFlowService {
    return TestBed.inject(OidcFlowService);
  }

  it('pulisce una transazione abbandonata senza chiamare Keycloak', async () => {
    storage.setItem('nonce', 'nonce-di-test');
    storage.setItem('PKCE_verifier', 'verifier-di-test');

    const flow = createFlow();
    await flow.initialize();

    expect(storage.getItem('nonce')).toBeNull();
    expect(storage.getItem('PKCE_verifier')).toBeNull();
    expect(oauth.loadDiscoveryDocument).not.toHaveBeenCalled();
    expect(flow.status).toBe('idle');
  });

  it('pulisce la transazione dopo un callback riuscito', async () => {
    window.history.replaceState(null, '', '/?code=codice-di-test&state=stato-di-test');

    storage.setItem('nonce', 'nonce-di-test');
    storage.setItem('PKCE_verifier', 'verifier-di-test');
    storage.setItem('access_token', 'token-di-test');

    const flow = createFlow();
    await flow.initialize();

    expect(oauth.loadDiscoveryDocument).toHaveBeenCalledOnce();
    expect(oauth.tryLogin).toHaveBeenCalledOnce();

    expect(storage.getItem('nonce')).toBeNull();
    expect(storage.getItem('PKCE_verifier')).toBeNull();

    // Il token resta in memoria dopo un callback riuscito.
    expect(storage.getItem('access_token')).toBe('token-di-test');

    expect(flow.status).toBe('authenticated');
    expect(window.location.search).toBe('');
  });

  it('pulisce transazione e memoria se il callback fallisce', async () => {
    window.history.replaceState(null, '', '/?code=codice-di-test&state=stato-di-test');

    storage.setItem('nonce', 'nonce-di-test');
    storage.setItem('PKCE_verifier', 'verifier-di-test');
    storage.setItem('access_token', 'token-di-test');

    oauth.tryLogin.mockRejectedValue(new Error('errore-di-test'));

    const flow = createFlow();
    await flow.initialize();

    expect(storage.getItem('nonce')).toBeNull();
    expect(storage.getItem('PKCE_verifier')).toBeNull();
    expect(storage.getItem('access_token')).toBeNull();
    expect(flow.status).toBe('callback-error');
    expect(window.location.search).toBe('');
  });

  it('non considera riuscito un callback senza token validi', async () => {
    window.history.replaceState(null, '', '/?code=codice-di-test');

    storage.setItem('access_token', 'token-di-test');
    oauth.hasValidIdToken.mockReturnValue(false);

    const flow = createFlow();
    await flow.initialize();

    expect(storage.getItem('access_token')).toBeNull();
    expect(flow.status).toBe('callback-error');
  });

  it('pulisce i dati anche se il discovery document fallisce', async () => {
    window.history.replaceState(null, '', '/?code=codice-di-test');

    storage.setItem('nonce', 'nonce-di-test');
    storage.setItem('PKCE_verifier', 'verifier-di-test');
    storage.setItem('access_token', 'token-di-test');

    oauth.loadDiscoveryDocument.mockRejectedValue(new Error('errore-di-test'));

    const flow = createFlow();
    await flow.initialize();

    expect(oauth.tryLogin).not.toHaveBeenCalled();
    expect(storage.getItem('nonce')).toBeNull();
    expect(storage.getItem('PKCE_verifier')).toBeNull();
    expect(storage.getItem('access_token')).toBeNull();
    expect(flow.status).toBe('callback-error');
  });

  it('pulisce una transazione precedente prima di avviare il login', async () => {
    storage.setItem('nonce', 'vecchio-nonce');
    storage.setItem('PKCE_verifier', 'vecchio-verifier');

    const flow = createFlow();
    await flow.startLogin();

    expect(storage.getItem('nonce')).toBeNull();
    expect(storage.getItem('PKCE_verifier')).toBeNull();
    expect(oauth.loadDiscoveryDocument).toHaveBeenCalledOnce();
    expect(oauth.initLoginFlow).toHaveBeenCalledOnce();
  });
});
