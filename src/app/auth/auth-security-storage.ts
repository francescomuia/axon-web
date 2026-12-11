import { Injectable } from '@angular/core';
import { AbstractSecurityStorage } from 'angular-auth-oidc-client';

import { SplitStore } from './split-store.mjs';

@Injectable()
export class AuthSecurityStorage extends AbstractSecurityStorage {
  private instance: SplitStore | undefined;
  private quarantined = false;

  get isQuarantined(): boolean {
    return this.quarantined;
  }

  quarantine(): void {
    this.quarantined = true;
    this.instance?.discardMemory();
  }

  private get store(): SplitStore {
    return (this.instance ??= new SplitStore(window.sessionStorage));
  }

  override read(key: string): string | null {
    if (this.quarantined) return null;
    return this.store.read(key);
  }

  override write(key: string, value: string): void {
    if (this.quarantined) throw new Error('Storage OIDC non disponibile');
    this.store.write(key, value);
  }

  override remove(key: string): void {
    this.store.remove(key);
  }

  override clear(): void {
    this.store.clear();
  }

  clearTransaction(): void {
    this.store.clearTransaction();
  }
}
