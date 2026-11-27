import { HttpClient, HttpParams } from '@angular/common/http';
import {
  AfterViewInit,
  Component,
  ElementRef,
  HostListener,
  OnDestroy,
  OnInit,
  ViewChild,
  computed,
  inject,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TuiDropdown, TuiIcon } from '@taiga-ui/core';
import { environment } from '../../../../environments/environment';
import { BackdropCloseGuardDirective } from '../../../shared/directives/backdrop-close-guard.directive';
import { AuthService } from '../../../services/auth.service';
import { CoffeeShopService } from '../../../services/coffee-shop.service';
import { SiteDialogService } from '../../../shared/services/site-dialog.service';
import { forkJoin } from 'rxjs';

type MedicalStatus = 'passed' | 'issued' | 'expired' | 'san_minimum' | 'no_data';
type PersonnelRole = 'trainee' | 'barista' | 'supervisor' | 'manager' | 'admin';
type PersonnelStage = 'employment' | 'adaptation' | 'training' | 'work';
type AttestationStatus = 'attested' | 'not_attested';

interface EmployeeRow {
  id: string;
  fullName: string;
  coffeeShopName: string;
  role: PersonnelRole;
  stage: string;
  currentStage: PersonnelStage;
  dismissedAtStage: string | null;
  isDismissed: boolean;
  hasMoodleAccount: boolean;
  employmentDate: Date | null;
  adaptationEndDate: Date | null;
  trainingStartDate: Date | null;
  attestationDate: Date | null;
  medicalEndDate: Date | null;
  dismissalDate: Date | null;
  medicalStatus: MedicalStatus;
  position?: string;
  comment?: string;
}

/** Данные карточки сотрудника для PopUp (GET /api/users/{id}/medical-card) */
interface MedicalCardData {
  userId?: string;
  fullName?: string | null;
  lastName?: string | null;
  firstName?: string | null;
  patronymic?: string | null;
  birthDate?: string | null;
  email?: string | null;
  phone?: string | null;
  medicalBookNumber?: string | null;
  coffeeShop?: { id?: string; name?: string | null } | null;
  position?: string | null;
  role?: string | null;
  employmentDate?: string | null;
  adaptationCompletedAt?: string | null;
  trainingCenterStartedAt?: string | null;
  trainingCenterCompletedAt?: string | null;
  medicalExamExpiresAt?: string | null;
  terminationDate?: string | null;
  workDuration?: { formatted?: string; human?: string } | null;
  attestationAt?: string | null;
}

/** Полный пользователь (GET /api/users/{id}) — для полей медкнижки */
interface FullUserData {
  id?: string;
  moodleId?: number | null;
  fullName?: string | null;
  lastName?: string | null;
  firstName?: string | null;
  patronymic?: string | null;
  birthDate?: string | null;
  email?: string | null;
  phone?: string | null;
  medicalBookNumber?: string | null;
  employmentDate?: string | null;
  adaptationCompletedAt?: string | null;
  trainingCenterStartedAt?: string | null;
  trainingCenterCompletedAt?: string | null;
  medicalExamExpiresAt?: string | null;
  terminationDate?: string | null;
  attestationAt?: string | null;
  medicalBookAdmissionAt?: string | null;
  medicalBookFluorographyAt?: string | null;
  medicalBookTherapistAt?: string | null;
  medicalBookDermatovenerologistAt?: string | null;
  medicalBookSyphilisAt?: string | null;
  medicalBookLorAt?: string | null;
  medicalBookDentistAt?: string | null;
  medicalBookBacAnalysisAt?: string | null;
  medicalBookTyphoidAt?: string | null;
  medicalBookHelminthsAt?: string | null;
  medicalBookStaphylococcusAt?: string | null;
  medicalBookSanMinimumAt?: string | null;
  coffeeShop?: string | { id?: string; _id?: string; name?: string | null } | null;
}

interface StaffTableApiRow {
  userId?: string;
  id?: string;
  fullName?: string | null;
  coffeeShopName?: string | null;
  role?: string | null;
  position?: string | null;
  moodleId?: number | null;
  hasMoodleAccount?: boolean | null;
  employmentDate?: string | null;
  adaptationCompletedAt?: string | null;
  trainingCenterStartedAt?: string | null;
  trainingCenterCompletedAt?: string | null;
  medicalExamExpiresAt?: string | null;
  terminationDate?: string | null;
  comment?: string | null;
  dismissedAtStage?: string | null;
  medicalExamStatus?: {
    status?: string | null;
  } | null;
}

interface StaffTableApiResponse {
  success: boolean;
  data?: {
    rows?: StaffTableApiRow[];
  };
}

interface MedicalTableApiRow {
  userId?: string;
  id?: string;
  status?: string | null;
}

interface MedicalTableApiResponse {
  success: boolean;
  data?: {
    rows?: MedicalTableApiRow[];
  };
}

interface CoffeeShopOption {
  id: string;
  name: string;
}

@Component({
  selector: 'app-checklists-personnel',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, TuiIcon, ...TuiDropdown, BackdropCloseGuardDirective],
  templateUrl: './checklists-personnel.component.html',
  styleUrl: './checklists-personnel.component.scss',
})
export class ChecklistsPersonnelComponent implements OnInit, AfterViewInit, OnDestroy {
  private readonly http = inject(HttpClient);
  private readonly authService = inject(AuthService);
  private readonly coffeeShopService = inject(CoffeeShopService);
  private readonly siteDialog = inject(SiteDialogService);
  private readonly route = inject(ActivatedRoute);
  private readonly apiUrl = `${environment.apiUrl}/users`;
  private observer: IntersectionObserver | null = null;
  private observedAnchor: HTMLElement | null = null;

  sortKey: PersonnelSortKey | null = null;
  sortDirection: 'asc' | 'desc' = 'desc';
  isLoading = false;
  error: string | null = null;

  rows: EmployeeRow[] = [];
  coffeeShopOptions: string[] = [];
  selectedEmployee: EmployeeRow | null = null;

