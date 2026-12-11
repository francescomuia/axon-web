import { describe, expect, it } from 'vitest';
import { AuthSecurityStorage } from './auth-security-storage';

describe('AuthSecurityStorage quarantena', () => {
  it('nega lettura e scrittura e scarta la memoria', () => {
    const storage = new AuthSecurityStorage();
    storage.write('test-quarantena', JSON.stringify({ authzData: 'token-fittizio' }));
    expect(storage.read('test-quarantena')).toContain('token-fittizio');
    storage.quarantine();
    expect(storage.isQuarantined).toBe(true);
    expect(storage.read('test-quarantena')).toBeNull();
    expect(() =>
      storage.write('test-quarantena', JSON.stringify({ authzData: 'altro-token-fittizio' })),
    ).toThrow();
    expect(sessionStorage.getItem('axon.oidc.split-transaction.test-quarantena')).toBeNull();
    storage.clear();
  });
});
