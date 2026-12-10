export interface OidcEnvironment {
  issuer: string;
  clientId: string;
  requireHttps: boolean;
}

export interface Environment {
  mode: 'mock' | 'integrated' | 'production';
  oidc: OidcEnvironment | null;
}
