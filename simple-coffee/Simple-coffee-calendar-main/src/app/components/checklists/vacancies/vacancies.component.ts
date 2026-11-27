import { Component, HostListener, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TuiDropdown, TuiIcon } from '@taiga-ui/core';
import { TuiDay } from '@taiga-ui/cdk/date-time';
import { TuiCalendar } from '@taiga-ui/core/components/calendar';
import {
  Vacancy,
  VacancyCandidate,
  VacancyRole,
  VacancyService,
  VacancyState,
} from '../../../services/vacancy.service';
import { CoffeeShop, CoffeeShopService } from '../../../services/coffee-shop.service';
import { AuthService, User } from '../../../services/auth.service';
import { SiteDialogService } from '../../../shared/services/site-dialog.service';
import { validateScheduleCreationWindow } from '../../../utils/schedule-creation-validation';

type VacancyTab = 'vacancies' | 'archive' | 'workload';

type UserCoffeeShop = {
  id?: string;
  _id?: string;
  name?: string;
  moodleName?: string | null;
  address?: string;
};

type CoffeeShopDisplaySource = {
  name?: string | null;
  moodleName?: string | null;
  address?: string | null;
};

@Component({
  selector: 'app-vacancies',
  standalone: true,
  imports: [CommonModule, FormsModule, ...TuiDropdown, TuiIcon, TuiCalendar],
  templateUrl: './vacancies.component.html',
  styleUrls: ['./vacancies.component.scss'],
})
export class VacanciesComponent implements OnInit {
  private vacancyService = inject(VacancyService);
  private coffeeShopService = inject(CoffeeShopService);
  private authService = inject(AuthService);
  private siteDialog = inject(SiteDialogService);
  private currentUser: User | null = null;

  isLoading = false;
  isSubmitting = false;
  errorMessage = '';

  vacancies: Vacancy[] = [];
  coffeeShops: CoffeeShop[] = [];
  private currentUserCoffeeShop: CoffeeShop | null = null;

  activeTab: VacancyTab = 'vacancies';
  search = '';
  selectedRoles: VacancyRole[] = [];
  selectedStates: VacancyState[] = [];
  roleDropdownOpen = false;
  statusDropdownOpen = false;

  showCreateForm = false;
  calendarOpen = false;
  selectedDay: TuiDay | null = null;
  createDateError = '';
  userCoffeeShopId = '';
  createCoffeeShopHint = 'Кофейня не выбрана';
  createModel: {
    roleNeeded: VacancyRole;
    coffeeShop: string;
    startTime: string;
    endTime: string;
    peopleNeeded: number;
    contact: string;
  } = {
    roleNeeded: 'barista',
    coffeeShop: '',
    startTime: '08:00',
    endTime: '16:00',
    peopleNeeded: 1,
    contact: '',
  };

  openedCandidatesVacancyId: string | null = null;
  candidateQueryByVacancy: Record<string, string> = {};
  candidatesByVacancy: Record<string, VacancyCandidate[]> = {};
  selectedCandidateByVacancy: Record<string, VacancyCandidate | null> = {};
  candidatesLoadingByVacancy: Record<string, boolean> = {};
  candidateErrorByVacancy: Record<string, string> = {};

  readonly roleOptions: Array<{ value: VacancyRole; label: string }> = [
    { value: 'barista', label: 'Бариста' },
    { value: 'manager', label: 'Менеджер' },
  ];

  readonly stateOptions: Array<{ value: VacancyState; label: string }> = [
    { value: 'open', label: 'Открыта' },
    { value: 'candidate_found', label: 'Кандидат найден' },
    { value: 'filled', label: 'Назначен' },
    { value: 'cancelled', label: 'Отменена' },
    { value: 'deleted', label: 'Удалена' },
  ];

