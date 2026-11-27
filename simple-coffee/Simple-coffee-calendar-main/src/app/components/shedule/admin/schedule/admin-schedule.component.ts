// src/app/components/shedule/admin/schedule/admin-schedule.component.ts
import { AfterViewInit, Component, ElementRef, OnDestroy, OnInit, ViewChild, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ShiftService, Shift as ApiShift } from '../../../../services/shift.service';
import { CoffeeShopService } from '../../../../services/coffee-shop.service';
import { UserService, User as ApiUser } from '../../../../services/user.service';
import { WishService, Wish as ApiWish } from '../../../../services/wish.service';
import { AuthService } from '../../../../services/auth.service';
import { catchError, forkJoin, of } from 'rxjs';
import { StatsService } from '../../../../services/stats.service';
import { AttendanceRecord, AttendanceService } from '../../../../services/attendance.service';
import { composeDisplayName } from '../../../../utils/person-name';
import { validateScheduleCreationWindow } from '../../../../utils/schedule-creation-validation';
import { LegacyLayoutComponent } from '../../layout/legacy-layout.component';
import { TuiDropdown, TuiIcon } from '@taiga-ui/core';
import { SiteDialogService } from '../../../../shared/services/site-dialog.service';

// Интерфейсы для UI
interface Shift {
  id: string;
  employeeId: string;
  employeeName: string;
  date: string;
  startTime: string;
  endTime: string;
  type: 'barista' | 'manager';
  status: string;
  hourlyRate?: number;
}

type AdminShiftAttendanceState =
  | 'scheduled'
  | 'available'
  | 'started_early'
  | 'active'
  | 'awaiting_finish'
  | 'finish_missing'
  | 'completed'
  | 'missed';

interface Employee {
  id: string;
  name: string;
  role: 'barista' | 'manager' | 'supervisor' | 'admin';
  hourlyRate: number;
  coffeeShop?: string;
}

interface CoffeeShop {
  id: string;
  name: string;
  address?: string;
  openTime?: string;
  closeTime?: string;
  timezone?: string;
}

interface Day {
  date: string;
  dayNumber: number;
  dayName: string;
  isCurrentMonth: boolean;
}

interface ShiftRequest {
  id: string;
  date: string;
  requesterName: string;
  requestType: string;
  replacementName: string;
  comment: string;
}

interface GanttWish {
  id: string;
  employeeId: string;
  employeeName: string;
  date: string;
  dayName: string;
  startTime: string;
  endTime: string;
  startHour: number;
  duration: number;
  selected: boolean;
}

interface InlineShiftDraft {
  startHour: string;
  startMinute: string;
  endHour: string;
  endMinute: string;
  startHourEntered: boolean;
  endHourEntered: boolean;
  startMinuteEntered: boolean;
  endMinuteEntered: boolean;
}

type InlineTimeField = 'startHour' | 'startMinute' | 'endHour' | 'endMinute';

interface WishRequest {
  id: string;
  employeeName: string;
  date: string;
  dateFormatted: string;
  type: string;
  typeLabel: string;
  startTime?: string;
  endTime?: string;
  comment: string;
  status: 'pending' | 'approved' | 'rejected';
}

@Component({
  selector: 'app-admin-schedule',
  standalone: true,
  imports: [CommonModule, FormsModule, LegacyLayoutComponent, ...TuiDropdown, TuiIcon],
  templateUrl: './admin-schedule.component.html',
  styleUrls: ['./admin-schedule.component.scss']
})
export class AdminScheduleComponent implements OnInit, AfterViewInit, OnDestroy {
  // Сервисы
  private shiftService = inject(ShiftService);
  private coffeeShopService = inject(CoffeeShopService);
  private userService = inject(UserService);
  private wishService = inject(WishService);
  private authService = inject(AuthService);
  private statsService = inject(StatsService);
  private siteDialog = inject(SiteDialogService);
  private attendanceService = inject(AttendanceService);

  // Состояние загрузки
  isLoading = false;
  errorMessage = '';

  // Данные
  currentDate = new Date();
  weekDays: Day[] = [];
  nextWeekDays: Day[] = []
  pendingWishRequests: WishRequest[] = [];


  monthYearDisplay = '';
  ganttDateRange = '';
  timelineHours: string[] = ['8:00', '9:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00', '19:00', '20:00', '21:00', '22:00'];

  // UI состояние
  showAddModal = false;
  canShowCoffeeFilter = false;
  showCoffeeFilter = false;
  showTypeFilter = false;
  showEmployeeFilter = false;
  activeTab: 'requests' | 'preferences' = 'preferences';

  // Фильтры
  selectedCoffeeShop: string = 'all';
  currentUserCoffeeShop: string = '';
  currentUserCoffeeShopName = '';
  currentUserCoffeeShopDetails: CoffeeShop | null = null;
  coffeeShops: CoffeeShop[] = [];
  selectedTypes: { [key: string]: boolean } = {
    barista: true,
    manager: true
  };
  selectedEmployees: { [key: string]: boolean } = {};
  readonly shiftTypeOptions: Array<{ key: Shift['type']; label: string }> = [
    { key: 'barista', label: 'Смена бариста' },
    { key: 'manager', label: 'Смена менеджера' },
  ];

  // Редактирование смены
  editingShift: Shift | null = null;
  selectedEmployee: Employee | null = null;
  selectedDay: Day | null = null;

  newShift = {
    type: 'barista' as 'barista' | 'manager',
    startTime: '08:00',
    endTime: '16:00',
    comment: ''
  };

  // Данные из API
  employees: Employee[] = [];
  shifts: Shift[] = [];
  shiftRequests: ShiftRequest[] = [];
  wishes: ApiWish[] = [];
  ganttWishes: GanttWish[] = [];
  attendanceByShiftId: Map<string, AttendanceRecord> = new Map();
  expandedShiftIds = new Set<string>();
  attendanceActionShiftId = '';
  attendanceFeedback = '';
  attendanceFeedbackType: 'success' | 'error' = 'success';
  inlineShiftDrafts: Record<string, InlineShiftDraft> = {};
  inlineShiftErrorKeys: Set<string> = new Set();
  private inlineShiftErrorTimeouts: Record<string, number> = {};

  // Тестовая функция: способ заполнения времени смены
  timeEntryMode: 'manual' | 'dropdown' = 'manual';
  readonly minuteOptions: string[] = ['00', '15', '30', '45'];

  // Прижатая к низу экрана горизонтальная прокрутка таблицы расписания
  @ViewChild('scheduleScrollEl') scheduleScrollEl?: ElementRef<HTMLDivElement>;
  @ViewChild('stickyHscrollEl') stickyHscrollEl?: ElementRef<HTMLDivElement>;
  scheduleContentWidth = 0;
  showStickyScrollbar = false;
  private isSyncingScroll = false;
  private scheduleResizeObserver?: ResizeObserver;

  private readonly attendanceEarlyGraceMinutes = 20;
  private readonly attendanceFinishGraceHours = 2;
  private now = new Date();
  private clockIntervalId: number | null = null;

  ngOnInit() {
    this.startClock();
    this.updateWeekDays();
    this.loadInitialData();
  }

  ngAfterViewInit(): void {
    const el = this.scheduleScrollEl?.nativeElement;
    if (el && typeof ResizeObserver !== 'undefined') {
      this.scheduleResizeObserver = new ResizeObserver(() => this.updateStickyScrollbar());
      this.scheduleResizeObserver.observe(el);
    }
    setTimeout(() => this.updateStickyScrollbar());
  }

  ngOnDestroy() {
    this.stopClock();
    this.scheduleResizeObserver?.disconnect();
    Object.values(this.inlineShiftErrorTimeouts).forEach((timeoutId) => clearTimeout(timeoutId));
  }

  private updateStickyScrollbar(): void {
    const el = this.scheduleScrollEl?.nativeElement;
    if (!el) {
      return;
    }
    this.scheduleContentWidth = el.scrollWidth;
    this.showStickyScrollbar = el.scrollWidth > el.clientWidth + 1;
  }

  onScheduleScroll(event: Event): void {
    if (this.isSyncingScroll) {
      return;
    }
    const source = event.target as HTMLElement;
    const target = this.stickyHscrollEl?.nativeElement;
    if (!target) {
      return;
    }
    this.isSyncingScroll = true;
    target.scrollLeft = source.scrollLeft;
    this.isSyncingScroll = false;
  }

  onStickyScrollbarScroll(event: Event): void {
    if (this.isSyncingScroll) {
      return;
    }
    const source = event.target as HTMLElement;
    const target = this.scheduleScrollEl?.nativeElement;
    if (!target) {
      return;
    }
    this.isSyncingScroll = true;
    target.scrollLeft = source.scrollLeft;
    this.isSyncingScroll = false;
  }

  /**
   * Загрузка списка кофеен
   */
  loadCoffeeShops() {
    this.coffeeShopService.getCoffeeShops({ page: 1, limit: 500 }).subscribe({
      next: (response: any) => {
        console.log('Coffee shops response:', response);
        const coffeeShopsArray = response?.data?.coffeeShops || response?.coffeeShops || [];
        this.coffeeShops = coffeeShopsArray
          .map((shop: any) => ({
            id: String(shop._id || shop.id || ''),
            name: String(shop.name || shop.address || shop._id || 'Кофейня'),
            address: typeof shop.address === 'string' ? shop.address : undefined,
            openTime: typeof shop.openTime === 'string' ? shop.openTime : undefined,
            closeTime: typeof shop.closeTime === 'string' ? shop.closeTime : undefined,
            timezone: typeof shop.timezone === 'string' ? shop.timezone : undefined
          }))
          .filter((shop: CoffeeShop) => Boolean(shop.id))
          .sort((a: CoffeeShop, b: CoffeeShop) =>
            a.name.localeCompare(b.name, 'ru-RU', { sensitivity: 'base' })
          );

        if (this.currentUserCoffeeShop) {
          const currentShop = this.coffeeShops.find((shop) => shop.id === this.currentUserCoffeeShop);
          if (currentShop) {
            this.currentUserCoffeeShopDetails = currentShop;
          }
        }

        console.log('Final coffee shops:', this.coffeeShops);
      },
      error: (error: any) => {
        console.error('Ошибка загрузки кофеен:', error);
      }
    });
  }

