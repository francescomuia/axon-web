import { RefreshCoordinator } from './refresh-coordinator.experimental';

// Esperimento non collegato all'app. Un'istanza rappresenta una sola sessione.
// Non revoca richieste già inviate e non è un confine di sicurezza runtime.
export class RefreshSessionExperiment {
  private epoch = 0;
  private renewal: Promise<boolean> | null = null;
  private revoked = false;

  constructor(
    private readonly coordinator: RefreshCoordinator,
    private readonly readToken: () => Promise<string>,
  ) {}

  refresh(): Promise<boolean> {
    if (this.revoked || !this.coordinator.isActive) return Promise.resolve(false);
    if (this.renewal) return this.renewal;
    this.epoch++;
    const pending = this.coordinator.refresh().then((valid) => {
      if (!valid || this.revoked || !this.coordinator.isActive) {
        this.revoke();
        return false;
      }
      return true;
    });
    this.renewal = pending.finally(() => {
      this.renewal = null;
    });
    return this.renewal;
  }

  async getAccessToken(): Promise<string> {
    if (this.revoked || this.renewal || !this.coordinator.isActive) return '';
    const epoch = this.epoch;
    try {
      const token = await this.readToken();
      if (this.revoked || this.renewal || !this.coordinator.isActive || epoch !== this.epoch)
        return '';
      return token;
    } catch {
      this.revoke();
      return '';
    }
  }

  revoke(): void {
    if (this.revoked) return;
    this.revoked = true;
    this.epoch++;
    this.coordinator.revoke();
  }
}
