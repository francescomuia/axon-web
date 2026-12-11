import { HttpBackend, HttpRequest, HttpResponse, provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import {
  AbstractSecurityStorage,
  LogLevel,
  OidcSecurityService,
  provideAuth,
} from 'angular-auth-oidc-client';
import { firstValueFrom, of, throwError } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateKeyPairSync, sign, webcrypto } from 'node:crypto';

import { AuthSecurityStorage } from './auth-security-storage';
import { NewOidcFlowService } from './new-oidc-flow.service';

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
  afterEach(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();
    window.history.replaceState(null, '', '/');
  });
  async function setup(wrongKey = false, refresh = false) {
    Object.defineProperty(window.crypto, 'subtle', { value: webcrypto.subtle, configurable: true });
    const issued = issuerKeys();
    const jwk = wrongKey ? issuerKeys().jwk : issued.jwk;
    const requests: string[] = [];
    const backend = {
      handle(req: HttpRequest<unknown>) {
        requests.push(`${req.method} ${req.url}`);
        let body: unknown;
        if (req.method === 'GET' && req.url === `${issuer}/.well-known/openid-configuration`)
          body = {
            issuer,
            authorization_endpoint: `${issuer}/authorize`,
            token_endpoint: `${issuer}/token`,
            jwks_uri: `${issuer}/jwks`,
          };
        else if (req.method === 'POST' && req.url === `${issuer}/token`) {
          const form = new URLSearchParams(req.body as string);
          if (form.get('grant_type') === 'refresh_token') {
            requests.push('refresh-observed');
            return throwError(() => new Error('refresh-fittizio-bloccato'));
          }
          expect(form.get('code')).toBe('codice-fittizio');
          expect(form.get('code_verifier')).toBe('verifier-fittizio');
          body = {
            access_token: 'accesso-fittizio',
            id_token: issued.idToken,
            refresh_token: 'refresh-fittizio',
            token_type: 'Bearer',
            expires_in: refresh ? 1 : 300,
          };
        } else if (req.method === 'GET' && req.url === `${issuer}/jwks`) body = { keys: [jwk] };
        else return throwError(() => new Error('Richiesta non prevista'));
        return of(new HttpResponse({ status: 200, body, url: req.url }));
      },
    };
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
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
            silentRenew: refresh,
            useRefreshToken: refresh,
            tokenRefreshInSeconds: 1,
          },
        }),
        AuthSecurityStorage,
        { provide: AbstractSecurityStorage, useExisting: AuthSecurityStorage },
        NewOidcFlowService,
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
    return { storage, oidc, flow, requests };
  }
  it('accetta il callback firmato e pulisce transazione e URL', async () => {
    const { storage, oidc, flow, requests } = await setup();
    await flow.initialize();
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
    vi.spyOn(storage, 'clearTransaction').mockImplementation(() => {
      throw new Error('errore-fittizio');
    });
    await flow.initialize();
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
  it('caratterizza il refresh automatico quando entrambe le operazioni di pulizia falliscono', async () => {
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
    await new Promise((resolve) => setTimeout(resolve, 3500));
    expect(requests).toContain('refresh-observed');
  }, 8000);

  it('caratterizza un errore persistente di removeItem con refresh attivo', async () => {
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
});
