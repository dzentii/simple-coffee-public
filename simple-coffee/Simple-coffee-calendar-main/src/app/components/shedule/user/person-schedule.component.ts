// src/app/components/schedule/user/person-schedule.component.ts
import { Component, inject, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { catchError, forkJoin, of } from 'rxjs';
import { ShiftService, Shift as ApiShift } from '../../../services/shift.service';
import { WishService, WishCreate } from '../../../services/wish.service';
import { AuthService, User } from '../../../services/auth.service';
import { CoffeeShop, CoffeeShopService } from '../../../services/coffee-shop.service';
import { AttendanceRecord, AttendanceService } from '../../../services/attendance.service';
import { validateScheduleCreationWindow, ScheduleCreationCoffeeShop } from '../../../utils/schedule-creation-validation';
import { LegacyLayoutComponent } from '../layout/legacy-layout.component';
import { SiteDialogService } from '../../../shared/services/site-dialog.service';

interface Shift {
  _id: string;
  date: string;
  startTime: string;
  endTime: string;
  type: 'work' | 'barista' | 'manager';
  status: string;
}

type ShiftAttendanceState =
  | 'scheduled'
  | 'available'
  | 'started_early'
  | 'active'
  | 'awaiting_finish'
  | 'finish_missing'
  | 'completed'
  | 'missed';

interface Day {
  date: string;
  dayNumber: number;
  dayName: string;
}

interface TimePreferenceSlot {
  startTime: string;
  endTime: string;
}

interface TimePreference {
  day: string;
  date: string;
  slots: TimePreferenceSlot[];
}

interface SubmittedWishInfo {
  id: string;
  startTime: string;
  endTime: string;
  status: 'pending' | 'approved' | 'rejected';
}

interface TeamMember {
  id: string;
  name: string;
  isCurrentUser: boolean;
  role?: string;
}

@Component({
  selector: 'app-person-schedule',
  standalone: true,
  imports: [CommonModule, FormsModule, LegacyLayoutComponent],
  templateUrl: './person-schedule.component.html',
  styleUrls: ['./person-schedule.component.scss']
})
export class PersonScheduleComponent implements OnInit, OnDestroy {
  // Сервисы
  private shiftService = inject(ShiftService);
  private wishService = inject(WishService);
  private authService = inject(AuthService);
  private coffeeShopService = inject(CoffeeShopService);
  private attendanceService = inject(AttendanceService);
  private siteDialog = inject(SiteDialogService);

  // Состояние
  isLoading = false;
  errorMessage = '';

  currentDate = new Date();
  weekDays: Day[] = [];
  weekRangeDisplay = '';
  currentView: 'my' | 'all' = 'my';

  // Данные пользователя
  currentUser: User | null = null;
  layoutMode: 'admin' | 'barista' = 'barista';
  employeeName = '';
  coffeeShopName = '';
  userCoffeeShopId = '';

  // Смены и пожелания
  myShifts: Shift[] = [];
  preferencesDays: TimePreference[] = [];
  submittedWishesByDate: Map<string, SubmittedWishInfo[]> = new Map();
  attendanceLoadingShiftId = '';
  attendanceFeedback = '';
  attendanceFeedbackType: 'success' | 'error' = 'success';
  attendanceByShiftId: Map<string, AttendanceRecord> = new Map();
  expandedShiftIds = new Set<string>();
  private readonly attendanceEarlyGraceMinutes = 20;
  private readonly attendanceFinishGraceHours = 2;
  private now = new Date();
  private clockIntervalId: number | null = null;

  // НОВОЕ: Данные команды
  teamMembers: TeamMember[] = [];
  teamShifts: Map<string, Shift[]> = new Map();
  coffeeShopOpenTime = '08:00';
  coffeeShopCloseTime = '22:00';
  currentCoffeeShopDetails: ScheduleCreationCoffeeShop | null = null;

  ngOnInit() {
    console.log('=== PersonScheduleComponent initialized ===');
    console.log('Initial current date:', this.formatDate(this.currentDate));

    this.startClock();
    this.loadUserData();
    this.updateWeekDays();
    this.initializePreferences();
    this.loadSubmittedWishes();
  }

  ngOnDestroy() {
    this.stopClock();
  }

  get scheduleRoleLabel(): string {
    const role = this.currentUser?.role;
    if (role === 'manager') {
      return 'менеджера';
    }
    if (role === 'supervisor') {
      return 'управляющего';
    }
    return 'бариста';
  }

  /**
   * Загрузка данных пользователя
   */
  loadUserData() {
    this.currentUser = this.authService.getCurrentUserValue();
    console.log('Current user:', this.currentUser);

    if (!this.currentUser) {
      this.errorMessage = 'Пользователь не авторизован';
      return;
    }

    this.employeeName = this.currentUser.fullName;
    this.layoutMode = this.currentUser.role === 'barista' ? 'barista' : 'admin';

    if (typeof this.currentUser.coffeeShop === 'string') {
      this.userCoffeeShopId = this.currentUser.coffeeShop;
      this.coffeeShopName = 'Simple Coffee';
    } else if (this.currentUser.coffeeShop) {
      this.userCoffeeShopId = (this.currentUser.coffeeShop as any)._id || (this.currentUser.coffeeShop as any).id || '';
      this.coffeeShopName = (this.currentUser.coffeeShop as any).name ||
        (this.currentUser.coffeeShop as any).address ||
        'Simple Coffee';
      this.currentCoffeeShopDetails = {
        name: this.coffeeShopName,
        openTime: (this.currentUser.coffeeShop as any).openTime,
        closeTime: (this.currentUser.coffeeShop as any).closeTime,
        timezone: (this.currentUser.coffeeShop as any).timezone
      };
      this.updateCoffeeShopWorkHours(this.currentUser.coffeeShop as any);
    }

    console.log('Coffee shop:', this.coffeeShopName, this.userCoffeeShopId);

    // НОВОЕ: Загружаем команду
    this.loadTeamMembers();
    this.loadCoffeeShopWorkHours();
  }

  /**
   * Загрузка команды текущей кофейни
   */
  loadTeamMembers() {
    if (!this.userCoffeeShopId) {
      console.log('Cannot load team: no coffee shop ID');
      return;
    }

    console.log('=== Loading team members for coffee shop ===');
    console.log('Coffee shop ID:', this.userCoffeeShopId);

    this.coffeeShopService.getTeamMembers(this.userCoffeeShopId).subscribe({
      next: (response: any) => {
        console.log('=== Team members response ===', response);

        const teamMembersRaw = Array.isArray(response)
          ? response
          : Array.isArray(response?.data?.teamMembers)
            ? response.data.teamMembers
            : Array.isArray(response?.teamMembers)
              ? response.teamMembers
              : [];

        const currentUserId = (this.currentUser as any)?._id || (this.currentUser as any)?.id;

        this.teamMembers = teamMembersRaw
          .map((member: any) => {
            const memberId = String(member?._id || member?.id || '').trim();
            if (!memberId) {
              return null;
            }

            return {
              id: memberId,
              name: typeof member?.fullName === 'string' && member.fullName.trim()
                ? member.fullName.trim()
                : 'Сотрудник',
              isCurrentUser: memberId === currentUserId,
              role: typeof member?.role === 'string' ? member.role : undefined
            } as TeamMember;
          })
          .filter((member: TeamMember | null): member is TeamMember => Boolean(member))
          .sort((a: TeamMember, b: TeamMember) => {
            if (a.isCurrentUser) return -1;
            if (b.isCurrentUser) return 1;
            return a.name.localeCompare(b.name, 'ru');
          });

        if (this.teamMembers.length === 0 && currentUserId) {
          this.teamMembers = [{
            id: currentUserId,
            name: this.employeeName,
            isCurrentUser: true
          }];
        }

        console.log('Team members loaded:', this.teamMembers);

        if (this.weekDays.length > 0) {
          this.loadTeamShifts();
        }
      },
      error: (error: any) => {
        console.error('Error loading team members:', error);

        const currentUserId = (this.currentUser as any)?._id || (this.currentUser as any)?.id;
        this.teamMembers = currentUserId
          ? [{
              id: currentUserId,
              name: this.employeeName,
              isCurrentUser: true
            }]
          : [];
      }
    });
  }

  /**
   * НОВОЕ: Загрузка смен всей команды
   */
  loadTeamShifts() {
    if (this.teamMembers.length === 0 || this.weekDays.length === 0) {
      console.log('Cannot load team shifts: no team or no weekDays');
      return;
    }

    const weekStart = this.weekDays[0].date;
    const weekEnd = this.weekDays[this.weekDays.length - 1]?.date;

    console.log('=== Loading team shifts ===');
    console.log('Week start:', weekStart);
    console.log('Coffee shop:', this.userCoffeeShopId);

    this.shiftService.getShifts({
      coffeeShop: this.userCoffeeShopId,
      dateFrom: weekStart,
      dateTo: weekEnd
    }).subscribe({
      next: (response: any) => {
        console.log('=== Team shifts response ===');
        console.log('Response:', response);

        const shiftsArray = this.extractShiftsArray(response);
        console.log('Total shifts loaded:', shiftsArray.length);

        // Группируем смены по пользователям
        this.teamShifts.clear();

        shiftsArray.forEach((shift) => {
          const userId = typeof shift.user === 'string' ? shift.user : (shift.user as any)?._id;

          if (!userId) {
            console.warn('Shift without user ID:', shift);
            return;
          }

          if (!this.teamShifts.has(userId)) {
            this.teamShifts.set(userId, []);
          }

          this.teamShifts.get(userId)!.push(this.mapApiShiftToShift(shift));
        });

        console.log('Team shifts grouped by user:');
        this.teamShifts.forEach((shifts, userId) => {
          const member = this.teamMembers.find((teamMember) => teamMember.id === userId);
          console.log(`${member?.name || userId}: ${shifts.length} shifts`);
        });
      },
      error: (error: any) => {
        console.error('Error loading team shifts:', error);
      }
    });
  }

  /**
   * НОВОЕ: Получить смену члена команды на конкретную дату
   */
  getTeamMemberShift(userId: string, date: string): Shift | undefined {
    const shifts = this.teamShifts.get(userId);
    return shifts?.find((shift) => shift.date === date);
  }

  /**
   * Загрузка смен текущего пользователя
   */
  loadMyShifts() {
    if (!this.currentUser || this.weekDays.length === 0) {
      console.log('Cannot load shifts: no user or no weekDays');
      return;
    }

    this.isLoading = true;

    const userId = (this.currentUser as any)._id || (this.currentUser as any).id;
    const weekStart = this.weekDays[0].date;
    const weekEnd = this.weekDays[this.weekDays.length - 1]?.date || weekStart;

    console.log('=== Loading my shifts ===');
    console.log('User ID:', userId);
    console.log('Week range:', weekStart, weekEnd);

    forkJoin({
      shifts: this.shiftService.getShifts({
        user: userId,
        dateFrom: weekStart,
        dateTo: weekEnd
      }),
      attendances: this.attendanceService.getMyAttendances({
        dateFrom: weekStart,
        dateTo: weekEnd
      }).pipe(
        catchError((error: any) => {
          console.error('Error loading attendances:', error);
          this.setAttendanceFeedback(
            'Не удалось загрузить статусы отметки смен. Кнопки могут обновиться после следующего действия.',
            'error'
          );
          return of({
            success: false,
            data: {
              attendances: []
            }
          });
        })
      )
    }).subscribe({
      next: ({ shifts, attendances }: any) => {
        const shiftsArray = this.extractShiftsArray(shifts);
        const attendanceArray = this.extractAttendanceArray(attendances);

        this.myShifts = shiftsArray.map((shift) => this.mapApiShiftToShift(shift));
        this.setAttendanceRecords(attendanceArray);

        console.log('=== Mapped shifts ===');
        this.myShifts.forEach((shift) => {
          console.log(`${shift.date}: ${shift.type} (${shift.startTime}-${shift.endTime})`);
        });

        this.isLoading = false;
      },
      error: (error: any) => {
        console.error('Error loading shifts:', error);
        this.errorMessage = 'Не удалось загрузить смены';
        this.isLoading = false;
      }
    });
  }

  /**
   * Маппинг API Shift -> UI Shift
   */
  private mapApiShiftToShift(shift: ApiShift): Shift {
    return {
      _id: shift._id || (shift as any).id || '',
      date: this.formatApiDate(shift.date),
      startTime: shift.startTime || '08:00',
      endTime: shift.endTime || '16:00',
      type: shift.type,
      status: this.getShiftLabel(shift.type)
    };
  }

  /**
   * Инициализация пожеланий для следующей недели
   */
  initializePreferences() {
    const nextWeekStart = new Date(this.currentDate);
    nextWeekStart.setDate(nextWeekStart.getDate() + 7);

    this.preferencesDays = [];

    for (let i = 0; i < 7; i++) {
      const date = new Date(nextWeekStart);
      date.setDate(date.getDate() + i);

      const dayNames = ['Воскресенье', 'Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота'];
      const dayName = dayNames[date.getDay()];
      const dayLabel = `${dayName}, ${date.getDate()} ${date.toLocaleDateString('ru-RU', { month: 'long' })}`;

      this.preferencesDays.push({
        day: dayLabel,
        date: this.formatDate(date),
        slots: []
      });
    }
  }

  private loadCoffeeShopWorkHours() {
    if (!this.userCoffeeShopId) {
      return;
    }

    this.coffeeShopService.getCoffeeShopById(this.userCoffeeShopId).subscribe({
      next: (response: any) => {
        const shop = response?.data?.coffeeShop || response?.coffeeShop || response;
        this.currentCoffeeShopDetails = {
          name: shop?.name || shop?.address || 'Simple Coffee',
          openTime: shop?.openTime,
          closeTime: shop?.closeTime,
          timezone: shop?.timezone
        };
        this.updateCoffeeShopWorkHours(shop as Partial<CoffeeShop>);
      },
      error: (error: any) => {
        console.error('Error loading coffee shop work hours:', error);
      }
    });
  }

  private updateCoffeeShopWorkHours(shop: Partial<CoffeeShop> | null | undefined) {
    const openTime = this.normalizeTimeValue(shop?.openTime, this.coffeeShopOpenTime);
    const closeTime = this.normalizeTimeValue(shop?.closeTime, this.coffeeShopCloseTime);
    this.coffeeShopOpenTime = openTime;
    this.coffeeShopCloseTime = closeTime;
  }

  private normalizeTimeValue(value: string | undefined, fallback: string): string {
    if (!value) {
      return fallback;
    }
    const parsed = this.parseTimeString(value);
    if (!parsed) {
      return fallback;
    }
    return `${String(parsed.hours).padStart(2, '0')}:${String(parsed.minutes).padStart(2, '0')}`;
  }

  private getCurrentUserId(): string {
    const userId = (this.currentUser as any)?._id || (this.currentUser as any)?.id || '';
    return String(userId);
  }

  loadSubmittedWishes() {
    if (!this.currentUser) {
      return;
    }

    const userId = this.getCurrentUserId();
    if (!userId || this.preferencesDays.length === 0) {
      return;
    }

    const nextWeekStart = this.preferencesDays[0].date;
    const nextWeekEnd = this.preferencesDays[this.preferencesDays.length - 1]?.date || nextWeekStart;

    this.wishService.getWishes({
      user: userId,
      coffeeShop: this.userCoffeeShopId || undefined,
      dateFrom: nextWeekStart,
      limit: 200
    }).subscribe({
      next: (response: any) => {
        const wishesArray = Array.isArray(response?.wishes)
          ? response.wishes
          : Array.isArray(response?.data?.wishes)
            ? response.data.wishes
            : Array.isArray(response)
              ? response
              : [];
        this.setSubmittedWishes(wishesArray, nextWeekStart, nextWeekEnd);
      },
      error: (error: any) => {
        console.error('Error loading submitted wishes:', error);
      }
    });
  }

  private setSubmittedWishes(wishes: any[], nextWeekStart: string, nextWeekEnd: string) {
    this.submittedWishesByDate.clear();

    wishes.forEach((wish) => {
      const wishDate = this.formatApiDate(wish?.date);
      if (wishDate < nextWeekStart || wishDate > nextWeekEnd) {
        return;
      }

      if (wish?.type !== 'work') {
        return;
      }

      const startTime = this.normalizeTimeValue(wish?.startTime, this.coffeeShopOpenTime);
      const endTime = this.normalizeTimeValue(wish?.endTime, this.coffeeShopCloseTime);
      const status = this.normalizeWishStatus(wish?.status);
      const item: SubmittedWishInfo = {
        id: String(wish?._id || wish?.id || `${wishDate}-${startTime}-${endTime}`),
        startTime,
        endTime,
        status
      };

      if (!this.submittedWishesByDate.has(wishDate)) {
        this.submittedWishesByDate.set(wishDate, []);
      }

      this.submittedWishesByDate.get(wishDate)!.push(item);
    });
  }

  private normalizeWishStatus(statusValue: unknown): SubmittedWishInfo['status'] {
    if (statusValue === 'approved' || statusValue === 'rejected') {
      return statusValue;
    }
    return 'pending';
  }

  /**
   * Сохранение пожеланий
   */
  async savePreferences(): Promise<void> {
    if (!this.currentUser) {
      await this.siteDialog.alert('Ошибка: пользователь не авторизован');
      return;
    }

    const coffeeShopId = this.userCoffeeShopId;

    if (!coffeeShopId) {
      await this.siteDialog.alert('Ошибка: не указана кофейня');
      return;
    }

    const confirmMessage = 'Сохранить пожелания на следующую неделю?\n\nЕсли пожелания уже существуют, они будут пропущены.';

    const confirmed = await this.siteDialog.confirm(confirmMessage);
    if (!confirmed) {
      return;
    }

    const validationCoffeeShop = this.currentCoffeeShopDetails || (this.currentUser?.coffeeShop as any);

    const validationError = this.validatePreferences();
    if (validationError) {
      await this.siteDialog.alert(validationError);
      return;
    }

    this.isLoading = true;
    let savedCount = 0;
    let skippedCount = 0;
    let errors: string[] = [];

    const requests: Array<{ pref: TimePreference; slot: TimePreferenceSlot }> = [];
    this.preferencesDays.forEach((pref) => {
      pref.slots.forEach((slot) => {
        requests.push({ pref, slot });
      });
    });

    const totalPreferences = requests.length;
    if (totalPreferences === 0) {
      await this.siteDialog.alert('Добавьте хотя бы один временной интервал');
      return;
    }

    requests.forEach(({ pref, slot }) => {
      const scheduleValidationError = validateScheduleCreationWindow({
        entityLabel: 'пожелание',
        date: pref.date,
        startTime: slot.startTime,
        endTime: slot.endTime,
        coffeeShop: validationCoffeeShop
      });
      if (scheduleValidationError) {
        errors.push(`${pref.day} (${slot.startTime}-${slot.endTime}): ${scheduleValidationError}`);
        if (savedCount + skippedCount + errors.length === totalPreferences) {
          this.showSaveResult(savedCount, skippedCount, errors);
        }
        return;
      }

      const wishData: WishCreate = {
        date: pref.date,
        type: 'work',
        startTime: slot.startTime,
        endTime: slot.endTime,
        coffeeShop: coffeeShopId
      };

      this.wishService.createWish(wishData).subscribe({
        next: () => {
          savedCount++;

          if (savedCount + skippedCount + errors.length === totalPreferences) {
            this.showSaveResult(savedCount, skippedCount, errors);
          }
        },
        error: (error: any) => {
          if (error?.status === 409 || error.error?.message?.includes('E11000 duplicate key')) {
            skippedCount++;
          } else {
            const errorMsg = error.error?.message || error.message || 'Неизвестная ошибка';
            errors.push(`${pref.day} (${slot.startTime}-${slot.endTime}): ${errorMsg}`);
          }

          if (savedCount + skippedCount + errors.length === totalPreferences) {
            this.showSaveResult(savedCount, skippedCount, errors);
          }
        }
      });
    });
  }

  private showSaveResult(savedCount: number, skippedCount: number, errors: string[]) {
    this.isLoading = false;

    let message = `Успешно сохранено: ${savedCount}`;
    if (skippedCount > 0) {
      message += `\nПропущено (уже существуют): ${skippedCount}`;
    }
    if (errors.length > 0) {
      message += `\n\nОшибки:\n${errors.join('\n')}`;
    }

    void this.siteDialog.alert(message);
    this.loadSubmittedWishes();
  }

  /**
   * Сброс пожеланий
   */
  async resetPreferences(): Promise<void> {
    const confirmed = await this.siteDialog.confirm('Вы уверены, что хотите сбросить все пожелания?');
    if (!confirmed) {
      return;
    }
    this.initializePreferences();
    this.loadSubmittedWishes();
  }

  /**
   * Обновление недели
   */
  updateWeekDays() {
    this.weekDays = [];
    this.expandedShiftIds.clear();

    const startDate = new Date(this.currentDate);
    const dayOfWeek = startDate.getDay(); // 0=Вс, 1=Пн, ... 3=Ср
    const targetStartDay = 3; // Среда
    const daysFromWeekStart = (dayOfWeek - targetStartDay + 7) % 7;
    startDate.setDate(startDate.getDate() - daysFromWeekStart);

    for (let i = 0; i < 7; i++) {
      const date = new Date(startDate);
      date.setDate(startDate.getDate() + i);

      const dayName = ['Ср', 'Чт', 'Пт', 'Сб', 'Вс', 'Пн', 'Вт'][i];

      this.weekDays.push({
        date: this.formatDate(date),
        dayNumber: date.getDate(),
        dayName: dayName
      });
    }

    this.updateWeekDisplay();

    if (this.currentUser) {
      this.loadMyShifts();

      // НОВОЕ: Загружаем смены команды если уже есть список команды
      if (this.teamMembers.length > 0) {
        this.loadTeamShifts();
      }
    }
  }

  updateWeekDisplay() {
    if (this.weekDays.length === 0) return;

    const startDate = this.parseDateString(this.weekDays[0].date);
    const endDate = this.parseDateString(this.weekDays[6].date);
    if (!startDate || !endDate) {
      return;
    }

    const startStr = startDate.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
    const endStr = endDate.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });

    this.weekRangeDisplay = `${startStr} - ${endStr} г.`;
  }

  previousWeek() {
    this.currentDate.setDate(this.currentDate.getDate() - 7);
    this.updateWeekDays();
  }

  nextWeek() {
    this.currentDate.setDate(this.currentDate.getDate() + 7);
    this.updateWeekDays();
  }

  formatDate(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  getMyShift(date: string): Shift | undefined {
    return this.myShifts.find((shift) => shift.date === date);
  }

  toggleShiftDetails(shift: Shift, event?: Event) {
    event?.stopPropagation();

    if (this.expandedShiftIds.has(shift._id)) {
      this.expandedShiftIds.delete(shift._id);
      return;
    }

    this.expandedShiftIds.add(shift._id);
  }

  isShiftExpanded(shift: Shift): boolean {
    return this.expandedShiftIds.has(shift._id);
  }

  startAttendance(shift: Shift) {
    if (!shift._id) {
      this.setAttendanceFeedback('Не удалось определить смену', 'error');
      return;
    }

    this.attendanceLoadingShiftId = shift._id;
    this.attendanceService.startAttendance(shift._id).subscribe({
      next: (response) => {
        this.setAttendanceRecord(response?.data?.attendance);
        this.now = new Date();
        this.setAttendanceFeedback('Смена начата', 'success');
        this.attendanceLoadingShiftId = '';
      },
      error: (error: any) => {
        this.setAttendanceFeedback(
          error.error?.message || 'Не удалось начать смену',
          'error'
        );
        this.attendanceLoadingShiftId = '';
      }
    });
  }

  private async confirmFinishAttendance(shift: Shift): Promise<boolean> {
    const attendance = this.getAttendanceRecord(shift);
    const window = this.getShiftWindow(shift, attendance);
    const shiftLabel = `${shift.date} ${shift.startTime} - ${shift.endTime}`;

    if (!window || this.now.getTime() >= window.endAt.getTime()) {
      return true;
    }

    return this.siteDialog.confirm(
      `Смена ${shiftLabel} еще не закончилась.\n\nЕсли завершить ее сейчас, отметка закроется сразу и действие нельзя будет отменить.`,
      {
        title: 'Подтверждение завершения смены',
        confirmText: 'Да, завершить',
        cancelText: 'Отмена'
      }
    );
  }

  async finishAttendance(shift: Shift): Promise<void> {
    if (!shift._id) {
      this.setAttendanceFeedback('Не удалось определить смену', 'error');
      return;
    }

    const confirmed = await this.confirmFinishAttendance(shift);
    if (!confirmed) {
      return;
    }

    this.attendanceLoadingShiftId = shift._id;
    this.attendanceService.finishAttendance(shift._id).subscribe({
      next: (response) => {
        this.setAttendanceRecord(response?.data?.attendance);
        this.now = new Date();
        this.setAttendanceFeedback('Смена завершена', 'success');
        this.attendanceLoadingShiftId = '';
      },
      error: (error: any) => {
        this.setAttendanceFeedback(
          error.error?.message || 'Не удалось завершить смену',
          'error'
        );
        this.attendanceLoadingShiftId = '';
      }
    });
  }

  private setAttendanceFeedback(message: string, type: 'success' | 'error') {
    this.attendanceFeedback = message;
    this.attendanceFeedbackType = type;
  }

  private extractShiftsArray(response: any): ApiShift[] {
    if (Array.isArray(response)) {
      return response;
    }

    if (response?.data && Array.isArray(response.data.shifts)) {
      return response.data.shifts;
    }

    if (Array.isArray(response?.shifts)) {
      return response.shifts;
    }

    if (Array.isArray(response?.data)) {
      return response.data;
    }

    return [];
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
    attendances.forEach((attendance) => this.setAttendanceRecord(attendance));
  }

  private setAttendanceRecord(attendance: AttendanceRecord | null | undefined) {
    if (!attendance?.shiftId) {
      return;
    }

    this.attendanceByShiftId.set(attendance.shiftId, attendance);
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

  private getAttendanceRecord(shift: Shift): AttendanceRecord | null {
    return this.attendanceByShiftId.get(shift._id) || null;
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

  private getAttendanceState(shift: Shift): ShiftAttendanceState {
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

  canStartAttendance(shift: Shift): boolean {
    return this.getAttendanceState(shift) === 'available';
  }

  canFinishAttendance(shift: Shift): boolean {
    const attendance = this.getAttendanceRecord(shift);
    if (!attendance || attendance.status !== 'active') {
      return false;
    }

    const window = this.getShiftWindow(shift, attendance);
    if (!window) {
      return false;
    }

    return this.now.getTime() <= this.getFinishDeadline(window.endAt).getTime();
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
        return 'Можно отметить начало смены';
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

  getShiftLabel(type: string): string {
    const labels: { [key: string]: string } = {
      work: 'Смена бариста',
      barista: 'Смена бариста',
      manager: 'Смена менеджера'
    };
    return labels[type] || 'Смена';
  }

  calculateHours(startTime: string, endTime: string): number {
    const startParts = this.parseTimeString(startTime);
    const endParts = this.parseTimeString(endTime);
    if (!startParts || !endParts) {
      return 0;
    }

    let startMinutes = startParts.hours * 60 + startParts.minutes;
    let endMinutes = endParts.hours * 60 + endParts.minutes;
    if (endMinutes < startMinutes) {
      endMinutes += 24 * 60;
    }

    return Number(((endMinutes - startMinutes) / 60).toFixed(2));
  }

  addSplitSlot(dayIndex: number) {
    const day = this.preferencesDays[dayIndex];
    if (!day) {
      return;
    }

    day.slots = [{
      startTime: this.coffeeShopOpenTime,
      endTime: this.coffeeShopCloseTime
    }];
  }

  removeSplitSlot(dayIndex: number, slotIndex: number) {
    const day = this.preferencesDays[dayIndex];
    if (!day || slotIndex < 0 || slotIndex >= day.slots.length) {
      return;
    }

    day.slots.splice(slotIndex, 1);
  }

  setDayPreference(dayIndex: number, preset: 'morning' | 'evening' | 'custom') {
    const day = this.preferencesDays[dayIndex];
    if (!day) {
      return;
    }

    if (preset === 'morning') {
      day.slots = [{
        startTime: this.coffeeShopOpenTime,
        endTime: '15:00'
      }];
      return;
    }

    if (preset === 'evening') {
      day.slots = [{
        startTime: '15:00',
        endTime: this.coffeeShopCloseTime
      }];
      return;
    }

    day.slots = [{
      startTime: this.coffeeShopOpenTime,
      endTime: this.coffeeShopCloseTime
    }];
  }

  clearDayPreference(dayIndex: number) {
    const day = this.preferencesDays[dayIndex];
    if (!day) {
      return;
    }
    day.slots = [];
  }

  hasDayPreference(dayIndex: number): boolean {
    return Boolean(this.preferencesDays[dayIndex]?.slots?.length);
  }

  getSubmittedWishesForDate(date: string): SubmittedWishInfo[] {
    return this.submittedWishesByDate.get(date) || [];
  }

  getWishStatusLabel(status: SubmittedWishInfo['status']): string {
    switch (status) {
      case 'approved':
        return 'Одобрено';
      case 'rejected':
        return 'Отклонено';
      case 'pending':
      default:
        return 'На рассмотрении';
    }
  }

  getWishStatusClass(status: SubmittedWishInfo['status']): string {
    return `wish-status_${status}`;
  }

  // Методы управления временем в пожеланиях
  incrementStartTime(dayIndex: number, slotIndex: number) {
    const slot = this.preferencesDays[dayIndex]?.slots[slotIndex];
    if (!slot) {
      return;
    }
    const time = slot.startTime.split(':').map(Number);
    let [h, m] = time;
    m += 30;
    if (m >= 60) { m = 0; h = (h + 1) % 24; }
    slot.startTime = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  decrementStartTime(dayIndex: number, slotIndex: number) {
    const slot = this.preferencesDays[dayIndex]?.slots[slotIndex];
    if (!slot) {
      return;
    }
    const time = slot.startTime.split(':').map(Number);
    let [h, m] = time;
    m -= 30;
    if (m < 0) { m = 30; h = (h - 1 + 24) % 24; }
    slot.startTime = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  incrementEndTime(dayIndex: number, slotIndex: number) {
    const slot = this.preferencesDays[dayIndex]?.slots[slotIndex];
    if (!slot) {
      return;
    }
    const time = slot.endTime.split(':').map(Number);
    let [h, m] = time;
    m += 30;
    if (m >= 60) { m = 0; h = (h + 1) % 24; }
    slot.endTime = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  decrementEndTime(dayIndex: number, slotIndex: number) {
    const slot = this.preferencesDays[dayIndex]?.slots[slotIndex];
    if (!slot) {
      return;
    }
    const time = slot.endTime.split(':').map(Number);
    let [h, m] = time;
    m -= 30;
    if (m < 0) { m = 30; h = (h - 1 + 24) % 24; }
    slot.endTime = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  canAddSplitSlot(dayIndex: number): boolean {
    const day = this.preferencesDays[dayIndex];
    return Boolean(day && day.slots.length === 0);
  }

  private validatePreferences(): string {
    const selectedPreferences = this.preferencesDays.filter((pref) => pref.slots.length > 0);
    if (selectedPreferences.length === 0) {
      return 'Выберите хотя бы один день и укажите пожелание';
    }

    for (const pref of selectedPreferences) {
      const ranges = pref.slots.map((slot) => ({
        ...slot,
        startMinutes: this.timeToMinutes(slot.startTime),
        endMinutes: this.timeToMinutes(slot.endTime)
      }));

      for (const range of ranges) {
        if (range.startMinutes === null || range.endMinutes === null) {
          return `${pref.day}: некорректный формат времени`;
        }
        if (range.startMinutes >= range.endMinutes) {
          return `${pref.day}: время начала должно быть раньше времени окончания`;
        }
      }

    }

    return '';
  }

  private timeToMinutes(timeValue: string): number | null {
    const parts = this.parseTimeString(timeValue);
    if (!parts) {
      return null;
    }

    return parts.hours * 60 + parts.minutes;
  }

  async exportSchedule(): Promise<void> {
    await this.siteDialog.alert('Функция экспорта в разработке');
  }
}
