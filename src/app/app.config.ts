import {
  ApplicationConfig,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { OAuthService, OAuthStorage, provideOAuthClient } from 'angular-oauth2-oidc';

import { environment } from '../environments/environment';
import { createOidcConfig } from './auth/oidc.config';
import { routes } from './app.routes';

import { OidcStorage } from './auth/oidc-storage';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes),
    provideHttpClient(),
    provideOAuthClient(),
    OidcStorage,
    { provide: OAuthStorage, useExisting: OidcStorage },
    provideAppInitializer(() => {
      if (environment.mode !== 'mock') {
        const oauthService = inject(OAuthService);
        oauthService.configure(createOidcConfig());
      }
    }),
  ],
};
