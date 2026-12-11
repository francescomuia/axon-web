import { describe, expect, it } from 'vitest';
import { LogLevel } from 'angular-auth-oidc-client';

import type { Environment } from '../../environments/environment.types';
import { createNewOidcConfig } from './new-oidc.config';

describe('createNewOidcConfig', () => {
  const integrated: Environment = {
    mode: 'integrated',
    oidc: {
      issuer: 'http://localhost:8180/realms/axon',
      clientId: 'axon-web-dev',
      requireHttps: false,
    },
  };

  const production: Environment = {
    mode: 'production',
    oidc: {
      issuer: 'https://auth.axon.fmuiapps.com/realms/axon',
      clientId: 'axon-web',
      requireHttps: true,
    },
  };

  it('configura code flow e refresh token per la modalità integrata', () => {
    const config = createNewOidcConfig(integrated, 'http://localhost:4200');

    expect(config).toMatchObject({
      configId: 'axon-web',
      authority: 'http://localhost:8180/realms/axon',
      redirectUrl: 'http://localhost:4200/',
      clientId: 'axon-web-dev',
      responseType: 'code',
      scope: 'openid profile email',
      silentRenew: false,
      useRefreshToken: true,
      triggerAuthorizationResultEvent: true,
      logLevel: LogLevel.None,
    });
  });

  it('accetta la configurazione di produzione con HTTPS', () => {
    const config = createNewOidcConfig(production, 'https://app.example.test');

    expect(config.authority).toBe('https://auth.axon.fmuiapps.com/realms/axon');
    expect(config.redirectUrl).toBe('https://app.example.test/');
    expect(config.clientId).toBe('axon-web');
  });

  it('rifiuta la configurazione mock', () => {
    expect(() =>
      createNewOidcConfig({ mode: 'mock', oidc: null }, 'http://localhost:4200'),
    ).toThrow();
  });

  it('rifiuta un issuer HTTP in produzione', () => {
    const insecure: Environment = {
      ...production,
      oidc: { ...production.oidc!, issuer: 'http://auth.example.test/realms/axon' },
    };

    expect(() => createNewOidcConfig(insecure, 'https://app.example.test')).toThrow();
  });

  it('rifiuta un redirect HTTP in produzione', () => {
    expect(() => createNewOidcConfig(production, 'http://app.example.test')).toThrow();
  });
});
