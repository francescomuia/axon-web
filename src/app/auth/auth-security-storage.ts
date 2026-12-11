import { Injectable } from '@angular/core';
import { AbstractSecurityStorage } from 'angular-auth-oidc-client';
import { Subject } from 'rxjs';

import { SplitStore } from './split-store.mjs';

@Injectable()
export class AuthSecurityStorage extends AbstractSecurityStorage {
  private instance: SplitStore | undefined;
  private quarantined = false;
  private readonly quarantineEvent = new Subject<void>();
  readonly quarantine$ = this.quarantineEvent.asObservable();

  get isQuarantined(): boolean {
    return this.quarantined;
  }

  quarantine(): void {
    if (this.quarantined) return;
    this.quarantined = true;
    try {
      this.instance?.discardMemory();
    } finally {
      this.quarantineEvent.next();
    }
  }

  private get store(): SplitStore {
    return (this.instance ??= new SplitStore(window.sessionStorage));
  }

  override read(key: string): string | null {
    if (this.quarantined) return null;
    try {
      return this.store.read(key);
    } catch (error) {
      this.quarantine();
      throw error;
    }
  }

  override write(key: string, value: string): void {
    if (this.quarantined) throw new Error('Storage OIDC non disponibile');
    try {
      this.store.write(key, value);
    } catch (error) {
      // Alcune subscription interne possono sopprimere l'eccezione: l'errore
      // deve restare visibile al gate anche dopo il completamento apparente.
      this.quarantine();
      throw error;
    }
  }

  override remove(key: string): void {
    try {
      this.store.remove(key);
    } catch (error) {
      this.quarantine();
      throw error;
    }
  }

  override clear(): void {
    try {
      this.store.clear();
    } catch (error) {
      this.quarantine();
      throw error;
    }
  }

  clearTransaction(): void {
    try {
      this.store.clearTransaction();
    } catch (error) {
      this.quarantine();
      throw error;
    }
  }
}
