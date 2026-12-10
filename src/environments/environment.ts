import type { Environment } from './environment.types';

export const environment: Environment = {
  mode: 'production',
  oidc: {
    issuer: 'https://auth.axon.fmuiapps.com/realms/axon',
    clientId: 'axon-web',
    requireHttps: true,
  },
};