  /**
   * Загрузка начальных данных
   */
  loadInitialData() {
    this.isLoading = true;
    this.errorMessage = '';
    this.expandedShiftIds.clear();

    const currentUser = this.authService.getCurrentUserValue();
    console.log('Current user:', currentUser);

    if (!currentUser) {
      this.errorMessage = 'Пользователь не авторизован';
      this.isLoading = false;
      return;
    }

    const currentUserCoffeeShop = currentUser.coffeeShop as any;
    this.currentUserCoffeeShop = typeof currentUser.coffeeShop === 'string'
      ? currentUser.coffeeShop
      : String(currentUserCoffeeShop?._id || currentUserCoffeeShop?.id || '');
    this.currentUserCoffeeShopName = typeof currentUser.coffeeShop === 'object' && currentUser.coffeeShop
      ? String(currentUserCoffeeShop?.name || currentUserCoffeeShop?.address || '')
      : '';
    this.currentUserCoffeeShopDetails = typeof currentUser.coffeeShop === 'object' && currentUser.coffeeShop
      ? {
          id: String(currentUserCoffeeShop?._id || currentUserCoffeeShop?.id || ''),
          name: String(currentUserCoffeeShop?.name || currentUserCoffeeShop?.address || 'Кофейня'),
          address: typeof currentUserCoffeeShop?.address === 'string' ? currentUserCoffeeShop.address : undefined,
          openTime: typeof currentUserCoffeeShop?.openTime === 'string' ? currentUserCoffeeShop.openTime : undefined,
          closeTime: typeof currentUserCoffeeShop?.closeTime === 'string' ? currentUserCoffeeShop.closeTime : undefined,
          timezone: typeof currentUserCoffeeShop?.timezone === 'string' ? currentUserCoffeeShop.timezone : undefined
        }
      : null;
    if (this.currentUserCoffeeShop && !this.currentUserCoffeeShopDetails) {
      this.loadCurrentUserCoffeeShopDetails();
    }

    const weekStart = this.weekDays[0]?.date || this.formatDate(this.currentDate);
    const weekEnd = this.weekDays[this.weekDays.length - 1]?.date || weekStart;
    const shiftParams: any = {
      dateFrom: weekStart,
      dateTo: weekEnd
    };
    const wishParams: any = { limit: 500 };
    const attendanceParams = this.buildAttendanceQueryParams(weekStart, weekEnd);

    if (this.currentUserCoffeeShop) {
      shiftParams.coffeeShop = this.currentUserCoffeeShop;
      wishParams.coffeeShop = this.currentUserCoffeeShop;
    }

    const isAdmin = currentUser.role === 'admin';
    this.canShowCoffeeFilter = isAdmin;
    this.showCoffeeFilter = false;

    if (isAdmin) {
      this.loadCoffeeShops();
      const userParams: any = { limit: 500 };

      forkJoin({
        users: this.userService.getUsers(userParams),
        shifts: this.shiftService.getShifts(shiftParams),
        wishes: this.wishService.getWishes(wishParams),
        attendances: this.attendanceService.getAttendances(attendanceParams).pipe(
          catchError((error: any) => {
            console.error('Ошибка загрузки attendance:', error);
            return of({ success: false, data: { attendances: [] } });
          })
        )
      }).subscribe({
        next: (data: any) => this.applyLoadedScheduleData(data),
        error: (error: any) => {
          console.error('Ошибка загрузки данных:', error);
          this.errorMessage = 'Не удалось загрузить данные. Попробуйте обновить страницу.';
          this.isLoading = false;
        }
      });
      return;
    }

    if (!this.currentUserCoffeeShop) {
      this.errorMessage = 'Для этого пользователя не указана кофейня';
      this.isLoading = false;
      return;
    }

    this.selectedCoffeeShop = this.currentUserCoffeeShop;

    this.coffeeShopService.getTeamMembers(this.currentUserCoffeeShop).subscribe({
      next: (response: any) => {
        const teamMembersArray = Array.isArray(response?.data?.teamMembers)
          ? response.data.teamMembers
          : Array.isArray(response?.teamMembers)
            ? response.teamMembers
            : [];

        const coffeeShop = response?.data?.coffeeShop ?? null;
        const shopId = String(coffeeShop?.id || coffeeShop?._id || this.currentUserCoffeeShop || '');
        const shopName = String(coffeeShop?.name || this.currentUserCoffeeShopName || 'Кофейня');
        this.coffeeShops = shopId ? [{ id: shopId, name: shopName }] : [];
        this.currentUserCoffeeShopName = shopName;
        this.selectedCoffeeShop = shopId || this.currentUserCoffeeShop || 'all';

        forkJoin({
          shifts: this.shiftService.getShifts(shiftParams),
          wishes: this.wishService.getWishes(wishParams),
          attendances: this.attendanceService.getAttendances(attendanceParams).pipe(
            catchError((error: any) => {
              console.error('Ошибка загрузки attendance:', error);
              return of({ success: false, data: { attendances: [] } });
            })
          )
        }).subscribe({
          next: (data: any) => {
            this.applyLoadedScheduleData({ ...data, users: teamMembersArray });
          },
          error: (error: any) => {
            console.error('Ошибка загрузки данных:', error);
            this.errorMessage = 'Не удалось загрузить данные. Попробуйте обновить страницу.';
            this.isLoading = false;
          }
        });
      },
      error: (error: any) => {
        console.error('Ошибка загрузки команды кофейни:', error);
        this.errorMessage = 'Не удалось загрузить данные. Попробуйте обновить страницу.';
        this.isLoading = false;
      }
    });
  }

  private loadCurrentUserCoffeeShopDetails() {
    this.coffeeShopService.getCoffeeShopById(this.currentUserCoffeeShop).subscribe({
      next: (shop: any) => {
        if (!shop) {
          return;
        }

        this.currentUserCoffeeShopDetails = {
          id: String(shop._id || shop.id || this.currentUserCoffeeShop),
          name: String(shop.name || shop.address || 'Кофейня'),
          address: typeof shop.address === 'string' ? shop.address : undefined,
          openTime: typeof shop.openTime === 'string' ? shop.openTime : undefined,
          closeTime: typeof shop.closeTime === 'string' ? shop.closeTime : undefined,
          timezone: typeof shop.timezone === 'string' ? shop.timezone : undefined
        };
      },
      error: () => {
        if (!this.currentUserCoffeeShopDetails) {
          this.currentUserCoffeeShopDetails = {
            id: this.currentUserCoffeeShop,
            name: this.currentUserCoffeeShopName || 'Кофейня'
          };
        }
      }
    });
  }

  private applyLoadedScheduleData(data: any): void {
    console.log('Loaded data:', data);

    let usersArray: any[] = [];

    if (Array.isArray(data.users)) {
      usersArray = data.users;
    } else if (data.users?.data && Array.isArray(data.users.data.users)) {
      usersArray = data.users.data.users;
    } else if (data.users && Array.isArray(data.users.users)) {
      usersArray = data.users.users;
    } else if (data.users && Array.isArray(data.users.data)) {
      usersArray = data.users.data;
    } else {
      console.warn('Unexpected users structure:', data.users);
    }

    console.log('Final users array:', usersArray);

    this.employees = usersArray
      .filter((u: ApiUser) => ['barista', 'manager', 'supervisor'].includes(u.role) && u.isActive)
      .map((u: ApiUser) => this.mapUserToEmployee(u));

    console.log('Mapped employees:', this.employees);

    this.selectedEmployees = {};
    this.employees.forEach((emp) => {
      this.selectedEmployees[emp.id] = true;
    });

    let shiftsArray: any[] = [];

    if (Array.isArray(data.shifts)) {
      shiftsArray = data.shifts;
    } else if (data.shifts?.data && Array.isArray(data.shifts.data.shifts)) {
      shiftsArray = data.shifts.data.shifts;
    } else if (data.shifts && Array.isArray(data.shifts.shifts)) {
      shiftsArray = data.shifts.shifts;
    } else if (data.shifts && Array.isArray(data.shifts.data)) {
      shiftsArray = data.shifts.data;
    } else {
      console.warn('Unexpected shifts structure:', data.shifts);
    }

    console.log('Final shifts array:', shiftsArray);
    this.shifts = shiftsArray.map((s: ApiShift) => this.mapApiShiftToShift(s, usersArray));
    this.inlineShiftDrafts = {};

    console.log('Mapped shifts:', this.shifts);

    let wishesArray: any[] = [];

    if (Array.isArray(data.wishes)) {
      wishesArray = data.wishes;
    } else if (data.wishes?.data && Array.isArray(data.wishes.data.wishes)) {
      wishesArray = data.wishes.data.wishes;
    } else if (data.wishes && Array.isArray(data.wishes.wishes)) {
      wishesArray = data.wishes.wishes;
    } else if (data.wishes && Array.isArray(data.wishes.data)) {
      wishesArray = data.wishes.data;
    } else {
      console.warn('Unexpected wishes structure:', data.wishes);
    }

    console.log('Final wishes array:', wishesArray);
    this.wishes = wishesArray;
    this.buildGanttWishes();

    const attendanceArray = this.extractAttendanceArray(data.attendances);
    this.setAttendanceRecords(attendanceArray);

    this.isLoading = false;
  }

