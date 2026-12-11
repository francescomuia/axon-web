import { LogLevel, type OpenIdConfiguration } from 'angular-auth-oidc-client';

import type { Environment } from '../../environments/environment.types';

export function createNewOidcConfig(environment: Environment, origin: string): OpenIdConfiguration {
  if (environment.mode === 'mock' || environment.oidc === null) {
    throw new Error('Configurazione OIDC non disponibile in modalità mock');
  }

  const issuer = new URL(environment.oidc.issuer);
  const redirect = new URL('/', origin);

  if (
    environment.mode === 'production' &&
    (issuer.protocol !== 'https:' || redirect.protocol !== 'https:')
  ) {
    throw new Error('In produzione OIDC richiede HTTPS');
  }

  return {
    configId: 'axon-web',
    authority: issuer.href.replace(/\/$/, ''),
    redirectUrl: redirect.href,
    clientId: environment.oidc.clientId,
    responseType: 'code',
    scope: 'openid profile email',
    silentRenew: false,
    useRefreshToken: true,
    disableRefreshTokenOfflineAccessScopeWarning: true,
    triggerAuthorizationResultEvent: true,
    logLevel: LogLevel.None,
  };
}
