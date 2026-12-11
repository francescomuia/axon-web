import { Routes } from '@angular/router';
import { OidcCheckComponent } from './dev/oidc-check.component';

// Il file è sostituito alla build soltanto in modalità integrata locale.
export const routes: Routes = [{ path: '', component: OidcCheckComponent }];
