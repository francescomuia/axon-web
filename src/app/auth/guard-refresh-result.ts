import { Observable, Subscriber } from 'rxjs';

// Isola il caso in cui una sorgente termina prima che siano registrati tutti i
// teardown. Non garantisce la rilevazione di errori soppressi all'interno di
// operatori o subscription gestite indipendentemente dalla libreria OIDC.
export function guardRefreshResult(source: Observable<unknown>): Observable<unknown> {
  return new Observable((destination) => {
    let seen = false;
    let value: unknown;
    let failed = false;
    let sourceCompleted = false;

    class Guard extends Subscriber<unknown> {
      protected override _next(next: unknown): void {
        if (seen) {
          failed = true;
          destination.error(new Error('Risultato refresh ambiguo'));
          return;
        }
        seen = true;
        value = next;
      }
      protected override _error(): void {
        failed = true;
        try {
          this.unsubscribe();
        } catch {
          /* già fallito */
        }
        destination.error(new Error('Refresh non riuscito'));
      }
      protected override _complete(): void {
        sourceCompleted = true;
        try {
          this.unsubscribe();
        } catch {
          failed = true;
        }
        // La subscribe potrebbe non avere ancora installato tutti i teardown.
        queueMicrotask(() => {
          if (destination.closed) return;
          if (failed || !seen) destination.error(new Error('Risultato refresh non valido'));
          else {
            destination.next(value);
            destination.complete();
          }
        });
      }
    }

    const guard = new Guard();
    destination.add(() => {
      try {
        guard.unsubscribe();
      } catch (error) {
        failed = true;
        throw error;
      }
    });
    try {
      source.subscribe(guard);
    } catch {
      failed = true;
      if (!sourceCompleted) destination.error(new Error('Avvio refresh non riuscito'));
    }
  });
}