  ngOnInit(): void {
    this.currentUser = this.authService.getCurrentUserValue();
    this.createModel.contact = this.currentUser?.email ?? '';
    this.userCoffeeShopId = this.resolveCoffeeShopId(this.currentUser);
    if (this.currentUser?.role === 'admin') {
      this.loadCoffeeShops();
    } else {
      this.loadCurrentUserCoffeeShop();
      this.coffeeShops = [];
      this.ensureCurrentUserCoffeeShopInOptions();
      this.updateCreateCoffeeShopHint();
    }
    this.loadVacancies();
    this.updateCreateCoffeeShopHint();
  }

  get filteredVacancies(): Vacancy[] {
    const normalizedSearch = this.search.trim().toLowerCase();

    return this.vacancies.filter((vacancy) => {
      if (this.activeTab === 'archive' && !this.isArchived(vacancy)) {
        return false;
      }

      if (this.activeTab === 'vacancies' && this.isArchived(vacancy)) {
        return false;
      }

      if (this.activeTab === 'workload' && vacancy.state !== 'filled') {
        return false;
      }

      if (this.selectedRoles.length > 0 && !this.selectedRoles.includes(vacancy.roleNeeded)) {
        return false;
      }

      if (this.selectedStates.length > 0 && !this.selectedStates.includes(vacancy.state)) {
        return false;
      }

      if (!normalizedSearch) {
        return true;
      }

      const haystack = [
        this.roleLabel(vacancy.roleNeeded),
        vacancy.coffeeShop?.name ?? '',
        vacancy.coffeeShop?.address ?? '',
        this.formatDate(vacancy.date),
      ]
        .join(' ')
        .toLowerCase();

      return haystack.includes(normalizedSearch);
    });
  }

  get createDateText(): string {
    return this.selectedDay ? this.formatTuiDay(this.selectedDay) : 'ДД.ММ.ГГ';
  }

  updateCreateCoffeeShopHint(): void {
    const selectedId = this.createModel.coffeeShop || this.userCoffeeShopId;
    if (!selectedId) {
      this.createCoffeeShopHint = 'Кофейня не выбрана';
      return;
    }

    const selectedShop = this.coffeeShops.find((shop) => shop._id === selectedId);
    if (selectedShop) {
      const suffix = selectedShop.address ? ' · ' + selectedShop.address : '';
      const label = this.formatCoffeeShopDisplayName(selectedShop);
      this.createCoffeeShopHint = label === 'Кофейня'
        ? 'Кофейня из профиля'
        : 'Кофейня из профиля: ' + label + suffix;
      return;
    }

    this.createCoffeeShopHint = this.currentUserCoffeeShop
      ? (() => {
          const label = this.formatCoffeeShopDisplayName(this.currentUserCoffeeShop);
          if (label === 'Кофейня') {
            return 'Кофейня из профиля';
          }
          return 'Кофейня из профиля: ' + label + (this.currentUserCoffeeShop.address ? ' · ' + this.currentUserCoffeeShop.address : '');
        })()
      : 'Кофейня из профиля';
  }

  private resolveCoffeeShopForValidation(coffeeShopId: string): CoffeeShop | null {
    const normalizedCoffeeShopId = coffeeShopId.trim();
    if (!normalizedCoffeeShopId) {
      return null;
    }

    const fromList = this.coffeeShops.find((shop) => shop._id === normalizedCoffeeShopId);
    if (fromList) {
      return fromList;
    }

    if (this.currentUserCoffeeShop?._id === normalizedCoffeeShopId) {
      return this.currentUserCoffeeShop;
    }

    return null;
  }


  roleChipLabel(): string {
    return 'Должность';
  }

  statusChipLabel(): string {
    return 'Статус';
  }

  isRoleSelected(role: VacancyRole): boolean {
    return this.selectedRoles.includes(role);
  }

  isStateSelected(state: VacancyState): boolean {
    return this.selectedStates.includes(state);
  }

  toggleRole(role: VacancyRole): void {
    this.selectedRoles = this.selectedRoles.includes(role)
      ? this.selectedRoles.filter((value) => value !== role)
      : [...this.selectedRoles, role];
  }