  /** Загрузка карточки сотрудника */
  employeeCardLoading = false;
  employeeCardError: string | null = null;
  /** Модель формы редактирования (все поля в формате DD.MM.YYYY для дат) */
  employeeForm: {
    lastName: string;
    firstName: string;
    patronymic: string;
    birthDate: string;
    phone: string;
    email: string;
    coffeeShopId: string;
    terminationDate: string;
    employmentDate: string;
    adaptationCompletedAt: string;
    trainingCenterStartedAt: string;
    trainingCenterCompletedAt: string;
    attestationDate: string;
    medicalExamExpiresAt: string;
    workDurationFormatted: string;
    medicalBookNumber: string;
    medicalBookAdmissionAt: string;
    medicalBookDentistAt: string;
    medicalBookBacAnalysisAt: string;
    medicalBookFluorographyAt: string;
    medicalBookTyphoidAt: string;
    medicalBookTherapistAt: string;
    medicalBookDermatovenerologistAt: string;
    medicalBookHelminthsAt: string;
    medicalBookSyphilisAt: string;
    medicalBookStaphylococcusAt: string;
    medicalBookLorAt: string;
    medicalBookSanMinimumAt: string;
  } = this.getEmptyForm();
  coffeeShopOptionsForForm: CoffeeShopOption[] = [];
  coffeeShopOptionsLoading = false;
  coffeeShopOptionsError: string | null = null;
  savingProfile = false;
  saveProfileError: string | null = null;
  exporting = false;
  exportError: string | null = null;
  dismissingEmployee = false;
  dismissEmployeeError: string | null = null;
  deletingEmployee = false;
  deleteEmployeeError: string | null = null;
  showDismissConfirm = false;
  dismissConfirmInput = '';
  readonly dismissConfirmWord = 'УВОЛИТЬ';

  readonly dismissedOnly = computed<boolean>(() => Boolean(this.route.snapshot.data?.['dismissedOnly']));

  get canCreateEmployees(): boolean {
    return this.authService.isAdmin();
  }

  get canEditCoffeeShop(): boolean {
    return this.authService.isAdmin();
  }

  searchQuery = '';
  selectedRoles: PersonnelRole[] = [];
  selectedStatuses: MedicalStatus[] = [];
  selectedAttestations: AttestationStatus[] = [];
  selectedCoffeeShops: string[] = [];
  readonly headerColumns: { key: PersonnelSortKey; label: string }[] = [
    { key: 'fullName', label: 'ФИО' },
    { key: 'coffeeShopName', label: 'Название кофейни' },
    { key: 'role', label: 'Должность работника' },
    { key: 'stage', label: 'Этапы' },
    { key: 'employmentDate', label: 'Дата трудоустройства' },
    { key: 'adaptationEndDate', label: 'Дата завершения адаптации' },
    { key: 'trainingStartDate', label: 'Дата начала обучения' },
    { key: 'attestationDate', label: 'Аттестация' },
    { key: 'medicalStatus', label: 'Статус медосмотра' },
    { key: 'medicalEndDate', label: 'Дата окончания медосмотра' },
    { key: 'dismissalDate', label: 'Дата увольнения' },
  ];

  roleDropdownOpen = false;
  statusDropdownOpen = false;
  attestationDropdownOpen = false;
  coffeeDropdownOpen = false;
  columnsDropdownOpen = false;

  visibleRowsCount = 30;
  readonly lazyStep = 30;
  @ViewChild('loadMoreAnchor')
  set loadMoreAnchor(ref: ElementRef<HTMLElement> | undefined) {
    this.observeAnchor(ref);
  }

  @ViewChild('tableCard')
  tableCard?: ElementRef<HTMLDivElement>;

  @ViewChild('bottomScroller')
  bottomScroller?: ElementRef<HTMLDivElement>;

  @ViewChild('rightScroller')
  rightScroller?: ElementRef<HTMLDivElement>;

  tableHasHorizontalScroll = false;
  tableScrollWidth = 0;
  tableHasVerticalScroll = false;
  tableScrollHeight = 0;

  readonly roleOptions: { value: PersonnelRole; label: string }[] = [
    { value: 'trainee', label: 'Стажер' },
    { value: 'barista', label: 'Бариста' },
    { value: 'supervisor', label: 'Управляющий' },
    { value: 'manager', label: 'Менеджер' },
    { value: 'admin', label: 'Администратор' },
  ];
  readonly statusOptions: { value: MedicalStatus; label: string }[] = [
    { value: 'passed', label: 'Пройден' },
    { value: 'issued', label: 'Выдано направление' },
    { value: 'expired', label: 'Просрочен' },
    { value: 'san_minimum', label: 'Сан.Минимум' },
    { value: 'no_data', label: 'Нет данных' },
  ];
  readonly attestationOptions: { value: AttestationStatus; label: string }[] = [
    { value: 'attested', label: 'Аттестован' },
    { value: 'not_attested', label: 'Не аттестован' },
  ];
  readonly stageOrder: PersonnelStage[] = ['employment', 'adaptation', 'training', 'work'];

  get visibleHeaderColumns(): { key: PersonnelSortKey; label: string }[] {
    return this.headerColumns.filter((column) => this.selectedColumnKeys.includes(column.key));
  }

  selectedColumnKeys: PersonnelSortKey[] = this.headerColumns.map((column) => column.key);

  ngOnInit(): void {
    if (this.canEditCoffeeShop) {
      this.loadCoffeeShopOptionsForForm();
    }
    this.loadData();
  }

  ngAfterViewInit(): void {
    this.setupObserver();
    this.updateHorizontalScrollState();
  }

  ngOnDestroy(): void {
    this.observer?.disconnect();
  }

  @HostListener('window:resize')
  onWindowResize(): void {
    this.updateHorizontalScrollState();
  }

  get filteredRows(): EmployeeRow[] {
    const query = this.searchQuery.trim().toLowerCase();

    const filtered = this.rows.filter((row) => {
      if (this.dismissedOnly() && !row.isDismissed) {
        return false;
      }
      if (!this.dismissedOnly() && row.isDismissed) {
        return false;
      }
      if (this.selectedRoles.length > 0 && !this.selectedRoles.includes(row.role)) {
        return false;
      }
      if (this.selectedStatuses.length > 0 && !this.selectedStatuses.includes(row.medicalStatus)) {
        return false;
      }
      if (this.selectedAttestations.length > 0 && !this.selectedAttestations.includes(this.getAttestationStatus(row))) {
        return false;
      }
      if (this.selectedCoffeeShops.length > 0 && !this.selectedCoffeeShops.includes(row.coffeeShopName)) {
        return false;
      }

      if (!query) {
        return true;
      }

      const matchesSearch =
        row.fullName.toLowerCase().includes(query) ||
        row.coffeeShopName.toLowerCase().includes(query) ||
        this.roleLabel(row.role).toLowerCase().includes(query);

      if (!matchesSearch) {
        return false;
      }

      return true;
    });

    return this.sortRows(filtered);
  }

  get displayedRows(): EmployeeRow[] {
    return this.filteredRows.slice(0, this.visibleRowsCount);
  }

  get hiddenRowsCount(): number {
    return Math.max(0, this.filteredRows.length - this.displayedRows.length);
  }

  onFiltersChanged(): void {
    this.visibleRowsCount = this.lazyStep;
  }

