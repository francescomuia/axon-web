import { TestBed } from '@angular/core/testing';
import { OidcSecurityService } from 'angular-auth-oidc-client';
import { BehaviorSubject, Subject, firstValueFrom, of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthSecurityStorage } from './auth-security-storage';
import { NewOidcFlowService, OIDC_NAVIGATE } from './new-oidc-flow.service';

describe('NewOidcFlowService', () => {
  let oidc: {
    preloadAuthWellKnownDocument: ReturnType<typeof vi.fn>;
    checkAuth: ReturnType<typeof vi.fn>;
    authorize: ReturnType<typeof vi.fn>;
    getAuthorizeUrl: ReturnType<typeof vi.fn>;
    isAuthenticated$: BehaviorSubject<{ isAuthenticated: boolean }>;
    getAccessToken: ReturnType<typeof vi.fn>;
    getAuthenticationResult: ReturnType<typeof vi.fn>;
  };

  let storage: {
    clear: ReturnType<typeof vi.fn>;
    clearTransaction: ReturnType<typeof vi.fn>;
    quarantine: ReturnType<typeof vi.fn>;
    isQuarantined: boolean;
    quarantine$: Subject<void>;
  };

  beforeEach(() => {
    window.history.replaceState(null, '', '/');

    oidc = {
      preloadAuthWellKnownDocument: vi.fn().mockReturnValue(of({})),
      checkAuth: vi
        .fn()
        .mockReturnValue(of({ isAuthenticated: true, accessToken: 'token-fittizio' })),
      getAuthorizeUrl: vi.fn().mockReturnValue(of('https://issuer.test/authorize')),
      authorize: vi.fn(),
      isAuthenticated$: new BehaviorSubject<{ isAuthenticated: boolean }>({
        isAuthenticated: false,
      }),
      getAccessToken: vi.fn().mockReturnValue(of('token-fittizio')),
      getAuthenticationResult: vi.fn().mockReturnValue(of({ expires_in: 300 })),
    };

    storage = {
      clear: vi.fn(),
      clearTransaction: vi.fn(),
      quarantine: vi.fn(),
      isQuarantined: false,
      quarantine$: new Subject<void>(),
    };

    TestBed.configureTestingModule({
      providers: [
        NewOidcFlowService,
        { provide: OIDC_NAVIGATE, useValue: vi.fn() },
        { provide: OidcSecurityService, useValue: oidc },
        { provide: AuthSecurityStorage, useValue: storage },
      ],
    });
  });

  it('pulisce una transazione abbandonata senza chiamare il provider', async () => {
    const flow = TestBed.inject(NewOidcFlowService);

    await flow.initialize();

    expect(storage.clearTransaction).toHaveBeenCalledOnce();
    expect(oidc.preloadAuthWellKnownDocument).not.toHaveBeenCalled();
    expect(oidc.checkAuth).not.toHaveBeenCalled();
    expect(flow.status).toBe('idle');
  });

  it('gestisce un callback riuscito e pulisce transazione e URL', async () => {
    window.history.replaceState(null, '', '/?code=codice-fittizio&state=stato-fittizio');

    const flow = TestBed.inject(NewOidcFlowService);
    await flow.initialize();

    expect(oidc.preloadAuthWellKnownDocument).toHaveBeenCalledOnce();
    expect(oidc.checkAuth).toHaveBeenCalledOnce();
    expect(storage.clearTransaction).toHaveBeenCalledOnce();
    expect(storage.clear).not.toHaveBeenCalled();
    expect(flow.status).toBe('authenticated');
    expect(window.location.search).toBe('');
  });

  it('rifiuta un callback non autenticato', async () => {
    window.history.replaceState(null, '', '/?error=access_denied&state=stato-fittizio');
    oidc.checkAuth.mockReturnValue(of({ isAuthenticated: false }));

    const flow = TestBed.inject(NewOidcFlowService);
    await flow.initialize();

    expect(storage.clear).toHaveBeenCalledOnce();
    expect(storage.clearTransaction).toHaveBeenCalledOnce();
    expect(flow.status).toBe('callback-error');
    expect(window.location.search).toBe('');
  });

  it('pulisce anche quando discovery fallisce', async () => {
    window.history.replaceState(null, '', '/?code=codice-fittizio');
    oidc.preloadAuthWellKnownDocument.mockReturnValue(
      throwError(() => new Error('errore-fittizio')),
    );

    const flow = TestBed.inject(NewOidcFlowService);
    await flow.initialize();

    expect(oidc.checkAuth).not.toHaveBeenCalled();
    expect(storage.clear).toHaveBeenCalledOnce();
    expect(storage.clearTransaction).toHaveBeenCalledOnce();
    expect(flow.status).toBe('callback-error');
    expect(window.location.search).toBe('');
  });

  it('pulisce lo stato precedente prima di avviare il login', async () => {
    const flow = TestBed.inject(NewOidcFlowService);

    await flow.startLogin();

    expect(storage.clear).toHaveBeenCalledOnce();
    expect(oidc.getAuthorizeUrl).toHaveBeenCalledOnce();
    expect(TestBed.inject(OIDC_NAVIGATE)).toHaveBeenCalledOnce();
  });

  it('rifiuta il callback e ripulisce l’URL se la pulizia della transazione fallisce', async () => {
    window.history.replaceState(null, '', '/?code=codice-fittizio&state=stato-fittizio');

    storage.clearTransaction.mockImplementation(() => {
      throw new Error('storage non disponibile');
    });

    const flow = TestBed.inject(NewOidcFlowService);

    await flow.initialize();

    expect(flow.status).toBe('callback-error');
    expect(storage.clear).toHaveBeenCalledOnce();
    expect(window.location.search).toBe('');
  });

  it('non avvia il login se lo storage non è disponibile', async () => {
    storage.clear.mockImplementation(() => {
      throw new Error('storage non disponibile');
    });

    const flow = TestBed.inject(NewOidcFlowService);

    await expect(flow.startLogin()).rejects.toThrow('Impossibile avviare il login OIDC');
    expect(flow.status).toBe('callback-error');
    expect(oidc.authorize).not.toHaveBeenCalled();
  });

  it('segnala errore se non può pulire una transazione abbandonata', async () => {
    storage.clearTransaction.mockImplementation(() => {
      throw new Error('storage non disponibile');
    });

    const flow = TestBed.inject(NewOidcFlowService);

    await flow.initialize();

    expect(flow.status).toBe('callback-error');
    expect(oidc.checkAuth).not.toHaveBeenCalled();
  });
  it('revoca la sessione quando la libreria segnala logout', async () => {
    window.history.replaceState(null, '', '/?code=codice-fittizio');
    const flow = TestBed.inject(NewOidcFlowService);
    await flow.initialize();
    expect(await firstValueFrom(flow.authenticated$)).toBe(true);
    expect(await flow.getAccessToken()).toBe('token-fittizio');
    oidc.isAuthenticated$.next({ isAuthenticated: false });
    expect(await firstValueFrom(flow.authenticated$)).toBe(false);
    expect(await flow.getAccessToken()).toBe('');
  });
  it('nega una lettura token in corso quando la sessione viene revocata', async () => {
    window.history.replaceState(null, '', '/?code=codice-fittizio');
    const result = new Subject<{ isAuthenticated: boolean; accessToken: string }>();
    const flow = TestBed.inject(NewOidcFlowService);
    await flow.initialize();
    oidc.checkAuth.mockReturnValue(result);
    const pending = flow.getAccessToken();
    oidc.isAuthenticated$.next({ isAuthenticated: false });
    result.next({ isAuthenticated: true, accessToken: 'token-fittizio' });
    expect(await pending).toBe('');
  });
  it('gestisce un errore asincrono di getAuthorizeUrl senza navigare', async () => {
    const result = new Subject<string>();
    oidc.getAuthorizeUrl.mockReturnValue(result);
    const flow = TestBed.inject(NewOidcFlowService);
    const pending = flow.startLogin();
    result.error(new Error('errore-fittizio'));
    await expect(pending).rejects.toThrow('Impossibile avviare il login OIDC');
    expect(storage.quarantine).toHaveBeenCalled();
    expect(TestBed.inject(OIDC_NAVIGATE)).not.toHaveBeenCalled();
    expect(flow.status).toBe('callback-error');
  });
  it('nega il token se checkAuth rileva scadenza', async () => {
    window.history.replaceState(null, '', '/?code=codice-fittizio');
    const flow = TestBed.inject(NewOidcFlowService);
    await flow.initialize();
    oidc.checkAuth.mockReturnValue(of({ isAuthenticated: false, accessToken: '' }));
    expect(await flow.getAccessToken()).toBe('');
    expect(await firstValueFrom(flow.authenticated$)).toBe(false);
  });
  it('rifiuta un secondo login durante il primo', async () => {
    const result = new Subject<string>();
    oidc.getAuthorizeUrl.mockReturnValue(result);
    const flow = TestBed.inject(NewOidcFlowService);
    const first = flow.startLogin();
    await expect(flow.startLogin()).rejects.toThrow('Operazione OIDC già in corso');
    result.next('https://issuer.test/authorize');
    await first;
    expect(TestBed.inject(OIDC_NAVIGATE)).toHaveBeenCalledOnce();
  });
  it.each([undefined, null, 0, -1, Number.NaN, Number.POSITIVE_INFINITY, '300'])(
    'nega il login per durata non valida %s',
    async (duration) => {
      window.history.replaceState(null, '', '/?code=codice-fittizio&state=stato-fittizio');
      oidc.getAuthenticationResult.mockReturnValue(of({ expires_in: duration }));
      const flow = TestBed.inject(NewOidcFlowService);
      await flow.initialize();
      expect(flow.status).toBe('callback-error');
      expect(await firstValueFrom(flow.authenticated$)).toBe(false);
      expect(storage.quarantine).toHaveBeenCalledOnce();
      expect(storage.clear).toHaveBeenCalledOnce();
      expect(window.location.search).toBe('');
      expect(await flow.getAccessToken()).toBe('');
    },
  );
  it('nega il login quando non può leggere il risultato di autenticazione', async () => {
    window.history.replaceState(null, '', '/?code=codice-fittizio');
    oidc.getAuthenticationResult.mockReturnValue(throwError(() => new Error('dato-fittizio')));
    const flow = TestBed.inject(NewOidcFlowService);
    await flow.initialize();
    expect(flow.status).toBe('callback-error');
    expect(storage.quarantine).toHaveBeenCalledOnce();
    expect(await firstValueFrom(flow.authenticated$)).toBe(false);
    expect(window.location.search).toBe('');
  });
  it('nega il callback se la sessione viene revocata durante la lettura della durata', async () => {
    window.history.replaceState(null, '', '/?code=codice-fittizio');
    const result = new Subject<{ expires_in: number }>();
    oidc.getAuthenticationResult.mockReturnValue(result);
    const flow = TestBed.inject(NewOidcFlowService);
    const pending = flow.initialize();
    await Promise.resolve();
    expect(oidc.getAuthenticationResult).toHaveBeenCalledOnce();
    oidc.isAuthenticated$.next({ isAuthenticated: false });
    result.next({ expires_in: 300 });
    await pending;
    expect(flow.status).toBe('callback-error');
    expect(await firstValueFrom(flow.authenticated$)).toBe(false);
    expect(await flow.getAccessToken()).toBe('');
  });
});