 /**
 * Построение Gantt Wishes из API Wishes
 */
buildGanttWishes() {
  console.log('=== Building Gantt Wishes ===');
  console.log('Wishes:', this.wishes);

  // Создаем и СОХРАНЯЕМ массив дней СЛЕДУЮЩЕЙ недели
  this.nextWeekDays = this.getNextWeekDays();
  console.log('Next week days:', this.nextWeekDays);

  this.ganttWishes = [];

  this.wishes.forEach(wish => {
    const employee = this.employees.find(e => e.id === (typeof wish.user === 'string' ? wish.user : (wish.user as any)?._id));

    if (!employee) {
      console.warn('Employee not found for wish:', wish);
      return;
    }

    // Важно: если время отсутствует, такой элемент не участвует в Gantt-диаграмме
    if (!wish.startTime || !wish.endTime) {
      console.log('Wish without time (swap or manual note):', wish);
      return; // Пропускаем wishes без времени - они не для Gantt диаграммы
    }

    const wishDate = new Date(wish.date).toISOString().split('T')[0];
    const day = this.nextWeekDays.find(d => d.date === wishDate);

    if (!day) {
      console.log('Wish date not in next week:', wishDate);
      return;
    }

    try {
      const [startHour, startMin] = wish.startTime.split(':').map(Number);
      const [endHour, endMin] = wish.endTime.split(':').map(Number);

      // Проверяем корректность парсинга
      if (isNaN(startHour) || isNaN(startMin) || isNaN(endHour) || isNaN(endMin)) {
        console.warn('Invalid time format for wish:', wish);
        return;
      }

      const startHourDecimal = startHour + startMin / 60;
      const endHourDecimal = endHour + endMin / 60;
      const duration = endHourDecimal - startHourDecimal;

      const ganttWish: GanttWish = {
        id: wish._id,
        employeeId: employee.id,
        employeeName: employee.name,
        date: wish.date,
        dayName: day.dayName,
        startTime: wish.startTime,
        endTime: wish.endTime,
        startHour: startHourDecimal,
        duration: duration,
        selected: false
      };

      this.ganttWishes.push(ganttWish);
      console.log('Added Gantt wish:', ganttWish);
    } catch (error) {
      console.error('Error processing wish time:', error, wish);
    }
  });

  console.log('Total Gantt wishes:', this.ganttWishes.length);

  // Обновляем диапазон дат для Gantt
  this.updateGanttDateRangeForNextWeek(this.nextWeekDays);
}

  /**
 * Получить дни следующей недели
 */
private getNextWeekDays(): Day[] {
  const nextWeekDays: Day[] = [];

  // Берем среду текущей недели и добавляем 7 дней
  const nextWeekStart = new Date(this.weekDays[0].date);
  nextWeekStart.setDate(nextWeekStart.getDate() + 7);

  console.log('Next week start:', nextWeekStart.toISOString().split('T')[0]);

  for (let i = 0; i < 7; i++) {
    const date = new Date(nextWeekStart);
    date.setDate(date.getDate() + i);

    const dayName = ['Ср', 'Чт', 'Пт', 'Сб', 'Вс', 'Пн', 'Вт'][i];

    nextWeekDays.push({
      date: this.formatDate(date),
      dayNumber: date.getDate(),
      dayName: dayName,
      isCurrentMonth: date.getMonth() === this.currentDate.getMonth()
    });
  }

  return nextWeekDays;
}


  /**
   * Обновить диапазон дат для Gantt (следующая неделя)
   */
  private updateGanttDateRangeForNextWeek(nextWeekDays: Day[]) {
    if (nextWeekDays.length === 0) return;

    const startDate = new Date(nextWeekDays[0].date);
    const endDate = new Date(nextWeekDays[6].date);

    const startDay = startDate.getDate();
    const endDay = endDate.getDate();
    const monthName = startDate.toLocaleDateString('ru-RU', { month: 'long' });
    const year = startDate.getFullYear();

    this.ganttDateRange = `${startDay} ${monthName} - ${endDay} ${monthName} ${year} г.`;
    console.log('Gantt date range (next week):', this.ganttDateRange);
  }

  /**
   * Получить wishes для конкретного дня (из следующей недели)
   */
  getWishesForDay(dayName: string): GanttWish[] {
    const wishes = this.ganttWishes.filter(w => w.dayName === dayName);
    console.log(`Wishes for ${dayName}:`, wishes);
    return wishes;
  }

  /**
   * Переключить выбор wish
   */
  toggleWishSelection(wish: GanttWish) {
    wish.selected = !wish.selected;
    console.log('Wish selection toggled:', wish);
  }

  /**
   * Добавить выбранные wishes в календарь как смены
   */
  async addSelectedWishesToCalendar(): Promise<void> {
  const selectedWishes = this.ganttWishes.filter(w => w.selected);

  if (selectedWishes.length === 0) {
    await this.siteDialog.alert('Выберите хотя бы одно пожелание для добавления в график');
    return;
  }

  // Показываем подтверждение с деталями
  const summary = this.getSelectedWishesSummary();
  const confirmed = await this.siteDialog.confirm(summary);
  if (!confirmed) {
    return;
  }

  console.log('=== Adding wishes to calendar ===');
  console.log('Selected wishes:', selectedWishes);

    this.isLoading = true;
    let addedCount = 0;
    let errors: string[] = [];
    const totalWishes = selectedWishes.length;

    selectedWishes.forEach(wish => {
      const employee = this.employees.find(e => e.id === wish.employeeId);

      if (!employee) {
        errors.push(`Сотрудник не найден для wish ${wish.id}`);
        addedCount++;
        checkIfComplete();
        return;
      }

      const coffeeShopId = this.currentUserCoffeeShop || employee.coffeeShop;

      if (!coffeeShopId) {
        errors.push(`Не указана кофейня для ${employee.name}`);
        addedCount++;
        checkIfComplete();
        return;
      }

      const validationCoffeeShop = this.resolveCoffeeShopForValidation(coffeeShopId);
      const scheduleValidationError = validateScheduleCreationWindow({
        entityLabel: 'смену',
        date: wish.date,
        startTime: wish.startTime,
        endTime: wish.endTime,
        coffeeShop: validationCoffeeShop
      });
      if (scheduleValidationError) {
        errors.push(`${employee.name} (${wish.date}): ${scheduleValidationError}`);
        addedCount++;
        checkIfComplete();
        return;
      }

      // Создаем смену с данными из пожелания
      const shiftData = {
        user: employee.id,
        coffeeShop: coffeeShopId,
        date: wish.date,  // Используем дату из wish (это уже следующая неделя)
        type: this.getDefaultShiftTypeForEmployee(employee),
        startTime: wish.startTime,  // Используем время из пожелания
        endTime: wish.endTime,      // Используем время из пожелания
        hourlyRate: employee.hourlyRate
      };

      console.log('Creating shift from wish:', {
        employee: employee.name,
        date: wish.date,
        time: `${wish.startTime} - ${wish.endTime}`,
        data: shiftData
      });

      this.shiftService.createShift(shiftData).subscribe({
        next: (newShift: any) => {
          console.log('✓ Shift created successfully:', newShift);

          const shiftData = newShift?.data?.shift || newShift?.shift || newShift;

          // Добавляем смену в локальный массив
          this.shifts.push(this.mapApiShiftToShift(shiftData,
            this.employees.map(e => ({
              _id: e.id,
              fullName: e.name,
              hourlyRate: e.hourlyRate,
              coffeeShop: e.coffeeShop
            } as any))
          ));

          // Убираем wish из выбранных
          wish.selected = false;

          addedCount++;
          checkIfComplete();
        },
        error: (error: any) => {
          console.error('✗ Error creating shift:', error);

          // Проверяем, является ли это ошибкой дубликата
          if (error.error?.message?.includes('E11000 duplicate key')) {
            errors.push(`${employee.name} (${wish.date}): Смена уже существует`);
          } else {
            const errorMsg = error?.error?.message || 'Неизвестная ошибка';
            errors.push(`${employee.name} (${wish.date}): ${errorMsg}`);
          }

          addedCount++;
          checkIfComplete();
        }
      });
    });

    // Функция для проверки завершения всех запросов
    const checkIfComplete = () => {
      if (addedCount === totalWishes) {
        this.isLoading = false;

        const successCount = totalWishes - errors.length;

        let message = '';
        if (successCount > 0) {
          message += `✓ Успешно добавлено смен: ${successCount}\n`;
        }
        if (errors.length > 0) {
          message += `\n⚠ Ошибки (${errors.length}):\n${errors.join('\n')}`;
        }

        void this.siteDialog.alert(message || 'Все смены успешно добавлены!');

        // Перезагружаем смены для обновления календаря
        this.loadShiftsForCurrentWeek();

        // Можно также переключиться на следующую неделю автоматически
        if (successCount > 0) {
          // Спросим пользователя, хочет ли он перейти на следующую неделю
          this.siteDialog
            .confirm('Смены добавлены на следующую неделю. Перейти к просмотру следующей недели?')
            .then((goNextWeek) => {
              if (goNextWeek) {
                this.nextMonth();
              }
            });
        }
      }
    };
  }

  /**
 * Получить краткую информацию о выбранных wishes для подтверждения
 */
private getSelectedWishesSummary(): string {
  const selected = this.ganttWishes.filter(w => w.selected);

  if (selected.length === 0) return '';

  const summary = selected.map(w =>
    `${w.employeeName}: ${w.dayName} ${w.startTime}-${w.endTime}`
  ).join('\n');

  return `Будут добавлены следующие смены:\n\n${summary}\n\nПродолжить?`;
}


  /**
   * Сбросить выбор wishes
   */
  resetGantt() {
    this.ganttWishes.forEach(w => w.selected = false);
    console.log('Gantt selection reset');
  }