  toggleSort(key: PersonnelSortKey): void {
    if (this.sortKey !== key) {
      this.sortKey = key;
      this.sortDirection = 'desc';
      return;
    }
    if (this.sortDirection === 'desc') {
      this.sortDirection = 'asc';
      return;
    }
    this.sortKey = null;
    this.sortDirection = 'desc';
  }

  sortIcon(key: PersonnelSortKey): string {
    const base = '/assets/images/';
    if (this.sortKey !== key) {
      return base + 'solar_transfer-vertical-outline.svg';
    }
    return this.sortDirection === 'desc'
      ? base + 'solar_sort-from-top-to-bottom-bold.svg'
      : base + 'solar_sort-from-bottom-to-top-bold.svg';
  }

  roleChipLabel(): string {
    return 'Должность';
  }

  statusChipLabel(): string {
    return 'Статус медосмотра';
  }

  attestationChipLabel(): string {
    return 'Аттестация';
  }

  coffeeChipLabel(): string {
    return 'Кофейни';
  }

  columnsChipLabel(): string {
    return 'Столбцы';
  }

  isRoleSelected(role: PersonnelRole): boolean {
    return this.selectedRoles.includes(role);
  }

  isStatusSelected(status: MedicalStatus): boolean {
    return this.selectedStatuses.includes(status);
  }

  isCoffeeSelected(coffee: string): boolean {
    return this.selectedCoffeeShops.includes(coffee);
  }

  isAttestationSelected(value: AttestationStatus): boolean {
    return this.selectedAttestations.includes(value);
  }

  isColumnSelected(key: PersonnelSortKey): boolean {
    return this.selectedColumnKeys.includes(key);
  }

  toggleRole(role: PersonnelRole): void {
    this.selectedRoles = this.selectedRoles.includes(role)
      ? this.selectedRoles.filter((value) => value !== role)
      : [...this.selectedRoles, role];
    this.onFiltersChanged();
  }

  toggleStatus(status: MedicalStatus): void {
    this.selectedStatuses = this.selectedStatuses.includes(status)
      ? this.selectedStatuses.filter((value) => value !== status)
      : [...this.selectedStatuses, status];
    this.onFiltersChanged();
  }

  toggleAttestation(value: AttestationStatus): void {
    this.selectedAttestations = this.selectedAttestations.includes(value)
      ? this.selectedAttestations.filter((item) => item !== value)
      : [...this.selectedAttestations, value];
    this.onFiltersChanged();
  }

  toggleCoffee(coffee: string): void {
    this.selectedCoffeeShops = this.selectedCoffeeShops.includes(coffee)
      ? this.selectedCoffeeShops.filter((value) => value !== coffee)
      : [...this.selectedCoffeeShops, coffee];
    this.onFiltersChanged();
  }

  toggleColumn(key: PersonnelSortKey): void {
    if (this.selectedColumnKeys.includes(key)) {
      if (this.selectedColumnKeys.length === 1) {
        return;
      }
      this.selectedColumnKeys = this.selectedColumnKeys.filter((value) => value !== key);
    } else {
      this.selectedColumnKeys = [...this.selectedColumnKeys, key];
    }
    this.updateHorizontalScrollState();
  }

  selectAllRoles(): void {
    this.selectedRoles = this.roleOptions.map((option) => option.value);
    this.onFiltersChanged();
  }

  clearRoles(): void {
    this.selectedRoles = [];
    this.onFiltersChanged();
  }

  selectAllStatuses(): void {
    this.selectedStatuses = this.statusOptions.map((option) => option.value);
    this.onFiltersChanged();
  }

  clearStatuses(): void {
    this.selectedStatuses = [];
    this.onFiltersChanged();
  }

  selectAllAttestations(): void {
    this.selectedAttestations = this.attestationOptions.map((option) => option.value);
    this.onFiltersChanged();
  }

  clearAttestations(): void {
    this.selectedAttestations = [];
    this.onFiltersChanged();
  }

  selectAllCoffees(): void {
    this.selectedCoffeeShops = [...this.coffeeShopOptions];
    this.onFiltersChanged();
  }

  clearCoffees(): void {
    this.selectedCoffeeShops = [];
    this.onFiltersChanged();
  }

  selectAllColumns(): void {
    this.selectedColumnKeys = this.headerColumns.map((column) => column.key);
    this.updateHorizontalScrollState();
  }

  roleLabel(role: PersonnelRole): string {
    if (role === 'trainee') return 'Стажер';
    if (role === 'supervisor') return 'Управляющий';
    if (role === 'manager') return 'Менеджер';
    if (role === 'admin') return 'Администратор';
    return 'Бариста';
  }

  moodleAccountLabel(hasMoodleAccount: boolean): string {
    return hasMoodleAccount ? 'LMS привязан' : 'LMS не привязан';
  }

  statusLabel(status: MedicalStatus): string {
    if (status === 'passed') return 'Пройден';
    if (status === 'issued') return 'Выдано направление';
    if (status === 'expired') return 'Просрочен';
    if (status === 'san_minimum') return 'Сан.Минимум';
    return 'Нет данных';
  }

  formatDate(date: Date | null): string {
    if (!date || Number.isNaN(date.getTime())) {
      return '—';
    }

    const day = `${date.getDate()}`.padStart(2, '0');
    const month = `${date.getMonth() + 1}`.padStart(2, '0');
    const year = date.getFullYear();
    return `${day}.${month}.${year}`;
  }

  openEmployeeModal(row: EmployeeRow): void {
    this.selectedEmployee = row;
    this.employeeForm = this.getEmptyForm();
    this.employeeCardError = null;
    this.saveProfileError = null;
    this.loadEmployeeCard(row.id);
  }

  closeEmployeeModal(): void {
    this.selectedEmployee = null;
    this.employeeCardLoading = false;
    this.employeeCardError = null;
    this.savingProfile = false;
    this.saveProfileError = null;
    this.dismissingEmployee = false;
    this.dismissEmployeeError = null;
    this.deletingEmployee = false;
    this.deleteEmployeeError = null;
    this.showDismissConfirm = false;
    this.dismissConfirmInput = '';
  }

  /** Очистить поле даты в форме (для кнопки «удалить дату») */
  clearDateField(key: keyof ChecklistsPersonnelComponent['employeeForm']): void {
    if (key === 'workDurationFormatted') return;
    (this.employeeForm as Record<string, string>)[key] = '';
  }

