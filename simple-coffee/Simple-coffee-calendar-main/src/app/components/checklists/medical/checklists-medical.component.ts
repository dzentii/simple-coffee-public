import { HttpClient, HttpParams } from '@angular/common/http';
import { AfterViewInit, Component, ElementRef, HostListener, OnInit, ViewChild, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TuiDropdown, TuiIcon } from '@taiga-ui/core';
import { from } from 'rxjs';
import { concatMap, delay } from 'rxjs/operators';
import { environment } from '../../../../environments/environment';
import { BackdropCloseGuardDirective } from '../../../shared/directives/backdrop-close-guard.directive';


type ReferralStatus = 'passed' | 'issued' | 'expired' | 'san_minimum' | 'no_data';
type EmploymentStatus = 'active' | 'dismissed';

interface MedicalRow {
  id: string;
  fullName: string;
  coffeeShopName: string;
  isDismissed: boolean;
  terminationDate: string;
  dismissalDate: string;
  medicalBookNumber: string;
  referralStatus: ReferralStatus;
  admission: string;
  fluorography: string;
  therapist: string;
  dermatovenerologist: string;
  syphilis: string;
  ent: string;
  dentist: string;
  bacterialTest: string;
  typhoid: string;
  helminths: string;
  staphylococcus: string;
  annualSanMinimum: string;
}

/** Р”Р°РЅРЅС‹Рµ РєР°СЂС‚РѕС‡РєРё СЃРѕС‚СЂСѓРґРЅРёРєР° РґР»СЏ PopUp */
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
  employmentDate?: string | null;
  adaptationCompletedAt?: string | null;
  trainingCenterStartedAt?: string | null;
  trainingCenterCompletedAt?: string | null;
  medicalExamExpiresAt?: string | null;
  terminationDate?: string | null;
  workDuration?: { formatted?: string; human?: string } | null;
  attestationAt?: string | null;
  medicalBookStatus?: string | null;
}

interface FullUserData {
  fullName?: string | null;
  lastName?: string | null;
  firstName?: string | null;
  patronymic?: string | null;
  medicalBookNumber?: string | null;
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
}

interface MedicalTableApiRow {
  userId?: string;
  fullName?: string | null;
  coffeeShop?: {
    name?: string | null;
  } | null;
  medicalBookNumber?: string | null;
  status?: string | null;
  admissionAt?: string | null;
  fluorographyAt?: string | null;
  therapistAt?: string | null;
  dermatovenerologistAt?: string | null;
  syphilisAt?: string | null;
  lorAt?: string | null;
  dentistAt?: string | null;
  bacAnalysisAt?: string | null;
  typhoidAt?: string | null;
  helminthsAt?: string | null;
  staphylococcusAt?: string | null;
  sanMinimumAt?: string | null;
  terminationDate?: string | null;
  dismissalDate?: string | null;
  isDismissed?: boolean | null;
}

interface MedicalTableApiResponse {
  success: boolean;
  data?: {
    rows?: MedicalTableApiRow[];
  };
}

type MedicalDateKey =
  | 'admission'
  | 'fluorography'
  | 'therapist'
  | 'dermatovenerologist'
  | 'syphilis'
  | 'ent'
  | 'dentist'
  | 'bacterialTest'
  | 'typhoid'
  | 'helminths'
  | 'staphylococcus'
  | 'annualSanMinimum';

@Component({
  selector: 'app-checklists-medical',
  standalone: true,
  imports: [CommonModule, FormsModule, TuiIcon, ...TuiDropdown, BackdropCloseGuardDirective],
  templateUrl: './checklists-medical.component.html',
  styleUrl: './checklists-medical.component.scss',
})
export class ChecklistsMedicalComponent implements OnInit, AfterViewInit {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = `${environment.apiUrl}/users`;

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

  sortKey: MedicalSortKey | null = null;
  sortDirection: 'asc' | 'desc' = 'desc';
  isLoading = false;
  error: string | null = null;
  rows: MedicalRow[] = [];

