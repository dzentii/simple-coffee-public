import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { LegacyLayoutComponent } from '../../shedule/layout/legacy-layout.component';

@Component({
  selector: 'app-checklists-layout',
  standalone: true,
  imports: [CommonModule, RouterLink, RouterLinkActive, RouterOutlet, LegacyLayoutComponent],
  templateUrl: './checklists-layout.component.html',
  styleUrl: './checklists-layout.component.scss',
})
export class ChecklistsLayoutComponent {
  private readonly router = inject(Router);

  showChecklistsTab = false;

  get isPersonnelTabsMode(): boolean {
    return this.router.url.startsWith('/staff/personnel')
      || this.router.url.startsWith('/staff/personnel-dismissed')
      || this.router.url.startsWith('/staff/medical');
  }

  get isVacanciesMode(): boolean {
    return this.router.url.startsWith('/staff/vacancies');
  }

  get isMoodleTraineeCreatorMode(): boolean {
    return this.router.url.startsWith('/staff/moodle-trainee-creator');
  }

}