  /** Загрузить карточку сотрудника (medical-card + при возможности full user для медполей) */
  loadEmployeeCard(userId: string): void {
    this.employeeCardLoading = true;
    this.employeeCardError = null;

    this.http.get<{ success: boolean; data?: MedicalCardData }>(`${this.apiUrl}/${userId}/medical-card`).subscribe({
      next: (res) => {
        const data = res.data;
        if (data) {
          const parsedName = this.splitPersonName({
            fullName: data.fullName,
            lastName: data.lastName,
            firstName: data.firstName,
            patronymic: data.patronymic,
          });
          this.employeeForm = {
            lastName: parsedName.lastName,
            firstName: parsedName.firstName,
            patronymic: parsedName.patronymic,
            birthDate: this.backendDateToForm(data.birthDate),
            phone: data.phone?.trim() ?? '',
            email: data.email?.trim() ?? '',
            coffeeShopId: typeof data.coffeeShop?.id === 'string' ? data.coffeeShop.id : '',
            medicalBookNumber: data.medicalBookNumber?.trim() ?? '',
            terminationDate: this.backendDateToForm(data.terminationDate),
            employmentDate: this.backendDateToForm(data.employmentDate),
            adaptationCompletedAt: this.backendDateToForm(data.adaptationCompletedAt),
            trainingCenterStartedAt: this.backendDateToForm(data.trainingCenterStartedAt),
            trainingCenterCompletedAt: this.backendDateToForm(data.trainingCenterCompletedAt),
            attestationDate: this.backendDateToForm(data.trainingCenterCompletedAt),
            medicalExamExpiresAt: this.backendDateToForm(data.medicalExamExpiresAt),
            workDurationFormatted: data.workDuration?.human ?? data.workDuration?.formatted ?? '—',
            medicalBookAdmissionAt: '',
            medicalBookDentistAt: '',
            medicalBookBacAnalysisAt: '',
            medicalBookFluorographyAt: '',
            medicalBookTyphoidAt: '',
            medicalBookTherapistAt: '',
            medicalBookHelminthsAt: '',
            medicalBookSyphilisAt: '',
            medicalBookStaphylococcusAt: '',
            medicalBookLorAt: '',
            medicalBookSanMinimumAt: '',
            medicalBookDermatovenerologistAt: '',
          };
        }
        this.employeeCardLoading = false;
        // Догрузить полного пользователя для полей медкнижки (доступно admin)
        this.http.get<{ success: boolean; data?: { user?: FullUserData } }>(`${this.apiUrl}/${userId}`).subscribe({
          next: (userRes) => {
            const user = userRes.data?.user;
            if (user) {
              const parsedName = this.splitPersonName({
                fullName: user.fullName,
                lastName: user.lastName,
                firstName: user.firstName,
                patronymic: user.patronymic,
              });
              this.employeeForm.lastName = parsedName.lastName || this.employeeForm.lastName;
              this.employeeForm.firstName = parsedName.firstName || this.employeeForm.firstName;
              this.employeeForm.patronymic = parsedName.patronymic || this.employeeForm.patronymic;
              if (!this.employeeForm.coffeeShopId) {
                this.employeeForm.coffeeShopId = this.extractCoffeeShopId(user.coffeeShop);
              }
              this.employeeForm.medicalBookNumber = user.medicalBookNumber?.trim() ?? this.employeeForm.medicalBookNumber;
              this.employeeForm.attestationDate = this.backendDateToForm(user.trainingCenterCompletedAt);
              this.employeeForm.trainingCenterCompletedAt = this.backendDateToForm(user.trainingCenterCompletedAt);
              this.employeeForm.medicalBookAdmissionAt = this.backendDateToForm(user.medicalBookAdmissionAt);
              this.employeeForm.medicalBookDentistAt = this.backendDateToForm(user.medicalBookDentistAt);
              this.employeeForm.medicalBookBacAnalysisAt = this.backendDateToForm(user.medicalBookBacAnalysisAt);
              this.employeeForm.medicalBookFluorographyAt = this.backendDateToForm(user.medicalBookFluorographyAt);
              this.employeeForm.medicalBookTyphoidAt = this.backendDateToForm(user.medicalBookTyphoidAt);
              this.employeeForm.medicalBookTherapistAt = this.backendDateToForm(user.medicalBookTherapistAt);
              this.employeeForm.medicalBookDermatovenerologistAt = this.backendDateToForm(user.medicalBookDermatovenerologistAt);
              this.employeeForm.medicalBookHelminthsAt = this.backendDateToForm(user.medicalBookHelminthsAt);
              this.employeeForm.medicalBookSyphilisAt = this.backendDateToForm(user.medicalBookSyphilisAt);
              this.employeeForm.medicalBookStaphylococcusAt = this.backendDateToForm(user.medicalBookStaphylococcusAt);
              this.employeeForm.medicalBookLorAt = this.backendDateToForm(user.medicalBookLorAt);
              this.employeeForm.medicalBookSanMinimumAt = this.backendDateToForm(user.medicalBookSanMinimumAt);
            }
          },
          error: () => {},
        });
      },
      error: () => {
        this.employeeCardError = 'Не удалось загрузить карточку сотрудника';
        this.employeeCardLoading = false;
      },
    });
  }

  saveEmployeeProfile(): void {
    const row = this.selectedEmployee;
    if (!row?.id) return;

    this.savingProfile = true;
    this.saveProfileError = null;

    const fullName = this.composeFullName();
    const body: Record<string, string | number | null | undefined> = {
      fullName: fullName || undefined,
      lastName: this.employeeForm.lastName || undefined,
      firstName: this.employeeForm.firstName || undefined,
      patronymic: this.employeeForm.patronymic || undefined,
      birthDate: this.dateFieldForApi(this.employeeForm.birthDate),
      phone: this.employeeForm.phone || undefined,
      email: this.employeeForm.email || undefined,
      ...(this.canEditCoffeeShop
        ? { coffeeShop: this.employeeForm.coffeeShopId ? this.employeeForm.coffeeShopId : null }
        : {}),
      medicalBookNumber: this.employeeForm.medicalBookNumber || undefined,
      terminationDate: this.dateFieldForApi(this.employeeForm.terminationDate),
      employmentDate: this.dateFieldForApi(this.employeeForm.employmentDate),
      adaptationCompletedAt: this.dateFieldForApi(this.employeeForm.adaptationCompletedAt),
      trainingCenterStartedAt: this.dateFieldForApi(this.employeeForm.trainingCenterStartedAt),
      trainingCenterCompletedAt: this.dateFieldForApi(this.employeeForm.attestationDate),
      medicalExamExpiresAt: this.dateFieldForApi(this.employeeForm.medicalExamExpiresAt),
      medicalBookAdmissionAt: this.dateFieldForApi(this.employeeForm.medicalBookAdmissionAt),
      medicalBookDentistAt: this.dateFieldForApi(this.employeeForm.medicalBookDentistAt),
      medicalBookBacAnalysisAt: this.dateFieldForApi(this.employeeForm.medicalBookBacAnalysisAt),
      medicalBookFluorographyAt: this.dateFieldForApi(this.employeeForm.medicalBookFluorographyAt),
      medicalBookTyphoidAt: this.dateFieldForApi(this.employeeForm.medicalBookTyphoidAt),
      medicalBookTherapistAt: this.dateFieldForApi(this.employeeForm.medicalBookTherapistAt),
      medicalBookDermatovenerologistAt: this.dateFieldForApi(this.employeeForm.medicalBookDermatovenerologistAt),
      medicalBookHelminthsAt: this.dateFieldForApi(this.employeeForm.medicalBookHelminthsAt),
      medicalBookSyphilisAt: this.dateFieldForApi(this.employeeForm.medicalBookSyphilisAt),
      medicalBookStaphylococcusAt: this.dateFieldForApi(this.employeeForm.medicalBookStaphylococcusAt),
      medicalBookLorAt: this.dateFieldForApi(this.employeeForm.medicalBookLorAt),
      medicalBookSanMinimumAt: this.dateFieldForApi(this.employeeForm.medicalBookSanMinimumAt),
    };

    this.http.patch<{ success: boolean }>(`${this.apiUrl}/${row.id}/staff-profile`, body).subscribe({
      next: () => {
        this.savingProfile = false;
        this.loadData();
        this.closeEmployeeModal();
      },
      error: (err) => {
        this.savingProfile = false;
        this.saveProfileError = err?.error?.message ?? 'Не удалось сохранить изменения';
      },
    });
  }

