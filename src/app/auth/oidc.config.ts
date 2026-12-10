import type { AuthConfig } from 'angular-oauth2-oidc';

import { environment } from '../../environments/environment';

export function createOidcConfig(): AuthConfig {
  const oidc = environment.oidc;

  if (oidc === null) {
    throw new Error('La configurazione OIDC reale non è disponibile in modalità mock');
  }

  return {
    issuer: oidc.issuer,
    clientId: oidc.clientId,
    redirectUri: window.location.origin + '/',
    scope: 'openid profile email',
    responseType: 'code',
    requireHttps: oidc.requireHttps,
    showDebugInformation: false,
    disablePKCE: false,
  };
}