  /** РћС‚РєСЂС‹С‚Р°СЏ РєР°СЂС‚РѕС‡РєР° СЃРѕС‚СЂСѓРґРЅРёРєР° (id РїРѕР»СЊР·РѕРІР°С‚РµР»СЏ) */
  selectedUserId: string | null = null;
  employeeCardLoading = false;
  employeeCardError: string | null = null;
  employeeForm = this.getEmptyForm();
  savingProfile = false;
  saveProfileError: string | null = null;

  searchQuery = '';
  selectedStatuses: ReferralStatus[] = [];
  selectedEmploymentStatuses: EmploymentStatus[] = [];
  selectedCoffeeShops: string[] = [];
  readonly headerColumns: { key: MedicalSortKey; label: string }[] = [
    { key: 'fullName', label: 'ФИО' },
    { key: 'referralStatus', label: 'Статус' },
    { key: 'admission', label: 'Допуск' },
    { key: 'fluorography', label: 'Флюорография' },
    { key: 'therapist', label: 'Терапевт' },
    { key: 'dermatovenerologist', label: 'Дерматовенеролог' },
    { key: 'syphilis', label: 'Сифилис' },
    { key: 'ent', label: 'Лор' },
    { key: 'dentist', label: 'Стоматолог' },
    { key: 'bacterialTest', label: 'Баканализ' },
    { key: 'typhoid', label: 'Брюшной тиф' },
    { key: 'helminths', label: 'Гельминты' },
    { key: 'staphylococcus', label: 'Стафилококк' },
    { key: 'annualSanMinimum', label: 'Санминимум раз в год' },
  ];
  statusDropdownOpen = false;
  employmentStatusDropdownOpen = false;
  coffeeDropdownOpen = false;

  /** Р РµР¶РёРј СЂРµРґР°РєС‚РёСЂРѕРІР°РЅРёСЏ С‚Р°Р±Р»РёС†С‹: РєРЅРѕРїРєР° В«Р РµРґР°РєС‚РёСЂРѕРІР°С‚СЊ РґР°РЅРЅС‹РµВ» */
  isTableEditMode = false;
  /** РЎРЅРёРјРѕРє СЃС‚СЂРѕРє РґР»СЏ СЂРµРґР°РєС‚РёСЂРѕРІР°РЅРёСЏ (РєРѕРїРёРё СЃ РґР°С‚Р°РјРё РІ С„РѕСЂРјР°С‚Рµ РґР»СЏ РёРЅРїСѓС‚РѕРІ) */
  editTableRows: MedicalRow[] = [];
  /** РСЃС…РѕРґРЅС‹Рµ Р·РЅР°С‡РµРЅРёСЏ РїСЂРё РІС…РѕРґРµ РІ СЂРµР¶РёРј СЂРµРґР°РєС‚РёСЂРѕРІР°РЅРёСЏ (РґР»СЏ РѕРїСЂРµРґРµР»РµРЅРёСЏ РёР·РјРµРЅРµРЅРёР№) */
  originalTableRows: MedicalRow[] = [];
  savingTableEdits = false;
  tableEditSaveError: string | null = null;
  exporting = false;
  exportError: string | null = null;

  /** РЎС‚СЂРѕРєРё РґР»СЏ РѕС‚РѕР±СЂР°Р¶РµРЅРёСЏ: РІ СЂРµР¶РёРјРµ СЂРµРґР°РєС‚РёСЂРѕРІР°РЅРёСЏ вЂ” editTableRows, РёРЅР°С‡Рµ filteredRows */
  get tableEditRows(): MedicalRow[] {
    return this.isTableEditMode ? this.editTableRows : this.filteredRows;
  }

  readonly statusOptions: { value: ReferralStatus; label: string }[] = [
    { value: 'passed', label: 'Пройден' },
    { value: 'issued', label: 'Выдано направление' },
    { value: 'expired', label: 'Просрочен' },
    { value: 'san_minimum', label: 'Сан.Минимум' },
    { value: 'no_data', label: 'Нет данных' },
  ];
  readonly employmentStatusOptions: { value: EmploymentStatus; label: string }[] = [
    { value: 'active', label: 'Активен' },
    { value: 'dismissed', label: 'Уволен' },
  ];
  coffeeShopOptions: string[] = [];