  get canDismissEmployee(): boolean {
    return this.canEditCoffeeShop && !this.dismissedOnly();
  }

  get canDeleteDismissedEmployee(): boolean {
    return this.canEditCoffeeShop && this.dismissedOnly();
  }

  openDismissConfirm(): void {
    if (!this.canDismissEmployee || this.savingProfile || this.employeeCardLoading) {
      return;
    }

    this.dismissEmployeeError = null;
    this.dismissConfirmInput = '';
    this.showDismissConfirm = true;
  }

  cancelDismissConfirm(): void {
    this.showDismissConfirm = false;
    this.dismissConfirmInput = '';
  }

  get isDismissConfirmValid(): boolean {
    return this.dismissConfirmInput.trim().toUpperCase() === this.dismissConfirmWord;
  }

  confirmDismissEmployee(): void {
    const row = this.selectedEmployee;
    if (!row?.id || !this.canDismissEmployee || !this.isDismissConfirmValid || this.dismissingEmployee) {
      return;
    }

    this.dismissingEmployee = true;
    this.dismissEmployeeError = null;
    const today = new Date();
    const day = `${today.getDate()}`.padStart(2, '0');
    const month = `${today.getMonth() + 1}`.padStart(2, '0');
    const year = today.getFullYear();
    const payload: Record<string, string | null> = {
      terminationDate: `${year}-${month}-${day}`,
    };

    this.http.patch<{ success: boolean }>(`${this.apiUrl}/${row.id}/staff-profile`, payload).subscribe({
      next: () => {
        this.dismissingEmployee = false;
        this.showDismissConfirm = false;
        this.dismissConfirmInput = '';
        this.loadData();
        this.closeEmployeeModal();
      },
      error: (err) => {
        this.dismissingEmployee = false;
        this.dismissEmployeeError = err?.error?.message ?? 'Не удалось уволить сотрудника';
      },
    });
  }

  async deleteDismissedEmployee(): Promise<void> {
    const row = this.selectedEmployee;
    if (!row?.id || !this.canDeleteDismissedEmployee || this.deletingEmployee) {
      return;
    }

    const confirmed = await this.siteDialog.confirm(
      `Удалить сотрудника "${row.fullName}" без возможности восстановления?`
    );
    if (!confirmed) {
      return;
    }

    this.deletingEmployee = true;
    this.deleteEmployeeError = null;

    this.http.delete<{ success: boolean }>(`${this.apiUrl}/${row.id}`).subscribe({
      next: () => {
        this.deletingEmployee = false;
        this.loadData();
        this.closeEmployeeModal();
      },
      error: (err) => {
        this.deletingEmployee = false;
        this.deleteEmployeeError = err?.error?.message ?? 'Не удалось удалить сотрудника';
      },
    });
  }

  private getEmptyForm() {
    const empty = '';
    return {
      lastName: empty,
      firstName: empty,
      patronymic: empty,
      birthDate: empty,
      phone: empty,
      email: empty,
      coffeeShopId: empty,
      terminationDate: empty,
      employmentDate: empty,
      adaptationCompletedAt: empty,
      trainingCenterStartedAt: empty,
      trainingCenterCompletedAt: empty,
      attestationDate: empty,
      medicalExamExpiresAt: empty,
      workDurationFormatted: '—',
      medicalBookNumber: empty,
      medicalBookAdmissionAt: empty,
      medicalBookDentistAt: empty,
      medicalBookBacAnalysisAt: empty,
      medicalBookFluorographyAt: empty,
      medicalBookTyphoidAt: empty,
      medicalBookTherapistAt: empty,
      medicalBookDermatovenerologistAt: empty,
      medicalBookHelminthsAt: empty,
      medicalBookSyphilisAt: empty,
      medicalBookStaphylococcusAt: empty,
      medicalBookLorAt: empty,
      medicalBookSanMinimumAt: empty,
    };
  }

  private splitPersonName(data: {
    fullName?: string | null;
    lastName?: string | null;
    firstName?: string | null;
    patronymic?: string | null;
  }): { lastName: string; firstName: string; patronymic: string } {
    const lastName = data.lastName?.trim() ?? '';
    const firstName = data.firstName?.trim() ?? '';
    const patronymic = data.patronymic?.trim() ?? '';
    if (lastName || firstName || patronymic) {
      return { lastName, firstName, patronymic };
    }

    const parts = (data.fullName ?? '')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    return {
      lastName: parts[0] ?? '',
      firstName: parts[1] ?? '',
      patronymic: parts.slice(2).join(' '),
    };
  }

  private composeFullName(): string {
    return [this.employeeForm.lastName, this.employeeForm.firstName, this.employeeForm.patronymic]
      .map((value) => value.trim())
      .filter(Boolean)
      .join(' ');
  }

