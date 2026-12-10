import { TestBed } from '@angular/core/testing';
import { AbstractSecurityStorage } from 'angular-auth-oidc-client';
import { describe, expect, it } from 'vitest';

import { environment } from '../../environments/environment';
import { appConfig } from '../app.config';
import { AuthSecurityStorage } from './auth-security-storage';

describe('provider storage OIDC', () => {
  it('registra lo storage condiviso solo nelle modalità OIDC reali', () => {
    TestBed.configureTestingModule({
      providers: appConfig.providers,
    });

    if (environment.mode === 'mock') {
      expect(TestBed.inject(AuthSecurityStorage, null)).toBeNull();
    } else {
      const storage = TestBed.inject(AuthSecurityStorage);
      const registeredStorage = TestBed.inject(AbstractSecurityStorage);

      expect(registeredStorage).toBe(storage);
    }
  });
});