  ngOnInit(): void {
    this.loadData();
  }

  ngAfterViewInit(): void {
    this.updateHorizontalScrollState();
  }

  @HostListener('window:resize')
  onWindowResize(): void {
    this.updateHorizontalScrollState();
  }

  get filteredRows(): MedicalRow[] {
    const query = this.searchQuery.trim().toLowerCase();

    const filtered = this.rows.filter((row) => {
      if (this.selectedStatuses.length > 0 && !this.selectedStatuses.includes(row.referralStatus)) {
        return false;
      }
      const isDismissed = Boolean(row.terminationDate && row.terminationDate !== '—');
      if (
        this.selectedEmploymentStatuses.length > 0 &&
        !this.selectedEmploymentStatuses.includes(isDismissed ? 'dismissed' : 'active')
      ) {
        return false;
      }
      if (this.selectedCoffeeShops.length > 0 && !this.selectedCoffeeShops.includes(row.coffeeShopName)) {
        return false;
      }
      if (!query) {
        return true;
      }
      const matchesSearch =
        row.fullName.toLowerCase().includes(query) || row.coffeeShopName.toLowerCase().includes(query);
      if (!matchesSearch) {
        return false;
      }
      return true;
    });

    return this.sortRows(filtered);
  }

  onFiltersChanged(): void {}