  /** Бэкенд отдаёт DD:MM:YYYY или ISO (например 2000-11-01T00:00:00.000Z) — в инпутах всегда DD.MM.YYYY */
  private backendDateToForm(value: string | null | undefined): string {
    if (!value?.trim()) return '';
    const s = value.trim();
    if (s.includes(':') && !s.includes('T')) {
      const [d, m, y] = s.split(':');
      return [d, m, y].filter(Boolean).join('.') || '';
    }
    const isoNormalized = s.replace(/T(\d{2})\.(\d{2})\.(\d{2})/, 'T$1:$2:$3');
    const date = new Date(isoNormalized);
    if (Number.isNaN(date.getTime())) return '';
    const day = `${date.getUTCDate()}`.padStart(2, '0');
    const month = `${date.getUTCMonth() + 1}`.padStart(2, '0');
    const year = date.getUTCFullYear();
    return `${day}.${month}.${year}`;
  }

  /** Для PATCH: пустое поле даты — null; иначе ISO YYYY-MM-DD (бэкенд GET /api/users возвращает ISO) */
  private dateFieldForApi(value: string): string | null {
    if (!value?.trim()) return null;
    return this.formDateToISO(value) ?? null;
  }

  /** Форма DD.MM.YYYY или DD:MM:YYYY → ISO YYYY-MM-DD для API */
  private formDateToISO(value: string): string | undefined {
    if (!value?.trim()) return undefined;
    const trimmed = value.trim();
    const [d, m, y] = trimmed.split(/[.:/]/);
    if (!d || !m || !y) return undefined;
    const day = Number(d);
    const month = Number(m);
    const year = Number(y);
    if (day < 1 || day > 31 || month < 1 || month > 12 || !Number.isFinite(year)) return undefined;
    const yy = year < 100 ? 2000 + year : year;
    const dd = String(day).padStart(2, '0');
    const mm = String(month).padStart(2, '0');
    return `${yy}-${mm}-${dd}`;
  }

  /** Форма DD.MM.YYYY → для API DD.MM.YYYY (документация: ISO или DD:MM:YYYY) */
  private formDateToBackend(value: string): string | undefined {
    if (!value?.trim()) return undefined;
    const trimmed = value.trim();
    const normalized = trimmed.replace(/\./g, ':');
    if (/^\d{1,2}:\d{1,2}:\d{4}$/.test(normalized)) return normalized;
    const [d, m, y] = trimmed.split(/[.:/]/);
    if (d && m && y) return `${d.padStart(2, '0')}:${m.padStart(2, '0')}:${y}`;
    return undefined;
  }

  private extractCoffeeShopId(value: FullUserData['coffeeShop']): string {
    if (!value) return '';
    if (typeof value === 'string') return value;
    return value.id || value._id || '';
  }

  private loadCoffeeShopOptionsForForm(): void {
    this.coffeeShopOptionsLoading = true;
    this.coffeeShopOptionsError = null;

    this.coffeeShopService.getCoffeeShops({ page: 1, limit: 500 }).subscribe({
      next: (response: any) => {
        const rawShops = Array.isArray(response?.data?.coffeeShops)
          ? response.data.coffeeShops
          : Array.isArray(response?.coffeeShops)
            ? response.coffeeShops
            : [];

        this.coffeeShopOptionsForForm = rawShops
          .map((shop: { _id?: string; id?: string; name?: string | null; isActive?: boolean }) => ({
            id: String(shop._id || shop.id || ''),
            name: (shop.name || '').trim(),
            isActive: shop.isActive !== false,
          }))
          .filter((shop: { id: string; name: string; isActive: boolean }) => Boolean(shop.id && shop.name && shop.isActive))
          .map((shop: { id: string; name: string }) => ({ id: shop.id, name: shop.name }))
          .sort((a: CoffeeShopOption, b: CoffeeShopOption) => a.name.localeCompare(b.name, 'ru'));

        this.coffeeShopOptionsLoading = false;
      },
      error: () => {
        this.coffeeShopOptionsLoading = false;
        this.coffeeShopOptionsError = 'Не удалось загрузить список кофеен';
      },
    });
  }

  loadMoreRows(): void {
    const nextCount = this.visibleRowsCount + this.lazyStep;
    this.visibleRowsCount = Math.min(nextCount, this.filteredRows.length);
    this.updateHorizontalScrollState();
  }

  exportCurrentTable(): void {
    const rows = this.dismissedOnly()
      ? this.filteredRows.map((row) => ({ ...row }))
      : this.rows.map((row) => ({ ...row }));
    this.exporting = true;
    this.exportError = null;

    this.http.post(`${this.apiUrl}/staff-table/export`, { rows }, { responseType: 'blob' }).subscribe({
      next: (blob) => {
        this.exporting = false;
        const tableName = this.dismissedOnly() ? 'Таблица уволенных' : 'Таблица персонала';
        this.downloadBlob(blob, `${tableName}_${new Date().toISOString().slice(0, 10)}.xlsx`);
      },
      error: (err) => {
        this.exporting = false;
        this.exportError = err?.error?.message ?? 'Не удалось экспортировать таблицу персонала';
      },
    });
  }

  private downloadBlob(blob: Blob, fileName: string): void {
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.click();
    setTimeout(() => window.URL.revokeObjectURL(url), 1000);
  }

  private loadData(): void {
    this.isLoading = true;
    this.error = null;
    this.exportError = null;

    const params = new HttpParams().set('page', '1').set('limit', '500');
    forkJoin({
      staffTable: this.http.get<StaffTableApiResponse>(`${this.apiUrl}/staff-table`, { params }),
      medicalTable: this.http.get<MedicalTableApiResponse>(`${this.apiUrl}/medical-table`, { params }),
    }).subscribe({
      next: ({ staffTable, medicalTable }) => {
        const backendRows = staffTable.data?.rows ?? [];
        const medicalStatusesByUserId = new Map<string, string | null | undefined>();
        for (const medicalRow of medicalTable.data?.rows ?? []) {
          const userId = medicalRow.userId || medicalRow.id || '';
          if (userId) {
            medicalStatusesByUserId.set(userId, medicalRow.status);
          }
        }

        this.rows = backendRows.map((row) => {
          const userId = row.userId || row.id || '';
          const medicalStatusFromMedicalTable = userId ? medicalStatusesByUserId.get(userId) : undefined;
          return this.mapRow(row, medicalStatusFromMedicalTable);
        });
        this.coffeeShopOptions = Array.from(new Set(this.rows.map((row) => row.coffeeShopName))).sort((a, b) =>
          a.localeCompare(b, 'ru')
        );
        this.selectAllRoles();
        this.selectAllStatuses();
        this.selectAllAttestations();
        this.selectAllCoffees();
        this.visibleRowsCount = this.lazyStep;
        this.isLoading = false;
        setTimeout(() => this.updateHorizontalScrollState());
      },
      error: () => {
        this.error = 'Не удалось загрузить сотрудников';
        this.rows = [];
        this.coffeeShopOptions = [];
        this.visibleRowsCount = this.lazyStep;
        this.isLoading = false;
        setTimeout(() => this.updateHorizontalScrollState());
      },
    });
  }

