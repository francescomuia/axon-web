import { type HttpInterceptorFn } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { catchError, throwError } from 'rxjs';

/** Quarantines refresh retries within this page after any failed token request. */
@Injectable({ providedIn: 'root' })
export class RefreshRetryGate {
  private blocked = false;
  reset(): void {
    this.blocked = false;
  }
  block(): void {
    this.blocked = true;
  }
  get isBlocked(): boolean {
    return this.blocked;
  }
}

export const noRefreshRetryInterceptor: HttpInterceptorFn = (request, next) => {
  const gate = inject(RefreshRetryGate);
  const isRefresh =
    request.method === 'POST' && /grant_type=refresh_token(?:&|$)/.test(String(request.body ?? ''));
  if (isRefresh && gate.isBlocked) return throwError(() => new Error('Refresh retry blocked'));
  return next(request).pipe(
    catchError((error: unknown) => {
      if (isRefresh) {
        // Network errors are retried internally by the OIDC library. Latch before
        // its retry timer fires so the repeated request is rejected locally.
        gate.block();
      }
      return throwError(() => error);
    }),
  );
};
