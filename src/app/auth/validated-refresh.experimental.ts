import { Observable, map, of, switchMap } from 'rxjs';
import { isValidTokenLifetime } from './token-lifetime';

// Solo esperimento: non collegato all'app né sufficiente per autorizzare token.
// Il risultato di autenticazione può contenere token: leggere solo expires_in.
export function validatedRefreshExperiment(
  start: () => Observable<boolean>,
  readAuthenticationResult: () => Observable<{ expires_in?: unknown } | null>,
): Observable<boolean> {
  return start().pipe(
    switchMap((authenticated) => {
      if (!authenticated) return of(false);
      return readAuthenticationResult().pipe(
        map((result) => isValidTokenLifetime(result?.expires_in)),
      );
    }),
  );
}
