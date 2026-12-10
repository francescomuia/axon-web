import { TestBed } from '@angular/core/testing';
import { OAuthService, OAuthStorage } from 'angular-oauth2-oidc';

import { appConfig } from '../app.config';
import { OidcStorage } from './oidc-storage';

describe('provider OAuthStorage', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: appConfig.providers,
    });
  });

  it('fornisce a OAuthService la stessa istanza OidcStorage', () => {
    const storage = TestBed.inject(OidcStorage);
    const registeredStorage = TestBed.inject(OAuthStorage);
    const oauth = TestBed.inject(OAuthService);

    expect(registeredStorage).toBe(storage);

    storage.setItem('access_token', 'token-fittizio-per-test');

    // OAuthService deve leggere dalla stessa istanza registrata.
    expect(oauth.getAccessToken()).toBe('token-fittizio-per-test');

    storage.clearMemory();
    expect(oauth.getAccessToken()).toBeFalsy();
  });
});