  toggleState(state: VacancyState): void {
    this.selectedStates = this.selectedStates.includes(state)
      ? this.selectedStates.filter((value) => value !== state)
      : [...this.selectedStates, state];
  }

  selectAllRoles(): void {
    this.selectedRoles = this.roleOptions.map((option) => option.value);
  }

  clearRoles(): void {
    this.selectedRoles = [];
  }

  selectAllStates(): void {
    this.selectedStates = this.stateOptions.map((option) => option.value);
  }

  clearStates(): void {
    this.selectedStates = [];
  }

  loadVacancies(): void {
    this.isLoading = true;
    this.errorMessage = '';

    this.vacancyService
      .getVacancies({
        page: 1,
        limit: 100,
        includeDeleted: true,
      })
      .subscribe({
        next: (response) => {
          const vacancies = response?.data?.vacancies ?? [];
          this.vacancies = [...vacancies].sort((a, b) => {
            const first = new Date(`${a.date}T${a.startTime}`).getTime();
            const second = new Date(`${b.date}T${b.startTime}`).getTime();
            return first - second;
          });
          this.isLoading = false;
        },
        error: (error: unknown) => {
          this.errorMessage = this.extractError(error, 'Не удалось загрузить вакансии');
          this.isLoading = false;
        },
      });
  }

  loadCoffeeShops(): void {
    this.coffeeShopService.getCoffeeShops({ page: 1, limit: 200 }).subscribe({
      next: (response: any) => {
        const shops = response?.data?.coffeeShops ?? response?.coffeeShops ?? [];
        this.coffeeShops = (Array.isArray(shops) ? shops : []).map((shop) => ({
          ...shop,
          name: this.formatCoffeeShopDisplayName(shop),
        }));
        this.sortCoffeeShopsByName();
        this.ensureCurrentUserCoffeeShopInOptions();
        this.sortCoffeeShopsByName();

        if (!this.createModel.coffeeShop) {
          const hasUserShopInList = this.coffeeShops.some((shop) => shop._id === this.userCoffeeShopId);
          if (this.userCoffeeShopId && (hasUserShopInList || this.coffeeShops.length === 0)) {
            this.createModel.coffeeShop = this.userCoffeeShopId;
          } else if (this.coffeeShops.length === 1) {
            this.createModel.coffeeShop = this.coffeeShops[0]._id;
          }
        }
        this.updateCreateCoffeeShopHint();
      },
      error: () => {
        // For manager/supervisor backend may restrict /coffee-shops list.
        // Keep at least current user's coffee shop in select.
        this.coffeeShops = [];
        this.ensureCurrentUserCoffeeShopInOptions();
        this.sortCoffeeShopsByName();
        this.updateCreateCoffeeShopHint();
      },
    });
  }

  openCreateModal(): void {
    this.showCreateForm = true;
  }

  closeCreateModal(): void {
    if (!this.showCreateForm) {
      return;
    }
    this.showCreateForm = false;
    this.resetCreateForm();
  }

  @HostListener('document:keydown.escape')
  onEscapePress(): void {
    this.closeCreateModal();
  }

  selectCreateDate(day: TuiDay): void {
    if (this.isPastDay(day)) {
      this.selectedDay = null;
      this.createDateError = 'Прошлую дату выбрать нельзя';
      return;
    }

    this.selectedDay = day;
    this.createDateError = '';
    this.calendarOpen = false;
  }

