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
import { createNewOidcConfig } from './auth/new-oidc.config';
import { NewOidcFlowService } from './auth/new-oidc-flow.service';
import { noRefreshRetryInterceptor } from './auth/no-refresh-retry.interceptor';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes),
    provideHttpClient(withInterceptors([noRefreshRetryInterceptor])),

    ...(environment.mode === 'mock'
      ? []
      : [
          provideAuth({
            config: createNewOidcConfig(environment, window.location.origin),
          }),
          AuthSecurityStorage,
          {
            provide: AbstractSecurityStorage,
            useExisting: AuthSecurityStorage,
          },
          NewOidcFlowService,
          provideAppInitializer(() => inject(NewOidcFlowService).initialize()),
        ]),
  ],
};
