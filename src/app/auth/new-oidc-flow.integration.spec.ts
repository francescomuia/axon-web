import {
  HttpBackend,
  HttpErrorResponse,
  HttpRequest,
  HttpResponse,
  provideHttpClient,
  withInterceptors,
} from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import {
  AbstractSecurityStorage,
  LogLevel,
  OidcSecurityService,
  provideAuth,
} from 'angular-auth-oidc-client';
import {
  firstValueFrom,
  map,
  of,
  throwError,
  Subject,
  switchMap,
  Observable,
  catchError,
} from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHash, generateKeyPairSync, sign, webcrypto } from 'node:crypto';
import { inspect } from 'node:util';

import { AuthSecurityStorage } from './auth-security-storage';
import { noRefreshRetryInterceptor, RefreshRetryGate } from './no-refresh-retry.interceptor';
import { SplitStore } from './split-store.mjs';
import { IntegratedRefreshExperiment } from './refresh-integration.experimental';
import { RefreshCoordinator } from './refresh-coordinator.experimental';
import { RefreshSessionExperiment } from './refresh-session.experimental';
import { validatedRefreshExperiment } from './validated-refresh.experimental';
import {
  NewOidcFlowService,
  OIDC_NAVIGATE,
  EXPERIMENTAL_REFRESH,
  REFRESH_CLOCK,
} from './new-oidc-flow.service';

const issuer = 'http://issuer.test';
const state = 'stato-fittizio';
const nonce = 'nonce-fittizio';
const encoded = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
function issuerKeys() {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'test-key', alg: 'RS256', use: 'sig' };
  const now = Math.floor(Date.now() / 1000);
  const input = `${encoded({ alg: 'RS256', kid: 'test-key', typ: 'JWT' })}.${encoded({ iss: issuer, sub: 'utente-fittizio', aud: 'test', iat: now, exp: now + 300, nonce })}`;
  const idToken = `${input}.${sign('RSA-SHA256', Buffer.from(input), privateKey).toString('base64url')}`;
  return { jwk, idToken };
}

