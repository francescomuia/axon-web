import { Component, inject, signal } from '@angular/core';
import { NewOidcFlowService } from '../auth/new-oidc-flow.service';

@Component({
  selector: 'app-dev-oidc-check',
  template: `
    <section aria-label="Verifica OIDC integrata">
      <h2>Verifica OIDC locale F3-T02.2</h2>
      <p>Stato: {{ status() }}</p>
      <p>Non vengono mostrati token o dati della transazione.</p>
      <button type="button" (click)="login()" [disabled]="busy()">Login Keycloak locale</button>
      <button type="button" (click)="check()" [disabled]="busy()">Verifica sessione</button>
      <p>Il refresh automatico è disattivato per questa prova.</p>
    </section>
  `,
})
export class OidcCheckComponent {
  private readonly flow = inject(NewOidcFlowService);
  protected readonly status = signal(this.displayStatus());
  protected readonly busy = signal(false);

  protected async login(): Promise<void> {
    this.busy.set(true);
    this.status.set('avvio login');
    try {
      await this.flow.startLogin();
    } catch {
      this.status.set('errore avvio login');
      this.busy.set(false);
    }
  }

  protected async check(): Promise<void> {
    this.busy.set(true);
    try {
      const tokenAvailable = (await this.flow.getAccessToken()) !== '';
      this.status.set(
        tokenAvailable
          ? 'autenticato'
          : this.flow.status === 'callback-error'
            ? 'errore callback o storage'
            : 'non autenticato',
      );
    } catch {
      this.status.set('errore verifica');
    } finally {
      this.busy.set(false);
    }
  }

  private displayStatus(): string {
    if (this.flow.status === 'authenticated') return 'autenticato';
    if (this.flow.status === 'callback-error') return 'errore callback o storage';
    return 'non autenticato';
  }
}
