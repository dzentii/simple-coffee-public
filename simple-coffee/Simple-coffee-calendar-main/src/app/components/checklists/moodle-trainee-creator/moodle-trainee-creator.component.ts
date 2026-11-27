import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, OnInit, inject } from '@angular/core';
import { ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AuthService, User } from '../../../services/auth.service';
import { CoffeeShop, CoffeeShopService } from '../../../services/coffee-shop.service';
import { environment } from '../../../../environments/environment';

interface CoffeeShopOption {
  id: string;
  name: string;
  moodleName?: string | null;
  address?: string | null;
}

interface TraineeCreatePayload {
  lastName: string;
  firstName: string;
  patronymic: string;
  email: string;
  phone: string;
  coffeeShopId?: string;
}

interface MoodleTraineeCreateResponse {
  success: boolean;
  data?: {
    login?: string;
    generatedPassword?: string;
    moodleUserId?: string | number;
    coffeeShop?: {
      id?: string;
      _id?: string;
      name?: string | null;
      moodleName?: string | null;
    } | null;
    moodleSync?: {
      created?: number;
      updated?: number;
      skipped?: number;
    } | null;
    moodleSyncError?: string | null;
  };
  message?: string;
}

@Component({
  selector: 'app-moodle-trainee-creator',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, RouterLink],
  templateUrl: './moodle-trainee-creator.component.html',
  styleUrl: './moodle-trainee-creator.component.scss',
})
export class MoodleTraineeCreatorComponent implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly authService = inject(AuthService);
  private readonly coffeeShopService = inject(CoffeeShopService);
  private readonly fb = inject(FormBuilder);
  private readonly apiUrl = `${environment.apiUrl}`;

  currentUser: User | null = null;
  currentCoffeeShop: CoffeeShop | null = null;
  accessDenied = false;
  loadingCoffeeShops = false;
  creating = false;
  pageMessage = 'Проверяем доступ...';
  messageKind: 'info' | 'success' | 'error' = 'info';
  coffeeShops: CoffeeShopOption[] = [];
  resultLines: string[] = [];

  readonly form = this.fb.group({
    lastName: ['', [Validators.required, Validators.maxLength(100)]],
    firstName: ['', [Validators.required, Validators.maxLength(100)]],
    patronymic: ['', [Validators.required, Validators.maxLength(100)]],
    email: ['', [Validators.required, Validators.email]],
    phone: ['', [Validators.required, Validators.maxLength(30)]],
    coffeeShopId: [''],
  });

  ngOnInit(): void {
    this.initializePage();
  }

  get currentRoleLabel(): string {
    const role = this.currentUser?.role;
    if (role === 'admin') return 'Администратор';
    if (role === 'supervisor') return 'Управляющий';
    if (role === 'manager') return 'Менеджер';
    return 'Пользователь';
  }

  get currentCoffeeShopLabel(): string {
    const label = this.formatCoffeeShopDisplayName(this.currentCoffeeShop);
    if (label && label !== 'Кофейня') {
      return label;
    }

    return 'Кофейня управляющего';
  }

  get canChooseCoffeeShop(): boolean {
    return this.currentUser?.role === 'admin';
  }

  get fixedCoffeeShopId(): string {
    return this.extractCoffeeShopId(this.currentUser?.coffeeShop);
  }

  initializePage(): void {
    this.currentUser = this.authService.getCurrentUserValue();
    this.currentCoffeeShop = null;
    this.accessDenied = false;
    this.resultLines = ['После создания здесь появятся логин и пароль сотрудника.'];

    if (!this.currentUser) {
      this.accessDenied = true;
      this.pageMessage = 'Не удалось определить пользователя. Перезайдите в систему.';
      this.messageKind = 'error';
      return;
    }

    if (this.currentUser.role !== 'admin' && this.currentUser.role !== 'supervisor') {
      this.accessDenied = true;
      this.pageMessage = 'Эта страница доступна только администратору и управляющему.';
      this.messageKind = 'error';
      return;
    }

    const coffeeShopId = this.fixedCoffeeShopId;
    if (coffeeShopId) {
      this.loadCurrentCoffeeShop(coffeeShopId);
    }

    if (this.currentUser.role === 'admin') {
      this.pageMessage = 'Выберите кофейню и заполните данные сотрудника.';
      this.messageKind = 'info';
      this.loadCoffeeShops();
      return;
    }

    if (!coffeeShopId) {
      this.accessDenied = true;
      this.pageMessage = 'Не удалось определить кофейню из профиля управляющего.';
      this.messageKind = 'error';
      return;
    }

    this.form.patchValue({ coffeeShopId });
    this.pageMessage = 'Управляющий создаёт пользователя только для своей кофейни.';
    this.messageKind = 'info';
  }

  loadCoffeeShops(): void {
    this.loadingCoffeeShops = true;
    this.http.get<{ success: boolean; data?: { coffeeShops?: Array<{ id?: string; _id?: string; name?: string | null; moodleName?: string | null }> } }>(
      `${this.apiUrl}/admin/moodle/trainee/coffee-shops`
    ).subscribe({
      next: (response) => {
        const shops = response.data?.coffeeShops ?? [];
        this.coffeeShops = shops
          .map((shop) => ({
            id: this.extractCoffeeShopId(shop),
            name: this.formatCoffeeShopDisplayName(shop),
            moodleName: this.extractCoffeeShopMoodleName(shop),
          }))
          .filter((shop) => !!shop.id);

        this.loadingCoffeeShops = false;

        if (!this.coffeeShops.length) {
          this.pageMessage = 'Не удалось загрузить список кофеен.';
          this.messageKind = 'error';
          return;
        }

        const existing = this.extractCoffeeShopId(this.currentUser?.coffeeShop);
        const defaultShop = existing || this.coffeeShops[0].id;
        this.form.patchValue({ coffeeShopId: defaultShop });
      },
      error: () => {
        this.loadingCoffeeShops = false;
        this.pageMessage = 'Не удалось загрузить список кофеен.';
        this.messageKind = 'error';
      },
    });
  }

  submit(): void {
    if (this.accessDenied || this.creating) {
      return;
    }

    this.form.markAllAsTouched();
    if (this.form.invalid) {
      this.pageMessage = 'Заполните все обязательные поля.';
      this.messageKind = 'error';
      return;
    }

    const raw = this.form.getRawValue();
    const payload: TraineeCreatePayload = {
      lastName: raw.lastName?.trim() ?? '',
      firstName: raw.firstName?.trim() ?? '',
      patronymic: raw.patronymic?.trim() ?? '',
      email: raw.email?.trim() ?? '',
      phone: raw.phone?.trim() ?? '',
    };

    if (!payload.lastName || !payload.firstName || !payload.patronymic || !payload.email || !payload.phone) {
      this.pageMessage = 'Заполните все поля формы.';
      this.messageKind = 'error';
      return;
    }

    if (this.canChooseCoffeeShop) {
      const coffeeShopId = raw.coffeeShopId?.trim() ?? '';
      if (!coffeeShopId) {
        this.pageMessage = 'Выберите кофейню.';
        this.messageKind = 'error';
        return;
      }
      payload.coffeeShopId = coffeeShopId;
    }

    this.creating = true;
    this.pageMessage = 'Создаём пользователя...';
    this.messageKind = 'info';

    this.http.post<MoodleTraineeCreateResponse>(`${this.apiUrl}/admin/moodle/trainees`, payload).subscribe({
      next: (response) => {
        const data = response.data ?? {};
        this.creating = false;
        this.messageKind = 'success';
        this.pageMessage = 'Пользователь успешно создан.';
        this.resultLines = [
          'Пользователь успешно создан.',
          data.login ? `Логин: ${data.login}` : '',
          data.generatedPassword ? `Пароль: ${data.generatedPassword}` : '',
          data.coffeeShop?.moodleName || data.coffeeShop?.name ? `Кофейня: ${data.coffeeShop.moodleName || data.coffeeShop.name}` : '',
          data.moodleUserId ? `Moodle ID: ${data.moodleUserId}` : '',
          data.moodleSync
            ? `Синхронизация в сайт: создано ${data.moodleSync.created || 0}, обновлено ${data.moodleSync.updated || 0}, пропущено ${data.moodleSync.skipped || 0}`
            : '',
          data.moodleSyncError ? `Синхронизация в сайт: ${data.moodleSyncError}` : '',
        ].filter(Boolean) as string[];
      },
      error: (error) => {
        this.creating = false;
        this.messageKind = 'error';
        this.pageMessage = error?.error?.message ?? 'Не удалось создать пользователя.';
      },
    });
  }

  resetForm(): void {
    const coffeeShopId = this.canChooseCoffeeShop
      ? this.form.get('coffeeShopId')?.value || (this.coffeeShops[0]?.id ?? '')
      : this.fixedCoffeeShopId;

    this.form.reset({
      lastName: '',
      firstName: '',
      patronymic: '',
      email: '',
      phone: '',
      coffeeShopId,
    });

    if (!this.canChooseCoffeeShop && coffeeShopId) {
      this.form.patchValue({ coffeeShopId });
    }

    this.pageMessage = this.canChooseCoffeeShop
      ? 'Выберите кофейню и заполните форму заново.'
      : 'Форма очищена. Кофейня управляющего сохранена.';
    this.messageKind = 'info';
    this.resultLines = ['После создания здесь появятся логин и пароль сотрудника.'];
  }

  logout(): void {
    this.authService.logout().subscribe();
  }

  private loadCurrentCoffeeShop(coffeeShopId: string): void {
    this.coffeeShopService.getTeamMembers(coffeeShopId).subscribe({
      next: (response) => {
        const coffeeShop = response.data?.coffeeShop;
        this.currentCoffeeShop = coffeeShop
          ? {
              _id: coffeeShop._id ?? coffeeShop.id ?? coffeeShopId,
              name: this.formatCoffeeShopDisplayName(coffeeShop),
              moodleName: coffeeShop.moodleName ?? null,
              address: coffeeShop.address ?? '',
              phone: '',
              openTime: '',
              closeTime: '',
              timezone: '',
              attendanceAllowedIps: [],
              maxBaristasPerShift: 0,
              isActive: true,
              createdAt: '',
              updatedAt: '',
            }
          : null;
      },
      error: () => {
        this.currentCoffeeShop = null;
      },
    });
  }

  coffeeShopLabel(option: CoffeeShopOption): string {
    return this.formatCoffeeShopDisplayName(option);
  }

  private extractCoffeeShopId(value: unknown): string {
    if (!value) {
      return '';
    }

    if (typeof value === 'string') {
      return value.trim();
    }

    if (typeof value === 'object') {
      const record = value as Record<string, unknown>;
      const id = record['id'] ?? record['_id'];
      return typeof id === 'string' ? id.trim() : '';
    }

    return '';
  }

  private extractCoffeeShopName(value: unknown): string {
    return this.formatCoffeeShopDisplayName(value);
  }

  private extractCoffeeShopMoodleName(value: unknown): string {
    if (!value) {
      return '';
    }

    if (typeof value === 'string') {
      return value.trim();
    }

    if (typeof value === 'object') {
      const record = value as Record<string, unknown>;
      const moodleName = record['moodleName'];
      return typeof moodleName === 'string' ? moodleName.trim() : '';
    }

    return '';
  }

  private formatCoffeeShopDisplayName(value: unknown): string {
    if (!value) {
      return '';
    }

    if (typeof value === 'string') {
      const normalized = value.trim();
      if (!normalized) {
        return '';
      }

      if (/^Кофейня\s*\(ID:/i.test(normalized) || /^[a-f0-9]{24}$/i.test(normalized)) {
        return 'Кофейня';
      }

      return normalized;
    }

    if (typeof value === 'object') {
      const record = value as Record<string, unknown>;
      const moodleName = record['moodleName'];
      if (typeof moodleName === 'string' && moodleName.trim()) {
        return moodleName.trim();
      }

      const name = record['name'];
      if (typeof name === 'string') {
        const normalized = name.trim();
        if (!normalized) {
          return '';
        }

        if (/^Кофейня\s*\(ID:/i.test(normalized) || /^[a-f0-9]{24}$/i.test(normalized)) {
          return 'Кофейня';
        }

        return normalized;
      }
    }

    return '';
  }
}
