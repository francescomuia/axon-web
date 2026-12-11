import {
  ApplicationConfig,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { AbstractSecurityStorage, provideAuth } from 'angular-auth-oidc-client';

import { environment } from '../environments/environment';
import { routes } from './app.routes';
import { AuthSecurityStorage } from './auth/auth-security-storage';
import { createOidcConfig } from './auth/oidc.config';
import { OidcSessionService } from './auth/oidc-session.service';
import { noRefreshRetryInterceptor } from './auth/no-refresh-retry.interceptor';
import { apiBearerInterceptor } from './auth/api-bearer.interceptor';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes),
    provideHttpClient(
      withInterceptors([
        noRefreshRetryInterceptor,
        ...(environment.mode === 'mock' ? [] : [apiBearerInterceptor]),
      ]),
    ),

    ...(environment.mode === 'mock'
      ? []
      : [
          provideAuth({
            config: createOidcConfig(environment, window.location.origin),
          }),
          AuthSecurityStorage,
          {
            provide: AbstractSecurityStorage,
            useExisting: AuthSecurityStorage,
          },
          OidcSessionService,
          provideAppInitializer(() => inject(OidcSessionService).initialize()),
        ]),
  ],
};
