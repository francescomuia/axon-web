import { type HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { from, switchMap } from 'rxjs';

import { OidcSessionService } from './oidc-session.service';

const API_ORIGINS = new Set([
  'http://localhost:8080',
  'http://localhost:8081',
  'http://localhost:8082',
  'https://api.axon.fmuiapps.com',
]);

export const apiBearerInterceptor: HttpInterceptorFn = (request, next) => {
  let origin: string;

  try {
    // Gli URL relativi risolvono rispetto all'origin della SPA:
    // non corrisponderanno agli host API, salvo che la SPA sia servita lì.
    origin = new URL(request.url, window.location.origin).origin;
  } catch {
    return next(request);
  }

  if (!API_ORIGINS.has(origin) || request.headers.has('Authorization')) {
    return next(request);
  }

  const oidcSession = inject(OidcSessionService);

  return from(oidcSession.getAccessToken()).pipe(
    switchMap((accessToken) => {
      // Nessun token disponibile: non aggiungere l'header e non fare fallback.
      if (!accessToken) {
        return next(request);
      }

      return next(
        request.clone({
          setHeaders: {
            Authorization: `Bearer ${accessToken}`,
          },
        }),
      );
    }),
  );
};
