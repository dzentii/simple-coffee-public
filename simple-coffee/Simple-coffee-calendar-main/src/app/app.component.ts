// src/app/app.component.ts
import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { TuiRoot } from '@taiga-ui/core';
import { SiteDialogComponent } from './shared/components/site-dialog/site-dialog.component';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, TuiRoot, SiteDialogComponent],
  template: `
    <tui-root>
      <router-outlet />
      <app-site-dialog />
    </tui-root>
  `,
  styles: []
})
export class AppComponent {
  title = 'my-auth-app';
}