  /**
   * Маппинг API User -> Employee
   */
  private extractCoffeeShopId(coffeeShop: unknown): string {
    if (!coffeeShop) {
      return '';
    }

    if (typeof coffeeShop === 'string') {
      return coffeeShop;
    }

    if (typeof coffeeShop === 'object') {
      const shop = coffeeShop as { _id?: string; id?: string };
      return String(shop._id || shop.id || '');
    }

    return '';
  }

  /**
   * Маппинг API User -> Employee
   */
  private mapUserToEmployee(user: ApiUser): Employee {
    return {
      id: user._id,
      name: composeDisplayName(user) || user.email || 'Сотрудник',
      role: user.role,
      hourlyRate: user.hourlyRate,
      coffeeShop: this.extractCoffeeShopId(user.coffeeShop)
    };
  }

  /**
   * Маппинг API Shift -> UI Shift
   */
  private mapApiShiftToShift(shift: ApiShift, users: ApiUser[]): Shift {
    const userId = typeof shift.user === 'string' ? shift.user : (shift.user as any)?._id;
    const user = users.find(u => u._id === userId);
    const shiftUserSnapshot = typeof shift.user === 'object' ? (shift.user as any) : null;

    console.log('Mapping shift:', {
      shiftUserId: userId,
      foundUser: user?.fullName,
      allUserIds: users.map(u => u._id)
    });

    const normalizedType: Shift['type'] = shift.shiftType === 'manager' || shift.type === 'manager'
      ? 'manager'
      : 'barista';

    return {
      id: shift._id,
      employeeId: userId,
      employeeName: composeDisplayName(user || shiftUserSnapshot) || 'Неизвестный',
      date: this.formatApiDate(shift.date),
      startTime: shift.startTime || '08:00',
      endTime: shift.endTime || '16:00',
      type: normalizedType,
      status: this.getShiftLabel(normalizedType),
      hourlyRate: shift.hourlyRate
    };
  }

  /**
   * Обновление календаря
   */
  updateWeekDays() {
    this.weekDays = [];

    const startDate = new Date(this.currentDate);
    const dayOfWeek = startDate.getDay();
    const weekStartsOn = 3; // Wednesday
    const diff = (dayOfWeek - weekStartsOn + 7) % 7;
    startDate.setDate(startDate.getDate() - diff);

    console.log('Week start date:', startDate.toISOString().split('T')[0]);

    for (let i = 0; i < 7; i++) {
      const date = new Date(startDate);
      date.setDate(date.getDate() + i);

      const isCurrentMonth = date.getMonth() === this.currentDate.getMonth();
      const dayName = ['Ср', 'Чт', 'Пт', 'Сб', 'Вс', 'Пн', 'Вт'][i];

      this.weekDays.push({
        date: this.formatDate(date),
        dayNumber: date.getDate(),
        dayName: dayName,
        isCurrentMonth: isCurrentMonth
      });
    }

    console.log('Week days:', this.weekDays.map(d => d.date));

    this.updateMonthDisplay();
    this.updateGanttDateRange();

    if (this.currentUserCoffeeShop || this.employees.length > 0) {
      this.loadShiftsForCurrentWeek();
      this.loadWishesForCurrentWeek();
    }
  }

  /**
   * Загрузка смен для текущей недели
   */
  loadShiftsForCurrentWeek() {
    if (this.weekDays.length === 0) return;

    this.expandedShiftIds.clear();

    const weekStart = this.weekDays[0].date;
    const weekEnd = this.weekDays[this.weekDays.length - 1]?.date || weekStart;

    console.log('Loading shifts for week:', this.weekDays.map(d => d.date));

    const shiftParams: any = {
      dateFrom: weekStart,
      dateTo: weekEnd
    };

    if (this.currentUserCoffeeShop) {
      shiftParams.coffeeShop = this.currentUserCoffeeShop;
    }

    forkJoin({
      shifts: this.shiftService.getShifts(shiftParams),
      attendances: this.attendanceService.getAttendances(this.buildAttendanceQueryParams(weekStart, weekEnd)).pipe(
        catchError((error: any) => {
          console.error('Ошибка загрузки attendance:', error);
          return of({ success: false, data: { attendances: [] } });
        })
      )
    }).subscribe({
      next: ({ shifts: response, attendances }: any) => {
        const shiftsArray = response?.data?.shifts || response?.shifts || response || [];

        console.log('Reloaded shifts raw:', shiftsArray);

        const usersArray = this.employees.map(e => ({
          _id: e.id,
          fullName: e.name,
          hourlyRate: e.hourlyRate,
          coffeeShop: e.coffeeShop
        } as any));

        this.shifts = shiftsArray.map((s: ApiShift) =>
          this.mapApiShiftToShift(s, usersArray)
        );
        this.inlineShiftDrafts = {};
        this.setAttendanceRecords(this.extractAttendanceArray(attendances));

        console.log('Mapped shifts:', this.shifts);
      },
      error: (error: any) => {
        console.error('Ошибка загрузки смен:', error);
      }
    });
  }

  /**
   * Загрузка wishes для текущей недели
   */
  loadWishesForCurrentWeek() {
    if (this.weekDays.length === 0) return;

    console.log('Loading wishes for week:', this.weekDays.map(d => d.date));

    const wishParams: any = {
      dateFrom: this.weekDays[0].date,
      limit: 100
    };

    if (this.currentUserCoffeeShop) {
      wishParams.coffeeShop = this.currentUserCoffeeShop;
    }

    this.wishService.getWishes(wishParams).subscribe({
      next: (response: any) => {
        let wishesArray: any[] = [];

        if (Array.isArray(response)) {
          wishesArray = response;
        } else if (response?.data && Array.isArray(response.data.wishes)) {
          wishesArray = response.data.wishes;
        } else if (response && Array.isArray(response.wishes)) {
          wishesArray = response.wishes;
        } else if (response && Array.isArray(response.data)) {
          wishesArray = response.data;
        }

        console.log('Reloaded wishes:', wishesArray);

        this.wishes = wishesArray;
        this.buildGanttWishes();
      },
      error: (error: any) => {
        console.error('Ошибка загрузки wishes:', error);
      }
    });
  }