describe('NewOidcFlowService con libreria reale (caratterizzazione)', () => {
  it('blocca in rete il retry del refresh interno della libreria dopo errore', async () => {
    const { provideHttpClient, withInterceptors, HttpClient } =
      await import('@angular/common/http');
    const { noRefreshRetryInterceptor, RefreshRetryGate } =
      await import('./no-refresh-retry.interceptor');
    let calls = 0;
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([noRefreshRetryInterceptor])),
        {
          provide: HttpBackend,
          useValue: {
            handle: () => {
              calls++;
              return throwError(() => new Error('rete-down'));
            },
          },
        },
      ],
    });
    TestBed.inject(RefreshRetryGate).reset();
    const http = TestBed.inject(HttpClient);
    await firstValueFrom(
      http
        .post('/token', 'grant_type=refresh_token&refresh_token=fittizio')
        .pipe(catchError((e) => of(e))),
    );
    await expect(
      firstValueFrom(
        http
          .post('/token', 'grant_type=refresh_token&refresh_token=fittizio')
          .pipe(catchError((e) => of(e))),
      ),
    ).resolves.toBeInstanceOf(Error);
    expect(calls).toBe(1);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();
    window.history.replaceState(null, '', '/');
  });
  async function setup(
    wrongKey = false,
    refresh = false,
    delayed = false,
    missingExpiry = false,
    enabled = false,
    networkFailure = false,
  ) {
    let elapsed = 0;
    const setElapsed = (value: number) => {
      elapsed = value;
    };
    Object.defineProperty(window.crypto, 'subtle', { value: webcrypto.subtle, configurable: true });
    const issued = issuerKeys();
    const jwk = wrongKey ? issuerKeys().jwk : issued.jwk;
    const requests: string[] = [];
    const navigate = vi.fn();
    const refreshResponse = new Subject<HttpResponse<unknown>>();
    const refreshResponses = [refreshResponse];
    let refreshNumber = 0;
    let failDiscovery = false;
    const backend = {
      handle(req: HttpRequest<unknown>) {
        requests.push(`${req.method} ${req.url}`);
        let body: unknown;
        if (req.method === 'GET' && req.url === `${issuer}/.well-known/openid-configuration`) {
          if (failDiscovery)
            return throwError(
              () =>
                new HttpErrorResponse({
                  status: 0,
                  statusText: 'offline',
                  error: new ProgressEvent('error'),
                }),
            );
          body = {
            issuer,
            authorization_endpoint: `${issuer}/authorize`,
            token_endpoint: `${issuer}/token`,
            jwks_uri: `${issuer}/jwks`,
          };
        } else if (req.method === 'POST' && req.url === `${issuer}/token`) {
          const form = new URLSearchParams(req.body as string);
          if (form.get('grant_type') === 'refresh_token') {
            expect(form.get('refresh_token')).toBe(
              refreshNumber === 0 ? 'refresh-fittizio' : 'refresh-rinnovato-fittizio',
            );
            requests.push('refresh-observed');
            if (delayed) {
              const response =
                refreshResponses[refreshNumber] ?? new Subject<HttpResponse<unknown>>();
              refreshResponses[refreshNumber++] = response;
              return response;
            }
            return throwError(() =>
              networkFailure
                ? new HttpErrorResponse({
                    status: 0,
                    statusText: 'offline',
                    error: new ProgressEvent('error'),
                  })
                : new Error('refresh-fittizio-bloccato'),
            );
          }
          expect(form.get('code')).toBe('codice-fittizio');
          expect(form.get('code_verifier')).toBe('verifier-fittizio');
          body = {
            access_token: 'accesso-fittizio',
            id_token: issued.idToken,
            refresh_token: 'refresh-fittizio',
            token_type: 'Bearer',
            ...(missingExpiry ? {} : { expires_in: refresh && !delayed ? 1 : 300 }),
          };
        } else if (req.method === 'GET' && req.url === `${issuer}/jwks`) body = { keys: [jwk] };
        else return throwError(() => new Error('Richiesta non prevista'));
        return of(new HttpResponse({ status: 200, body, url: req.url }));
      },
    };
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([noRefreshRetryInterceptor])),
        { provide: RefreshRetryGate, useFactory: () => new RefreshRetryGate() },
        { provide: HttpBackend, useValue: backend },
        provideAuth({
          config: {
            configId: 'test',
            authority: issuer,
            redirectUrl: window.location.origin + '/',
            clientId: 'test',
            responseType: 'code',
            scope: 'openid',
            logLevel: LogLevel.None,
            triggerAuthorizationResultEvent: true,
            autoUserInfo: false,
            silentRenew: false,
            useRefreshToken: refresh,
            tokenRefreshInSeconds: 1,
            refreshTokenRetryInSeconds: 0,
          },
        }),
        AuthSecurityStorage,
        { provide: AbstractSecurityStorage, useExisting: AuthSecurityStorage },
        NewOidcFlowService,
        { provide: EXPERIMENTAL_REFRESH, useValue: enabled },
        {
          provide: REFRESH_CLOCK,
          useValue: () => ({ wallMs: 1_700_000_000_000 + elapsed, monotonicMs: 1000 + elapsed }),
        },
        { provide: OIDC_NAVIGATE, useValue: navigate },
      ],
    });
    const storage = TestBed.inject(AuthSecurityStorage);
    const oidc = TestBed.inject(OidcSecurityService);
    const flow = TestBed.inject(NewOidcFlowService);
    storage.write(
      'test',
      JSON.stringify({
        authStateControl: state,
        authNonce: nonce,
        codeVerifier: 'verifier-fittizio',
        storageCodeFlowInProgress: true,
      }),
    );
    window.history.replaceState(null, '', `/?code=codice-fittizio&state=${state}`);
    return {
      storage,
      oidc,
      flow,
      requests,
      navigate,
      refreshResponse,
      refreshResponses,
      setElapsed,
      failDiscoveryNow: () => {
        failDiscovery = true;
      },
    };
  }
  it('libreria reale: discovery offline durante refresh non ritenta il GET', async () => {
    const { flow, oidc, requests, failDiscoveryNow } = await setup(false, true);
    const retryGate = TestBed.inject(RefreshRetryGate);
    await flow.initialize();
    failDiscoveryNow();
    await firstValueFrom(
      oidc.forceRefreshSession(undefined, 'test').pipe(catchError((error) => of(error))),
    );
    await new Promise((resolve) => setTimeout(resolve, 40));
    const discoveryCalls = requests.filter(
      (item) => item === `GET ${issuer}/.well-known/openid-configuration`,
    ).length;
    expect(discoveryCalls).toBe(2); // bootstrap + un solo GET nel tentativo refresh
    expect(retryGate.rejectedDiscoveryRetries).toBe(2); // la libreria tenta due retry, entrambi bloccati prima del backend
    expect(requests.filter((item) => item === 'refresh-observed')).toHaveLength(0);
    expect(requests.filter((item) => item === `POST ${issuer}/token`)).toHaveLength(1); // solo code exchange
  });
  it('libreria reale: errore rete refresh non invia il retry interno al backend', async () => {
    const { flow, oidc, requests } = await setup(false, true, false, false, false, true);
    const retryGate = TestBed.inject(RefreshRetryGate);
    await flow.initialize();
    await firstValueFrom(
      oidc.forceRefreshSession(undefined, 'test').pipe(catchError((error) => of(error))),
    );
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(requests.filter((item) => item === 'refresh-observed')).toHaveLength(1);
    expect(retryGate.rejectedRetries).toBe(1);
    expect(requests.filter((item) => item === `POST ${issuer}/token`)).toHaveLength(2); // code exchange + one refresh
    expect(await flow.getAccessToken()).toBe('');
  });
  it('accetta il callback firmato e pulisce transazione e URL', async () => {
    const { storage, oidc, flow, requests } = await setup();
    await flow.initialize();
    expect(await firstValueFrom(flow.authenticated$)).toBe(true);
    expect(await flow.getAccessToken()).toBe('accesso-fittizio');
    expect(flow.status).toBe('authenticated');
    expect((await firstValueFrom(oidc.isAuthenticated$)).isAuthenticated).toBe(true);
    expect(await firstValueFrom(oidc.getAccessToken('test'))).toBe('accesso-fittizio');
    expect(window.location.search).toBe('');
    expect(sessionStorage.getItem('axon.oidc.split-transaction.test')).toBeNull();
    expect(requests).toContain(`GET ${issuer}/jwks`);
    expect(storage.read('test')).not.toBeNull();
    expect(await firstValueFrom(oidc.getRefreshToken('test'))).toBe('refresh-fittizio');
  });
  it('rifiuta una chiave JWKS diversa', async () => {
    const { oidc, flow, requests } = await setup(true);
    await flow.initialize();
    expect(requests).toContain(`POST ${issuer}/token`);
    expect(requests).toContain(`GET ${issuer}/jwks`);
    expect(flow.status).toBe('callback-error');
    expect((await firstValueFrom(oidc.isAuthenticated$)).isAuthenticated).toBe(false);
    expect(await firstValueFrom(oidc.getAccessToken('test'))).toBe('');
    expect(window.location.search).toBe('');
  });
  it('caratterizza lo stato non invalidato quando la pulizia fallisce', async () => {
    const { storage, oidc, flow, requests } = await setup();
    const emissions: boolean[] = [];
    const subscription = flow.authenticated$.subscribe((value) => emissions.push(value));
    vi.spyOn(storage, 'clearTransaction').mockImplementation(() => {
      throw new Error('errore-fittizio');
    });
    await flow.initialize();
    expect(emissions).not.toContain(true);
    expect(await firstValueFrom(flow.authenticated$)).toBe(false);
    expect(await flow.getAccessToken()).toBe('');
    subscription.unsubscribe();
    expect(flow.status).toBe('callback-error');
    expect(requests).toContain(`POST ${issuer}/token`);
    expect(requests).toContain(`GET ${issuer}/jwks`);
    expect(window.location.search).toBe('');
    expect(await firstValueFrom(oidc.getAccessToken('test'))).toBe('');
    expect(await firstValueFrom(oidc.isAuthenticated('test'))).toBe(false);
    expect(await firstValueFrom(oidc.getIdToken('test'))).toBe('');
    expect(await firstValueFrom(oidc.getRefreshToken('test'))).toBe('');
    // Comportamento problematico attuale, NON un criterio di sicurezza superato.
    expect((await firstValueFrom(oidc.isAuthenticated$)).isAuthenticated).toBe(true);
  });
  it('non avvia refresh disabilitato quando entrambe le operazioni di pulizia falliscono', async () => {
    const { storage, flow, requests } = await setup(false, true);
    // Simulazioni intenzionali: clear non viene eseguito e i token restano in memoria.
    vi.spyOn(storage, 'clearTransaction').mockImplementation(() => {
      throw new Error('errore-fittizio');
    });
    vi.spyOn(storage, 'clear').mockImplementation(() => {
      throw new Error('errore-fittizio');
    });
    await flow.initialize();
    expect(flow.status).toBe('callback-error');
    expect(storage.isQuarantined).toBe(true);
    expect(await firstValueFrom(flow.authenticated$)).toBe(false);
    expect(await flow.getAccessToken()).toBe('');
    await new Promise((resolve) => setTimeout(resolve, 3500));
    expect(requests).not.toContain('refresh-observed');
  }, 8000);

  it('gestisce un errore persistente di removeItem con refresh disabilitato', async () => {
    const { storage, oidc, flow, requests } = await setup(false, true);
    const original = storage.clearTransaction.bind(storage);
    const nativeRemove = Storage.prototype.removeItem;

    let failure = false;
    let failedRemovals = 0;

    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(function (
      this: Storage,
      key: string,
    ) {
      if (failure && key.startsWith('axon.oidc.split-transaction.')) {
        failedRemovals++;
        throw new DOMException('storage-fittizio', 'SecurityError');
      }

      nativeRemove.call(this, key);
    });

    vi.spyOn(storage, 'clearTransaction').mockImplementation(() => {
      // La chiave fittizia assicura che la pulizia invochi removeItem.
      sessionStorage.setItem(
        'axon.oidc.split-transaction.test',
        JSON.stringify({ authStateControl: state }),
      );

      failure = true;
      original();
    });

    await flow.initialize();

    expect(flow.status).toBe('callback-error');
    expect(failedRemovals).toBeGreaterThanOrEqual(2);
    expect(window.location.search).toBe('');
    expect((await firstValueFrom(oidc.isAuthenticated$)).isAuthenticated).toBe(true);
    expect(await firstValueFrom(oidc.getAccessToken('test'))).toBe('');
    expect(await firstValueFrom(oidc.getRefreshToken('test'))).toBe('');

    await new Promise((resolve) => setTimeout(resolve, 3500));

    expect(requests).not.toContain('refresh-observed');
  }, 8000);
  it('genera URL con PKCE usando servizio e storage reali', async () => {
    const { flow, storage, navigate } = await setup();
    await flow.startLogin();
    expect(navigate).toHaveBeenCalledOnce();
    const url = new URL(navigate.mock.calls[0][0]);
    const transaction = JSON.parse(storage.read('test')!);
    expect(url.searchParams.get('state')).toBe(transaction.authStateControl);
    expect(url.searchParams.get('nonce')).toBe(transaction.authNonce);
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('code_challenge')).toBe(
      createHash('sha256').update(transaction.codeVerifier).digest('base64url'),
    );
    const persisted = sessionStorage.getItem('axon.oidc.split-transaction.test')!;
    expect(persisted).not.toContain('accesso-fittizio');
    expect(persisted).not.toContain('refresh-fittizio');
  });
  it('nega il token scaduto al controllo successivo senza refresh automatico', async () => {
    const { flow, requests } = await setup(false, true);
    await flow.initialize();
    expect(flow.status).toBe('authenticated');
    await new Promise((resolve) => setTimeout(resolve, 2500));
    expect(await flow.getAccessToken()).toBe('');
    expect(await firstValueFrom(flow.authenticated$)).toBe(false);
    expect(requests).not.toContain('refresh-observed');
  }, 8000);
  it('gestisce callback error senza token, persistenza o dati sensibili in console', async () => {
    const { flow, requests, storage } = await setup();
    const spies = [
      vi.spyOn(console, 'log'),
      vi.spyOn(console, 'warn'),
      vi.spyOn(console, 'error'),
      vi.spyOn(console, 'debug'),
    ];
    window.history.replaceState(
      null,
      '',
      `/?error=access_denied&error_description=descrizione-fittizia&state=${state}`,
    );
    await flow.initialize();
    expect(flow.status).toBe('callback-error');
    expect(await firstValueFrom(flow.authenticated$)).toBe(false);
    expect(await flow.getAccessToken()).toBe('');
    expect(storage.isQuarantined).toBe(true);
    expect(sessionStorage.getItem('axon.oidc.split-transaction.test')).toBeNull();
    expect(window.location.search).toBe('');
    expect(requests).not.toContain(`POST ${issuer}/token`);
    const logs = spies
      .flatMap((spy) => spy.mock.calls)
      .map((args) => inspect(args, { depth: Infinity, maxStringLength: null }))
      .join(' ');
    for (const value of [
      nonce,
      state,
      'verifier-fittizio',
      'descrizione-fittizia',
      'accesso-fittizio',
      'refresh-fittizio',
    ])
      expect(logs).not.toContain(value);
    expect(JSON.stringify(localStorage)).not.toContain('accesso-fittizio');
    expect(JSON.stringify(sessionStorage)).not.toContain('accesso-fittizio');
  });
  it('pulisce una transazione abbandonata senza richieste o cancellare altri dati', async () => {
    const { flow, storage, requests } = await setup();
    const other = 'dato-non-oidc-test';
    sessionStorage.setItem(other, 'preservato');
    window.history.replaceState(null, '', '/');
    await flow.initialize();
    expect(flow.status).toBe('idle');
    expect(await firstValueFrom(flow.authenticated$)).toBe(false);
    expect(storage.isQuarantined).toBe(false);
    expect(sessionStorage.getItem('axon.oidc.split-transaction.test')).toBeNull();
    expect(sessionStorage.getItem(other)).toBe('preservato');
    expect(requests).toEqual([]);
    sessionStorage.removeItem(other);
  });
  it('rifiuta nonce diverso senza mostrare i valori in console', async () => {
    const { flow, storage } = await setup();
    storage.write(
      'test',
      JSON.stringify({
        authStateControl: state,
        authNonce: 'nonce-diverso-fittizio',
        codeVerifier: 'verifier-fittizio',
        storageCodeFlowInProgress: true,
      }),
    );
    const spies = [
      vi.spyOn(console, 'log'),
      vi.spyOn(console, 'warn'),
      vi.spyOn(console, 'error'),
      vi.spyOn(console, 'debug'),
    ];
    await flow.initialize();
    expect(flow.status).toBe('callback-error');
    expect(await firstValueFrom(flow.authenticated$)).toBe(false);
    expect(await flow.getAccessToken()).toBe('');
    expect(sessionStorage.getItem('axon.oidc.split-transaction.test')).toBeNull();
    expect(window.location.search).toBe('');
    const logs = spies
      .flatMap((spy) => spy.mock.calls)
      .map((args) => inspect(args, { depth: Infinity, maxStringLength: null }))
      .join(' ');
    for (const value of [
      nonce,
      'nonce-diverso-fittizio',
      state,
      'verifier-fittizio',
      'accesso-fittizio',
      'refresh-fittizio',
    ])
      expect(logs).not.toContain(value);
  });
  it('rifiuta state diverso prima dello scambio del codice', async () => {
    const { flow, requests } = await setup();
    window.history.replaceState(null, '', '/?code=codice-fittizio&state=stato-diverso-fittizio');
    await flow.initialize();
    expect(flow.status).toBe('callback-error');
    expect(await firstValueFrom(flow.authenticated$)).toBe(false);
    expect(await flow.getAccessToken()).toBe('');
    expect(requests).not.toContain(`POST ${issuer}/token`);
    expect(sessionStorage.getItem('axon.oidc.split-transaction.test')).toBeNull();
    expect(window.location.search).toBe('');
  });
  it('non naviga e non ripiega su localStorage se sessionStorage rifiuta la scrittura', async () => {
    const { flow, storage, navigate, requests } = await setup();
    const localBefore = { ...localStorage };
    const nativeSet = Storage.prototype.setItem;
    let failures = 0;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      if (this === sessionStorage && key.startsWith('axon.oidc.split-transaction.')) {
        failures++;
        throw new DOMException('storage-fittizio', 'SecurityError');
      }
      nativeSet.call(this, key, value);
    });
    await expect(flow.startLogin()).rejects.toThrow('Impossibile avviare il login OIDC');
    expect(failures).toBeGreaterThan(0);
    expect(requests).toContain(`GET ${issuer}/.well-known/openid-configuration`);
    expect(navigate).not.toHaveBeenCalled();
    expect(storage.isQuarantined).toBe(true);
    expect(flow.status).toBe('callback-error');
    expect(await firstValueFrom(flow.authenticated$)).toBe(false);
    expect(await flow.getAccessToken()).toBe('');
    expect({ ...localStorage }).toEqual(localBefore);
    expect(sessionStorage.getItem('axon.oidc.split-transaction.test')).toBeNull();
  });
  it('rifiuta il callback se la lettura della transazione fallisce', async () => {
    const { flow, storage, requests } = await setup();
    const nativeGet = Storage.prototype.getItem;
    let failures = 0;
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (
      this: Storage,
      key: string,
    ) {
      if (this === sessionStorage && key.startsWith('axon.oidc.split-transaction.')) {
        failures++;
        throw new DOMException('storage-fittizio', 'SecurityError');
      }
      return nativeGet.call(this, key);
    });
    await flow.initialize();
    expect(failures).toBeGreaterThan(0);
    expect(flow.status).toBe('callback-error');
    expect(storage.isQuarantined).toBe(true);
    expect(await firstValueFrom(flow.authenticated$)).toBe(false);
    expect(await flow.getAccessToken()).toBe('');
    expect(window.location.search).toBe('');
    expect(requests).not.toContain(`POST ${issuer}/token`);
    getItem.mockRestore();
    expect(sessionStorage.getItem('axon.oidc.split-transaction.test')).toBeNull();
  });
  it('caratterizza risposta refresh tardiva con quarantena dello storage reale', async () => {
    const { flow, oidc, storage, requests, refreshResponse } = await setup(false, true, true);
    await flow.initialize();
    expect(await flow.getAccessToken()).toBe('accesso-fittizio');
    const pending = firstValueFrom(oidc.forceRefreshSession(undefined, 'test')).then(
      () => 'successo',
      () => 'errore',
    );
    expect(requests).toContain('refresh-observed');
    storage.quarantine();
    refreshResponse.next(
      new HttpResponse({
        status: 200,
        url: `${issuer}/token`,
        body: {
          access_token: 'accesso-tardivo-fittizio',
          refresh_token: 'refresh-tardivo-fittizio',
          token_type: 'Bearer',
          expires_in: 300,
        },
      }),
    );
    refreshResponse.complete();
    expect(await pending).toBe('errore');
    expect(storage.isQuarantined).toBe(true);
    expect(await firstValueFrom(flow.authenticated$)).toBe(false);
    expect(flow.status).toBe('callback-error');
    expect(await flow.getAccessToken()).toBe('');
    expect(await firstValueFrom(oidc.getAccessToken('test'))).toBe('');
    expect(await firstValueFrom(oidc.getRefreshToken('test'))).toBe('');
  });
  it('caratterizza errore in unsubscribe dopo quarantena, senza applicare risposta tardiva', async () => {
    const { flow, oidc, storage, requests, refreshResponse } = await setup(false, true, true);
    await flow.initialize();
    expect(await flow.getAccessToken()).toBe('accesso-fittizio');
    let emitted = false;
    const subscription = oidc.forceRefreshSession(undefined, 'test').subscribe({
      next: () => {
        emitted = true;
      },
    });
    expect(requests).toContain('refresh-observed');
    storage.quarantine();
    // Caratterizzazione di un errore reale di teardown, non un criterio di sicurezza superato.
    expect(() => subscription.unsubscribe()).toThrow('Storage OIDC non disponibile');
    refreshResponse.next(
      new HttpResponse({
        status: 200,
        url: `${issuer}/token`,
        body: {
          access_token: 'accesso-tardivo-fittizio',
          refresh_token: 'refresh-tardivo-fittizio',
          token_type: 'Bearer',
          expires_in: 300,
        },
      }),
    );
    refreshResponse.complete();
    expect(emitted).toBe(false);
    expect(storage.isQuarantined).toBe(true);
    expect(await firstValueFrom(flow.authenticated$)).toBe(false);
    expect(flow.status).toBe('callback-error');
    expect(await flow.getAccessToken()).toBe('');
    expect(await firstValueFrom(oidc.getAccessToken('test'))).toBe('');
    expect(await firstValueFrom(oidc.getRefreshToken('test'))).toBe('');
  });
  it('nega la risposta tardiva anche quando la rimozione persistente fallisce', async () => {
    const { flow, oidc, storage, requests, refreshResponse } = await setup(false, true, true);
    await flow.initialize();
    expect(await flow.getAccessToken()).toBe('accesso-fittizio');
    const pending = firstValueFrom(oidc.forceRefreshSession(undefined, 'test')).then(
      () => 'successo',
      () => 'errore',
    );
    expect(requests).toContain('refresh-observed');
    sessionStorage.setItem(
      'axon.oidc.split-transaction.test',
      JSON.stringify({ authStateControl: state }),
    );
    const remove = vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new DOMException('storage-fittizio', 'SecurityError');
    });
    storage.quarantine();
    expect(() => storage.clear()).toThrow();
    refreshResponse.next(
      new HttpResponse({
        status: 200,
        url: `${issuer}/token`,
        body: {
          access_token: 'accesso-tardivo-fittizio',
          refresh_token: 'refresh-tardivo-fittizio',
          token_type: 'Bearer',
          expires_in: 300,
        },
      }),
    );
    refreshResponse.complete();
    expect(await pending).toBe('errore');
    expect(await flow.getAccessToken()).toBe('');
    expect(await firstValueFrom(oidc.getAccessToken('test'))).toBe('');
    expect(await firstValueFrom(oidc.getRefreshToken('test'))).toBe('');
    expect(sessionStorage.getItem('axon.oidc.split-transaction.test')).not.toBeNull();
    remove.mockRestore();
  });
  it('caratterizza unsubscribe prima della quarantena con risposta tardiva', async () => {
    const { flow, oidc, storage, requests, refreshResponse } = await setup(false, true, true);
    await flow.initialize();
    expect(await flow.getAccessToken()).toBe('accesso-fittizio');
    let emitted = false;
    const subscription = oidc.forceRefreshSession(undefined, 'test').subscribe({
      next: () => {
        emitted = true;
      },
    });
    expect(requests).toContain('refresh-observed');
    expect(() => subscription.unsubscribe()).not.toThrow();
    storage.quarantine();
    refreshResponse.next(
      new HttpResponse({
        status: 200,
        url: `${issuer}/token`,
        body: {
          access_token: 'accesso-tardivo-fittizio',
          refresh_token: 'refresh-tardivo-fittizio',
          token_type: 'Bearer',
          expires_in: 300,
        },
      }),
    );
    refreshResponse.complete();
    expect(emitted).toBe(false);
    expect(await flow.getAccessToken()).toBe('');
    expect(await firstValueFrom(oidc.getAccessToken('test'))).toBe('');
    expect(await firstValueFrom(oidc.getRefreshToken('test'))).toBe('');
  });
  it('coordinatore sperimentale: revoca risolve chiamanti e ignora risposta tardiva', async () => {
    const { flow, oidc, storage, requests, refreshResponse } = await setup(false, true, true);
    await flow.initialize();
    expect(await flow.getAccessToken()).toBe('accesso-fittizio');
    const quarantine = vi.fn(() => storage.quarantine());
    const start = vi.fn(() =>
      oidc.forceRefreshSession(undefined, 'test').pipe(map((result) => result.isAuthenticated)),
    );
    const coordinator = new RefreshCoordinator(start, quarantine, 1000);
    const first = coordinator.refresh();
    const second = coordinator.refresh();
    expect(first).toBe(second);
    expect(requests.filter((item) => item === 'refresh-observed')).toHaveLength(1);
    coordinator.revoke();
    expect(await first).toBe(false);
    expect(await second).toBe(false);
    expect(quarantine).toHaveBeenCalledOnce();
    refreshResponse.next(
      new HttpResponse({
        status: 200,
        url: `${issuer}/token`,
        body: {
          access_token: 'accesso-tardivo-fittizio',
          refresh_token: 'refresh-tardivo-fittizio',
          token_type: 'Bearer',
          expires_in: 300,
        },
      }),
    );
    refreshResponse.complete();
    expect(await flow.getAccessToken()).toBe('');
    expect(await firstValueFrom(oidc.getRefreshToken('test'))).toBe('');
    expect(await coordinator.refresh()).toBe(false);
    expect(start).toHaveBeenCalledOnce();
  });
  it('coordinatore sperimentale: teardown in errore non impedisce revoca e risposta ai chiamanti', async () => {
    const { flow, oidc, storage, requests, refreshResponse } = await setup(false, true, true);
    await flow.initialize();
    const coordinator = new RefreshCoordinator(
      () =>
        oidc.forceRefreshSession(undefined, 'test').pipe(map((result) => result.isAuthenticated)),
      () => storage.quarantine(),
      1000,
    );
    const pending = coordinator.refresh();
    expect(requests).toContain('refresh-observed');
    storage.quarantine();
    coordinator.revoke();
    expect(await pending).toBe(false);
    expect(coordinator.cleanupFailed).toBe(true);
    expect(coordinator.isActive).toBe(false);
    refreshResponse.next(
      new HttpResponse({
        status: 200,
        url: `${issuer}/token`,
        body: {
          access_token: 'accesso-tardivo-fittizio',
          refresh_token: 'refresh-tardivo-fittizio',
          token_type: 'Bearer',
          expires_in: 300,
        },
      }),
    );
    refreshResponse.complete();
    expect(await flow.getAccessToken()).toBe('');
    expect(await firstValueFrom(oidc.getRefreshToken('test'))).toBe('');
  });
  it('coordinatore sperimentale: refresh esplicito con risposta fittizia positiva', async () => {
    const { flow, oidc, storage, requests, refreshResponse } = await setup(false, true, true);
    await flow.initialize();
    const coordinator = new RefreshCoordinator(
      () =>
        oidc.forceRefreshSession(undefined, 'test').pipe(map((result) => result.isAuthenticated)),
      () => storage.quarantine(),
      1000,
    );
    const pending = coordinator.refresh();
    expect(requests).toContain('refresh-observed');
    refreshResponse.next(
      new HttpResponse({
        status: 200,
        url: `${issuer}/token`,
        body: {
          access_token: 'accesso-nuovo-fittizio',
          refresh_token: 'refresh-nuovo-fittizio',
          token_type: 'Bearer',
          expires_in: 300,
        },
      }),
    );
    refreshResponse.complete();
    expect(await pending).toBe(true);
    expect(coordinator.isActive).toBe(true);
    expect(storage.isQuarantined).toBe(false);
    expect(await flow.getAccessToken()).toBe('accesso-nuovo-fittizio');
    expect(await firstValueFrom(oidc.getRefreshToken('test'))).toBe('refresh-nuovo-fittizio');
  });
  it('sessione sperimentale nega il token durante refresh e concede il nuovo dopo successo', async () => {
    const { flow, oidc, storage, requests, refreshResponse } = await setup(false, true, true);
    await flow.initialize();
    const coordinator = new RefreshCoordinator(
      () =>
        oidc.forceRefreshSession(undefined, 'test').pipe(map((result) => result.isAuthenticated)),
      () => storage.quarantine(),
      1000,
    );
    const session = new RefreshSessionExperiment(coordinator, () => flow.getAccessToken());
    expect(await session.getAccessToken()).toBe('accesso-fittizio');
    const pending = session.refresh();
    expect(requests).toContain('refresh-observed');
    expect(await session.getAccessToken()).toBe('');
    refreshResponse.next(
      new HttpResponse({
        status: 200,
        url: `${issuer}/token`,
        body: {
          access_token: 'accesso-nuovo-fittizio',
          refresh_token: 'refresh-nuovo-fittizio',
          token_type: 'Bearer',
          expires_in: 300,
        },
      }),
    );
    refreshResponse.complete();
    expect(await pending).toBe(true);
    expect(await session.getAccessToken()).toBe('accesso-nuovo-fittizio');
    expect(await firstValueFrom(oidc.getRefreshToken('test'))).toBe('refresh-nuovo-fittizio');
  });
  it('sessione sperimentale nega token e retry dopo errore sul refresh', async () => {
    const { flow, oidc, storage, requests, refreshResponse } = await setup(false, true, true);
    await flow.initialize();
    const coordinator = new RefreshCoordinator(
      () =>
        oidc.forceRefreshSession(undefined, 'test').pipe(map((result) => result.isAuthenticated)),
      () => storage.quarantine(),
      1000,
    );
    const session = new RefreshSessionExperiment(coordinator, () => flow.getAccessToken());
    const pending = session.refresh();
    expect(requests).toContain('refresh-observed');
    refreshResponse.error(new Error('errore-fittizio'));
    expect(await pending).toBe(false);
    expect(storage.isQuarantined).toBe(true);
    expect(await session.getAccessToken()).toBe('');
    expect(await session.refresh()).toBe(false);
    expect(requests.filter((value) => value === 'refresh-observed')).toHaveLength(1);
  });
  it('caratterizza la durata pubblica e la scadenza interna dopo refresh esplicito', async () => {
    const { flow, oidc, storage, requests, refreshResponse } = await setup(false, true, true);
    await flow.initialize();
    const initial = await firstValueFrom(oidc.getAuthenticationResult('test'));
    expect(initial?.expires_in).toBe(300);
    const start = Date.now();
    const pending = firstValueFrom(oidc.forceRefreshSession(undefined, 'test'));
    expect(requests).toContain('refresh-observed');
    refreshResponse.next(
      new HttpResponse({
        status: 200,
        url: `${issuer}/token`,
        body: {
          access_token: 'accesso-nuovo-fittizio',
          refresh_token: 'refresh-nuovo-fittizio',
          token_type: 'Bearer',
          expires_in: 60,
        },
      }),
    );
    refreshResponse.complete();
    expect((await pending).isAuthenticated).toBe(true);
    const end = Date.now();
    const updated = await firstValueFrom(oidc.getAuthenticationResult('test'));
    expect(updated?.expires_in).toBe(60);
    // Il campo sottostante non è API pubblica: questo è solo un test di caratterizzazione.
    const state = JSON.parse(storage.read('test')!);
    expect(state.access_token_expires_at).toBeGreaterThanOrEqual(start - 1000 + 60000);
    expect(state.access_token_expires_at).toBeLessThanOrEqual(end + 60000);
    expect(await flow.getAccessToken()).toBe('accesso-nuovo-fittizio');
  });
  it('caratterizza refresh senza expires_in: la scadenza interna precedente non viene aggiornata', async () => {
    const { flow, oidc, storage, requests, refreshResponse } = await setup(false, true, true);
    await flow.initialize();
    const previous = JSON.parse(storage.read('test')!).access_token_expires_at;
    expect(typeof previous).toBe('number');
    const pending = firstValueFrom(oidc.forceRefreshSession(undefined, 'test'));
    expect(requests).toContain('refresh-observed');
    refreshResponse.next(
      new HttpResponse({
        status: 200,
        url: `${issuer}/token`,
        body: {
          access_token: 'accesso-nuovo-fittizio',
          refresh_token: 'refresh-nuovo-fittizio',
          token_type: 'Bearer',
        },
      }),
    );
    refreshResponse.complete();
    expect((await pending).isAuthenticated).toBe(true);
    expect(
      (await firstValueFrom(oidc.getAuthenticationResult('test')))?.expires_in,
    ).toBeUndefined();
    expect(JSON.parse(storage.read('test')!).access_token_expires_at).toBe(previous);
  });
  it('nega il callback firmato se il token endpoint omette la durata', async () => {
    const { flow, oidc, storage, requests } = await setup(false, false, false, true);
    const emissions: boolean[] = [];
    const subscription = flow.authenticated$.subscribe((value) => emissions.push(value));
    await flow.initialize();
    expect(requests).toContain(`POST ${issuer}/token`);
    expect(requests).toContain(`GET ${issuer}/jwks`);
    expect(flow.status).toBe('callback-error');
    expect(emissions).not.toContain(true);
    expect(await flow.getAccessToken()).toBe('');
    expect(storage.isQuarantined).toBe(true);
    expect(await firstValueFrom(oidc.getAccessToken('test'))).toBe('');
    expect(await firstValueFrom(oidc.getRefreshToken('test'))).toBe('');
    expect(sessionStorage.getItem('axon.oidc.split-transaction.test')).toBeNull();
    expect(window.location.search).toBe('');
    subscription.unsubscribe();
  });
  it.each([undefined, 60])(
    'refresh sperimentale controlla la durata nel risultato reale: %s',
    async (expires) => {
      const { flow, oidc, storage, requests, refreshResponse } = await setup(false, true, true);
      await flow.initialize();
      const coordinator = new RefreshCoordinator(
        () =>
          validatedRefreshExperiment(
            () =>
              oidc
                .forceRefreshSession(undefined, 'test')
                .pipe(map((result) => result.isAuthenticated)),
            () => oidc.getAuthenticationResult('test'),
          ),
        () => storage.quarantine(),
        1000,
      );
      const session = new RefreshSessionExperiment(coordinator, () => flow.getAccessToken());
      const pending = session.refresh();
      expect(requests).toContain('refresh-observed');
      refreshResponse.next(
        new HttpResponse({
          status: 200,
          url: `${issuer}/token`,
          body: {
            access_token: 'accesso-nuovo-fittizio',
            refresh_token: 'refresh-nuovo-fittizio',
            token_type: 'Bearer',
            ...(expires === undefined ? {} : { expires_in: expires }),
          },
        }),
      );
      refreshResponse.complete();
      const accepted = expires !== undefined;
      expect(await pending).toBe(accepted);
      expect(storage.isQuarantined).toBe(!accepted);
      expect(await session.getAccessToken()).toBe(accepted ? 'accesso-nuovo-fittizio' : '');
      if (!accepted) {
        expect(await session.refresh()).toBe(false);
        expect(requests.filter((value) => value === 'refresh-observed')).toHaveLength(1);
      }
    },
  );
  it('composizione sperimentale con libreria reale nega letture durante refresh e accetta durata nuova', async () => {
    const { flow, oidc, storage, requests, refreshResponse } = await setup(false, true, true);
    await flow.initialize();
    let elapsed = 0;
    const anchor = { wallMs: 1_700_000_000_000, monotonicMs: 1000 };
    const now = () => ({
      wallMs: anchor.wallMs + elapsed,
      monotonicMs: anchor.monotonicMs + elapsed,
    });
    const quarantine = vi.fn(() => storage.quarantine());
    const refresh = vi.fn(() =>
      oidc.forceRefreshSession(undefined, 'test').pipe(
        switchMap((result) =>
          result.isAuthenticated ? oidc.getAuthenticationResult('test') : of(null),
        ),
        map((result) => result?.expires_in),
      ),
    );
    const session = new IntegratedRefreshExperiment(
      now,
      refresh,
      () => flow.getAccessToken(),
      quarantine,
      1000,
    );
    session.start(300, anchor);
    expect(await session.getAccessToken()).toBe('accesso-fittizio');
    elapsed = 270_000;
    session.recheck();
    expect(requests).toContain('refresh-observed');
    expect(await session.getAccessToken()).toBe('');
    refreshResponse.next(
      new HttpResponse({
        status: 200,
        url: `${issuer}/token`,
        body: {
          access_token: 'accesso-rinnovato-fittizio',
          refresh_token: 'refresh-rinnovato-fittizio',
          token_type: 'Bearer',
          expires_in: 300,
        },
      }),
    );
    refreshResponse.complete();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(await session.getAccessToken()).toBe('accesso-rinnovato-fittizio');
    expect(refresh).toHaveBeenCalledOnce();
    expect(quarantine).not.toHaveBeenCalled();
    session.revoke();
  });
  it('composizione con libreria reale: revoca durante refresh ignora risposta tardiva', async () => {
    const { flow, oidc, storage, refreshResponse } = await setup(false, true, true);
    await flow.initialize();
    let elapsed = 0;
    const anchor = { wallMs: 1_700_000_000_000, monotonicMs: 1000 };
    const now = () => ({
      wallMs: anchor.wallMs + elapsed,
      monotonicMs: anchor.monotonicMs + elapsed,
    });
    const refresh = vi.fn(() =>
      oidc.forceRefreshSession(undefined, 'test').pipe(
        switchMap((result) =>
          result.isAuthenticated ? oidc.getAuthenticationResult('test') : of(null),
        ),
        map((result) => result?.expires_in),
      ),
    );
    const session = new IntegratedRefreshExperiment(
      now,
      refresh,
      () => flow.getAccessToken(),
      () => storage.quarantine(),
      1000,
    );
    session.start(300, anchor);
    elapsed = 270_000;
    session.recheck();
    session.revoke();
    refreshResponse.next(
      new HttpResponse({
        status: 200,
        url: `${issuer}/token`,
        body: {
          access_token: 'accesso-tardivo-fittizio',
          refresh_token: 'refresh-tardivo-fittizio',
          token_type: 'Bearer',
          expires_in: 300,
        },
      }),
    );
    refreshResponse.complete();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(storage.isQuarantined).toBe(true);
    expect(await session.getAccessToken()).toBe('');
    expect(await firstValueFrom(oidc.getAccessToken('test'))).toBe('');
    expect(refresh).toHaveBeenCalledOnce();
  });
  it('facciata con candidato abilitato solo nel test: rinnova e nega letture pendenti', async () => {
    const { flow, storage, requests, refreshResponse, setElapsed } = await setup(
      false,
      true,
      true,
      false,
      true,
    );
    await flow.initialize();
    expect(await flow.getAccessToken()).toBe('accesso-fittizio');
    setElapsed(270_000);
    expect(await flow.getAccessToken()).toBe('');
    expect(requests.filter((item) => item === 'refresh-observed')).toHaveLength(1);
    expect(await flow.getAccessToken()).toBe('');
    refreshResponse.next(
      new HttpResponse({
        status: 200,
        url: `${issuer}/token`,
        body: {
          access_token: 'accesso-rinnovato-fittizio',
          refresh_token: 'refresh-rinnovato-fittizio',
          token_type: 'Bearer',
          expires_in: 300,
        },
      }),
    );
    refreshResponse.complete();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(await flow.getAccessToken()).toBe('accesso-rinnovato-fittizio');
    expect(storage.isQuarantined).toBe(false);
  });
  it('facciata con candidato nel test: risposta refresh senza durata revoca', async () => {
    const { flow, storage, refreshResponse, setElapsed } = await setup(
      false,
      true,
      true,
      false,
      true,
    );
    await flow.initialize();
    setElapsed(270_000);
    expect(await flow.getAccessToken()).toBe('');
    refreshResponse.next(
      new HttpResponse({
        status: 200,
        url: `${issuer}/token`,
        body: {
          access_token: 'accesso-rinnovato-fittizio',
          refresh_token: 'refresh-rinnovato-fittizio',
          token_type: 'Bearer',
        },
      }),
    );
    refreshResponse.complete();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(await flow.getAccessToken()).toBe('');
    expect(storage.isQuarantined).toBe(true);
    expect(flow.status).toBe('callback-error');
  });
  it('facciata con candidato nel test: pagina riaperta dopo scadenza revoca', async () => {
    const { flow, storage, requests, setElapsed } = await setup(false, true, true, false, true);
    await flow.initialize();
    setElapsed(300_000);
    window.dispatchEvent(new Event('pageshow'));
    expect(await flow.getAccessToken()).toBe('');
    expect(storage.isQuarantined).toBe(true);
    expect(requests).not.toContain('refresh-observed');
  });
  it('facciata con candidato nel test: due cicli e rotazione simulata del refresh token', async () => {
    const { flow, requests, refreshResponses, setElapsed } = await setup(
      false,
      true,
      true,
      false,
      true,
    );
    await flow.initialize();
    setElapsed(270_000);
    expect(await flow.getAccessToken()).toBe('');
    refreshResponses[0].next(
      new HttpResponse({
        status: 200,
        url: `${issuer}/token`,
        body: {
          access_token: 'accesso-rinnovato-fittizio',
          refresh_token: 'refresh-rinnovato-fittizio',
          token_type: 'Bearer',
          expires_in: 300,
        },
      }),
    );
    refreshResponses[0].complete();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(await flow.getAccessToken()).toBe('accesso-rinnovato-fittizio');
    setElapsed(540_000);
    expect(await flow.getAccessToken()).toBe('');
    expect(requests.filter((item) => item === 'refresh-observed')).toHaveLength(2);
    refreshResponses[1].next(
      new HttpResponse({
        status: 200,
        url: `${issuer}/token`,
        body: {
          access_token: 'accesso-due-fittizio',
          refresh_token: 'refresh-due-fittizio',
          token_type: 'Bearer',
          expires_in: 300,
        },
      }),
    );
    refreshResponses[1].complete();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(await flow.getAccessToken()).toBe('accesso-due-fittizio');
    expect(JSON.stringify(sessionStorage)).not.toContain('refresh-rinnovato-fittizio');
  });
  it('facciata con candidato nel test: errore di rete non riprova e revoca', async () => {
    const { flow, storage, requests, refreshResponse, setElapsed } = await setup(
      false,
      true,
      true,
      false,
      true,
    );
    await flow.initialize();
    setElapsed(270_000);
    expect(await flow.getAccessToken()).toBe('');
    refreshResponse.error(new Error('errore-fittizio'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(await flow.getAccessToken()).toBe('');
    expect(storage.isQuarantined).toBe(true);
    expect(requests.filter((item) => item === 'refresh-observed')).toHaveLength(1);
  });
  it('facciata con candidato nel test: errore storage durante risposta refresh nega sessione', async () => {
    const { flow, storage, refreshResponse, setElapsed } = await setup(
      false,
      true,
      true,
      false,
      true,
    );
    await flow.initialize();
    setElapsed(270_000);
    expect(await flow.getAccessToken()).toBe('');
    vi.spyOn(storage, 'write').mockImplementation(() => {
      throw new Error('storage-fittizio');
    });
    refreshResponse.next(
      new HttpResponse({
        status: 200,
        url: `${issuer}/token`,
        body: {
          access_token: 'accesso-rinnovato-fittizio',
          refresh_token: 'refresh-rinnovato-fittizio',
          token_type: 'Bearer',
          expires_in: 300,
        },
      }),
    );
    refreshResponse.complete();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(await flow.getAccessToken()).toBe('');
    expect(storage.isQuarantined).toBe(true);
    expect(flow.status).toBe('callback-error');
  });
  it('facciata con candidato nel test: timeout, quarantena e risposta tardiva ignorata', async () => {
    const { flow, oidc, storage, requests, refreshResponse, setElapsed } = await setup(
      false,
      true,
      true,
      false,
      true,
    );
    await flow.initialize();
    vi.useFakeTimers();
    try {
      setElapsed(270_000);
      expect(await flow.getAccessToken()).toBe('');
      await vi.advanceTimersByTimeAsync(10_000);
      expect(storage.isQuarantined).toBe(true);
      refreshResponse.next(
        new HttpResponse({
          status: 200,
          url: `${issuer}/token`,
          body: {
            access_token: 'accesso-tardivo-fittizio',
            refresh_token: 'refresh-tardivo-fittizio',
            token_type: 'Bearer',
            expires_in: 300,
          },
        }),
      );
      refreshResponse.complete();
      expect(await flow.getAccessToken()).toBe('');
      expect(await firstValueFrom(oidc.getAccessToken('test'))).toBe('');
      expect(requests.filter((item) => item === 'refresh-observed')).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });
  it.each([undefined, null, { wallMs: NaN, monotonicMs: 1000 }])(
    'review: anchor iniziale non valido non autentica la UI: %s',
    async (invalidClock) => {
      const { flow, storage, oidc } = await setup(false, true, true, false, true);
      vi.spyOn(flow as unknown as { clock: () => unknown }, 'clock').mockReturnValue(invalidClock);
      await flow.initialize();
      expect(await firstValueFrom(flow.authenticated$)).toBe(false);
      expect(await flow.getAccessToken()).toBe('');
      expect(storage.isQuarantined).toBe(true);
      expect(flow.status).toBe('callback-error');
      expect(await firstValueFrom(oidc.getAccessToken('test'))).toBe('');
    },
  );
  it('composizione con libreria reale: teardown simulato fallito dopo risposta nega token', async () => {
    const { flow, oidc, storage, refreshResponse } = await setup(false, true, true);
    await flow.initialize();
    let elapsed = 0;
    const anchor = { wallMs: 1_700_000_000_000, monotonicMs: 1000 };
    const now = () => ({
      wallMs: anchor.wallMs + elapsed,
      monotonicMs: anchor.monotonicMs + elapsed,
    });
    const teardown = vi.fn(() => {
      throw new Error('teardown-fittizio');
    });
    const refresh = () =>
      new Observable<unknown>((subscriber) => {
        const inner = oidc
          .forceRefreshSession(undefined, 'test')
          .pipe(
            switchMap((result) =>
              result.isAuthenticated ? oidc.getAuthenticationResult('test') : of(null),
            ),
            map((result) => result?.expires_in),
          )
          .subscribe(subscriber);
        return () => {
          inner.unsubscribe();
          teardown();
        };
      });
    const session = new IntegratedRefreshExperiment(
      now,
      refresh,
      () => flow.getAccessToken(),
      () => storage.quarantine(),
      1000,
    );
    session.start(300, anchor);
    elapsed = 270_000;
    session.recheck();
    refreshResponse.next(
      new HttpResponse({
        status: 200,
        url: `${issuer}/token`,
        body: {
          access_token: 'accesso-rinnovato-fittizio',
          refresh_token: 'refresh-rinnovato-fittizio',
          token_type: 'Bearer',
          expires_in: 300,
        },
      }),
    );
    refreshResponse.complete();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(teardown).toHaveBeenCalledOnce();
    expect(storage.isQuarantined).toBe(true);
    expect(await session.getAccessToken()).toBe('');
    expect(await firstValueFrom(oidc.getAccessToken('test'))).toBe('');
  });
  it('candidata: scrittura reset finale della libreria reale che fallisce nega la sessione', async () => {
    const { flow, oidc, storage, refreshResponse, setElapsed } = await setup(
      false,
      true,
      true,
      false,
      true,
    );
    await flow.initialize();
    const originalWrite = SplitStore.prototype.write;
    const originalRemove = Storage.prototype.removeItem;
    let inFinalReset = false;
    let failures = 0;
    vi.spyOn(SplitStore.prototype, 'write').mockImplementation(function (
      this: SplitStore,
      key,
      value,
    ) {
      inFinalReset = JSON.parse(value).storageSilentRenewRunning === '';
      try {
        return originalWrite.call(this, key, value);
      } finally {
        inFinalReset = false;
      }
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(function (this: Storage, key) {
      if (inFinalReset) {
        failures++;
        throw new DOMException('errore-teardown-storage-fittizio', 'SecurityError');
      }
      return originalRemove.call(this, key);
    });
    setElapsed(270_000);
    expect(await flow.getAccessToken()).toBe('');
    refreshResponse.next(
      new HttpResponse({
        status: 200,
        url: `${issuer}/token`,
        body: {
          access_token: 'accesso-rinnovato-fittizio',
          refresh_token: 'refresh-rinnovato-fittizio',
          token_type: 'Bearer',
          expires_in: 300,
        },
      }),
    );
    refreshResponse.complete();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(failures).toBeGreaterThan(0);
    expect(storage.isQuarantined).toBe(true);
    expect(await firstValueFrom(flow.authenticated$)).toBe(false);
    expect(flow.status).toBe('callback-error');
    expect(await flow.getAccessToken()).toBe('');
    expect(await firstValueFrom(oidc.getAccessToken('test'))).toBe('');
  });
  it('candidata: lettura storage fallita nel reset finale della libreria nega sessione', async () => {
    const { flow, oidc, storage, refreshResponse, setElapsed } = await setup(
      false,
      true,
      true,
      false,
      true,
    );
    await flow.initialize();
    const originalGet = Storage.prototype.getItem;
    let failures = 0;
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (this: Storage, key) {
      if (new Error().stack?.includes('resetSilentRenewRunning')) {
        failures++;
        throw new DOMException('lettura-fittizia', 'SecurityError');
      }
      return originalGet.call(this, key);
    });
    setElapsed(270_000);
    expect(await flow.getAccessToken()).toBe('');
    refreshResponse.next(
      new HttpResponse({
        status: 200,
        url: `${issuer}/token`,
        body: {
          access_token: 'accesso-rinnovato-fittizio',
          refresh_token: 'refresh-rinnovato-fittizio',
          token_type: 'Bearer',
          expires_in: 300,
        },
      }),
    );
    refreshResponse.complete();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(failures).toBeGreaterThan(0);
    expect(storage.isQuarantined).toBe(true);
    expect(await firstValueFrom(flow.authenticated$)).toBe(false);
    expect(flow.status).toBe('callback-error');
    expect(await flow.getAccessToken()).toBe('');
    expect(await firstValueFrom(oidc.getAccessToken('test'))).toBe('');
  });
  it('candidata: errori persistenti lettura e rimozione dopo refresh avviato negano tutto', async () => {
    const { flow, oidc, storage, requests, refreshResponse, setElapsed } = await setup(
      false,
      true,
      true,
      false,
      true,
    );
    await flow.initialize();
    expect(await flow.getAccessToken()).toBe('accesso-fittizio');
    setElapsed(270_000);
    expect(await flow.getAccessToken()).toBe('');
    expect(requests.filter((item) => item === 'refresh-observed')).toHaveLength(1);
    sessionStorage.setItem(
      'axon.oidc.split-transaction.test',
      JSON.stringify({ authStateControl: 'stato-fittizio' }),
    );
    let reads = 0,
      removes = 0;
    const read = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      reads++;
      throw new DOMException('lettura-fittizia', 'SecurityError');
    });
    const remove = vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      removes++;
      throw new DOMException('rimozione-fittizia', 'SecurityError');
    });
    refreshResponse.next(
      new HttpResponse({
        status: 200,
        url: `${issuer}/token`,
        body: {
          access_token: 'accesso-tardivo-fittizio',
          refresh_token: 'refresh-tardivo-fittizio',
          token_type: 'Bearer',
          expires_in: 300,
        },
      }),
    );
    refreshResponse.complete();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(reads).toBeGreaterThan(0);
    expect(storage.isQuarantined).toBe(true);
    expect(await firstValueFrom(flow.authenticated$)).toBe(false);
    expect(await flow.getAccessToken()).toBe('');
    expect(await firstValueFrom(oidc.getAccessToken('test'))).toBe('');
    expect(requests.filter((item) => item === 'refresh-observed')).toHaveLength(1);
    expect(() => storage.clear()).toThrow();
    expect(removes).toBeGreaterThan(0);
    expect(await flow.getAccessToken()).toBe('');
    read.mockRestore();
    remove.mockRestore();
    // La chiave temporanea può restare se il browser rifiuta la rimozione.
    expect(sessionStorage.getItem('axon.oidc.split-transaction.test')).not.toBeNull();
  });
  it('candidata: quarantena durante refresh e rimozione fallita non accettano risposta tardiva', async () => {
    const { flow, oidc, storage, requests, refreshResponse, setElapsed } = await setup(
      false,
      true,
      true,
      false,
      true,
    );
    await flow.initialize();
    setElapsed(270_000);
    expect(await flow.getAccessToken()).toBe('');
    expect(requests.filter((item) => item === 'refresh-observed')).toHaveLength(1);
    sessionStorage.setItem(
      'axon.oidc.split-transaction.test',
      JSON.stringify({ authStateControl: 'stato-fittizio' }),
    );
    let removes = 0;
    const remove = vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      removes++;
      throw new DOMException('rimozione-fittizia', 'SecurityError');
    });
    storage.quarantine();
    expect(await firstValueFrom(flow.authenticated$)).toBe(false);
    expect(() => storage.clear()).toThrow();
    expect(removes).toBeGreaterThan(0);
    await new Promise((resolve) => setTimeout(resolve, 0));
    refreshResponse.next(
      new HttpResponse({
        status: 200,
        url: `${issuer}/token`,
        body: {
          access_token: 'accesso-tardivo-fittizio',
          refresh_token: 'refresh-tardivo-fittizio',
          token_type: 'Bearer',
          expires_in: 300,
        },
      }),
    );
    refreshResponse.complete();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(await flow.getAccessToken()).toBe('');
    expect(await firstValueFrom(oidc.getAccessToken('test'))).toBe('');
    expect(requests.filter((item) => item === 'refresh-observed')).toHaveLength(1);
    remove.mockRestore();
    expect(sessionStorage.getItem('axon.oidc.split-transaction.test')).not.toBeNull();
  });
});
