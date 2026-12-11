import { Observable, Subject, map, switchMap, of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { guardRefreshResult } from './guard-refresh-result.experimental';

describe('guardia sperimentale risultato refresh', () => {
  it('accetta un valore dopo completamento e teardown sincrono', async () => {
    const events: string[] = [];
    const source = new Observable<number>((s) => {
      s.next(120);
      s.complete();
      return () => {
        events.push('teardown');
      };
    });
    guardRefreshResult(source).subscribe({
      next: () => events.push('success'),
      error: () => events.push('error'),
    });
    await Promise.resolve();
    expect(events).toEqual(['teardown', 'success']);
  });
  it('nega se teardown registrato dopo completamento sincrono lancia', async () => {
    const events: string[] = [];
    const source = new Observable<number>((s) => {
      s.next(120);
      s.complete();
      return () => {
        events.push('teardown');
        throw new Error('dato-fittizio');
      };
    });
    guardRefreshResult(source).subscribe({
      next: () => events.push('success'),
      error: () => events.push('error'),
    });
    await Promise.resolve();
    expect(events).toEqual(['teardown', 'error']);
  });
  it('nega con teardown che lancia attraverso operatori map e switchMap', async () => {
    const events: string[] = [];
    const source = new Subject<number>();
    const provider = new Observable<number>((s) => {
      const sub = source.subscribe(s);
      return () => {
        sub.unsubscribe();
        events.push('teardown');
        throw new Error('dato-fittizio');
      };
    }).pipe(
      switchMap((n) => of(n)),
      map((n) => n),
    );
    guardRefreshResult(provider).subscribe({
      next: () => events.push('success'),
      error: () => events.push('error'),
    });
    source.next(120);
    source.complete();
    await Promise.resolve();
    expect(events).toEqual(['teardown', 'error']);
  });
  it('nega nessun valore, più valori e propaga cancellazione', async () => {
    const empty = vi.fn(),
      multiple = vi.fn(),
      cleanup = vi.fn(),
      next = vi.fn();
    guardRefreshResult(new Observable((s) => s.complete())).subscribe({ error: empty });
    guardRefreshResult(
      new Observable((s) => {
        s.next(1);
        s.next(2);
        s.complete();
      }),
    ).subscribe({ error: multiple });
    const subscription = guardRefreshResult(new Observable(() => cleanup)).subscribe({ next });
    subscription.unsubscribe();
    await Promise.resolve();
    expect(empty).toHaveBeenCalledOnce();
    expect(multiple).toHaveBeenCalledOnce();
    expect(cleanup).toHaveBeenCalledOnce();
    expect(next).not.toHaveBeenCalled();
  });
  it('nega teardown annidato dentro switchMap', async () => {
    const events: string[] = [];
    const inner = new Observable<number>((s) => {
      s.next(120);
      s.complete();
      return () => {
        events.push('teardown');
        throw new Error('dato-fittizio');
      };
    });
    guardRefreshResult(of(1).pipe(switchMap(() => inner))).subscribe({
      next: () => events.push('success'),
      error: () => events.push('error'),
    });
    await Promise.resolve();
    expect(events).toEqual(['teardown', 'error']);
  });
});
