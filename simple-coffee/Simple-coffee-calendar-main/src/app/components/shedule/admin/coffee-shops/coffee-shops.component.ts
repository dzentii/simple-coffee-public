// src/app/components/shedule/admin/coffee-shops/coffee-shops.component.ts
import { Component, HostListener, inject, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  CoffeeShopService,
  CoffeeShop,
  CoffeeShopCreate,
  CoffeeShopEntrepreneur
} from '../../../../services/coffee-shop.service';
import { LegacyLayoutComponent } from '../../layout/legacy-layout.component';
import { BackdropCloseGuardDirective } from '../../../../shared/directives/backdrop-close-guard.directive';
import { SiteDialogService } from '../../../../shared/services/site-dialog.service';

@Component({
  selector: 'app-coffee-shops',
  standalone: true,
  imports: [CommonModule, FormsModule, LegacyLayoutComponent, BackdropCloseGuardDirective],
  templateUrl: './coffee-shops.component.html',
  styleUrls: ['./coffee-shops.component.scss']
})
export class CoffeeShopsComponent implements OnInit {
  private coffeeShopService = inject(CoffeeShopService);
  private siteDialog = inject(SiteDialogService);
  private readonly allShopsLimit = 500;

  // UI State
  showAddModal = false;
  editingShop: CoffeeShop | null = null;
  isLoading = false;
  error: string | null = null;
  isEntrepreneurSaving = false;
  isEntrepreneurDeleting = false;

  // Data
  coffeeShops: CoffeeShop[] = [];
  individualEntrepreneurs: CoffeeShopEntrepreneur[] = [];
  
  totalShops = 0;

  // Form Data
  formData: CoffeeShopCreate = {
    name: '',
    individualEntrepreneurId: '',
    address: '',
    phone: '',
    openTime: '08:00',
    closeTime: '20:00',
    timezone: 'Asia/Yekaterinburg',
    maxBaristasPerShift: 3
  };
  attendanceAllowedIpsText = '';
  showEntrepreneurDropdown = false;
  showEntrepreneurEditor = false;
  editingEntrepreneur: CoffeeShopEntrepreneur | null = null;
  entrepreneurDraftName = '';

  ngOnInit() {
    this.loadCoffeeShopEntrepreneurs();
    this.loadCoffeeShops();
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent) {
    const target = event.target as HTMLElement | null;
    if (!target?.closest('.entrepreneur-picker')) {
      this.showEntrepreneurDropdown = false;
    }
  }

  /**
   * Загрузить список кофеен из API
   */
  loadCoffeeShops() {
    this.isLoading = true;
    this.error = null;

    console.log('Загрузка кофеен...', {
      page: 1,
      limit: this.allShopsLimit,
      apiUrl: this.coffeeShopService['apiUrl'] // для отладки
    });

    this.coffeeShopService.getCoffeeShops({
      page: 1,
      limit: this.allShopsLimit
    }).subscribe({
      next: (response: any) => {
        console.log('Получен ответ:', response);
        
        // Проверяем формат ответа от backend
        if (response.success && response.data) {
          // Формат: { success: true, data: { coffeeShops: [...], pagination: {...} } }
          this.coffeeShops = this.sortCoffeeShops(response.data.coffeeShops || []);
          this.totalShops = response.data.pagination?.total || this.coffeeShops.length;
        } else if (response.coffeeShops) {
          // Формат: { coffeeShops: [...], total: ..., page: ... }
          this.coffeeShops = this.sortCoffeeShops(response.coffeeShops);
          this.totalShops = response.total || this.coffeeShops.length;
        } else {
          console.error('Неожиданный формат ответа:', response);
          this.coffeeShops = [];
          this.totalShops = 0;
        }
        
        this.isLoading = false;
      },
      error: (err: any) => {
        console.error('Ошибка загрузки:', err);
        
        // Проверяем, не редирект ли это на login
        if (err.url?.includes('/login')) {
          this.error = 'Требуется авторизация. Пожалуйста, войдите в систему.';
        } else if (err.status === 0) {
          this.error = 'Не удается подключиться к серверу. Проверьте, что backend запущен.';
        } else {
          this.error = err.error?.message || `Ошибка при загрузке кофеен (${err.status})`;
        }
        
        this.isLoading = false;
      }
    });
  }

  loadCoffeeShopEntrepreneurs() {
    this.coffeeShopService.getCoffeeShopEntrepreneurs().subscribe({
      next: (response: any) => {
        const entrepreneurs = Array.isArray(response?.data?.entrepreneurs)
          ? response.data.entrepreneurs
          : Array.isArray(response?.entrepreneurs)
            ? response.entrepreneurs
            : [];

        this.individualEntrepreneurs = [...entrepreneurs].sort((a, b) =>
          (a.name || '').localeCompare(b.name || '', 'ru-RU', { sensitivity: 'base' })
        );

        if (this.showAddModal && this.editingShop && !this.formData.individualEntrepreneurId) {
          const matchedId = this.findEntrepreneurIdByName(this.editingShop.individualEntrepreneur || '');
          if (matchedId) {
            this.formData.individualEntrepreneurId = matchedId;
          }
        }
      },
      error: (err: any) => {
        console.error('Ошибка загрузки ИП:', err);
      }
    });
  }

