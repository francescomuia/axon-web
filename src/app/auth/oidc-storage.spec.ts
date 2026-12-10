import { beforeEach, describe, expect, it } from 'vitest';

import { OidcStorage } from './oidc-storage';

describe('OidcStorage', () => {
  let storage: OidcStorage;

  beforeEach(() => {
    sessionStorage.removeItem('axon.oidc.transaction.nonce');
    sessionStorage.removeItem('axon.oidc.transaction.PKCE_verifier');
    storage = new OidcStorage();
  });

  it('mantiene i token solo nella memoria dell’istanza', () => {
    storage.setItem('access_token', 'access-di-test');
    storage.setItem('id_token', 'id-di-test');
    storage.setItem('refresh_token', 'refresh-di-test');

    expect(storage.getItem('access_token')).toBe('access-di-test');
    expect(storage.getItem('id_token')).toBe('id-di-test');
    expect(storage.getItem('refresh_token')).toBe('refresh-di-test');

    expect(sessionStorage.getItem('access_token')).toBeNull();
    expect(sessionStorage.getItem('id_token')).toBeNull();
    expect(sessionStorage.getItem('refresh_token')).toBeNull();

    // Una nuova istanza non recupera i token.
    const nuovaIstanza = new OidcStorage();
    expect(nuovaIstanza.getItem('access_token')).toBeNull();
    expect(nuovaIstanza.getItem('id_token')).toBeNull();
    expect(nuovaIstanza.getItem('refresh_token')).toBeNull();
  });

  it('mantiene temporaneamente nonce e verifier tra istanze', () => {
    storage.setItem('nonce', 'nonce-di-test');
    storage.setItem('PKCE_verifier', 'verifier-di-test');

    const nuovaIstanza = new OidcStorage();

    expect(nuovaIstanza.getItem('nonce')).toBe('nonce-di-test');
    expect(nuovaIstanza.getItem('PKCE_verifier')).toBe('verifier-di-test');
  });

  it('pulisce solo le chiavi della transazione', () => {
    sessionStorage.setItem('altro-dato', 'da-conservare');
    storage.setItem('nonce', 'nonce-di-test');
    storage.setItem('PKCE_verifier', 'verifier-di-test');
    storage.setItem('access_token', 'access-di-test');

    storage.clearTransaction();

    expect(storage.getItem('nonce')).toBeNull();
    expect(storage.getItem('PKCE_verifier')).toBeNull();
    expect(sessionStorage.getItem('altro-dato')).toBe('da-conservare');
    expect(storage.getItem('access_token')).toBe('access-di-test');

    sessionStorage.removeItem('altro-dato');
  });

  it('pulisce la memoria senza cancellare la transazione', () => {
    storage.setItem('access_token', 'access-di-test');
    storage.setItem('nonce', 'nonce-di-test');

    storage.clearMemory();

    expect(storage.getItem('access_token')).toBeNull();
    expect(storage.getItem('nonce')).toBe('nonce-di-test');
  });
});
