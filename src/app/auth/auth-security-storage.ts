import { Injectable } from '@angular/core';
import { AbstractSecurityStorage } from 'angular-auth-oidc-client';

import { SplitStore } from './split-store.mjs';

@Injectable()
export class AuthSecurityStorage extends AbstractSecurityStorage {
  private instance: SplitStore | undefined;

  private get store(): SplitStore {
    return (this.instance ??= new SplitStore(window.sessionStorage));
  }

  override read(key: string): string | null {
    return this.store.read(key);
  }

  override write(key: string, value: string): void {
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