  createVacancy(): void {
    if (!this.selectedDay) {
      this.createDateError = 'Выберите дату вакансии';
      this.errorMessage = 'Выберите дату вакансии';
      return;
    }

    if (this.isPastDay(this.selectedDay)) {
      this.createDateError = 'Прошлую дату выбрать нельзя';
      this.errorMessage = 'Прошлую дату выбрать нельзя';
      return;
    }

    this.createDateError = '';

    if (!this.createModel.startTime || !this.createModel.endTime) {
      this.errorMessage = 'Укажите время начала и окончания';
      return;
    }

    if (this.createModel.startTime >= this.createModel.endTime) {
      this.errorMessage = 'Время окончания должно быть позже времени начала';
      return;
    }

    if (this.isPastDateTime(this.selectedDay, this.createModel.startTime)) {
      this.errorMessage = 'Нельзя создать вакансию на уже прошедшее время';
      return;
    }

    if (this.createModel.peopleNeeded < 1) {
      this.errorMessage = 'Количество человек должно быть не меньше 1';
      return;
    }

    const effectiveCoffeeShopId = this.createModel.coffeeShop || this.userCoffeeShopId;
    if (!effectiveCoffeeShopId) {
      this.errorMessage = 'Укажите кофейню в вакансии или добавьте кофейню в профиль пользователя';
      return;
    }

    const validationCoffeeShop = this.resolveCoffeeShopForValidation(effectiveCoffeeShopId);
    const scheduleValidationError = validateScheduleCreationWindow({
      entityLabel: 'вакансию',
      date: this.selectedDay.toJSON(),
      startTime: this.createModel.startTime,
      endTime: this.createModel.endTime,
      coffeeShop: validationCoffeeShop
    });
    if (scheduleValidationError) {
      this.errorMessage = scheduleValidationError;
      return;
    }

    this.isSubmitting = true;
    this.errorMessage = '';

    const payload = {
      date: this.selectedDay.toJSON(),
      startTime: this.createModel.startTime,
      endTime: this.createModel.endTime,
      peopleNeeded: this.createModel.peopleNeeded,
      roleNeeded: this.createModel.roleNeeded,
      contact: this.createModel.contact.trim(),
      coffeeShop: effectiveCoffeeShopId,
      coffeeShopId: effectiveCoffeeShopId,
    };

    this.vacancyService.createVacancy(payload).subscribe({
      next: (response) => {
        const vacancy = response?.data?.vacancy;
        if (vacancy) {
          this.vacancies = [...this.vacancies, vacancy];
        }
        this.isSubmitting = false;
        this.closeCreateModal();
      },
      error: (error: unknown) => {
        this.errorMessage = this.extractError(error, 'Не удалось создать вакансию');
        this.isSubmitting = false;
      },
    });
  }

  async deleteVacancy(vacancy: Vacancy): Promise<void> {
    const confirmed = await this.siteDialog.confirm('Удалить вакансию?');
    if (!confirmed) {
      return;
    }

    const requestDelete = (reason?: string): void => {
      this.vacancyService.deleteVacancy(vacancy._id, reason).subscribe({
      next: () => {
        this.vacancies = this.vacancies.filter((item) => item._id !== vacancy._id);
      },
      error: (error: unknown) => {
        const message = this.extractError(error, 'Не удалось удалить вакансию');
        if (message.includes('Причина отмены обязательна') && !reason) {
          this.askCancellationReason(vacancy);
          return;
        }

        this.errorMessage = message;
      },
    });
    };

    requestDelete();
  }

  private async askCancellationReason(vacancy: Vacancy): Promise<void> {
    const input = await this.siteDialog.prompt('Укажите причину отмены вакансии (обязательно):', {
      placeholder: 'Причина отмены',
      defaultValue: '',
      confirmText: 'Сохранить',
    });

    if (input === null) {
      return;
    }

    const normalizedReason = input.trim();
    if (!normalizedReason) {
      this.errorMessage = 'Причина отмены обязательна';
      return;
    }

    this.vacancyService.deleteVacancy(vacancy._id, normalizedReason).subscribe({
      next: () => {
        this.vacancies = this.vacancies.filter((item) => item._id !== vacancy._id);
      },
      error: (error: unknown) => {
        this.errorMessage = this.extractError(error, 'Не удалось удалить вакансию');
      },
    });
  }