  toggleSort(key: MedicalSortKey): void {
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

  sortIcon(key: MedicalSortKey): string {
    const base = '/assets/images/';
    if (this.sortKey !== key) {
      return base + 'solar_transfer-vertical-outline.svg';
    }
    return this.sortDirection === 'desc'
      ? base + 'solar_sort-from-top-to-bottom-bold.svg'
      : base + 'solar_sort-from-bottom-to-top-bold.svg';
  }

  statusChipLabel(): string {
    return 'Статус';
  }

  employmentStatusChipLabel(): string {
    return 'Сотрудник';
  }

  coffeeChipLabel(): string {
    return 'Кофейни';
  }

  statusLabel(status: ReferralStatus): string {
    if (status === 'passed') return 'Пройден';
    if (status === 'issued') return 'Выдано направление';
    if (status === 'expired') return 'Просрочен';
    if (status === 'san_minimum') return 'Сан.Минимум';
    return 'Нет данных';
  }

  isStatusSelected(value: ReferralStatus): boolean {
    return this.selectedStatuses.includes(value);
  }

  toggleStatus(value: ReferralStatus): void {
    this.selectedStatuses = this.selectedStatuses.includes(value)
      ? this.selectedStatuses.filter((item) => item !== value)
      : [...this.selectedStatuses, value];
    this.onFiltersChanged();
  }

  selectAllStatuses(): void {
    this.selectedStatuses = this.statusOptions.map((item) => item.value);
    this.onFiltersChanged();
  }

  clearStatuses(): void {
    this.selectedStatuses = [];
    this.onFiltersChanged();
  }

  isEmploymentStatusSelected(value: EmploymentStatus): boolean {
    return this.selectedEmploymentStatuses.includes(value);
  }

  toggleEmploymentStatus(value: EmploymentStatus): void {
    this.selectedEmploymentStatuses = this.selectedEmploymentStatuses.includes(value)
      ? this.selectedEmploymentStatuses.filter((item) => item !== value)
      : [...this.selectedEmploymentStatuses, value];
    this.onFiltersChanged();
  }

  selectAllEmploymentStatuses(): void {
    this.selectedEmploymentStatuses = this.employmentStatusOptions.map((item) => item.value);
    this.onFiltersChanged();
  }

  clearEmploymentStatuses(): void {
    this.selectedEmploymentStatuses = [];
    this.onFiltersChanged();
  }

  isCoffeeSelected(value: string): boolean {
    return this.selectedCoffeeShops.includes(value);
  }

  toggleCoffee(value: string): void {
    this.selectedCoffeeShops = this.selectedCoffeeShops.includes(value)
      ? this.selectedCoffeeShops.filter((item) => item !== value)
      : [...this.selectedCoffeeShops, value];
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

  /** Р’РєР»СЋС‡РёС‚СЊ СЂРµР¶РёРј СЂРµРґР°РєС‚РёСЂРѕРІР°РЅРёСЏ С‚Р°Р±Р»РёС†С‹ */
  startTableEdit(): void {
    const rows = this.filteredRows;
    this.editTableRows = rows.map((r) => ({
      ...r,
      admission: this.tableCellToEditValue(r.admission),
      fluorography: this.tableCellToEditValue(r.fluorography),
      therapist: this.tableCellToEditValue(r.therapist),
      dermatovenerologist: this.tableCellToEditValue(r.dermatovenerologist),
      syphilis: this.tableCellToEditValue(r.syphilis),
      ent: this.tableCellToEditValue(r.ent),
      dentist: this.tableCellToEditValue(r.dentist),
      bacterialTest: this.tableCellToEditValue(r.bacterialTest),
      typhoid: this.tableCellToEditValue(r.typhoid),
      helminths: this.tableCellToEditValue(r.helminths),
      staphylococcus: this.tableCellToEditValue(r.staphylococcus),
      annualSanMinimum: this.tableCellToEditValue(r.annualSanMinimum),
    }));
    this.originalTableRows = this.editTableRows.map((r) => ({ ...r }));
    this.isTableEditMode = true;
    this.tableEditSaveError = null;
    setTimeout(() => this.updateHorizontalScrollState());
  }

  /** РћС‚РјРµРЅРёС‚СЊ СЂРµРґР°РєС‚РёСЂРѕРІР°РЅРёРµ С‚Р°Р±Р»РёС†С‹ */
  cancelTableEdit(): void {
    this.isTableEditMode = false;
    this.editTableRows = [];
    this.originalTableRows = [];
    this.tableEditSaveError = null;
    setTimeout(() => this.updateHorizontalScrollState());
  }

  /** РЎРѕС…СЂР°РЅРёС‚СЊ РёР·РјРµРЅРµРЅРёСЏ С‚Р°Р±Р»РёС†С‹: PATCH С‚РѕР»СЊРєРѕ РїРѕ СЃС‚СЂРѕРєР°Рј СЃ РёР·РјРµРЅРµРЅРёСЏРјРё, РІ С‚РµР»Рµ С‚РѕР»СЊРєРѕ РёР·РјРµРЅС‘РЅРЅС‹Рµ РїРѕР»СЏ */
  saveTableEdits(): void {
    this.savingTableEdits = true;
    this.tableEditSaveError = null;
    const apiKeyByRowKey: Record<MedicalDateKey, string> = {
      admission: 'medicalBookAdmissionAt',
      fluorography: 'medicalBookFluorographyAt',
      therapist: 'medicalBookTherapistAt',
      dermatovenerologist: 'medicalBookDermatovenerologistAt',
      syphilis: 'medicalBookSyphilisAt',
      ent: 'medicalBookLorAt',
      dentist: 'medicalBookDentistAt',
      bacterialTest: 'medicalBookBacAnalysisAt',
      typhoid: 'medicalBookTyphoidAt',
      helminths: 'medicalBookHelminthsAt',
      staphylococcus: 'medicalBookStaphylococcusAt',
      annualSanMinimum: 'medicalBookSanMinimumAt',
    };
    const medicalDateKeys: MedicalDateKey[] = [
      'admission', 'fluorography', 'therapist', 'dermatovenerologist', 'syphilis',
      'ent', 'dentist', 'bacterialTest', 'typhoid', 'helminths', 'staphylococcus', 'annualSanMinimum',
    ];
    const toSave: { row: MedicalRow; body: Record<string, string | null> }[] = [];
    for (let i = 0; i < this.editTableRows.length; i++) {
      const row = this.editTableRows[i];
      const orig = this.originalTableRows[i];
      if (!orig) continue;
      const body: Record<string, string | null> = {};
      for (const key of medicalDateKeys) {
        const current = this.normalizeDateForCompare(row[key] ?? '');
        const prev = this.normalizeDateForCompare(orig[key] ?? '');
        if (current !== prev) {
          const apiKey = apiKeyByRowKey[key];
          body[apiKey] = this.dateFieldForApi(row[key] ?? '');
        }
      }
      if (row.referralStatus !== orig.referralStatus) {
        body['medicalBookStatus'] = this.statusToApi(row.referralStatus);
      }
      if (Object.keys(body).length > 0) {
        toSave.push({ row, body });
      }
    }
    if (toSave.length === 0) {
      this.savingTableEdits = false;
      this.isTableEditMode = false;
      this.editTableRows = [];
      this.originalTableRows = [];
      this.loadData();
      return;
    }
    from(toSave)
      .pipe(
        concatMap(({ row, body }) =>
          this.http.patch<{ success: boolean }>(`${this.apiUrl}/${row.id}/staff-profile`, body).pipe(delay(300))
        )
      )
      .subscribe({
        next: () => {},
        complete: () => {
          this.savingTableEdits = false;
          this.isTableEditMode = false;
          this.editTableRows = [];
          this.originalTableRows = [];
          this.loadData();
        },
        error: (err) => {
          this.savingTableEdits = false;
          this.tableEditSaveError = err?.error?.message ?? 'Не удалось сохранить изменения';
        },
      });
  }

  /** РќРѕСЂРјР°Р»РёР·Р°С†РёСЏ Р·РЅР°С‡РµРЅРёСЏ РґР°С‚С‹ РґР»СЏ СЃСЂР°РІРЅРµРЅРёСЏ (РїСѓСЃС‚Рѕ / "вЂ”" / РїСЂРѕР±РµР»С‹ в†’ "") */
  private normalizeDateForCompare(value: string): string {
    const v = (value ?? '').trim();
    return v === '—' ? '' : v;
  }

  /** Р—РЅР°С‡РµРЅРёРµ СЏС‡РµР№РєРё С‚Р°Р±Р»РёС†С‹ в†’ РґР»СЏ РёРЅРїСѓС‚Р° (РїСѓСЃС‚Рѕ РёР»Рё Р”Р”.РњРњ.Р“Р“Р“Р“) */
  private tableCellToEditValue(value: string): string {
    if (!value || value.trim() === '' || value.trim() === '—') return '';
    return this.backendDateToForm(value);
  }

  openEmployeeModal(row: MedicalRow): void {
    this.selectedUserId = row.id;
    this.employeeForm = this.getEmptyForm();
    this.employeeCardError = null;
    this.saveProfileError = null;
    const parsedName = this.splitPersonName({ fullName: row.fullName });
    this.employeeForm.lastName = parsedName.lastName;
    this.employeeForm.firstName = parsedName.firstName;
    this.employeeForm.patronymic = parsedName.patronymic;
    this.employeeForm.medicalBookAdmissionAt = row.admission === '—' ? '' : row.admission;
    this.employeeForm.medicalBookFluorographyAt = row.fluorography === '—' ? '' : row.fluorography;
    this.employeeForm.medicalBookTherapistAt = row.therapist === '—' ? '' : row.therapist;
    this.employeeForm.medicalBookDermatovenerologistAt = row.dermatovenerologist === '—' ? '' : row.dermatovenerologist;
    this.employeeForm.medicalBookSyphilisAt = row.syphilis === '—' ? '' : row.syphilis;
    this.employeeForm.medicalBookLorAt = row.ent === '—' ? '' : row.ent;
    this.employeeForm.medicalBookDentistAt = row.dentist === '—' ? '' : row.dentist;
    this.employeeForm.medicalBookBacAnalysisAt = row.bacterialTest === '—' ? '' : row.bacterialTest;
    this.employeeForm.medicalBookTyphoidAt = row.typhoid === '—' ? '' : row.typhoid;
    this.employeeForm.medicalBookHelminthsAt = row.helminths === '—' ? '' : row.helminths;
    this.employeeForm.medicalBookStaphylococcusAt = row.staphylococcus === '—' ? '' : row.staphylococcus;
    this.employeeForm.medicalBookSanMinimumAt = row.annualSanMinimum === '—' ? '' : row.annualSanMinimum;
    this.employeeForm.medicalBookStatus = row.referralStatus;
    this.loadEmployeeCard(row.id);
  }

  closeEmployeeModal(): void {
    this.selectedUserId = null;
    this.employeeCardLoading = false;
    this.employeeCardError = null;
    this.savingProfile = false;
    this.saveProfileError = null;
  }

  /** РћС‡РёСЃС‚РёС‚СЊ РїРѕР»Рµ РґР°С‚С‹ РІ С„РѕСЂРјРµ */
  clearDateField(key: keyof ChecklistsMedicalComponent['employeeForm']): void {
    if (key === 'workDurationFormatted') return;
    (this.employeeForm as Record<string, string>)[key] = '';
  }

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
          this.employeeForm.lastName = parsedName.lastName || this.employeeForm.lastName;
          this.employeeForm.firstName = parsedName.firstName || this.employeeForm.firstName;
          this.employeeForm.patronymic = parsedName.patronymic || this.employeeForm.patronymic;
          this.employeeForm.birthDate = this.backendDateToForm(data.birthDate);
          this.employeeForm.phone = data.phone?.trim() ?? '';
          this.employeeForm.email = data.email?.trim() ?? '';
          this.employeeForm.medicalBookNumber = data.medicalBookNumber?.trim() ?? '';
          this.employeeForm.terminationDate = this.backendDateToForm(data.terminationDate);
          this.employeeForm.employmentDate = this.backendDateToForm(data.employmentDate);
          this.employeeForm.adaptationCompletedAt = this.backendDateToForm(data.adaptationCompletedAt);
          this.employeeForm.trainingCenterStartedAt = this.backendDateToForm(data.trainingCenterStartedAt);
          this.employeeForm.trainingCenterCompletedAt = this.backendDateToForm(data.trainingCenterCompletedAt);
          this.employeeForm.attestationDate = this.backendDateToForm(data.trainingCenterCompletedAt);
          this.employeeForm.medicalExamExpiresAt = this.backendDateToForm(data.medicalExamExpiresAt);
          this.employeeForm.workDurationFormatted = data.workDuration?.human ?? data.workDuration?.formatted ?? '—';
          if (data.medicalBookStatus !== undefined && data.medicalBookStatus !== null) {
            this.employeeForm.medicalBookStatus = this.mapStatus(data.medicalBookStatus);
          }
        }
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
            }
          },
          error: () => {},
        });
        this.employeeCardLoading = false;
      },
      error: () => {
        this.employeeCardError = 'Не удалось загрузить карточку сотрудника';
        this.employeeCardLoading = false;
      },
    });
  }

  saveEmployeeProfile(): void {
    const userId = this.selectedUserId;
    if (!userId) return;

    this.savingProfile = true;
    this.saveProfileError = null;

    const fullName = this.composeFullName();
    const body: Record<string, string | null | undefined> = {
      fullName: fullName || undefined,
      lastName: this.employeeForm.lastName || undefined,
      firstName: this.employeeForm.firstName || undefined,
      patronymic: this.employeeForm.patronymic || undefined,
      birthDate: this.dateFieldForApi(this.employeeForm.birthDate),
      phone: this.employeeForm.phone || undefined,
      email: this.employeeForm.email || undefined,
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
      medicalBookStatus: this.statusToApi(this.employeeForm.medicalBookStatus),
    };

    this.http.patch<{ success: boolean }>(`${this.apiUrl}/${userId}/staff-profile`, body).subscribe({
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

  private getEmptyForm() {
    const empty = '';
    return {
      lastName: empty,
      firstName: empty,
      patronymic: empty,
      birthDate: empty,
      phone: empty,
      email: empty,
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
      medicalBookStatus: 'no_data' as ReferralStatus,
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

  /** Р‘СЌРєРµРЅРґ РѕС‚РґР°С‘С‚ DD:MM:YYYY РёР»Рё ISO вЂ” РІ РёРЅРїСѓС‚Р°С… РІСЃРµРіРґР° DD.MM.YYYY */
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

  private formDateToBackend(value: string): string | undefined {
    if (!value?.trim()) return undefined;
    const trimmed = value.trim();
    const normalized = trimmed.replace(/\./g, ':');
    if (/^\d{1,2}:\d{1,2}:\d{4}$/.test(normalized)) return normalized;
    const [d, m, y] = trimmed.split(/[.:/]/);
    if (d && m && y) return `${d.padStart(2, '0')}:${m.padStart(2, '0')}:${y}`;
    return undefined;
  }

  /** Р”Р»СЏ PATCH: РїСѓСЃС‚РѕРµ РїРѕР»Рµ РґР°С‚С‹ вЂ” null; РёРЅР°С‡Рµ ISO YYYY-MM-DD (Р±СЌРєРµРЅРґ РІРѕР·РІСЂР°С‰Р°РµС‚ РґР°С‚С‹ РІ ISO) */
  private dateFieldForApi(value: string): string | null {
    if (!value?.trim()) return null;
    return this.formDateToISO(value) ?? null;
  }

  /** Р¤РѕСЂРјР° DD.MM.YYYY РёР»Рё DD:MM:YYYY в†’ ISO YYYY-MM-DD РґР»СЏ API */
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

  private loadData(): void {
    this.isLoading = true;
    this.error = null;
    this.exportError = null;

    const params = new HttpParams().set('page', '1').set('limit', '500');
    this.http.get<MedicalTableApiResponse>(`${this.apiUrl}/medical-table`, { params }).subscribe({
      next: (response) => {
        const backendRows = response.data?.rows ?? [];
        this.rows = backendRows.map((row) => this.mapRow(row));
        this.coffeeShopOptions = Array.from(new Set(this.rows.map((row) => row.coffeeShopName))).sort((a, b) =>
          a.localeCompare(b, 'ru')
        );
        this.selectAllStatuses();
        this.selectAllEmploymentStatuses();
        this.selectAllCoffees();
        this.isLoading = false;
        setTimeout(() => this.updateHorizontalScrollState());
      },
      error: () => {
        this.error = 'Не удалось загрузить медосмотры сотрудников';
        this.rows = [];
        this.coffeeShopOptions = [];
        this.isLoading = false;
        setTimeout(() => this.updateHorizontalScrollState());
      },
    });
  }

  private sortRows(rows: MedicalRow[]): MedicalRow[] {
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
    row: MedicalRow,
    key: MedicalSortKey
  ): string | number {
    if (key === 'fullName') return `${row.fullName} ${row.coffeeShopName}`;
    if (key === 'referralStatus') return this.statusLabel(row.referralStatus);
    return this.parseDateValue((row as any)[key]);
  }

  private parseDateValue(value: string): number {
    if (!value || value === '—') {
      return 0;
    }
    const [day, month, year] = value.split('.');
    const date = new Date(Number(year), Number(month) - 1, Number(day));
    return Number.isNaN(date.getTime()) ? 0 : date.getTime();
  }

  private mapRow(row: MedicalTableApiRow): MedicalRow {
    const terminationDate = this.safeDate(row.terminationDate || row.dismissalDate);

    return {
      id: row.userId || `${Math.random()}`,
      fullName: row.fullName?.trim() || 'Без имени',
      coffeeShopName: row.coffeeShop?.name?.trim() || 'Без кофейни',
      isDismissed: terminationDate !== '—',
      terminationDate,
      dismissalDate: terminationDate,
      medicalBookNumber: row.medicalBookNumber?.trim() || '',
      referralStatus: this.mapStatus(row.status),
      admission: this.safeDate(row.admissionAt),
      fluorography: this.safeDate(row.fluorographyAt),
      therapist: this.safeDate(row.therapistAt),
      dermatovenerologist: this.safeDate(row.dermatovenerologistAt),
      syphilis: this.safeDate(row.syphilisAt),
      ent: this.safeDate(row.lorAt),
      dentist: this.safeDate(row.dentistAt),
      bacterialTest: this.safeDate(row.bacAnalysisAt),
      typhoid: this.safeDate(row.typhoidAt),
      helminths: this.safeDate(row.helminthsAt),
      staphylococcus: this.safeDate(row.staphylococcusAt),
      annualSanMinimum: this.safeDate(row.sanMinimumAt),
    };
  }

  exportCurrentTable(): void {
    const rows = this.tableEditRows.map((row) => ({ ...row }));
    this.exporting = true;
    this.exportError = null;

    this.http.post(`${this.apiUrl}/medical-table/export`, { rows }, { responseType: 'blob' }).subscribe({
      next: (blob) => {
        this.exporting = false;
        this.downloadBlob(blob, `Санитарки 2026_${new Date().toISOString().slice(0, 10)}.xlsx`);
      },
      error: (err) => {
        this.exporting = false;
        this.exportError = err?.error?.message ?? 'Не удалось экспортировать таблицу медосмотров';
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

  private mapStatus(value: string | null | undefined): ReferralStatus {
    if (value === 'passed') return 'passed';
    if (value === 'issued') return 'issued';
    if (value === 'expired') return 'expired';
    if (value === 'san_minimum') return 'san_minimum';
    if (value === 'no_data') return 'no_data';
    if (value === 'Пройден') return 'passed';
    if (value === 'Выдано направление') return 'issued';
    if (value === 'Просрочен') return 'expired';
    if (value === 'Сан.Минимум') return 'san_minimum';
    return 'no_data';
  }

  private statusToApi(status: ReferralStatus): string | null {
    if (status === 'passed') return 'Пройден';
    if (status === 'issued') return 'Выдано направление';
    if (status === 'expired') return 'Просрочен';
    if (status === 'san_minimum') return 'Сан.Минимум';
    return null;
  }

  private safeDate(value: string | null | undefined): string {
    if (!value) {
      return '—';
    }
    const trimmed = value.trim();
    if (!trimmed) {
      return '—';
    }
    const formatted = this.backendDateToForm(trimmed);
    return formatted || trimmed;
  }

  private parseBackendDate(value: string | null | undefined): Date | null {
    if (!value) {
      return null;
    }
    const trimmed = value.trim();
    if (!trimmed) {
      return null;
    }
    if (/^\d{1,2}:\d{1,2}:\d{4}$/.test(trimmed)) {
      const [dayRaw, monthRaw, yearRaw] = trimmed.split(':');
      const day = Number(dayRaw);
      const month = Number(monthRaw);
      const year = Number(yearRaw);
      if (day > 0 && month > 0 && year > 0) {
        return new Date(year, month - 1, day);
      }
    }
    if (/^\d{1,2}\.\d{1,2}\.\d{4}$/.test(trimmed)) {
      const [dayRaw, monthRaw, yearRaw] = trimmed.split('.');
      const day = Number(dayRaw);
      const month = Number(monthRaw);
      const year = Number(yearRaw);
      if (day > 0 && month > 0 && year > 0) {
        return new Date(year, month - 1, day);
      }
    }
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  onTableScroll(): void {
    const tableCardEl = this.tableCard?.nativeElement;
    const bottomEl = this.bottomScroller?.nativeElement;
    const rightEl = this.rightScroller?.nativeElement;
    if (!tableCardEl) return;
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
    if (!tableCardEl || !bottomEl) return;
    if (Math.abs(tableCardEl.scrollLeft - bottomEl.scrollLeft) > 1) {
      tableCardEl.scrollLeft = bottomEl.scrollLeft;
    }
  }

  onRightScroll(): void {
    const tableCardEl = this.tableCard?.nativeElement;
    const rightEl = this.rightScroller?.nativeElement;
    if (!tableCardEl || !rightEl) return;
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

type MedicalSortKey =
  | 'fullName'
  | 'referralStatus'
  | 'admission'
  | 'fluorography'
  | 'therapist'
  | 'dermatovenerologist'
  | 'syphilis'
  | 'ent'
  | 'dentist'
  | 'bacterialTest'
  | 'typhoid'
  | 'helminths'
  | 'staphylococcus'
  | 'annualSanMinimum';
