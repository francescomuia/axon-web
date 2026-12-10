import { Injectable } from '@angular/core';
import { OAuthStorage } from 'angular-oauth2-oidc';

@Injectable()
export class OidcStorage implements OAuthStorage {
  private readonly memory = new Map<string, string>();

  private readonly temporaryKeys = new Set(['nonce', 'PKCE_verifier']);

  private sessionKey(key: string): string {
    return `axon.oidc.transaction.${key}`;
  }

  getItem(key: string): string | null {
    if (this.temporaryKeys.has(key)) {
      return sessionStorage.getItem(this.sessionKey(key));
    }

    return this.memory.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    if (this.temporaryKeys.has(key)) {
      sessionStorage.setItem(this.sessionKey(key), value);
      return;
    }

    this.memory.set(key, value);
  }

  removeItem(key: string): void {
    if (this.temporaryKeys.has(key)) {
      sessionStorage.removeItem(this.sessionKey(key));
      return;
    }

    this.memory.delete(key);
  }

  clearTransaction(): void {
    for (const key of this.temporaryKeys) {
      sessionStorage.removeItem(this.sessionKey(key));
    }
  }

  clearMemory(): void {
    this.memory.clear();
  }
}