  toggleCandidates(vacancy: Vacancy): void {
    if (this.openedCandidatesVacancyId === vacancy._id) {
      this.openedCandidatesVacancyId = null;
      return;
    }

    this.openedCandidatesVacancyId = vacancy._id;

    if (!this.candidateQueryByVacancy[vacancy._id]) {
      this.candidateQueryByVacancy[vacancy._id] = '';
    }
  }

  searchCandidates(vacancy: Vacancy): void {
    if (this.isPastVacancyDateTime(vacancy)) {
      this.candidateErrorByVacancy[vacancy._id] = 'Нельзя искать кандидатов для уже прошедшей вакансии';
      this.candidatesByVacancy[vacancy._id] = [];
      return;
    }

    const query = (this.candidateQueryByVacancy[vacancy._id] ?? '').trim();

    if (query.length < 2) {
      this.candidateErrorByVacancy[vacancy._id] = 'Введите минимум 2 символа для поиска';
      this.candidatesByVacancy[vacancy._id] = [];
      return;
    }

    this.candidatesLoadingByVacancy[vacancy._id] = true;
    this.candidateErrorByVacancy[vacancy._id] = '';

    this.vacancyService
      .searchCandidates({
        query,
        role: vacancy.roleNeeded,
        coffeeShopId: vacancy.coffeeShop?.id || vacancy.coffeeShop?._id || '',
        limit: 15,
      })
      .subscribe({
        next: (response) => {
          const users = (response?.data?.users ?? []).map((candidate) => {
            const normalizedId = this.resolveCandidateId(candidate);
            return {
              ...candidate,
              _id: normalizedId,
              id: normalizedId,
            };
          });
          const activeAssignmentIds = new Set(
            vacancy.assignments
              .filter((item) => !item.removedAt)
              .map((item) => this.resolveCandidateId(item.user))
              .filter((id) => Boolean(id)),
          );
          this.candidatesByVacancy[vacancy._id] = users.filter((candidate) => {
            const candidateId = this.resolveCandidateId(candidate);
            return !candidateId || !activeAssignmentIds.has(candidateId);
          });

          const selectedCandidate = this.selectedCandidateByVacancy[vacancy._id];
          if (
            selectedCandidate &&
            !this.candidatesByVacancy[vacancy._id].includes(selectedCandidate)
          ) {
            this.selectedCandidateByVacancy[vacancy._id] = null;
          }
          this.candidatesLoadingByVacancy[vacancy._id] = false;
        },
        error: (error: unknown) => {
          this.candidateErrorByVacancy[vacancy._id] = this.extractError(
            error,
            'Не удалось загрузить кандидатов',
          );
          this.candidatesLoadingByVacancy[vacancy._id] = false;
        },
      });
  }

  assignSelectedCandidate(vacancy: Vacancy): void {
    if (this.isPastVacancyDateTime(vacancy)) {
      this.candidateErrorByVacancy[vacancy._id] = 'Нельзя назначать кандидатов на уже прошедшую вакансию';
      return;
    }

    const selectedCandidate = this.selectedCandidateByVacancy[vacancy._id];
    const selectedUserId = this.resolveCandidateId(selectedCandidate);

    if (!selectedCandidate) {
      this.candidateErrorByVacancy[vacancy._id] = 'Выберите кандидата';
      return;
    }
    if (!selectedUserId) {
      this.candidateErrorByVacancy[vacancy._id] = 'У выбранного кандидата не найден ID';
      return;
    }

    this.vacancyService
      .assignCandidates(vacancy._id, {
        candidates: [
          {
            userId: selectedUserId,
            contact: vacancy.contact || this.createModel.contact || '-',
          },
        ],
      })
      .subscribe({
        next: (response) => {
          const updatedVacancy = response?.data?.vacancy;
          if (updatedVacancy) {
            this.replaceVacancy(updatedVacancy);
          }
          this.candidatesByVacancy[vacancy._id] = [];
          this.selectedCandidateByVacancy[vacancy._id] = null;
          this.candidateQueryByVacancy[vacancy._id] = '';
          this.openedCandidatesVacancyId = null;
        },
        error: (error: unknown) => {
          this.candidateErrorByVacancy[vacancy._id] = this.extractError(
            error,
            'Не удалось назначить кандидата',
          );
        },
      });
  }

