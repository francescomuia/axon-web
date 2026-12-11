import { Observable, Subscriber } from 'rxjs';

// Prototipo non collegato all'app: non usare come confine di sicurezza runtime.
// Una richiesta già arrivata al server non può essere revocata da questo codice.
interface Operation {
  result: Promise<boolean>;
  resolve: (value: boolean) => void;
  subscriber: Subscriber<boolean> | null;
  timeout: ReturnType<typeof setTimeout> | null;
  successPending: boolean;
}

export class RefreshCoordinator {
  private active = true;
  private operation: Operation | null = null;
  private failedCleanup = false;

  constructor(
    private readonly start: () => Observable<boolean>,
    private readonly quarantine: () => void,
    private readonly timeoutMs: number,
  ) {
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new Error('Timeout non valido');
  }

  get isActive(): boolean {
    return this.active;
  }
  get cleanupFailed(): boolean {
    return this.failedCleanup;
  }

  refresh(): Promise<boolean> {
    if (!this.active) return Promise.resolve(false);
    if (this.operation) return this.operation.result;
    let resolve!: (value: boolean) => void;
    const result = new Promise<boolean>((done) => {
      resolve = done;
    });
    const op: Operation = {
      result,
      resolve,
      subscriber: null,
      timeout: null,
      successPending: false,
    };
    this.operation = op;
    op.subscriber = new Subscriber({
      next: (success) => {
        if (!this.active || this.operation !== op || op.successPending) return;
        if (success !== true) {
          this.revoke();
          return;
        }
        // Aspetta che subscribe abbia installato i teardown anche per emissioni sincrone.
        op.successPending = true;
        queueMicrotask(() => {
          if (this.active && this.operation === op) this.finish(op, true);
        });
      },
      error: () => this.revoke(),
      complete: () => {
        if (this.operation === op && !op.successPending) this.revoke();
      },
    });
    op.timeout = setTimeout(() => this.revoke(), this.timeoutMs);
    try {
      this.start().subscribe(op.subscriber);
    } catch {
      // Errore sincrono nell’avvio/sottoscrizione o nel relativo teardown.
      this.failedCleanup = true;
      this.revoke();
    }
    return result;
  }

  revoke(): void {
    if (!this.active) return;
    // Nega subito i risultati, anche se il teardown lancia.
    this.active = false;
    const op = this.operation;
    if (op) this.stop(op);
    try {
      this.quarantine();
    } catch {
      this.failedCleanup = true;
    }
    if (op) op.resolve(false);
  }

  private finish(op: Operation, value: boolean): void {
    if (this.operation !== op) return;
    this.stop(op);
    if (this.failedCleanup) {
      this.active = false;
      try {
        this.quarantine();
      } catch {
        this.failedCleanup = true;
      }
      op.resolve(false);
      return;
    }
    op.resolve(value);
  }

  private stop(op: Operation): void {
    if (this.operation === op) this.operation = null;
    if (op.timeout !== null) clearTimeout(op.timeout);
    try {
      op.subscriber?.unsubscribe();
    } catch {
      this.failedCleanup = true;
    }
  }
}
