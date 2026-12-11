import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthSecurityStorage } from './auth-security-storage';

describe('AuthSecurityStorage fail-closed', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();
  });
  it.each(['getItem', 'removeItem'] as const)(
    'guasto %s scarta memoria e notifica una volta',
    (method) => {
      const storage = new AuthSecurityStorage();
      storage.write('test', JSON.stringify({ authzData: 'token-fittizio' }));
      const notifications = vi.fn();
      storage.quarantine$.subscribe(notifications);
      vi.spyOn(Storage.prototype, method).mockImplementation(() => {
        throw new DOMException('errore-fittizio', 'SecurityError');
      });
      if (method === 'getItem') expect(() => storage.read('test')).toThrow();
      else
        expect(() =>
          storage.write('test', JSON.stringify({ authzData: 'altro-fittizio' })),
        ).toThrow();
      expect(storage.isQuarantined).toBe(true);
      expect(storage.read('test')).toBeNull();
      storage.quarantine();
      expect(notifications).toHaveBeenCalledOnce();
    },
  );
  it('rimozione fallita viene segnalata e mette in quarantena', () => {
    const storage = new AuthSecurityStorage();
    storage.write('test', JSON.stringify({ authzData: 'token-fittizio' }));
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('errore-fittizio');
    });
    expect(() => storage.remove('test')).toThrow();
    expect(storage.isQuarantined).toBe(true);
    expect(storage.read('test')).toBeNull();
  });
});