  async removeAssignment(vacancy: Vacancy, assignmentId: string): Promise<void> {
    const confirmed = await this.siteDialog.confirm('Удалить назначение?');
    if (!confirmed) {
      return;
    }

    this.vacancyService.removeAssignment(vacancy._id, assignmentId).subscribe({
      next: (response) => {
        const updatedVacancy = response?.data?.vacancy;
        if (updatedVacancy) {
          this.replaceVacancy(updatedVacancy);
        }
      },
      error: (error: unknown) => {
        this.errorMessage = this.extractError(error, 'Не удалось удалить назначение');
      },
    });
  }

  activeAssignments(vacancy: Vacancy): Vacancy['assignments'] {
    return vacancy.assignments.filter((item) => !item.removedAt);
  }

  roleLabel(role: VacancyRole): string {
    return role === 'manager' ? 'Менеджер' : 'Бариста';
  }

  stateLabel(state: VacancyState): string {
    switch (state) {
      case 'open':
        return 'Отклики';
      case 'candidate_found':
        return 'Кандидат найден';
      case 'filled':
        return 'Назначен';
      case 'cancelled':
        return 'Отменена';
      case 'deleted':
        return 'Удалена';
      default:
        return 'Статус';
    }
  }

  stateClass(state: VacancyState): string {
    switch (state) {
      case 'filled':
        return 'state-filled';
      case 'candidate_found':
        return 'state-candidate';
      case 'cancelled':
        return 'state-cancelled';
      case 'deleted':
        return 'state-deleted';
      default:
        return 'state-open';
    }
  }

  formatDate(date: string): string {
    const value = new Date(date);
    if (Number.isNaN(value.getTime())) {
      return date;
    }
    return value.toLocaleDateString('ru-RU');
  }

  private isArchived(vacancy: Vacancy): boolean {
    return vacancy.state === 'cancelled' || vacancy.state === 'deleted';
  }

  private formatTuiDay(day: TuiDay): string {
    const date = new Date(`${day.toJSON()}T00:00:00`);
    return date.toLocaleDateString('ru-RU');
  }

  private isPastDay(day: TuiDay): boolean {
    return day.toJSON() < this.todayIsoDate();
  }

  private isPastDateTime(day: TuiDay, time: string): boolean {
    if (!time) {
      return false;
    }

    const scheduled = new Date(`${day.toJSON()}T${time}:00`);
    if (Number.isNaN(scheduled.getTime())) {
      return false;
    }

    return scheduled.getTime() <= Date.now();
  }

  private isPastVacancyDateTime(vacancy: Vacancy): boolean {
    const datePart = String(vacancy.date).slice(0, 10);
    if (!datePart || !vacancy.startTime) {
      return false;
    }

    const scheduled = new Date(`${datePart}T${vacancy.startTime}:00`);
    if (Number.isNaN(scheduled.getTime())) {
      return false;
    }

    return scheduled.getTime() <= Date.now();
  }
  private todayIsoDate(): string {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const date = String(now.getDate()).padStart(2, '0');
    return `${year}-${month}-${date}`;
  }

  private resetCreateForm(): void {
    this.selectedDay = null;
    this.calendarOpen = false;
    this.createDateError = '';
    this.createModel = {
      roleNeeded: 'barista',
      coffeeShop: this.userCoffeeShopId,
      startTime: '08:00',
      endTime: '16:00',
      peopleNeeded: 1,
      contact: this.authService.getCurrentUserValue()?.email ?? '',
    };
    this.updateCreateCoffeeShopHint();
  }