  private sortCoffeeShops(shops: CoffeeShop[]): CoffeeShop[] {
    return [...shops].sort((a, b) =>
      (a.name || '').localeCompare(b.name || '', 'ru-RU', { sensitivity: 'base' })
    );
  }

  /**
   * Открыть модальное окно для редактирования
   */
  editShop(shop: CoffeeShop) {
    this.editingShop = shop;
    const entrepreneurId =
      shop.individualEntrepreneurId ||
      this.findEntrepreneurIdByName(shop.individualEntrepreneur || '');
    this.formData = {
      name: shop.name,
      individualEntrepreneurId: entrepreneurId || '',
      address: shop.address,
      phone: shop.phone,
      openTime: shop.openTime,
      closeTime: shop.closeTime,
      timezone: shop.timezone,
      maxBaristasPerShift: shop.maxBaristasPerShift,
      attendanceAllowedIps: shop.attendanceAllowedIps || []
    };
    this.attendanceAllowedIpsText = (shop.attendanceAllowedIps || []).join('\n');
    this.showAddModal = true;
    this.showEntrepreneurDropdown = false;
  }

  /**
   * Удалить (деактивировать) кофейню
   */
  async deleteShop(shop: CoffeeShop): Promise<void> {
    const confirmed = await this.siteDialog.confirm(`Вы уверены, что хотите деактивировать "${shop.name}"?`);
    if (!confirmed) {
      return;
    }

    this.isLoading = true;
    this.error = null;

    this.coffeeShopService.deleteCoffeeShop(shop._id).subscribe({
      next: () => {
        console.log('Кофейня деактивирована');
        this.loadCoffeeShops(); // Перезагрузить список
        this.isLoading = false;
      },
      error: (err: any) => {
        this.error = err.error?.message || 'Ошибка при удалении кофейни';
        this.isLoading = false;
        console.error('Ошибка удаления:', err);
      }
    });
  }

  /**
   * Активировать кофейню
   */
  activateShop(shop: CoffeeShop) {
    this.isLoading = true;
    this.error = null;

    this.coffeeShopService.activateCoffeeShop(shop._id).subscribe({
      next: () => {
        console.log('Кофейня активирована');
        this.loadCoffeeShops();
        this.isLoading = false;
      },
      error: (err: any) => {
        this.error = err.error?.message || 'Ошибка при активации кофейни';
        this.isLoading = false;
        console.error('Ошибка активации:', err);
      }
    });
  }

  /**
   * Закрыть модальное окно
   */
  closeModal() {
    this.showAddModal = false;
    this.editingShop = null;
    this.showEntrepreneurDropdown = false;
    this.closeEntrepreneurEditor();
    this.resetForm();
    this.error = null;
  }

  /**
   * Сохранить кофейню (создать или обновить)
   */
  saveShop() {
    // Валидация
    if (!this.formData.name || !this.formData.address || !this.formData.phone) {
      this.error = 'Пожалуйста, заполните все обязательные поля';
      return;
    }

    this.isLoading = true;
    this.error = null;
    const attendanceAllowedIps = this.parseAttendanceAllowedIps();
    const payload: CoffeeShopCreate = {
      ...this.formData,
      attendanceAllowedIps
    };

    if (this.editingShop) {
      // Обновление существующей кофейни
      this.coffeeShopService.updateCoffeeShop(this.editingShop._id, payload).subscribe({
        next: (response: any) => {
          console.log('Кофейня обновлена:', response);
          this.loadCoffeeShops();
          this.closeModal();
          this.isLoading = false;
        },
        error: (err: any) => {
          this.error = err.error?.message || 'Ошибка при обновлении кофейни';
          this.isLoading = false;
          console.error('Ошибка обновления:', err);
        }
      });
    } else {
      // Создание новой кофейни
      this.coffeeShopService.createCoffeeShop(payload).subscribe({
        next: (response: any) => {
          console.log('Кофейня создана:', response);
          this.loadCoffeeShops();
          this.closeModal();
          this.isLoading = false;
        },
        error: (err: any) => {
          this.error = err.error?.message || 'Ошибка при создании кофейни';
          this.isLoading = false;
          console.error('Ошибка создания:', err);
        }
      });
    }
  }

  /**
   * Сбросить форму
   */
  resetForm() {
    this.formData = {
      name: '',
      individualEntrepreneurId: '',
      address: '',
      phone: '',
      openTime: '08:00',
      closeTime: '20:00',
      timezone: 'Asia/Yekaterinburg',
      maxBaristasPerShift: 3
    };
    this.attendanceAllowedIpsText = '';
  }

