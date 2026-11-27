// src/app/components/schedule/employee/employee-requests.component.ts
import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { WishService, Wish } from '../../../services/wish.service';
import { AuthService } from '../../../services/auth.service';
import { CoffeeShop, CoffeeShopService } from '../../../services/coffee-shop.service';
import { LegacyLayoutComponent } from '../layout/legacy-layout.component';
import { BackdropCloseGuardDirective } from '../../../shared/directives/backdrop-close-guard.directive';
import { ShiftService, Shift } from '../../../services/shift.service';
import { SiteDialogService } from '../../../shared/services/site-dialog.service';
import { validateScheduleCreationWindow, ScheduleCreationCoffeeShop } from '../../../utils/schedule-creation-validation';

interface WishUI {
  id: string;
  employeeName: string;
  type: string;
  typeLabel: string;
  date: string;
  dateFormatted: string;
  swapWithName?: string;
  comment: string;
  status: 'pending' | 'approved' | 'rejected';
  statusLabel: string;
  statusClass: string;
  managerResponse?: string;
}

interface NewWishForm {
  type: 'work' | 'swap';
  date: string;
  startTime: string;
  endTime: string;
  comment: string;
  swapWithUser?: string;
  shiftId?: string;
}

interface ShiftOption {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  label: string;
}

@Component({
  selector: 'app-employee-requests',
  standalone: true,
  imports: [CommonModule, FormsModule, LegacyLayoutComponent, BackdropCloseGuardDirective],
  templateUrl: './employee-requests.component.html',
  styleUrls: ['./employee-requests.component.scss']
})
export class EmployeeRequestsComponent implements OnInit {
  private wishService = inject(WishService);
  private authService = inject(AuthService);
  private shiftService = inject(ShiftService);
  private coffeeShopService = inject(CoffeeShopService);
  private siteDialog = inject(SiteDialogService);

  isLoading = false;
  errorMessage = '';
  showNewRequestModal = false;
  isSubmitting = false;

  activeRequests: WishUI[] = [];
  requestHistory: WishUI[] = [];
  wishes: Wish[] = [];

  newRequest: NewWishForm = {
    type: 'work',
    date: '',
    startTime: '08:00',
    endTime: '16:00',
    comment: ''
  };

  currentUser: any = null;
  currentCoffeeShopDetails: ScheduleCreationCoffeeShop | null = null;
  selectedMonth = new Date();
  calendarDays: any[] = [];
  availableSwapShifts: ShiftOption[] = [];

  ngOnInit() {
    this.currentUser = this.authService.getCurrentUserValue();
    console.log('Current user:', this.currentUser);
    
    if (!this.currentUser) {
      this.errorMessage = 'Пользователь не авторизован';
      return;
    }

    if (typeof this.currentUser.coffeeShop === 'object' && this.currentUser.coffeeShop) {
      const shop: any = this.currentUser.coffeeShop;
      this.currentCoffeeShopDetails = {
        name: shop.name || shop.address || 'Кофейня',
        openTime: shop.openTime,
        closeTime: shop.closeTime,
        timezone: shop.timezone
      };
    }

    const coffeeShopId = this.getCurrentCoffeeShopId();
    if (coffeeShopId && !this.currentCoffeeShopDetails) {
      this.loadCoffeeShopDetails(coffeeShopId);
    }

    this.loadWishes();
  }

  private getCurrentCoffeeShopId(): string {
    if (!this.currentUser) {
      return '';
    }

    if (typeof this.currentUser.coffeeShop === 'string') {
      return this.currentUser.coffeeShop;
    }

    return String(this.currentUser.coffeeShop?._id || this.currentUser.coffeeShop?.id || '');
  }

  private loadCoffeeShopDetails(coffeeShopId: string): void {
    this.coffeeShopService.getCoffeeShopById(coffeeShopId).subscribe({
      next: (shop: CoffeeShop) => {
        this.currentCoffeeShopDetails = {
          name: shop.name || shop.address || 'Кофейня',
          openTime: shop.openTime,
          closeTime: shop.closeTime,
          timezone: shop.timezone
        };
      },
      error: (error: any) => {
        console.error('Не удалось загрузить кофейню для валидации:', error);
      }
    });
  }