  private replaceVacancy(updatedVacancy: Vacancy): void {
    this.vacancies = this.vacancies.map((item) => (item._id === updatedVacancy._id ? updatedVacancy : item));
  }

  private ensureCurrentUserCoffeeShopInOptions(): void {
    const fallback = this.currentUserCoffeeShopOption();
    if (!fallback) {
      return;
    }

    const exists = this.coffeeShops.some((shop) => shop._id === fallback._id);
    if (!exists) {
      this.coffeeShops = [...this.coffeeShops, fallback];
    }

    if (!this.createModel.coffeeShop) {
      this.createModel.coffeeShop = fallback._id;
    }
  }

  private currentUserCoffeeShopOption(): CoffeeShop | null {
    if (!this.currentUser) {
      return null;
    }

    if (this.currentUserCoffeeShop) {
      return {
        ...this.currentUserCoffeeShop,
        name: this.formatCoffeeShopDisplayName(this.currentUserCoffeeShop),
      };
    }

    const raw = this.currentUser.coffeeShop;
    if (!raw) {
      return null;
    }

    if (typeof raw === 'string') {
      return {
        _id: raw,
        name: 'Кофейня профиля',
        moodleName: null,
        address: 'Адрес не указан',
        phone: '',
        openTime: '',
        closeTime: '',
        timezone: '',
        attendanceAllowedIps: [],
        maxBaristasPerShift: 0,
        isActive: true,
        createdAt: '',
        updatedAt: '',
      };
    }

    const obj = raw as UserCoffeeShop;
    const id = obj._id ?? obj.id;
    if (!id) {
      return null;
    }

    return {
      _id: id,
      name: this.formatCoffeeShopDisplayName(obj),
      moodleName: obj.moodleName ?? null,
      address: obj.address ?? 'Адрес не указан',
      phone: '',
      openTime: '',
      closeTime: '',
      timezone: '',
      attendanceAllowedIps: [],
      maxBaristasPerShift: 0,
      isActive: true,
      createdAt: '',
      updatedAt: '',
    };
  }