  updateMonthDisplay() {
    if (this.weekDays.length === 0) return;

    const startDate = new Date(this.weekDays[0].date);
    const endDate = new Date(this.weekDays[6].date);

    const startStr = startDate.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
    const endStr = endDate.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });

    this.monthYearDisplay = `${startStr} - ${endStr}`;
  }

  updateGanttDateRange() {
    if (this.weekDays.length === 0) return;

    const startDate = new Date(this.weekDays[0].date);
    const endDate = new Date(this.weekDays[6].date);

    const startDay = startDate.getDate();
    const endDay = endDate.getDate();
    const monthName = startDate.toLocaleDateString('ru-RU', { month: 'long' });
    const year = startDate.getFullYear();

    this.ganttDateRange = `${startDay} ${monthName} - ${endDay} ${monthName} ${year} г.`;
  }

  previousMonth() {
    this.currentDate.setDate(this.currentDate.getDate() - 7);
    this.updateWeekDays();
  }

  nextMonth() {
    this.currentDate.setDate(this.currentDate.getDate() + 7);
    this.updateWeekDays();
  }

  private setAttendanceFeedback(message: string, type: 'success' | 'error') {
    this.attendanceFeedback = message;
    this.attendanceFeedbackType = type;
  }

  dismissAttendanceFeedback(): void {
    this.attendanceFeedback = '';
  }

  toggleShiftDetails(shift: Shift, event?: Event) {
    event?.stopPropagation();

    if (this.expandedShiftIds.has(shift.id)) {
      this.expandedShiftIds.delete(shift.id);
      return;
    }

    this.expandedShiftIds.add(shift.id);
  }

  isShiftExpanded(shift: Shift): boolean {
    return this.expandedShiftIds.has(shift.id);
  }

  async forceFinishAttendance(shift: Shift): Promise<void> {
    if (!shift.id) {
      this.setAttendanceFeedback('Не удалось определить смену', 'error');
      return;
    }

    const attendance = this.getAttendanceRecord(shift);
    if (!attendance || attendance.status !== 'active') {
      this.setAttendanceFeedback('Для этой смены нет активной attendance-сессии', 'error');
      return;
    }

    const confirmed = await this.siteDialog.confirm(
      `Принудительно завершить смену сотрудника ${shift.employeeName}?`
    );
    if (!confirmed) {
      return;
    }

    this.attendanceActionShiftId = shift.id;
    this.attendanceService.forceFinishAttendance(shift.id).subscribe({
      next: (response) => {
        const updatedAttendance = response?.data?.attendance;
        if (updatedAttendance?.shiftId) {
          this.attendanceByShiftId.set(updatedAttendance.shiftId, updatedAttendance);
        }
        this.now = new Date();
        this.setAttendanceFeedback(`Смена ${shift.employeeName} принудительно завершена`, 'success');
        this.attendanceActionShiftId = '';
      },
      error: (error: any) => {
        this.setAttendanceFeedback(error?.error?.message || 'Не удалось принудительно завершить смену', 'error');
        this.attendanceActionShiftId = '';
      }
    });
  }

  canForceFinishAttendance(shift: Shift): boolean {
    const attendance = this.getAttendanceRecord(shift);
    if (!attendance || attendance.status !== 'active') {
      return false;
    }

    const window = this.getShiftWindow(shift, attendance);
    if (!window) {
      return false;
    }

    return this.now.getTime() > window.endAt.getTime();
  }

  isForceFinishingAttendance(shift: Shift): boolean {
    return this.attendanceActionShiftId === shift.id;
  }

  private extractAttendanceArray(response: any): AttendanceRecord[] {
    if (Array.isArray(response)) {
      return response;
    }

    if (response?.data && Array.isArray(response.data.attendances)) {
      return response.data.attendances;
    }

    if (Array.isArray(response?.attendances)) {
      return response.attendances;
    }

    return [];
  }

  private setAttendanceRecords(attendances: AttendanceRecord[]) {
    this.attendanceByShiftId.clear();
    attendances.forEach((attendance) => {
      if (attendance?.shiftId) {
        this.attendanceByShiftId.set(attendance.shiftId, attendance);
      }
    });
  }

  private buildAttendanceQueryParams(dateFrom: string, dateTo: string): {
    dateFrom: string;
    dateTo: string;
    coffeeShop?: string;
  } {
    return {
      dateFrom,
      dateTo,
      ...(this.currentUserCoffeeShop ? { coffeeShop: this.currentUserCoffeeShop } : {})
    };
  }

  private startClock() {
    if (this.clockIntervalId !== null || typeof window === 'undefined') {
      return;
    }

    this.clockIntervalId = window.setInterval(() => {
      this.now = new Date();
    }, 1000);
  }

  private stopClock() {
    if (this.clockIntervalId === null) {
      return;
    }

    clearInterval(this.clockIntervalId);
    this.clockIntervalId = null;
  }

  private formatApiDate(dateValue: string): string {
    const dateObj = new Date(dateValue);
    if (Number.isNaN(dateObj.getTime())) {
      return this.formatDate(new Date());
    }

    return this.formatDate(dateObj);
  }

  private parseDateString(dateValue: string): Date | null {
    const [yearRaw, monthRaw, dayRaw] = String(dateValue || '').split('-').map(Number);
    if (!Number.isInteger(yearRaw) || !Number.isInteger(monthRaw) || !Number.isInteger(dayRaw)) {
      return null;
    }

    return new Date(yearRaw, monthRaw - 1, dayRaw, 0, 0, 0, 0);
  }

  private parseTimeString(timeValue: string): { hours: number; minutes: number } | null {
    const [hoursRaw, minutesRaw] = String(timeValue || '').split(':').map(Number);
    if (!Number.isInteger(hoursRaw) || !Number.isInteger(minutesRaw)) {
      return null;
    }

    return { hours: hoursRaw, minutes: minutesRaw };
  }

  private parseIsoDate(value: string | null | undefined): Date | null {
    if (!value) {
      return null;
    }

    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  private getShiftWindowFromShift(shift: Shift): { startAt: Date; endAt: Date } | null {
    const baseDate = this.parseDateString(shift.date);
    const startParts = this.parseTimeString(shift.startTime);
    const endParts = this.parseTimeString(shift.endTime);
    if (!baseDate || !startParts || !endParts) {
      return null;
    }

    const startAt = new Date(baseDate);
    startAt.setHours(startParts.hours, startParts.minutes, 0, 0);

    const endAt = new Date(baseDate);
    endAt.setHours(endParts.hours, endParts.minutes, 0, 0);
    if (endAt.getTime() < startAt.getTime()) {
      endAt.setDate(endAt.getDate() + 1);
    }

    return { startAt, endAt };
  }

  private getShiftWindow(shift: Shift, attendance?: AttendanceRecord | null): { startAt: Date; endAt: Date } | null {
    const scheduledStartAt = this.parseIsoDate(attendance?.scheduledStartAt || null);
    const scheduledEndAt = this.parseIsoDate(attendance?.scheduledEndAt || null);
    if (scheduledStartAt && scheduledEndAt) {
      return {
        startAt: scheduledStartAt,
        endAt: scheduledEndAt
      };
    }

    return this.getShiftWindowFromShift(shift);
  }

  getAttendanceRecord(shift: Shift): AttendanceRecord | null {
    return this.attendanceByShiftId.get(shift.id) || null;
  }

  private getFinishDeadline(endAt: Date): Date {
    return new Date(endAt.getTime() + this.attendanceFinishGraceHours * 60 * 60 * 1000);
  }

  private getEffectiveTimerStart(shift: Shift, attendance: AttendanceRecord): Date | null {
    const window = this.getShiftWindow(shift, attendance);
    const actualStartAt = this.parseIsoDate(attendance.actualStartAt);
    if (!window) {
      return actualStartAt;
    }

    if (!actualStartAt) {
      return window.startAt;
    }

    return actualStartAt.getTime() > window.startAt.getTime() ? actualStartAt : window.startAt;
  }

  getAttendanceState(shift: Shift): AdminShiftAttendanceState {
    const attendance = this.getAttendanceRecord(shift);
    const window = this.getShiftWindow(shift, attendance);
    if (!window) {
      return attendance?.status === 'completed' ? 'completed' : 'scheduled';
    }

    const finishDeadline = this.getFinishDeadline(window.endAt);

    if (attendance) {
      if (attendance.status === 'completed') {
        return 'completed';
      }

      const effectiveStart = this.getEffectiveTimerStart(shift, attendance);
      if (effectiveStart && this.now.getTime() < effectiveStart.getTime()) {
        return 'started_early';
      }

      if (this.now.getTime() <= window.endAt.getTime()) {
        return 'active';
      }

      if (this.now.getTime() <= finishDeadline.getTime()) {
        return 'awaiting_finish';
      }

      return 'finish_missing';
    }

    const earliestAllowedStart = new Date(window.startAt.getTime() - this.attendanceEarlyGraceMinutes * 60 * 1000);
    if (this.now.getTime() < earliestAllowedStart.getTime()) {
      return 'scheduled';
    }

    if (this.now.getTime() <= window.endAt.getTime()) {
      return 'available';
    }

    return 'missed';
  }

  private formatTimerDuration(totalMilliseconds: number): string {
    const totalSeconds = Math.max(0, Math.floor(totalMilliseconds / 1000));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    if (hours > 0) {
      return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
    }

    return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }

  private formatMinutesDuration(totalMinutes: number): string {
    const rounded = Math.max(0, Math.floor(totalMinutes));
    const hours = Math.floor(rounded / 60);
    const minutes = rounded % 60;

    if (hours > 0 && minutes > 0) {
      return `${hours} ч ${minutes} мин`;
    }

    if (hours > 0) {
      return `${hours} ч`;
    }

    return `${minutes} мин`;
  }

  private formatClockTime(date: Date): string {
    return date.toLocaleTimeString('ru-RU', {
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  private getCompletionSourceNote(attendance: AttendanceRecord | null): string | null {
    switch (attendance?.completionSource) {
      case 'auto':
        return 'Смена автоматически завершена: сотрудник не завершил смену из кофейни';
      case 'manager':
        return 'Смена завершена менеджером';
      case 'supervisor':
        return 'Смена завершена управляющим';
      case 'admin':
        return 'Смена завершена администратором';
      default:
        return null;
    }
  }

  getAttendanceStateLabel(shift: Shift): string {
    switch (this.getAttendanceState(shift)) {
      case 'available':
        return 'Можно начать';
      case 'started_early':
        return 'Отмечена';
      case 'active':
        return 'Идет';
      case 'awaiting_finish':
        return 'Ждет завершения';
      case 'finish_missing':
        return 'Не завершена';
      case 'completed':
        return 'Завершена';
      case 'missed':
        return 'Пропущена';
      case 'scheduled':
      default:
        return 'Ожидает';
    }
  }

  getAttendanceStateClass(shift: Shift): string {
    return `attendance-state_${this.getAttendanceState(shift)}`;
  }

  getAttendanceMeta(shift: Shift): string | null {
    const attendance = this.getAttendanceRecord(shift);
    const state = this.getAttendanceState(shift);
    const window = this.getShiftWindow(shift, attendance);

    if (!window) {
      return null;
    }

    switch (state) {
      case 'scheduled':
        return `Начало в ${this.formatClockTime(window.startAt)}`;
      case 'available':
        if (this.now.getTime() < window.startAt.getTime()) {
          return `До старта: ${this.formatTimerDuration(window.startAt.getTime() - this.now.getTime())}`;
        }
        return 'Старт доступен прямо сейчас';
      case 'started_early':
        return `Старт через ${this.formatTimerDuration(window.startAt.getTime() - this.now.getTime())}`;
      case 'active': {
        const timerStart = attendance ? this.getEffectiveTimerStart(shift, attendance) : null;
        if (!timerStart) {
          return 'Смена идет';
        }
        return `Идет: ${this.formatTimerDuration(this.now.getTime() - timerStart.getTime())}`;
      }
      case 'awaiting_finish':
        return `Смена закончилась ${this.formatTimerDuration(this.now.getTime() - window.endAt.getTime())} назад`;
      case 'finish_missing':
        return 'Работник не завершил смену из кофейни';
      case 'completed': {
        const workedMinutes = attendance ? (attendance.creditedMinutes > 0 ? attendance.creditedMinutes : attendance.actualMinutes || 0) : 0;
        return `Засчитано: ${this.formatMinutesDuration(workedMinutes)}`;
      }
      case 'missed':
        return 'Смена завершилась без отметки начала';
      default:
        return null;
    }
  }

  getAttendanceNote(shift: Shift): string | null {
    const attendance = this.getAttendanceRecord(shift);
    const state = this.getAttendanceState(shift);
    const window = this.getShiftWindow(shift, attendance);

    if (state === 'finish_missing' && window) {
      return `Кнопка завершения была доступна до ${this.formatClockTime(this.getFinishDeadline(window.endAt))}`;
    }

    if (state === 'missed') {
      return 'Работник не вышел на смену';
    }

    const completionSourceNote = this.getCompletionSourceNote(attendance);
    if (completionSourceNote) {
      return completionSourceNote;
    }

    if (attendance?.lateMinutes) {
      return `Опоздание: ${this.formatMinutesDuration(attendance.lateMinutes)}`;
    }

    if (state === 'completed' && attendance?.actualEndAt) {
      const actualEndAt = this.parseIsoDate(attendance.actualEndAt);
      if (actualEndAt) {
        return `Завершена в ${this.formatClockTime(actualEndAt)}`;
      }
    }

    return null;
  }


  formatDate(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  selectCoffeeShop(shop: string) {
  this.selectedCoffeeShop = shop;
  this.showCoffeeFilter = false;

  if (shop === 'all') {
    // Без фильтра по кофейне показываем все доступные смены и пожелания
    this.currentUserCoffeeShop = '';
  } else {
    // Устанавливаем выбранную кофейню
    this.currentUserCoffeeShop = shop;
  }

  // Перезагружаем только смены и wishes для выбранной кофейни
  this.loadShiftsForCurrentWeek();
  this.loadWishesForCurrentWeek();
}


  getSelectedCoffeeShopName(): string {
    if (this.selectedCoffeeShop === 'all') {
      return 'Все кофейни';
    }
    const shop = this.coffeeShops.find(c => c.id === this.selectedCoffeeShop);
    if (shop) {
      return shop.name;
    }

    if (this.currentUserCoffeeShop && this.selectedCoffeeShop === this.currentUserCoffeeShop) {
      return this.currentUserCoffeeShopName || 'Кофейня';
    }

    return 'Кофейня';
  }

  shiftTypeChipLabel(): string {
    const selected = this.selectedShiftTypeCount();
    if (selected === this.shiftTypeOptions.length) {
      return 'Тип занятости';
    }
    if (selected === 0) {
      return 'Тип занятости';
    }
    if (selected === 1) {
      const option = this.shiftTypeOptions.find((item) => this.selectedTypes[item.key]);
      return option?.label ?? 'Тип занятости';
    }
    return 'Тип занятости';
  }

  selectedShiftTypeCount(): number {
    return this.shiftTypeOptions.reduce((sum, option) => sum + (this.selectedTypes[option.key] ? 1 : 0), 0);
  }

  employeeChipLabel(): string {
    const selected = this.selectedEmployeeCount();
    const totalInScope = this.employeesForSelectedCoffeeShop.length;
    if (selected === totalInScope && totalInScope > 0) {
      return 'Все сотрудники';
    }
    if (selected === 0) {
      return 'Сотрудники';
    }
    return 'Сотрудники';
  }

  selectedEmployeeCount(): number {
    return this.employeesForSelectedCoffeeShop
      .reduce((sum, employee) => sum + (this.selectedEmployees[employee.id] ? 1 : 0), 0);
  }

  isShiftTypeSelected(type: Shift['type']): boolean {
    return Boolean(this.selectedTypes[type]);
  }

  selectAllShiftTypes(): void {
    this.shiftTypeOptions.forEach((option) => {
      this.selectedTypes[option.key] = true;
    });
  }

  clearShiftTypes(): void {
    this.selectAllShiftTypes();
  }

  isEmployeeSelected(employeeId: string): boolean {
    return Boolean(this.selectedEmployees[employeeId]);
  }

  selectAllEmployees(): void {
    this.employeesForSelectedCoffeeShop.forEach((employee) => {
      this.selectedEmployees[employee.id] = true;
    });
  }

  clearEmployees(): void {
    this.employeesForSelectedCoffeeShop.forEach((employee) => {
      this.selectedEmployees[employee.id] = false;
    });
  }

  toggleShiftType(type: string) {
    if (!(type in this.selectedTypes)) {
      return;
    }

    const selectedCount = Object.values(this.selectedTypes).filter(Boolean).length;
    if (this.selectedTypes[type] && selectedCount === 1) {
      return;
    }

    this.selectedTypes[type] = !this.selectedTypes[type];
  }

  toggleEmployee(employeeId: string) {
    this.selectedEmployees[employeeId] = !this.selectedEmployees[employeeId];
  }

  private getAllowedShiftTypes(employee: Employee): Shift['type'][] {
    if (employee.role === 'manager' || employee.role === 'supervisor' || employee.role === 'admin') {
      return ['barista', 'manager'];
    }

    return ['barista'];
  }

  private canEmployeeHaveShiftType(employee: Employee, type: Shift['type']): boolean {
    return this.getAllowedShiftTypes(employee).includes(type);
  }

  private getDefaultShiftTypeForEmployee(employee: Employee): Shift['type'] {
    return this.canEmployeeHaveShiftType(employee, 'manager') ? 'manager' : 'barista';
  }

  get employeesForSelectedCoffeeShop(): Employee[] {
    if (this.selectedCoffeeShop === 'all') {
      return this.employees;
    }

    return this.employees.filter((employee) => employee.coffeeShop === this.selectedCoffeeShop);
  }

  get filteredEmployees(): Employee[] {
    const rolePriority: Record<Employee['role'], number> = {
      manager: 0,
      supervisor: 0,
      admin: 0,
      barista: 1
    };

    return this.employeesForSelectedCoffeeShop
      .filter((emp) => Boolean(this.selectedEmployees[emp.id]))
      .sort((a, b) => {
        const byRole = rolePriority[a.role] - rolePriority[b.role];
        if (byRole !== 0) {
          return byRole;
        }
        return a.name.localeCompare(b.name, 'ru-RU');
      });
  }

  getFilteredShift(employeeId: string, date: string): Shift | undefined {
    return this.getFilteredShifts(employeeId, date)[0];
  }

  getFilteredShifts(employeeId: string, date: string): Shift[] {
    return this.shifts.filter((shift) =>
      shift.employeeId === employeeId &&
      shift.date === date &&
      Boolean(this.selectedTypes[shift.type])
    );
  }

  getShiftsForEmployeeDay(employeeId: string, date: string): Shift[] {
    return this.shifts.filter((shift) =>
      shift.employeeId === employeeId && shift.date === date
    );
  }

  hasShiftForType(employeeId: string, date: string, type: Shift['type'], excludeShiftId?: string): boolean {
    return this.shifts.some((shift) =>
      shift.employeeId === employeeId &&
      shift.date === date &&
      shift.type === type &&
      shift.id !== excludeShiftId
    );
  }

  getShiftLabel(type: string): string {
    const labels: { [key: string]: string } = {
      work: 'Смена бариста',
      barista: 'Смена бариста',
      manager: 'Смена менеджера'
    };
    return labels[type] || 'Смена';
  }

  calculateHours(startTime: string, endTime: string): number {
    const [startHour, startMinute] = startTime.split(':').map(Number);
    const [endHour, endMinute] = endTime.split(':').map(Number);
    let start = startHour * 60 + startMinute;
    let end = endHour * 60 + endMinute;
    if (end < start) {
      end += 24 * 60;
    }
    return Number(((end - start) / 60).toFixed(2));
  }

  getRoleLabel(role: Employee['role']): string {
    const labels: Record<Employee['role'], string> = {
      barista: 'Бариста',
      manager: 'Менеджер',
      supervisor: 'Управляющий',
      admin: 'Администратор'
    };

    return labels[role] || 'Сотрудник';
  }

  getEmployeeWeeklyHours(employeeId: string): number {
    return this.shifts
      .filter((shift) =>
        shift.employeeId === employeeId &&
        this.weekDays.some((day) => day.date === shift.date) &&
        Boolean(this.selectedTypes[shift.type])
      )
      .reduce((sum, shift) => sum + this.calculateHours(shift.startTime, shift.endTime), 0);
  }

  formatHoursLabel(hours: number): string {
    const totalMinutes = Math.round(hours * 60);
    const wholeHours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;

    if (wholeHours > 0 && minutes > 0) {
      return `${wholeHours} ч ${minutes} мин`;
    }

    if (wholeHours > 0) {
      return `${wholeHours} ч`;
    }

    return `${minutes} мин`;
  }

  private isPastDateTime(date: string, time: string): boolean {
    if (!date || !time) {
      return false;
    }

    const scheduled = new Date(`${date}T${time}:00`);
    if (Number.isNaN(scheduled.getTime())) {
      return false;
    }

    return scheduled.getTime() <= Date.now();
  }

  private resolveCoffeeShopForValidation(coffeeShopId: string | null | undefined): CoffeeShop | null {
    const normalizedCoffeeShopId = typeof coffeeShopId === 'string' ? coffeeShopId.trim() : '';
    if (!normalizedCoffeeShopId) {
      return null;
    }

    const fromList = this.coffeeShops.find((shop) => shop.id === normalizedCoffeeShopId);
    if (fromList) {
      return fromList;
    }

    if (this.currentUserCoffeeShopDetails?.id === normalizedCoffeeShopId) {
      return this.currentUserCoffeeShopDetails;
    }

    return null;
  }

  openShiftModal(employee: Employee, day: Day) {
    const allowedTypes = this.getAllowedShiftTypes(employee);
    const firstMissingType = allowedTypes.find((type) =>
      !this.hasShiftForType(employee.id, day.date, type)
    );

    this.selectedEmployee = employee;
    this.selectedDay = day;
    this.editingShift = null;
    this.newShift = {
      type: firstMissingType || this.getDefaultShiftTypeForEmployee(employee),
      startTime: '08:00',
      endTime: '16:00',
      comment: ''
    };
    this.showAddModal = true;
  }

  onShiftCellClick(employee: Employee, day: Day): void {
    const existingShift = this.getFilteredShift(employee.id, day.date);
    if (existingShift) {
      this.editShift(employee, day, existingShift);
      return;
    }
    this.openShiftModal(employee, day);
  }

  private getInlineDraftKey(employeeId: string, date: string): string {
    return `${employeeId}__${date}`;
  }

  hasInlineShiftError(employeeId: string, date: string): boolean {
    return this.inlineShiftErrorKeys.has(this.getInlineDraftKey(employeeId, date));
  }

  private clearInlineShiftError(key: string): void {
    this.inlineShiftErrorKeys.delete(key);
    const timeoutId = this.inlineShiftErrorTimeouts[key];
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId);
      delete this.inlineShiftErrorTimeouts[key];
    }
  }

  private markInlineShiftError(key: string): void {
    this.inlineShiftErrorKeys.add(key);
    const existingTimeoutId = this.inlineShiftErrorTimeouts[key];
    if (existingTimeoutId !== undefined) {
      clearTimeout(existingTimeoutId);
    }
    this.inlineShiftErrorTimeouts[key] = window.setTimeout(() => {
      this.inlineShiftErrorKeys.delete(key);
      delete this.inlineShiftErrorTimeouts[key];
    }, 5000);
  }

  private padHour(value: string | number): string {
    return String(value).padStart(2, '0');
  }

  private parseTimeParts(time: string | undefined): { hour: string; minute: string } {
    const [hour = '', minute = ''] = String(time || '').split(':');
    return { hour, minute };
  }

  private getInlineDraftField(part: 'start' | 'end', segment: 'hour' | 'minute'): InlineTimeField {
    if (part === 'start') {
      return segment === 'hour' ? 'startHour' : 'startMinute';
    }
    return segment === 'hour' ? 'endHour' : 'endMinute';
  }

  private createInlineDraft(employeeId: string, date: string): InlineShiftDraft {
    const shift = this.getFilteredShift(employeeId, date);
    const start = this.parseTimeParts(shift?.startTime);
    const end = this.parseTimeParts(shift?.endTime);
    const hasExistingShift = Boolean(shift);
    return {
      startHour: start.hour || '00',
      startMinute: start.minute || '00',
      endHour: end.hour || '00',
      endMinute: end.minute || '00',
      startHourEntered: hasExistingShift,
      endHourEntered: hasExistingShift,
      startMinuteEntered: hasExistingShift,
      endMinuteEntered: hasExistingShift
    };
  }

  private getInlineDraft(employeeId: string, date: string): InlineShiftDraft {
    const key = this.getInlineDraftKey(employeeId, date);
    const draft = this.inlineShiftDrafts[key];
    if (draft) {
      return draft;
    }
    const createdDraft = this.createInlineDraft(employeeId, date);
    this.inlineShiftDrafts[key] = createdDraft;
    return createdDraft;
  }

  getInlineTimePartValue(
    employeeId: string,
    date: string,
    part: 'start' | 'end',
    segment: 'hour' | 'minute'
  ): string {
    const draft = this.getInlineDraft(employeeId, date);
    if (!this.isInlineTimePartEntered(draft, part, segment)) {
      return '';
    }
    return draft[this.getInlineDraftField(part, segment)];
  }

  private isInlineTimePartEntered(
    draft: InlineShiftDraft,
    part: 'start' | 'end',
    segment: 'hour' | 'minute'
  ): boolean {
    if (segment === 'hour') {
      return part === 'start' ? draft.startHourEntered : draft.endHourEntered;
    }
    return part === 'start' ? draft.startMinuteEntered : draft.endMinuteEntered;
  }

  private markInlineTimePartEntered(
    draft: InlineShiftDraft,
    part: 'start' | 'end',
    segment: 'hour' | 'minute'
  ): void {
    if (segment === 'hour') {
      if (part === 'start') {
        draft.startHourEntered = true;
      } else {
        draft.endHourEntered = true;
      }
      return;
    }
    if (part === 'start') {
      draft.startMinuteEntered = true;
    } else {
      draft.endMinuteEntered = true;
    }
  }

  setTimeEntryMode(mode: 'manual' | 'dropdown'): void {
    this.timeEntryMode = mode;
  }

  getHourOptions(employee: Employee): string[] {
    const coffeeShopId = this.currentUserCoffeeShop || employee.coffeeShop;
    const shop = this.resolveCoffeeShopForValidation(coffeeShopId);
    const openHour = shop?.openTime ? Number(shop.openTime.split(':')[0]) : NaN;
    const closeHour = shop?.closeTime ? Number(shop.closeTime.split(':')[0]) : NaN;

    if (!Number.isInteger(openHour) || !Number.isInteger(closeHour)) {
      return Array.from({ length: 24 }, (_, h) => this.padHour(h));
    }

    const hours: string[] = [this.padHour(openHour)];
    let hour = openHour;
    while (hour !== closeHour && hours.length <= 24) {
      hour = (hour + 1) % 24;
      hours.push(this.padHour(hour));
    }
    return hours;
  }

  onInlineTimePartSelect(
    employee: Employee,
    day: Day,
    part: 'start' | 'end',
    segment: 'hour' | 'minute',
    value: string
  ): void {
    const key = this.getInlineDraftKey(employee.id, day.date);
    const current = this.getInlineDraft(employee.id, day.date);
    const field = this.getInlineDraftField(part, segment);
    current[field] = value;
    this.markInlineTimePartEntered(current, part, segment);

    this.inlineShiftDrafts[key] = current;
    this.clearInlineShiftError(key);
    this.commitInlineShift(employee, day);
  }

  onInlineTimePartInput(
    employee: Employee,
    day: Day,
    part: 'start' | 'end',
    segment: 'hour' | 'minute',
    event: Event
  ): void {
    const target = event.target as HTMLInputElement;
    const raw = String(target.value ?? '').replace(/[^\d]/g, '');
    const key = this.getInlineDraftKey(employee.id, day.date);
    const current = this.getInlineDraft(employee.id, day.date);
    const field = this.getInlineDraftField(part, segment);
    this.clearInlineShiftError(key);

    if (raw === '') {
      current[field] = '00';
      this.inlineShiftDrafts[key] = current;
      target.value = '00';
      return;
    }

    const trimmedRaw = raw.slice(0, 2);
    const maxValue = segment === 'hour' ? 23 : 59;
    const asNumber = Math.min(maxValue, Math.max(0, Number(trimmedRaw)));
    const normalized = trimmedRaw.length === 2 ? this.padHour(asNumber) : String(asNumber);
    current[field] = normalized;
    this.markInlineTimePartEntered(current, part, segment);
    this.inlineShiftDrafts[key] = current;
    target.value = normalized;
  }

  onInlineTimeBlur(employee: Employee, day: Day, event: FocusEvent): void {
    const relatedTarget = event.relatedTarget as HTMLElement | null;
    const currentTarget = event.target as HTMLElement | null;
    const grid = currentTarget?.closest('.shift-time-grid');

    if (relatedTarget && grid && grid.contains(relatedTarget)) {
      // Focus is moving to another field of the same shift (e.g. via Tab) — keep editing.
      return;
    }

    this.commitInlineShift(employee, day);
  }

  selectInlineInputText(event: Event): void {
    const target = event.target as HTMLInputElement | null;
    if (!target) {
      return;
    }

    setTimeout(() => {
      target.select();
    }, 0);
  }

  private focusNextInlineInput(current: HTMLInputElement, selector: string): void {
    const inputs = Array.from(document.querySelectorAll<HTMLInputElement>(selector));
    const index = inputs.indexOf(current);
    if (index === -1) {
      return;
    }
    const nextInput = inputs[index + 1];
    if (nextInput) {
      nextInput.focus();
      nextInput.select();
    }
  }

  onInlineTimePartKeydown(
    employee: Employee,
    day: Day,
    part: 'start' | 'end',
    segment: 'hour' | 'minute',
    event: KeyboardEvent
  ): void {
    const isEnter = event.key === 'Enter';
    const isSpace = event.key === ' ';
    if (!isEnter && !isSpace) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    const key = this.getInlineDraftKey(employee.id, day.date);
    const current = this.getInlineDraft(employee.id, day.date);
    this.inlineShiftDrafts[key] = current;

    if (segment === 'hour') {
      const minuteField = this.getInlineDraftField(part, 'minute');
      if (!current[minuteField]) {
        current[minuteField] = '00';
      }
      this.markInlineTimePartEntered(current, part, 'minute');
      this.inlineShiftDrafts[key] = current;

      if (part === 'end') {
        this.commitInlineShift(employee, day);
      }

      const target = event.target as HTMLInputElement;
      this.focusNextInlineInput(target, 'input.time-input-hour');
      return;
    }

    if (part === 'end' && segment === 'minute') {
      this.commitInlineShift(employee, day);
    }

    const target = event.target as HTMLInputElement;
    this.focusNextInlineInput(target, 'input.time-input-part');
  }

  commitInlineShift(employee: Employee, day: Day): void {
    const key = this.getInlineDraftKey(employee.id, day.date);
    const draft = this.inlineShiftDrafts[key];
    if (!draft) {
      return;
    }

    if (!draft.startHourEntered || !draft.endHourEntered) {
      return;
    }

    const startHour = Number(draft.startHour || '0');
    const startMinute = Number(draft.startMinute || '0');
    const endHour = Number(draft.endHour || '0');
    const endMinute = Number(draft.endMinute || '0');
    if (
      !Number.isInteger(startHour) ||
      !Number.isInteger(startMinute) ||
      !Number.isInteger(endHour) ||
      !Number.isInteger(endMinute)
    ) {
      return;
    }

    const startTime = `${this.padHour(startHour)}:${this.padHour(startMinute)}`;
    const endTime = `${this.padHour(endHour)}:${this.padHour(endMinute)}`;
    const existingShift = this.getFilteredShift(employee.id, day.date);
    const coffeeShopId = this.currentUserCoffeeShop || employee.coffeeShop;

    if (!coffeeShopId) {
      this.markInlineShiftError(key);
      this.setAttendanceFeedback('Не указана кофейня для сотрудника', 'error');
      return;
    }

    const validationCoffeeShop = this.resolveCoffeeShopForValidation(coffeeShopId);
    const scheduleValidationError = validateScheduleCreationWindow({
      entityLabel: 'смену',
      date: day.date,
      startTime,
      endTime,
      coffeeShop: validationCoffeeShop
    });
    if (scheduleValidationError) {
      this.markInlineShiftError(key);
      this.setAttendanceFeedback(scheduleValidationError, 'error');
      return;
    }

    const shiftData = {
      user: employee.id,
      coffeeShop: coffeeShopId,
      date: day.date,
      type: this.getDefaultShiftTypeForEmployee(employee),
      startTime,
      endTime,
      hourlyRate: employee.hourlyRate
    };

    if (existingShift) {
      this.shiftService.updateShift(existingShift.id, shiftData).subscribe({
        next: () => {
          delete this.inlineShiftDrafts[key];
          this.clearInlineShiftError(key);
          this.loadShiftsForCurrentWeek();
          this.setAttendanceFeedback(`Смена ${employee.name} обновлена`, 'success');
        },
        error: (error: any) => {
          this.markInlineShiftError(key);
          this.setAttendanceFeedback(error?.error?.message || 'Не удалось обновить смену', 'error');
        }
      });
      return;
    }

    if (this.isPastDateTime(day.date, startTime)) {
      this.markInlineShiftError(key);
      this.setAttendanceFeedback('Нельзя создать смену на уже прошедшее время', 'error');
      return;
    }

    this.shiftService.createShift(shiftData).subscribe({
      next: () => {
        delete this.inlineShiftDrafts[key];
        this.clearInlineShiftError(key);
        this.loadShiftsForCurrentWeek();
        this.setAttendanceFeedback(`Смена ${employee.name} создана`, 'success');
      },
      error: (error: any) => {
        this.markInlineShiftError(key);
        this.setAttendanceFeedback(error?.error?.message || 'Не удалось создать смену', 'error');
      }
    });
  }

  hasInlineDraftValue(employeeId: string, date: string): boolean {
    const key = this.getInlineDraftKey(employeeId, date);
    const draft = this.inlineShiftDrafts[key];
    if (!draft) {
      return false;
    }
    return draft.startHourEntered || draft.startMinuteEntered || draft.endHourEntered || draft.endMinuteEntered;
  }

  clearInlineDraft(employee: Employee, day: Day, event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();

    const key = this.getInlineDraftKey(employee.id, day.date);
    delete this.inlineShiftDrafts[key];
    this.clearInlineShiftError(key);
  }

  editShift(employee: Employee, day: Day, shift: Shift) {
    this.selectedEmployee = employee;
    this.selectedDay = day;
    this.editingShift = shift;
    this.newShift = {
      type: shift.type,
      startTime: shift.startTime,
      endTime: shift.endTime,
      comment: ''
    };
    this.showAddModal = true;
  }

  async saveShift(): Promise<void> {
    if (!this.selectedEmployee || !this.selectedDay) {
      await this.siteDialog.alert('Ошибка: не выбран сотрудник или день');
      return;
    }

    const coffeeShopId = this.currentUserCoffeeShop || this.selectedEmployee.coffeeShop;

    if (!coffeeShopId) {
      await this.siteDialog.alert('Ошибка: не указана кофейня. Убедитесь, что у сотрудника назначена кофейня.');
      return;
    }

    const shiftData = {
      user: this.selectedEmployee.id,
      coffeeShop: coffeeShopId,
      date: this.selectedDay.date,
      type: this.newShift.type,
      startTime: this.newShift.startTime,
      endTime: this.newShift.endTime,
      hourlyRate: this.selectedEmployee.hourlyRate
    };

    if (!this.canEmployeeHaveShiftType(this.selectedEmployee, this.newShift.type)) {
      await this.siteDialog.alert('Для выбранного сотрудника этот тип смены недоступен');
      return;
    }

    const validationCoffeeShop = this.resolveCoffeeShopForValidation(coffeeShopId);
    const scheduleValidationError = validateScheduleCreationWindow({
      entityLabel: 'смену',
      date: this.selectedDay.date,
      startTime: this.newShift.startTime,
      endTime: this.newShift.endTime,
      coffeeShop: validationCoffeeShop
    });
    if (scheduleValidationError) {
      await this.siteDialog.alert(scheduleValidationError);
      return;
    }

    if (this.isPastDateTime(this.selectedDay.date, this.newShift.startTime)) {
      await this.siteDialog.alert('Нельзя создать или перенести смену на уже прошедшее время');
      return;
    }

    console.log('Saving shift with data:', shiftData);

    if (this.editingShift) {
      this.shiftService.updateShift(this.editingShift.id, shiftData).subscribe({
        next: (updatedShift: any) => {
          console.log('Updated shift response:', updatedShift);

          const shiftData = updatedShift?.data?.shift || updatedShift?.shift || updatedShift;
          console.log('Extracted shift data:', shiftData);

          const index = this.shifts.findIndex(s => s.id === this.editingShift!.id);
          if (index !== -1) {
            this.shifts[index] = this.mapApiShiftToShift(shiftData,
              this.employees.map(e => ({
                _id: e.id,
                fullName: e.name,
                hourlyRate: e.hourlyRate,
                coffeeShop: e.coffeeShop
              } as any))
            );
          }
          this.closeModal();
          void this.siteDialog.alert('Смена успешно обновлена');
          this.loadShiftsForCurrentWeek();
        },
        error: (error: any) => {
          console.error('Ошибка обновления смены:', error);
          const message = error?.error?.message || 'Не удалось обновить смену';
          void this.siteDialog.alert(message);
        }
      });
    } else {
      this.shiftService.createShift(shiftData).subscribe({
        next: (newShift: any) => {
          console.log('Created shift response:', newShift);

          const shiftData = newShift?.data?.shift || newShift?.shift || newShift;
          console.log('Extracted shift data:', shiftData);

          this.shifts.push(this.mapApiShiftToShift(shiftData,
            this.employees.map(e => ({
              _id: e.id,
              fullName: e.name,
              hourlyRate: e.hourlyRate,
              coffeeShop: e.coffeeShop
            } as any))
          ));
          this.closeModal();
          void this.siteDialog.alert('Смена успешно создана');
          this.loadShiftsForCurrentWeek();
        },
        error: (error: any) => {
          console.error('Ошибка создания смены:', error);
          const message = error?.error?.message || 'Не удалось создать смену';
          void this.siteDialog.alert(message);
        }
      });
    }
  }

  async deleteShift(shift: Shift): Promise<void> {
    const confirmed = await this.siteDialog.confirm('Вы уверены, что хотите удалить эту смену?');
    if (!confirmed) {
      return;
    }

    this.shiftService.deleteShift(shift.id).subscribe({
      next: () => {
        this.shifts = this.shifts.filter(s => s.id !== shift.id);
        this.expandedShiftIds.delete(shift.id);
        void this.siteDialog.alert('Смена успешно удалена');
        this.loadShiftsForCurrentWeek();
      },
      error: (error: any) => {
        console.error('Ошибка удаления смены:', error);
        const message = error?.error?.message || 'Не удалось удалить смену';
        void this.siteDialog.alert(message);
      }
    });
  }

  cancelInlineShift(shift: Shift, event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();
    this.deleteShift(shift);
  }

  closeModal() {
    this.showAddModal = false;
    this.selectedEmployee = null;
    this.selectedDay = null;
    this.editingShift = null;
  }

  async approveRequest(request: ShiftRequest): Promise<void> {
    const confirmed = await this.siteDialog.confirm('Одобрить этот запрос?');
    if (!confirmed) {
      return;
    }
    this.shiftRequests = this.shiftRequests.filter(r => r.id !== request.id);
  }

  async rejectRequest(request: ShiftRequest): Promise<void> {
    const confirmed = await this.siteDialog.confirm('Отклонить этот запрос?');
    if (!confirmed) {
      return;
    }
    this.shiftRequests = this.shiftRequests.filter(r => r.id !== request.id);
  }

  switchTab(tab: 'requests' | 'preferences') {
    this.activeTab = tab;
  }

    /**
   * Получить количество выбранных wishes
   */
  getSelectedWishesCount(): number {
    return this.ganttWishes.filter(w => w.selected).length;
  }

  /**
   * Проверить, есть ли выбранные wishes
   */
  hasSelectedWishes(): boolean {
    return this.ganttWishes.some(w => w.selected);
  }

  /**
   * Экспорт расписания в Excel
   */
  async exportSchedule(): Promise<void> {
    if (this.weekDays.length === 0) {
      await this.siteDialog.alert('Нет данных для экспорта');
      return;
    }

    // Берем даты текущей недели
    const dateFrom = this.weekDays[0].date;
    const dateTo = this.weekDays[6].date;

    // Показываем индикатор загрузки
    this.isLoading = true;

    // Определяем кофейню для экспорта
    const coffeeShopId = this.selectedCoffeeShop === 'all'
      ? undefined
      : this.selectedCoffeeShop;
    const employeeIds = this.filteredEmployees.map((employee) => employee.id);
    const shiftTypes = Object.keys(this.selectedTypes).filter((type) => this.selectedTypes[type]);

    console.log('Exporting schedule:', { dateFrom, dateTo, coffeeShopId, employeeIds, shiftTypes });

    // Вызываем API для экспорта
    this.statsService.exportSchedule({
      dateFrom,
      dateTo,
      coffeeShopId,
      employeeIds,
      shiftTypes
    }).subscribe({
      next: (blob: Blob) => {
        // Генерируем имя файла
        const coffeeShopName = this.getSelectedCoffeeShopName().replace(/\s+/g, '_');
        const filename = this.statsService.generateExportFilename('schedule', dateFrom, dateTo, coffeeShopName);

        // Скачиваем файл
        this.statsService.downloadFile(blob, filename);

        this.isLoading = false;
        console.log('Export successful');
      },
      error: (error: any) => {
        console.error('Ошибка экспорта:', error);
        this.isLoading = false;

        let errorMessage = 'Не удалось экспортировать данные';

        if (error.status === 404) {
          errorMessage = 'Эндпоинт экспорта не найден. Проверьте настройки API.';
        } else if (error.status === 401) {
          errorMessage = 'Требуется авторизация';
        } else if (error.error?.message) {
          errorMessage = error.error.message;
        }

        void this.siteDialog.alert(errorMessage);
      }
    });
  }
}