  loadWishes() {
    this.isLoading = true;
    this.errorMessage = '';

    this.wishService.getWishes({ limit: 100 }).subscribe({
      next: (response: any) => {
        console.log('Wishes response:', response);
        console.log('Response structure:', {
          isArray: Array.isArray(response),
          hasData: !!response?.data,
          dataIsArray: Array.isArray(response?.data),
          hasDataWishes: !!response?.data?.wishes,
          dataWishesIsArray: Array.isArray(response?.data?.wishes)
        });

        let wishesArray: Wish[] = [];
        
        if (Array.isArray(response)) {
          wishesArray = response;
        } else if (response?.data?.wishes && Array.isArray(response.data.wishes)) {
          wishesArray = response.data.wishes;
        } else if (response?.data?.wish) {
          wishesArray = [response.data.wish];
        } else if (response?.wishes && Array.isArray(response.wishes)) {
          wishesArray = response.wishes;
        } else if (response?.data && Array.isArray(response.data)) {
          wishesArray = response.data;
        } else if (response?.wish) {
          wishesArray = [response.wish];
        }

        console.log('Wishes array:', wishesArray);
        console.log('Wishes array length:', wishesArray.length);

        // ИСПРАВЛЕНИЕ: используем id вместо _id
    const currentUserId = this.currentUser.id || this.currentUser._id;
        console.log('Current user ID:', currentUserId);
        console.log('Filtering wishes for user:', currentUserId);
        
        const myWishes = wishesArray.filter(w => {
          const wishUserId = typeof w.user === 'string' ? w.user : (w.user as any)?._id;
          console.log('Comparing wish user:', wishUserId, 'with current user:', currentUserId);
          return wishUserId === currentUserId;
        });

        console.log('My wishes after filter:', myWishes);
        console.log('My wishes count:', myWishes.length);

        this.wishes = myWishes;

        this.activeRequests = myWishes
          .filter(w => (w.status || 'pending') === 'pending')
          .map(w => this.mapWishToUI(w));

        this.requestHistory = myWishes
          .filter(w => (w.status || 'pending') !== 'pending')
          .map(w => this.mapWishToUI(w))
          .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

        console.log('Active requests:', this.activeRequests);
        console.log('Request history:', this.requestHistory);

        this.isLoading = false;
      },
      error: (error: any) => {
        console.error('Ошибка загрузки запросов:', error);
        this.errorMessage = 'Не удалось загрузить запросы';
        this.isLoading = false;
      }
    });
  }

  private mapWishToUI(wish: Wish): WishUI {
    const userName = typeof wish.user === 'string' 
      ? 'Вы' 
      : (wish.user as any)?.fullName || 'Вы';

    const swapWithName = wish.swapWithUser 
      ? (typeof wish.swapWithUser === 'string' 
          ? wish.swapWithUser 
          : (wish.swapWithUser as any)?.fullName || '')
      : undefined;

    return {
      id: wish._id,
      employeeName: userName,
      type: wish.type,
      typeLabel: this.getTypeLabel(wish.type),
      date: wish.date,
      dateFormatted: this.formatDate(new Date(wish.date)),
      swapWithName,
      comment: wish.comment || '',
      status: wish.status || 'pending',
      statusLabel: this.getStatusLabel(wish.status || 'pending'),
      statusClass: this.getStatusClass(wish.status || 'pending'),
      managerResponse: wish.managerComment
    };
  }

  private getTypeLabel(type: string): string {
    const labels: { [key: string]: string } = {
      'work': 'Смена',
      'swap': 'Замена смены'
    };
    return labels[type] || type;
  }

  private getStatusLabel(status: string): string {
    const labels: { [key: string]: string } = {
      'pending': 'На рассмотрении',
      'approved': 'Одобрено',
      'rejected': 'Отклонено'
    };
    return labels[status] || status;
  }

  private getStatusClass(status: string): string {
    const classes: { [key: string]: string } = {
      'pending': 'status-pending',
      'approved': 'status-approved',
      'rejected': 'status-rejected'
    };
    return classes[status] || '';
  }

  private formatDate(date: Date): string {
    const months = [
      'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
      'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'
    ];
    
    const days = ['Воскресенье', 'Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота'];
    
    const dayName = days[date.getDay()];
    const day = date.getDate();
    const month = months[date.getMonth()];
    
    return `${dayName}, ${day} ${month}`;
  }

  openNewRequestModal() {
    this.newRequest = {
      type: 'work',
      date: '',
      startTime: '08:00',
      endTime: '16:00',
      comment: ''
    };
    
    this.selectedMonth = new Date();
    this.generateCalendar();
    this.availableSwapShifts = [];
    this.showNewRequestModal = true;
  }

  closeModal() {
    this.showNewRequestModal = false;
    this.errorMessage = '';
  }

  generateCalendar() {
    const year = this.selectedMonth.getFullYear();
    const month = this.selectedMonth.getMonth();
    
    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);
    
    const startDate = new Date(firstDay);
    const dayOfWeek = startDate.getDay();
    const diff = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    startDate.setDate(startDate.getDate() + diff);
    
    this.calendarDays = [];
    
