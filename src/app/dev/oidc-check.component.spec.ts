import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NewOidcFlowService } from '../auth/new-oidc-flow.service';
import { OidcCheckComponent } from './oidc-check.component';

describe('OidcCheckComponent', () => {
  const flow = {
    status: 'idle',
    startLogin: vi.fn(),
    getAccessToken: vi.fn(),
  };
  beforeEach(() => {
    flow.status = 'idle';
    flow.startLogin.mockReset();
    flow.getAccessToken.mockReset();
    TestBed.configureTestingModule({
      imports: [OidcCheckComponent],
      providers: [{ provide: NewOidcFlowService, useValue: flow }],
    });
  });
  it('avvia il login senza mostrare dati della transazione', async () => {
    flow.startLogin.mockResolvedValue(undefined);
    const fixture = TestBed.createComponent(OidcCheckComponent);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    (element.querySelectorAll('button')[0] as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(flow.startLogin).toHaveBeenCalledOnce();
    expect(element.textContent).not.toContain('token-fittizio');
  });
  it('non visualizza token quando la verifica riesce', async () => {
    flow.getAccessToken.mockResolvedValue('token-fittizio');
    const fixture = TestBed.createComponent(OidcCheckComponent);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    (element.querySelectorAll('button')[1] as HTMLButtonElement).click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(element.textContent).toContain('Stato: autenticato');
    expect(element.textContent).not.toContain('token-fittizio');
  });
  it('segnala non autenticato se il servizio non restituisce il token', async () => {
    flow.status = 'authenticated';
    flow.getAccessToken.mockResolvedValue('');
    const fixture = TestBed.createComponent(OidcCheckComponent);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    (element.querySelectorAll('button')[1] as HTMLButtonElement).click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(element.textContent).toContain('Stato: non autenticato');
  });
  it('non stampa la causa di un errore di avvio', async () => {
    flow.startLogin.mockRejectedValue(new Error('dato-fittizio-da-non-mostrare'));
    const fixture = TestBed.createComponent(OidcCheckComponent);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    (element.querySelectorAll('button')[0] as HTMLButtonElement).click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(element.textContent).toContain('errore avvio login');
    expect(element.textContent).not.toContain('dato-fittizio-da-non-mostrare');
  });
});
