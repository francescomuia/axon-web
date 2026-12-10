import {
  ApplicationConfig,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { OAuthService, provideOAuthClient } from 'angular-oauth2-oidc';

import { environment } from '../environments/environment';
import { createOidcConfig } from './auth/oidc.config';
import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes),
    provideHttpClient(),
    provideOAuthClient(),

    provideAppInitializer(() => {
      if (environment.mode !== 'mock') {
        const oauthService = inject(OAuthService);
        oauthService.configure(createOidcConfig());
      }
    }),
  ],
};