    for (let week = 0; week < 5; week++) {
      for (let day = 0; day < 7; day++) {
        const currentDate = new Date(startDate);
        currentDate.setDate(startDate.getDate() + week * 7 + day);
        
        this.calendarDays.push({
          date: currentDate,
          dateString: this.formatDateString(currentDate),
          dayNumber: currentDate.getDate(),
          isCurrentMonth: currentDate.getMonth() === month,
          isSelected: this.newRequest.date === this.formatDateString(currentDate)
        });
      }
    }
  }

  private formatDateString(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  selectDate(day: any) {
    if (!day.isCurrentMonth) return;
    
    this.newRequest.date = day.dateString;
    this.newRequest.shiftId = undefined;
    if (this.newRequest.type === 'swap') {
      this.loadAvailableSwapShifts(day.dateString);
    }
    this.generateCalendar();
  }

  previousMonth() {
    this.selectedMonth = new Date(this.selectedMonth.getFullYear(), this.selectedMonth.getMonth() - 1, 1);
    this.generateCalendar();
  }

  nextMonth() {
    this.selectedMonth = new Date(this.selectedMonth.getFullYear(), this.selectedMonth.getMonth() + 1, 1);
    this.generateCalendar();
  }

  getMonthYearDisplay(): string {
    const months = [
      'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
      'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'
    ];
    
    return `${months[this.selectedMonth.getMonth()]} ${this.selectedMonth.getFullYear()}`;
  }

  submitRequest() {
    if (!this.newRequest.type) {
      this.errorMessage = 'Выберите тип запроса';
      return;
    }

    if (!this.newRequest.date) {
      this.errorMessage = 'Выберите дату';
      return;
    }

    const selectedDate = new Date(this.newRequest.date);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    if (selectedDate < today) {
      this.errorMessage = 'Нельзя создать запрос на прошедшую дату';
      return;
    }

    if (this.shouldShowTimeFields() && this.isPastDateTime(this.newRequest.date, this.newRequest.startTime)) {
      this.errorMessage = 'Нельзя создать запрос на уже прошедшее время';
      return;
    }

    if (this.newRequest.type === 'swap') {
      if (!this.newRequest.shiftId) {
        this.errorMessage = 'Выберите конкретную смену для замены';
        return;
      }

      const selectedShift = this.availableSwapShifts.find((shift) => shift.id === this.newRequest.shiftId);
      if (!selectedShift) {
        this.errorMessage = 'Выбранная смена недоступна';
        return;
      }

      const startMinutes = this.timeToMinutes(this.newRequest.startTime);
      const endMinutes = this.timeToMinutes(this.newRequest.endTime);
      const shiftStartMinutes = this.timeToMinutes(selectedShift.startTime);
      const shiftEndMinutes = this.timeToMinutes(selectedShift.endTime);

      if (
        startMinutes === null ||
        endMinutes === null ||
        shiftStartMinutes === null ||
        shiftEndMinutes === null
      ) {
        this.errorMessage = 'Некорректный формат времени';
        return;
      }

      if (startMinutes >= endMinutes) {
        this.errorMessage = 'Время начала должно быть раньше времени окончания';
        return;
      }

      if (startMinutes < shiftStartMinutes || endMinutes > shiftEndMinutes) {
        this.errorMessage = `Время должно быть в диапазоне выбранной смены (${selectedShift.startTime} - ${selectedShift.endTime})`;
        return;
      }
    }

    const validationCoffeeShop = this.currentCoffeeShopDetails || (this.currentUser?.coffeeShop as any);

    const scheduleValidationError = validateScheduleCreationWindow({
      entityLabel: 'пожелание',
      date: this.newRequest.date,
      startTime: this.newRequest.startTime,
      endTime: this.newRequest.endTime,
      coffeeShop: validationCoffeeShop
    });
    if (scheduleValidationError) {
      this.errorMessage = scheduleValidationError;
      return;
    }

    this.isSubmitting = true;
    this.errorMessage = '';

    const wishData: any = {
      date: this.newRequest.date,
      type: this.newRequest.type,
      comment: this.newRequest.comment || undefined
    };

    if (this.newRequest.type === 'work' || this.newRequest.type === 'swap') {
      wishData.startTime = this.newRequest.startTime;
      wishData.endTime = this.newRequest.endTime;
    }

    if (this.newRequest.type === 'swap' && this.newRequest.shiftId) {
      wishData.shiftId = this.newRequest.shiftId;
    }

    console.log('Creating wish with data:', wishData);

    this.wishService.createWish(wishData).subscribe({
      next: (response: any) => {
        console.log('Wish created response:', response);
        console.log('Response structure:', {
          hasData: !!response?.data,
          hasWish: !!response?.wish,
          hasDataWish: !!response?.data?.wish
        });
        
        this.isSubmitting = false;
        this.closeModal();
        
        void this.siteDialog.alert('Запрос успешно отправлен! Вы получите уведомление о решении в течение 24 часов.');
        
        console.log('Reloading wishes after creation...');
        this.loadWishes();
      },
      error: (error: any) => {
        console.error('Ошибка создания запроса:', error);
        
        this.isSubmitting = false;
        
        const message = error?.error?.message || 'Не удалось отправить запрос';
        this.errorMessage = message;
      }
    });
  }

  shouldShowTimeFields(): boolean {
    return this.newRequest.type === 'work' || this.newRequest.type === 'swap';
  }

  onRequestTypeChange() {
    this.errorMessage = '';

    if (this.newRequest.type !== 'swap') {
      this.availableSwapShifts = [];
      this.newRequest.shiftId = undefined;
      return;
    }

    if (this.newRequest.date) {
      this.loadAvailableSwapShifts(this.newRequest.date);
    }
  }

  onSwapShiftSelected() {
    const selectedShift = this.availableSwapShifts.find((shift) => shift.id === this.newRequest.shiftId);
    if (!selectedShift) {
      return;
    }

    this.newRequest.startTime = selectedShift.startTime;
    this.newRequest.endTime = selectedShift.endTime;
  }

  private loadAvailableSwapShifts(date: string) {
    if (!this.currentUser) {
      this.availableSwapShifts = [];
      return;
    }

    const userId = this.currentUser.id || this.currentUser._id;
    if (!userId || !date) {
      this.availableSwapShifts = [];
      return;
    }

    this.shiftService.getShifts({
      user: userId,
      dateFrom: date,
      dateTo: date
    }).subscribe({
      next: (response: any) => {
        const shifts = this.extractShiftsArray(response)
          .filter((shift) => shift.startTime && shift.endTime)
          .map((shift) => this.toShiftOption(shift))
          .sort((a, b) => a.startTime.localeCompare(b.startTime));

        this.availableSwapShifts = shifts;

        if (!shifts.some((shift) => shift.id === this.newRequest.shiftId)) {
          this.newRequest.shiftId = shifts[0]?.id;
          this.onSwapShiftSelected();
        }
      },
      error: () => {
        this.availableSwapShifts = [];
      }
    });
  }

  private extractShiftsArray(response: any): Shift[] {
    if (Array.isArray(response)) {
      return response;
    }

    if (Array.isArray(response?.data?.shifts)) {
      return response.data.shifts;
    }

    if (Array.isArray(response?.shifts)) {
      return response.shifts;
    }

    return [];
  }

  private toShiftOption(shift: Shift): ShiftOption {
    const id = shift._id;
    const date = this.formatDateString(new Date(shift.date));
    const startTime = shift.startTime || '08:00';
    const endTime = shift.endTime || '16:00';
    const label = `${this.formatDate(new Date(date))} (${startTime} - ${endTime})`;

    return { id, date, startTime, endTime, label };
  }

  getSelectedSwapShift(): ShiftOption | null {
    return this.availableSwapShifts.find((shift) => shift.id === this.newRequest.shiftId) || null;
  }

  private timeToMinutes(time: string): number | null {
    const [hoursRaw, minutesRaw] = String(time || '').split(':').map(Number);
    if (!Number.isInteger(hoursRaw) || !Number.isInteger(minutesRaw)) {
      return null;
    }

    return hoursRaw * 60 + minutesRaw;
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

  getActiveRequestsCount(): number {
    return this.activeRequests.length;
  }

  debugAPI() {
    console.log('=== DEBUG API ===');
    console.log('Current user:', this.currentUser);
    console.log('Current user ID (id):', this.currentUser?.id);
    console.log('Current user ID (_id):', this.currentUser?._id);
    console.log('Using ID:', this.currentUser?.id || this.currentUser?._id);
    console.log('Active requests:', this.activeRequests);
    console.log('Request history:', this.requestHistory);
    console.log('Raw wishes:', this.wishes);
    
    this.wishService.getWishes({ limit: 100 }).subscribe({
      next: (response) => {
        console.log('=== Direct API Call ===');
        console.log('Response:', response);
        console.log('Response type:', typeof response);
        console.log('Is array?', Array.isArray(response));
        console.log('Response.data:', (response as any)?.data);
        console.log('Response.data.wishes:', (response as any)?.data?.wishes);
        console.log('Response.wishes:', (response as any)?.wishes);
        
        void this.siteDialog.alert('Проверьте консоль браузера для детальной информации (F12)');
      },
      error: (error) => {
        console.error('API Error:', error);
        void this.siteDialog.alert('Ошибка API - проверьте консоль');
      }
    });
  }
}
