import type { Environment } from './environment.types';

export const environment: Environment = {
  mode: 'integrated',
  oidc: {
    issuer: 'http://localhost:8180/realms/axon',
    clientId: 'axon-web-dev',
    requireHttps: false,
  },
};
