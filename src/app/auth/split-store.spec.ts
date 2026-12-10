import { beforeEach, describe, expect, it } from 'vitest';

import { SplitStore } from './split-store.mjs';

describe('SplitStore', () => {
  const configId = 'test-f3-t02';
  const sessionKey = `axon.oidc.split-transaction.${configId}`;

  let storage: SplitStore;

  beforeEach(() => {
    sessionStorage.removeItem(sessionKey);
    storage = new SplitStore(sessionStorage);
  });

  it('salva nella sessione solo i dati temporanei ammessi', () => {
    storage.write(
      configId,
      JSON.stringify({
        authNonce: 'nonce-fittizio',
        authStateControl: 'stato-fittizio',
        codeVerifier: 'verifier-fittizio',
        storageCodeFlowInProgress: true,
        authzData: 'access-token-fittizio',
        authnResult: {
          id_token: 'id-token-fittizio',
          refresh_token: 'refresh-token-fittizio',
        },
      }),
    );

    const persisted = sessionStorage.getItem(sessionKey);

    expect(persisted).not.toBeNull();

    const transaction = JSON.parse(persisted!);

    expect(Object.keys(transaction).sort()).toEqual(
      ['authNonce', 'authStateControl', 'codeVerifier', 'storageCodeFlowInProgress'].sort(),
    );

    expect(persisted).not.toContain('access-token-fittizio');
    expect(persisted).not.toContain('id-token-fittizio');
    expect(persisted).not.toContain('refresh-token-fittizio');
  });

  it('mantiene i token in memoria, non dopo una nuova istanza', () => {
    storage.write(
      configId,
      JSON.stringify({
        authNonce: 'nonce-fittizio',
        authzData: 'access-token-fittizio',
      }),
    );

    const current = JSON.parse(storage.read(configId)!);
    expect(current.authzData).toBe('access-token-fittizio');

    const nuovaIstanza = new SplitStore(sessionStorage);
    const afterReload = JSON.parse(nuovaIstanza.read(configId)!);

    expect(afterReload.authNonce).toBe('nonce-fittizio');
    expect(afterReload.authzData).toBeUndefined();
  });

  it('rimuove la transazione senza eliminare altri dati', () => {
    const unrelatedKey = 'altro-dato-f3-t02';
    sessionStorage.setItem(unrelatedKey, 'da-conservare');

    try {
      storage.write(
        configId,
        JSON.stringify({
          codeVerifier: 'verifier-fittizio',
          authzData: 'access-token-fittizio',
        }),
      );

      storage.clearTransaction();

      expect(sessionStorage.getItem(sessionKey)).toBeNull();
      expect(sessionStorage.getItem(unrelatedKey)).toBe('da-conservare');

      const current = JSON.parse(storage.read(configId)!);
      expect(current.authzData).toBe('access-token-fittizio');
    } finally {
      sessionStorage.removeItem(unrelatedKey);
    }
  });

  it('accetta la cancellazione del nonce tramite null', () => {
    storage.write(
      configId,
      JSON.stringify({
        authNonce: 'nonce-fittizio',
        codeVerifier: 'verifier-fittizio',
      }),
    );

    storage.write(
      configId,
      JSON.stringify({
        authNonce: null,
        codeVerifier: 'verifier-fittizio',
      }),
    );

    const persisted = JSON.parse(sessionStorage.getItem(sessionKey)!);

    expect(persisted.authNonce).toBeUndefined();
    expect(persisted.codeVerifier).toBe('verifier-fittizio');
  });

  it('rifiuta campi temporanei con tipo inatteso', () => {
    expect(() =>
      storage.write(
        configId,
        JSON.stringify({
          codeVerifier: { valore: 'non-valido' },
        }),
      ),
    ).toThrow();
  });

  it('non accetta campi non previsti nei dati persistiti', () => {
    sessionStorage.setItem(
      sessionKey,
      JSON.stringify({
        authzData: 'token-fittizio-non-ammesso',
      }),
    );

    expect(() => storage.read(configId)).toThrow();
  });

  it('clearTransaction non rimuove le chiavi della vecchia libreria', () => {
    const legacyKey = 'axon.oidc.transaction.nonce';
    sessionStorage.setItem(legacyKey, 'nonce-legacy-fittizio');

    try {
      storage.write(
        configId,
        JSON.stringify({
          authNonce: 'nonce-fittizio',
          authzData: 'access-token-fittizio',
        }),
      );

      storage.clearTransaction();

      expect(sessionStorage.getItem(sessionKey)).toBeNull();
      expect(sessionStorage.getItem(legacyKey)).toBe('nonce-legacy-fittizio');

      // clearTransaction rimuove solo i dati persistiti, non quelli in memoria.
      expect(JSON.parse(storage.read(configId)!).authzData).toBe('access-token-fittizio');
    } finally {
      sessionStorage.removeItem(legacyKey);
      storage.clear();
    }
  });

  it('clear non rimuove le chiavi della vecchia libreria', () => {
    const legacyKey = 'axon.oidc.transaction.PKCE_verifier';
    sessionStorage.setItem(legacyKey, 'verifier-legacy-fittizio');

    try {
      storage.write(
        configId,
        JSON.stringify({
          codeVerifier: 'verifier-fittizio',
          authzData: 'access-token-fittizio',
        }),
      );

      storage.clear();

      expect(sessionStorage.getItem(sessionKey)).toBeNull();
      expect(sessionStorage.getItem(legacyKey)).toBe('verifier-legacy-fittizio');
      expect(storage.read(configId)).toBeNull();
    } finally {
      sessionStorage.removeItem(legacyKey);
      storage.clear();
    }
  });
});