  private loadCurrentUserCoffeeShop(): void {
    if (!this.userCoffeeShopId) {
      return;
    }

    this.coffeeShopService.getTeamMembers(this.userCoffeeShopId).subscribe({
      next: (response) => {
        const coffeeShop = response?.data?.coffeeShop;
        this.currentUserCoffeeShop = coffeeShop
          ? {
              _id: coffeeShop._id ?? coffeeShop.id ?? this.userCoffeeShopId,
              name: this.formatCoffeeShopDisplayName(coffeeShop),
              moodleName: coffeeShop.moodleName ?? null,
              address: coffeeShop.address ?? 'Адрес не указан',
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
        this.ensureCurrentUserCoffeeShopInOptions();
        this.updateCreateCoffeeShopHint();
      },
      error: () => {
        this.currentUserCoffeeShop = null;
        this.ensureCurrentUserCoffeeShopInOptions();
        this.updateCreateCoffeeShopHint();
      },
    });
  }

  private resolveCoffeeShopId(user: User | null): string {
    const rawCoffeeShop = user?.coffeeShop;
    if (!rawCoffeeShop) {
      return '';
    }

    if (typeof rawCoffeeShop === 'string') {
      return rawCoffeeShop;
    }

    const objectCoffeeShop = rawCoffeeShop as UserCoffeeShop & {
      value?: string;
      coffeeShop?: string;
      data?: { _id?: string; id?: string };
    };

    return (
      objectCoffeeShop._id ??
      objectCoffeeShop.id ??
      objectCoffeeShop.value ??
      objectCoffeeShop.coffeeShop ??
      objectCoffeeShop.data?._id ??
      objectCoffeeShop.data?.id ??
      ''
    );
  }

  private sortCoffeeShopsByName(): void {
    this.coffeeShops = [...this.coffeeShops].sort((first, second) =>
      (first.name || '').localeCompare(second.name || '', 'ru')
    );
  }

  private extractError(error: unknown, fallback: string): string {
    const candidate = error as { error?: { message?: string }; message?: string };
    return candidate?.error?.message ?? candidate?.message ?? fallback;
  }

  private formatCoffeeShopDisplayName(value: CoffeeShopDisplaySource | null | undefined): string {
    if (!value) {
      return 'Кофейня';
    }

    const moodleName = value.moodleName?.trim();
    if (moodleName) {
      return moodleName;
    }

    const name = value.name?.trim() ?? '';
    if (!name) {
      return 'Кофейня';
    }

    if (/^Кофейня\s*\(ID:/i.test(name) || /^[a-f0-9]{24}$/i.test(name)) {
      return 'Кофейня';
    }

    return name;
  }

  resolveCandidateId(candidate: unknown): string {
    if (!candidate || typeof candidate !== 'object') {
      return '';
    }

    const value = candidate as Record<string, unknown>;

    const normalize = (raw: unknown): string => {
      if (raw === null || raw === undefined) {
        return '';
      }
      if (typeof raw === 'string') {
        return raw.trim();
      }
      if (typeof raw === 'number' || typeof raw === 'boolean') {
        return String(raw);
      }
      if (typeof raw === 'object') {
        const nested = raw as { _id?: unknown; id?: unknown; $oid?: unknown; toString?: () => string };
        if (nested.$oid && typeof nested.$oid === 'string') {
          return nested.$oid.trim();
        }
        if (nested._id !== undefined) {
          return normalize(nested._id);
        }
        if (nested.id !== undefined) {
          return normalize(nested.id);
        }
        if (typeof nested.toString === 'function') {
          const asString = nested.toString();
          if (asString && asString !== '[object Object]') {
            return asString.trim();
          }
        }
      }
      return '';
    };

    const isMongoId = (raw: string): boolean => /^[a-fA-F0-9]{24}$/.test(raw);

    const directCandidates = [
      value['_id'],
      value['id'],
      value['userId'],
      value['userID'],
      value['userid'],
      value['user_id'],
      (value['user'] as Record<string, unknown> | undefined)?.['_id'],
      (value['user'] as Record<string, unknown> | undefined)?.['id'],
      (value['user'] as Record<string, unknown> | undefined)?.['userId'],
      (value['data'] as Record<string, unknown> | undefined)?.['_id'],
      (value['data'] as Record<string, unknown> | undefined)?.['id'],
    ];

    for (const raw of directCandidates) {
      const normalized = normalize(raw);
      if (normalized && isMongoId(normalized)) {
        return normalized;
      }
    }

    const blockedBranches = new Set(['coffeeShop', 'shop', 'branch']);
    const preferredKeys = new Set(['_id', 'id', 'userId', 'userID', 'userid', 'user_id', 'employeeId']);

    const deepFind = (node: unknown, depth: number): string => {
      if (!node || depth > 4 || typeof node !== 'object') {
        return '';
      }

      const obj = node as Record<string, unknown>;

      if (obj['user']) {
        const fromUser = deepFind(obj['user'], depth + 1);
        if (fromUser) {
          return fromUser;
        }
      }

      for (const [key, raw] of Object.entries(obj)) {
        if (blockedBranches.has(key)) {
          continue;
        }
        if (preferredKeys.has(key)) {
          const normalized = normalize(raw);
          if (normalized && isMongoId(normalized)) {
            return normalized;
          }
        }
      }

      for (const [key, raw] of Object.entries(obj)) {
        if (blockedBranches.has(key)) {
          continue;
        }
        const nested = deepFind(raw, depth + 1);
        if (nested) {
          return nested;
        }
      }

      return '';
    };

    const deepId = deepFind(value, 0);
    if (deepId) {
      return deepId;
    }

    return (
      normalize(value['_id']) ||
      normalize(value['id']) ||
      normalize(value['userId']) ||
      ''
    );
  }
}