  private setupObserver(): void {
    if (this.observer || typeof IntersectionObserver === 'undefined') {
      return;
    }

    this.observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting) && this.hiddenRowsCount > 0) {
        this.loadMoreRows();
      }
    });
  }

  private observeAnchor(ref: ElementRef<HTMLElement> | undefined): void {
    if (this.observedAnchor) {
      this.observer?.unobserve(this.observedAnchor);
      this.observedAnchor = null;
    }

    if (!ref?.nativeElement) {
      return;
    }

    this.setupObserver();
    this.observedAnchor = ref.nativeElement;
    this.observer?.observe(this.observedAnchor);
  }

  private sortRows(rows: EmployeeRow[]): EmployeeRow[] {
    if (!this.sortKey) {
      return rows;
    }

    const dir = this.sortDirection === 'asc' ? 1 : -1;
    return [...rows].sort((a, b) => {
      const left = this.getSortValue(a, this.sortKey!);
      const right = this.getSortValue(b, this.sortKey!);

      if (typeof left === 'number' && typeof right === 'number') {
        return (left - right) * dir;
      }
      return String(left).localeCompare(String(right), 'ru') * dir;
    });
  }

  private getSortValue(
    row: EmployeeRow,
    key: PersonnelSortKey
  ): string | number {
    if (key === 'fullName') return row.fullName;
    if (key === 'coffeeShopName') return row.coffeeShopName;
    if (key === 'role') return this.roleLabel(row.role);
    if (key === 'stage') return row.stage;
    if (key === 'medicalStatus') return this.statusLabel(row.medicalStatus);
    if (key === 'employmentDate') return row.employmentDate?.getTime() ?? 0;
    if (key === 'adaptationEndDate') return row.adaptationEndDate?.getTime() ?? 0;
    if (key === 'trainingStartDate') return row.trainingStartDate?.getTime() ?? 0;
    if (key === 'attestationDate') return row.attestationDate?.getTime() ?? 0;
    if (key === 'medicalEndDate') return row.medicalEndDate?.getTime() ?? 0;
    if (key === 'dismissalDate') return row.dismissalDate ? row.dismissalDate.getTime() : 0;
    return '';
  }

  private mapRow(row: StaffTableApiRow, medicalStatusOverride?: string | null): EmployeeRow {
    const hasMoodleAccount = Boolean(row.hasMoodleAccount ?? row.moodleId);
    const role = this.mapRole(row.role, row.position);
    const employmentDate = this.parseBackendDate(row.employmentDate);
    const adaptationEndDate = this.parseBackendDate(row.adaptationCompletedAt);
    const trainingStartDate = this.parseBackendDate(row.trainingCenterStartedAt);
    const attestationDate = this.parseBackendDate(row.trainingCenterCompletedAt);
    const medicalEndDate = this.parseBackendDate(row.medicalExamExpiresAt);
    const dismissalDate = this.parseBackendDate(row.terminationDate);
    const currentStage = this.getCurrentStage({
      employmentDate,
      adaptationEndDate,
      trainingStartDate,
      attestationDate,
      dismissalDate,
    });

    return {
      id: row.userId || row.id || `${Math.random()}`,
      fullName: row.fullName?.trim() || 'Без имени',
      coffeeShopName: row.coffeeShopName?.trim() || 'Без кофейни',
      role,
      stage: this.formatStageCaption(currentStage, Boolean(dismissalDate)),
      currentStage,
      dismissedAtStage: row.dismissedAtStage?.trim() ?? null,
      isDismissed: Boolean(dismissalDate),
      position: row.position?.trim() || this.roleLabel(role),
      comment: row.comment?.trim() ?? '',
      hasMoodleAccount,
      employmentDate,
      adaptationEndDate,
      trainingStartDate,
      attestationDate,
      medicalEndDate,
      dismissalDate,
      medicalStatus: this.mapMedicalStatus(medicalStatusOverride ?? row.medicalExamStatus?.status),
    };
  }

  stageLabel(stage: PersonnelStage): string {
    if (stage === 'employment') return 'Этап трудоустройства';
    if (stage === 'adaptation') return 'Этап адаптации';
    if (stage === 'training') return 'Этап обучения в ТЦ';
    return 'Этап работы';
  }

  stageDotClass(row: EmployeeRow, stage: PersonnelStage): string {
    const state = this.getStageDotState(row, stage);

    if (state === 'done') return 'stage-dot--done';
    if (state === 'current') return 'stage-dot--current';
    if (state === 'dismissed') return 'stage-dot--dismissed';
    return 'stage-dot--future';
  }

  stageDotTitle(row: EmployeeRow, stage: PersonnelStage): string {
    const label = this.stageLabel(stage);
    const state = this.getStageDotState(row, stage);

    if (state === 'done') {
      return `${label}: этап завершен`;
    }
    if (state === 'current') {
      return `${label}: текущий этап`;
    }
    if (state === 'dismissed') {
      return `${label}: сотрудник уволен на этом этапе`;
    }
    return `${label}: этап еще не начат`;
  }

  private getCurrentStage(dates: {
    employmentDate: Date | null;
    adaptationEndDate: Date | null;
    trainingStartDate: Date | null;
    attestationDate: Date | null;
    dismissalDate: Date | null;
  }): PersonnelStage {
    const { employmentDate, adaptationEndDate, trainingStartDate, attestationDate, dismissalDate } = dates;

    const stageAtDate = (checkDate: Date | null): PersonnelStage => {
      if (!checkDate || !employmentDate || checkDate < employmentDate) {
        return 'employment';
      }
      if (!adaptationEndDate || checkDate < adaptationEndDate) {
        return 'adaptation';
      }
      if (!trainingStartDate || !attestationDate || checkDate < attestationDate) {
        return 'training';
      }
      return 'work';
    };

    return stageAtDate(dismissalDate ?? new Date());
  }

  private getStageDotState(row: EmployeeRow, stage: PersonnelStage): 'done' | 'current' | 'dismissed' | 'future' {
    const stageIndex = this.stageOrder.indexOf(stage);
    const dismissalIndex = this.getDismissedStageIndex(row);

    if (dismissalIndex !== null) {
      if (stageIndex < dismissalIndex && this.isStageCompleted(row, stage)) {
        return 'done';
      }
      if (stageIndex === dismissalIndex) {
        return 'dismissed';
      }
      return 'future';
    }

    const progressIndex = this.getProgressIndex(row);
    if (progressIndex === 0) {
      return 'future';
    }
    if (stageIndex < progressIndex && this.isStageCompleted(row, stage)) {
      return 'done';
    }
    if (stageIndex === progressIndex && progressIndex < this.stageOrder.length) {
      return 'current';
    }
    return 'future';
  }

  private getProgressIndex(row: EmployeeRow): number {
    const stageDates = [row.employmentDate, row.adaptationEndDate, row.trainingStartDate, row.attestationDate];

    for (let i = 0; i < stageDates.length; i += 1) {
      if (!stageDates[i]) {
        return i;
      }
    }

    return stageDates.length;
  }

  private getDismissedStageIndex(row: EmployeeRow): number | null {
    const stageLabel = (row.dismissedAtStage || '').trim();

    if (!stageLabel) {
      return null;
    }

    if (stageLabel === 'На этапе адаптации') {
      return this.stageOrder.indexOf('adaptation');
    }

    if (stageLabel === 'После адаптации не дошёл до ТЦ') {
      return this.stageOrder.indexOf('training');
    }

    if (stageLabel === 'На этапе обучения в ТЦ' || stageLabel === 'После работы') {
      return this.stageOrder.indexOf('work');
    }

    return null;
  }

  private isStageCompleted(row: EmployeeRow, stage: PersonnelStage): boolean {
    if (stage === 'employment') return Boolean(row.employmentDate);
    if (stage === 'adaptation') return Boolean(row.adaptationEndDate);
    if (stage === 'training') return Boolean(row.trainingStartDate);
    return Boolean(row.attestationDate);
  }

  private formatStageCaption(stage: PersonnelStage, dismissed: boolean): string {
    const label = this.stageLabel(stage).replace('Этап ', '');
    return dismissed ? `Уволен на этапе ${label}` : `На этапе ${label}`;
  }

  private mapRole(role: string | null | undefined, position: string | null | undefined): PersonnelRole {
    const roleRaw = (role || '').toLowerCase();
    const positionRaw = (position || '').toLowerCase();

    if (positionRaw.includes('стаж')) return 'trainee';
    if (roleRaw === 'supervisor') return 'supervisor';
    if (roleRaw === 'manager') return 'manager';
    if (roleRaw === 'admin') return 'admin';
    return 'barista';
  }

  private mapMedicalStatus(status: string | null | undefined): MedicalStatus {
    if (status === 'passed' || status === 'Пройден' || status === 'Медосмотр пройден') return 'passed';
    if (status === 'issued' || status === 'Выдано направление' || status === 'Нужно пройти медосмотр') return 'issued';
    if (status === 'expired' || status === 'Просрочен' || status === 'Нельзя допускать до работы') return 'expired';
    if (status === 'san_minimum' || status === 'Сан.Минимум') return 'san_minimum';
    return 'no_data';
  }

  private getAttestationStatus(row: EmployeeRow): AttestationStatus {
    return row.attestationDate ? 'attested' : 'not_attested';
  }

  private parseBackendDate(value: string | null | undefined): Date | null {
    if (!value) {
      return null;
    }
    const trimmed = value.trim();
    if (!trimmed) {
      return null;
    }

    // Формат DD:MM:YYYY (как в API staff-table / medical-card)
    if (/^\d{1,2}:\d{1,2}:\d{4}$/.test(trimmed)) {
      const [dayRaw, monthRaw, yearRaw] = trimmed.split(':');
      const day = Number(dayRaw);
      const month = Number(monthRaw);
      const year = Number(yearRaw);
      if (day > 0 && month > 0 && year > 0) {
        return new Date(year, month - 1, day);
      }
    }

    // Формат DD.MM.YYYY (точки)
    if (/^\d{1,2}\.\d{1,2}\.\d{4}$/.test(trimmed)) {
      const [dayRaw, monthRaw, yearRaw] = trimmed.split('.');
      const day = Number(dayRaw);
      const month = Number(monthRaw);
      const year = Number(yearRaw);
      if (day > 0 && month > 0 && year > 0) {
        return new Date(year, month - 1, day);
      }
    }

    // ISO или другой формат
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  onTableScroll(): void {
    const tableCardEl = this.tableCard?.nativeElement;
    const bottomEl = this.bottomScroller?.nativeElement;
    const rightEl = this.rightScroller?.nativeElement;
    if (!tableCardEl) {
      return;
    }
    if (bottomEl && Math.abs(bottomEl.scrollLeft - tableCardEl.scrollLeft) > 1) {
      bottomEl.scrollLeft = tableCardEl.scrollLeft;
    }
    if (rightEl && Math.abs(rightEl.scrollTop - tableCardEl.scrollTop) > 1) {
      rightEl.scrollTop = tableCardEl.scrollTop;
    }
  }

  onBottomScroll(): void {
    const tableCardEl = this.tableCard?.nativeElement;
    const bottomEl = this.bottomScroller?.nativeElement;
    if (!tableCardEl || !bottomEl) {
      return;
    }
    if (Math.abs(tableCardEl.scrollLeft - bottomEl.scrollLeft) > 1) {
      tableCardEl.scrollLeft = bottomEl.scrollLeft;
    }
  }

  onRightScroll(): void {
    const tableCardEl = this.tableCard?.nativeElement;
    const rightEl = this.rightScroller?.nativeElement;
    if (!tableCardEl || !rightEl) {
      return;
    }
    if (Math.abs(tableCardEl.scrollTop - rightEl.scrollTop) > 1) {
      tableCardEl.scrollTop = rightEl.scrollTop;
    }
  }

  private updateHorizontalScrollState(): void {
    const tableCardEl = this.tableCard?.nativeElement;
    if (!tableCardEl) {
      this.tableHasHorizontalScroll = false;
      this.tableScrollWidth = 0;
      this.tableHasVerticalScroll = false;
      this.tableScrollHeight = 0;
      return;
    }

    this.tableScrollWidth = tableCardEl.scrollWidth;
    this.tableHasHorizontalScroll = tableCardEl.scrollWidth > tableCardEl.clientWidth + 1;
    this.tableScrollHeight = tableCardEl.scrollHeight;
    this.tableHasVerticalScroll = tableCardEl.scrollHeight > tableCardEl.clientHeight + 1;

    const bottomEl = this.bottomScroller?.nativeElement;
    if (bottomEl) {
      bottomEl.scrollLeft = tableCardEl.scrollLeft;
    }
    const rightEl = this.rightScroller?.nativeElement;
    if (rightEl) {
      rightEl.scrollTop = tableCardEl.scrollTop;
    }
  }
}

type PersonnelSortKey =
  | 'fullName'
  | 'coffeeShopName'
  | 'role'
  | 'stage'
  | 'employmentDate'
  | 'adaptationEndDate'
  | 'trainingStartDate'
  | 'attestationDate'
  | 'medicalStatus'
  | 'medicalEndDate'
  | 'dismissalDate';