  private findEntrepreneurIdByName(nameRaw: string): string {
    const normalized = this.normalizeEntrepreneurName(nameRaw);
    if (!normalized) {
      return '';
    }

    const match = this.individualEntrepreneurs.find((entrepreneur) =>
      this.normalizeEntrepreneurName(entrepreneur.name) === normalized
    );

    return match?._id || '';
  }

  private normalizeEntrepreneurName(value: string | null | undefined): string {
    return (value || '').replace(/\s+/g, ' ').trim().toLowerCase();
  }

  trackByEntrepreneur(_index: number, entrepreneur: CoffeeShopEntrepreneur): string {
    return entrepreneur._id;
  }

  getSelectedEntrepreneurName(): string {
    const selectedId = this.formData.individualEntrepreneurId || '';
    if (!selectedId) {
      return 'ИП не указан';
    }

    return (
      this.individualEntrepreneurs.find((entrepreneur) => entrepreneur._id === selectedId)?.name ||
      this.editingShop?.individualEntrepreneur ||
      'ИП не указан'
    );
  }

  toggleEntrepreneurDropdown(event?: MouseEvent) {
    event?.stopPropagation();
    this.showEntrepreneurDropdown = !this.showEntrepreneurDropdown;
  }

  selectEntrepreneur(entrepreneur: CoffeeShopEntrepreneur | null) {
    this.formData.individualEntrepreneurId = entrepreneur?._id || '';
    this.showEntrepreneurDropdown = false;
  }

  openEntrepreneurEditor(entrepreneur: CoffeeShopEntrepreneur | null = null, event?: MouseEvent) {
    event?.stopPropagation();
    this.editingEntrepreneur = entrepreneur;
    this.entrepreneurDraftName = entrepreneur?.name || '';
    this.showEntrepreneurEditor = true;
  }

  closeEntrepreneurEditor() {
    this.showEntrepreneurEditor = false;
    this.editingEntrepreneur = null;
    this.entrepreneurDraftName = '';
    this.isEntrepreneurSaving = false;
    this.isEntrepreneurDeleting = false;
    this.error = null;
  }

  saveEntrepreneur() {
    const name = this.entrepreneurDraftName.replace(/\s+/g, ' ').trim();

    if (!name) {
      this.error = 'Название ИП не может быть пустым';
      return;
    }

    this.isEntrepreneurSaving = true;
    this.error = null;

    const request$ = this.editingEntrepreneur
      ? this.coffeeShopService.updateCoffeeShopEntrepreneur(this.editingEntrepreneur._id, name)
      : this.coffeeShopService.createCoffeeShopEntrepreneur(name);

    request$.subscribe({
      next: (response: any) => {
        const entrepreneur = response?.data?.entrepreneur || response?.entrepreneur;
        if (entrepreneur?._id) {
          this.loadCoffeeShopEntrepreneurs();
          if (this.editingEntrepreneur) {
            this.loadCoffeeShops();
          }
          this.formData.individualEntrepreneurId = entrepreneur._id;
          this.showEntrepreneurDropdown = true;
        } else {
          this.loadCoffeeShopEntrepreneurs();
          if (this.editingEntrepreneur) {
            this.loadCoffeeShops();
          }
        }

        this.closeEntrepreneurEditor();
        this.isEntrepreneurSaving = false;
      },
      error: (err: any) => {
        this.error = err.error?.message || 'Ошибка при сохранении ИП';
        this.isEntrepreneurSaving = false;
      }
    });
  }

  async deleteEntrepreneur(entrepreneur: CoffeeShopEntrepreneur, event?: MouseEvent): Promise<void> {
    event?.stopPropagation();

    const confirmed = await this.siteDialog.confirm(
      `Удалить ИП "${entrepreneur.name}"? У всех связанных кофеен значение будет очищено.`
    );
    if (!confirmed) {
      return;
    }

    this.isEntrepreneurDeleting = true;
    this.error = null;

    this.coffeeShopService.deleteCoffeeShopEntrepreneur(entrepreneur._id).subscribe({
      next: () => {
        if (this.formData.individualEntrepreneurId === entrepreneur._id) {
          this.formData.individualEntrepreneurId = '';
        }

        this.loadCoffeeShopEntrepreneurs();
        this.loadCoffeeShops();
        this.isEntrepreneurDeleting = false;
      },
      error: (err: any) => {
        this.error = err.error?.message || 'Ошибка при удалении ИП';
        this.isEntrepreneurDeleting = false;
      }
    });
  }

  private parseAttendanceAllowedIps(): string[] {
    return Array.from(
      new Set(
        this.attendanceAllowedIpsText
          .split(/[\n,;]+/)
          .map((value) => value.trim())
          .filter(Boolean)
      )
    );
  }

  /**
   * Получить количество сотрудников (заглушка, можно доработать)
   */
  getEmployeesCount(shop: CoffeeShop): number {
    // TODO: Добавить реальный подсчет из API или связанных данных
    return 0;
  }

}
