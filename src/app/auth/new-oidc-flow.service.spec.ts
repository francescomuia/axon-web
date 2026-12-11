import { TestBed } from '@angular/core/testing';
import { OidcSecurityService } from 'angular-auth-oidc-client';
import { of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthSecurityStorage } from './auth-security-storage';
import { NewOidcFlowService } from './new-oidc-flow.service';

describe('NewOidcFlowService', () => {
  let oidc: {
    preloadAuthWellKnownDocument: ReturnType<typeof vi.fn>;
    checkAuth: ReturnType<typeof vi.fn>;
    authorize: ReturnType<typeof vi.fn>;
  };

  let storage: {
    clear: ReturnType<typeof vi.fn>;
    clearTransaction: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    window.history.replaceState(null, '', '/');

    oidc = {
      preloadAuthWellKnownDocument: vi.fn().mockReturnValue(of({})),
      checkAuth: vi.fn().mockReturnValue(of({ isAuthenticated: true })),
      authorize: vi.fn(),
    };

    storage = {
      clear: vi.fn(),
      clearTransaction: vi.fn(),
    };

    TestBed.configureTestingModule({
      providers: [
        NewOidcFlowService,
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

  it('pulisce lo stato precedente prima di avviare il login', () => {
    const flow = TestBed.inject(NewOidcFlowService);

    flow.startLogin();

    expect(storage.clear).toHaveBeenCalledOnce();
    expect(oidc.authorize).toHaveBeenCalledOnce();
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

  it('non avvia il login se lo storage non è disponibile', () => {
    storage.clear.mockImplementation(() => {
      throw new Error('storage non disponibile');
    });

    const flow = TestBed.inject(NewOidcFlowService);

    expect(() => flow.startLogin()).toThrow('Impossibile avviare il login OIDC');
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
});
