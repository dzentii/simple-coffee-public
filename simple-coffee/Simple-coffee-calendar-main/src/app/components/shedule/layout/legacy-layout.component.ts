import { Component, computed, inject, input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { TuiIcon } from '@taiga-ui/core';
import { AuthService } from '../../../services/auth.service';

type LayoutMode = 'admin' | 'barista';

interface LegacyNavItem {
  id: string;
  label: string;
  icon: string;
  route?: string;
  externalUrl?: string;
  openInNewTab?: boolean;
  exact?: boolean;
}

@Component({
  selector: 'app-legacy-layout',
  standalone: true,
  imports: [CommonModule, RouterLink, RouterLinkActive, TuiIcon],
  templateUrl: './legacy-layout.component.html',
  styleUrl: './legacy-layout.component.scss'
})
export class LegacyLayoutComponent {
  readonly mode = input<LayoutMode>('admin');

  private readonly authService = inject(AuthService);

  protected readonly currentUser = computed(() => this.authService.getCurrentUserValue());
  protected readonly userInitials = computed(() => {
    const fullName = this.currentUser()?.fullName?.trim() || '';
    if (!fullName) {
      return 'SC';
    }

    const parts = fullName.split(/\s+/).filter(Boolean);
    const initials = parts.slice(0, 2).map((part) => part[0]?.toUpperCase() || '').join('');
    return initials || 'SC';
  });

  get sidebarTitle(): string {
    if (this.mode() === 'admin') {
      return 'Управление';
    }

    const role = this.currentUser()?.role;
    if (role === 'manager') return 'Менеджер';
    if (role === 'supervisor') return 'Управляющий';
    if (role === 'admin') return 'Администратор';
    return 'Бариста';
  }

  protected readonly navItems = computed<LegacyNavItem[]>(() => {
    if (this.mode() === 'barista') {
      return [
        { id: 'person-schedule', route: '/person-schedule', label: 'Расписание', icon: '@tui.calendar', exact: true },
        { id: 'employee-requests', route: '/employee-requests', label: 'Запросы', icon: '@tui.bell', exact: true },
        {
          id: 'employee-learning',
          externalUrl: 'https://learning.example.com/',
          label: 'Перейти на платформу обучения',
          icon: '@tui.graduation-cap',
          openInNewTab: true
        }
      ];
    }

    const role = this.currentUser()?.role;
    const canOpenChecklistPages = role === 'admin' || role === 'manager' || role === 'supervisor';
    const canAddNewUser = role === 'admin' || role === 'supervisor';
    const canOpenLearningPlatform = role === 'admin' || role === 'manager' || role === 'supervisor';

    return [
      ...(role === 'admin'
        ? [{ id: 'overview', route: '/overview', label: 'Обзор', icon: '@tui.layout-dashboard', exact: true }]
        : []),
      { id: 'admin-schedule', route: '/admin-schedule', label: 'Расписание Кофейни', icon: '@tui.calendar', exact: true },
      ...((role === 'manager' || role === 'supervisor')
        ? [{ id: 'my-shift', route: '/person-schedule', label: 'Моя смена', icon: '@tui.user', exact: true }]
        : []),
      ...(role === 'admin'
        ? [
            { id: 'coffee-shops', route: '/coffee-shops', label: 'Кофейни', icon: '@tui.store', exact: true }
          ]
        : []),
      ...(canOpenChecklistPages
        ? [
            { id: 'staff-statistics', route: '/staff/statistics', label: 'Статистика', icon: '@tui.clipboard-list', exact: false },
            { id: 'staff-personnel', route: '/staff/personnel', label: 'Персонал', icon: '@tui.users', exact: false },
            { id: 'staff-vacancies', route: '/staff/vacancies', label: 'Вакансии', icon: '@tui.briefcase', exact: false }
          ]
        : []),
      ...(canAddNewUser
        ? [
            {
              id: 'moodle-trainee-creator',
              route: '/checklists/moodle-trainee-creator',
              label: 'Добавить нового пользователя',
              icon: '@tui.user-plus',
              exact: true
            }
          ]
        : []),
      ...(canOpenLearningPlatform
        ? [
            {
              id: 'employee-learning',
              externalUrl: 'https://learning.example.com/',
              label: 'Перейти на платформу обучения',
              icon: '@tui.graduation-cap',
              openInNewTab: true
            }
          ]
        : [])
    ];
  });

  protected logout(): void {
    this.authService.logout().subscribe();
  }
}
