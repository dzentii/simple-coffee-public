import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { UserService, User, UserCreate, UserUpdate } from '../../../../services/user.service';
import { AuthService } from '../../../../services/auth.service';
import { CoffeeShopService, CoffeeShop as ICoffeeShop } from '../../../../services/coffee-shop.service';
import { FormsModule } from '@angular/forms';
import { LegacyLayoutComponent } from '../../layout/legacy-layout.component';
import { BackdropCloseGuardDirective } from '../../../../shared/directives/backdrop-close-guard.directive';
import { SiteDialogService } from '../../../../shared/services/site-dialog.service';


@Component({
  selector: 'app-employees',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, FormsModule, LegacyLayoutComponent, BackdropCloseGuardDirective],
  templateUrl: './employees.component.html',
  styleUrls: ['./employees.component.scss']
})
export class EmployeesComponent implements OnInit {
  private readonly siteDialog = inject(SiteDialogService);
  users: User[] = [];
  coffeeShops: ICoffeeShop[] = [];
  currentUser: any = null;
  
  // Пагинация
  currentPage = 1;
  totalPages = 1;
  limit = 100;
  total = 0;

  // Фильтры
  selectedCoffeeShop: string = 'Все кофейни';
  selectedCoffeeShopId: string = '';
  showCoffeeShopFilter = false;
  
  // Модальное окно
  showModal = false;
  isEditMode = false;
  editingUserId: string | null = null;
  
  // Форма
  userForm: FormGroup;
  
  // Для твоего HTML
  formStep = 1;
  showRoleDropdown = false;
  showShopDropdown = false;
  formData = {
    role: 'Бариста',
    name: '',
    coffeeShop: 'Выберите кофейню',
    hourlyRate: '',
    password: '',
    login: ''
  };
  
  loading = false;
  error: string | null = null;
  updatingCoffeeShopUserIds = new Set<string>();

  constructor(
    private userService: UserService,
    private authService: AuthService,
    private coffeeShopService: CoffeeShopService,
    private fb: FormBuilder
  ) {
    this.userForm = this.fb.group({
      email: ['', [Validators.required, Validators.email]],
      password: ['', [Validators.required, Validators.minLength(6)]],
      fullName: ['', Validators.required],
      role: ['barista', Validators.required],
      coffeeShop: ['', Validators.required],
      hourlyRate: [0, [Validators.required, Validators.min(0)]]
    });
  }

  ngOnInit(): void {
    this.loadCurrentUser();
  }

  loadCurrentUser(): void {
    // Получаем текущего пользователя из сервиса
    this.authService.getCurrentUser().subscribe({
      next: (user: any) => {
        this.currentUser = user;
        if (user?.role === 'admin') {
          this.showCoffeeShopFilter = true;
          this.loadCoffeeShops();
          this.loadUsers();
          return;
        }

        if (user?.role === 'supervisor') {
          this.showCoffeeShopFilter = false;
          this.loadSupervisorTeamMembers();
          return;
        }

        this.error = 'Недостаточно прав для просмотра страницы сотрудников';
      },
      error: (err: any) => {
        console.error('Ошибка загрузки текущего пользователя:', err);
        this.error = 'Не удалось определить текущего пользователя';
      }
    });
  }

  loadCoffeeShops(): void {
    this.coffeeShopService.getCoffeeShops({ page: 1, limit: 500 }).subscribe({
      next: (response: any) => {
        console.log('Coffee shops response:', response); // Для отладки
        
        // Извлекаем массив из разных возможных структур
        if (Array.isArray(response)) {
          this.coffeeShops = response;
        } else if (response?.data?.coffeeShops && Array.isArray(response.data.coffeeShops)) {
          // Твой случай: {success: true, data: {coffeeShops: [...], pagination: {...}}}
          this.coffeeShops = response.data.coffeeShops;
        } else if (response?.coffeeShops && Array.isArray(response.coffeeShops)) {
          this.coffeeShops = response.coffeeShops;
        } else if (response?.data && Array.isArray(response.data)) {
          this.coffeeShops = response.data;
        } else {
          console.error('Unexpected response format:', response);
          this.coffeeShops = [];
        }
        
        console.log('Parsed coffee shops:', this.coffeeShops);
      },
      error: (err: any) => {
        console.error('Ошибка загрузки кофеен:', err);
        this.error = 'Не удалось загрузить список кофеен';
        this.coffeeShops = [];
      }
    });
  }

  private getCurrentUserCoffeeShopId(): string {
    const coffeeShop = this.currentUser?.coffeeShop;

    if (typeof coffeeShop === 'string') {
      return coffeeShop;
    }

    if (coffeeShop && typeof coffeeShop === 'object') {
      return String((coffeeShop as any)?._id || (coffeeShop as any)?.id || '');
    }

    return '';
  }

  private getCurrentUserCoffeeShopName(): string {
    const coffeeShop = this.currentUser?.coffeeShop;

    if (coffeeShop && typeof coffeeShop === 'object') {
      return String((coffeeShop as any)?.name || (coffeeShop as any)?.address || '');
    }

    return '';
  }

  private normalizeTeamMemberRole(role: unknown): User['role'] {
    if (role === 'manager' || role === 'supervisor' || role === 'admin') {
      return role;
    }

    return 'barista';
  }

  private loadSupervisorTeamMembers(): void {
    const coffeeShopId = this.getCurrentUserCoffeeShopId();

    if (!coffeeShopId) {
      this.error = 'Для этого пользователя не указана кофейня';
      this.loading = false;
      return;
    }

    this.loading = true;
    this.error = null;

    this.coffeeShopService.getTeamMembers(coffeeShopId).subscribe({
      next: (response: any) => {
        const teamMembersRaw = Array.isArray(response?.data?.teamMembers)
          ? response.data.teamMembers
          : Array.isArray(response?.teamMembers)
            ? response.teamMembers
            : [];

        const coffeeShop = response?.data?.coffeeShop ?? null;
        const shopId = String(coffeeShop?.id || coffeeShop?._id || coffeeShopId || '');
        const shopName = String(coffeeShop?.name || this.getCurrentUserCoffeeShopName() || 'Кофейня');
        const shopAddress = String(coffeeShop?.address || '');

        this.coffeeShops = shopId ? [{
          _id: shopId,
          name: shopName,
          address: shopAddress,
          phone: '',
          manager: null,
          openTime: '',
          closeTime: '',
          timezone: 'Asia/Yekaterinburg',
          attendanceAllowedIps: [],
          maxBaristasPerShift: 1,
          isActive: true,
          createdAt: '',
          updatedAt: ''
        } as ICoffeeShop] : [];

        this.selectedCoffeeShop = 'Все кофейни';
        this.selectedCoffeeShopId = '';
        this.users = teamMembersRaw
          .map((member: any) => ({
            _id: String(member?._id || member?.id || ''),
            email: '',
            fullName: String(member?.fullName || 'Сотрудник'),
            role: this.normalizeTeamMemberRole(member?.role),
            coffeeShop: String(member?.coffeeShop || shopId || coffeeShopId || ''),
            hourlyRate: Number(member?.hourlyRate || 0),
            isActive: Boolean(member?.isActive)
          } as User))
          .filter((member: User) => Boolean(member._id));

        this.total = this.users.length;
        this.totalPages = 1;
        this.currentPage = 1;
        this.loading = false;
      },
      error: (err: any) => {
        console.error('Ошибка загрузки команды кофейни:', err);
        this.error = 'Не удалось загрузить сотрудников вашей кофейни';
        this.users = [];
        this.total = 0;
        this.totalPages = 1;
        this.loading = false;
      }
    });
  }

  loadUsers(): void {
    if (this.currentUser?.role !== 'admin') {
      return;
    }

    this.loading = true;
    this.error = null;

    const params: any = {
      page: this.currentPage,
      limit: this.limit
    };

    if (this.selectedCoffeeShopId) {
      params.coffeeShop = this.selectedCoffeeShopId;
    }

    console.log('Loading users with params:', params);

    this.userService.getUsers(params).subscribe({
      next: (response: any) => {
        console.log('Users response:', response);
        
        // Извлекаем пользователей из разных форматов ответа
        if (response.data?.users) {
          this.users = response.data.users;
          this.total = response.data.pagination?.total || response.total || 0;
          this.totalPages = response.data.pagination?.totalPages || response.totalPages || 1;
        } else if (response.users) {
          this.users = response.users;
          this.total = response.total || 0;
          this.totalPages = response.totalPages || 1;
        } else {
          this.users = [];
          this.total = 0;
          this.totalPages = 1;
        }

        if (this.totalPages > 0 && this.currentPage > this.totalPages) {
          this.currentPage = this.totalPages;
          this.loadUsers();
          return;
        }
        
        this.loading = false;
        console.log('Loaded users:', this.users);
      },
      error: (err: any) => {
        this.error = 'Ошибка загрузки пользователей';
        this.loading = false;
        console.error('Error loading users:', err);
      }
    });
  }

  onFilterChange(): void {
    this.currentPage = 1;
    this.loadUsers();
  }

  openCreateModal(): void {
    this.isEditMode = false;
    this.editingUserId = null;
    this.userForm.reset({
      role: 'barista',
      hourlyRate: 0
    });
    this.userForm.get('password')?.setValidators([Validators.required, Validators.minLength(6)]);
    this.userForm.get('password')?.updateValueAndValidity();
    this.showModal = true;
  }

  openEditModal(user: User): void {
    if (!this.canEdit()) {
      return;
    }
    this.isEditMode = true;
    this.editingUserId = user._id;
    this.formStep = 1;
    
    // Заполняем форму данными пользователя
    this.formData = {
      role: this.getRoleName(user.role),
      name: user.fullName,
      coffeeShop: this.getCoffeeShopName(user.coffeeShop),
      hourlyRate: user.hourlyRate.toString(),
      password: '', // Пароль пустой при редактировании
      login: user.email
    };
    
    this.showModal = true;
    console.log('Editing user:', user, 'Form data:', this.formData);
  }

    closeModal(): void {
    this.showModal = false;
    this.editingUserId = null;
    this.error = null;
    this.showRoleDropdown = false;
    this.showShopDropdown = false;
    this.formData = {
      role: 'Бариста',
      name: '',
      coffeeShop: 'Выберите кофейню',
      hourlyRate: '',
      password: '',
      login: ''
    };
    } 
  onSubmit(): void {
    if (!this.canEdit()) {
      return;
    }

    if (this.userForm.invalid) {
      this.markFormGroupTouched(this.userForm);
      return;
    }

    this.loading = true;
    this.error = null;

    if (this.isEditMode && this.editingUserId) {
      const updateData: UserUpdate = { ...this.userForm.value };
      
      if (!updateData.password) {
        delete updateData.password;
      }

      this.userService.updateUser(this.editingUserId, updateData).subscribe({
        next: () => {
          this.closeModal();
          this.loadUsers();
          this.loading = false;
        },
        error: (err: any) => {
          this.error = err.error?.message || 'Ошибка обновления пользователя';
          this.loading = false;
          console.error(err);
        }
      });
    } else {
      const createData: UserCreate = this.userForm.value;
      
      this.userService.createUser(createData).subscribe({
        next: () => {
          this.closeModal();
          this.loadUsers();
          this.loading = false;
        },
        error: (err: any) => {
          this.error = err.error?.message || 'Ошибка создания пользователя';
          this.loading = false;
          console.error(err);
        }
      });
    }
  }

  async deleteUser(user: User): Promise<void> {
    if (!this.canDelete()) {
      return;
    }
    const confirmed = await this.siteDialog.confirm(
      `Вы уверены, что хотите деактивировать пользователя ${user.fullName}?`
    );
    if (!confirmed) {
      return;
    }

    this.loading = true;
    this.userService.deleteUser(user._id).subscribe({
      next: () => {
        this.loadUsers();
        this.loading = false;
      },
      error: (err: any) => {
        this.error = 'Ошибка удаления пользователя';
        this.loading = false;
        console.error(err);
      }
    });
  }

  activateUser(user: User): void {
    if (!this.canDelete()) {
      return;
    }
    this.loading = true;
    this.userService.activateUser(user._id).subscribe({
      next: () => {
        this.loadUsers();
        this.loading = false;
      },
      error: (err: any) => {
        this.error = 'Ошибка активации пользователя';
        this.loading = false;
        console.error(err);
      }
    });
  }

  getRoleName(role: string): string {
    const roleNames: { [key: string]: string } = {
      barista: 'Бариста',
      manager: 'Менеджер',
      supervisor: 'Управляющий',
      admin: 'Администратор'
    };
    return roleNames[role] || role;
  }

  getCoffeeShopName(coffeeShopId: string | any): string {
    // Если пришел объект (бэкенд вернул populate), берем name напрямую
    if (typeof coffeeShopId === 'object' && coffeeShopId !== null) {
      return coffeeShopId.name || 'Не указано';
    }
    
    // Если пришел ID, ищем в списке
    const shop = this.coffeeShops.find(s => s._id === coffeeShopId || (s as any).id === coffeeShopId);
    return shop ? shop.name : 'Не указано';
  }

  getCoffeeShopId(coffeeShop: string | any): string {
    if (!coffeeShop) {
      return '';
    }

    if (typeof coffeeShop === 'string') {
      return coffeeShop;
    }

    return String((coffeeShop as any)?._id || (coffeeShop as any)?.id || '');
  }

  isCoffeeShopUpdating(userId: string): boolean {
    return this.updatingCoffeeShopUserIds.has(userId);
  }

  updateEmployeeCoffeeShop(employee: User, newCoffeeShopId: string): void {
    if (!this.canEdit() || !newCoffeeShopId) {
      return;
    }

    const currentCoffeeShopId = this.getCoffeeShopId(employee.coffeeShop);
    if (currentCoffeeShopId === newCoffeeShopId || this.isCoffeeShopUpdating(employee._id)) {
      return;
    }

    this.updatingCoffeeShopUserIds.add(employee._id);
    this.error = null;

    this.userService.updateUser(employee._id, { coffeeShop: newCoffeeShopId }).subscribe({
      next: () => {
        this.loadUsers();
        this.updatingCoffeeShopUserIds.delete(employee._id);
      },
      error: (err: any) => {
        console.error('Ошибка обновления кофейни сотрудника:', err);
        this.error = err.error?.message || 'Не удалось обновить кофейню сотрудника';
        this.updatingCoffeeShopUserIds.delete(employee._id);
      }
    });
  }

  canEdit(): boolean {
    return this.currentUser?.role === 'admin';
  }

  canDelete(): boolean {
    return this.currentUser?.role === 'admin';
  }

  // Методы для твоего HTML
  get employees() {
    // Добавляем поле name для совместимости с твоим HTML
    if (!this.users || !Array.isArray(this.users)) {
      return [];
    }
    return this.users.map(user => ({
      ...user,
      name: user.fullName
    }));
  }

  get filteredEmployees() {
    return this.employees;
  }

  get pageSubtitle(): string {
    return this.currentUser?.role === 'admin'
      ? 'Управление всей сетью кофеен'
      : 'Сотрудники вашей кофейни';
  }

  openAddModal(): void {
  if (!this.canEdit()) {
    return;
  }
  this.isEditMode = false;
  this.editingUserId = null;
  this.formData = {
    role: 'Бариста',
    name: '',
    coffeeShop: 'Выберите кофейню',
    hourlyRate: '',
    password: '',
    login: ''
  };
  this.showModal = true;
  this.showRoleDropdown = false;
  this.showShopDropdown = false;
}

  selectCoffeeShop(shop: string): void {
    this.selectedCoffeeShop = shop;
    this.selectedCoffeeShopId = shop === 'Все кофейни'
      ? ''
      : (this.coffeeShops.find(item => item.name === shop)?._id || '');
    this.showCoffeeShopFilter = false;
    this.currentPage = 1;
    this.loadUsers();
  }

  selectRole(role: string): void {
    this.formData.role = role;
    this.showRoleDropdown = false;
  }

  private mapFormRoleToBackendRole(role: string): 'barista' | 'manager' | 'supervisor' | 'admin' {
    if (role === 'Управляющий') {
      return 'supervisor';
    }

    if (role === 'Менеджер') {
      return 'manager';
    }

    if (role === 'Администратор') {
      return 'admin';
    }

    return 'barista';
  }

  selectShop(shop: string): void {
    this.formData.coffeeShop = shop;
    this.showShopDropdown = false;
  }

  editEmployee(employee: User): void {
    if (!this.canEdit()) {
      return;
    }
    this.openEditModal(employee);
  }

  deleteEmployee(employee: User): void {
    if (!this.canDelete()) {
      return;
    }
    this.deleteUser(employee);
  }

  nextStep(): void {
    if (this.formStep < 6) {
      this.formStep++;
    } else {
      // Последний шаг - создаем пользователя
      this.submitForm();
    }
  }

    isFormValid(): boolean {
    // Базовая валидация
    const hasName = !!this.formData.name && this.formData.name.length >= 2;
    const hasShop = this.formData.coffeeShop !== 'Выберите кофейню';
    const hasRate = !!this.formData.hourlyRate && parseFloat(this.formData.hourlyRate) > 0;
    const emailValue = this.formData.login.trim();
    const hasEmail = this.isEditMode
      ? !emailValue || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailValue)
      : !!emailValue && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailValue);
    
    // При редактировании пароль необязателен
    const hasValidPassword = this.isEditMode 
      ? (!this.formData.password || this.formData.password.length >= 6)
      : (!!this.formData.password && this.formData.password.length >= 6);
    
    return hasName && hasShop && hasRate && hasEmail && hasValidPassword;
  }

  submitForm(): void {
    if (!this.canEdit()) {
      return;
    }

    console.log('submitForm called, formData:', this.formData, 'isEditMode:', this.isEditMode, 'editingUserId:', this.editingUserId);
    
    // Проверяем что coffeeShops это массив
    if (!Array.isArray(this.coffeeShops) || this.coffeeShops.length === 0) {
      this.error = 'Список кофеен не загружен. Попробуйте перезагрузить страницу.';
      console.error('coffeeShops is not an array:', this.coffeeShops);
      return;
    }

    console.log('Available coffee shops:', this.coffeeShops);
    console.log('Looking for:', this.formData.coffeeShop);

    // Находим ID выбранной кофейни по точному совпадению имени
    const coffeeShop = this.coffeeShops.find(shop => 
      shop.name === this.formData.coffeeShop
    );

    console.log('Found coffee shop:', coffeeShop);

    if (!coffeeShop) {
      this.error = 'Выберите кофейню из списка';
      return;
    }

    // РЕДАКТИРОВАНИЕ
    if (this.isEditMode && this.editingUserId) {
      const updateData: UserUpdate = {
        email: this.formData.login,
        fullName: this.formData.name,
        role: this.mapFormRoleToBackendRole(this.formData.role),
        coffeeShop: coffeeShop._id,
        hourlyRate: parseFloat(this.formData.hourlyRate)
      };

      // Добавляем пароль только если он заполнен
      if (this.formData.password && this.formData.password.length >= 6) {
        updateData.password = this.formData.password;
      }

      console.log('Updating user with data:', updateData);

      this.loading = true;
      this.userService.updateUser(this.editingUserId, updateData).subscribe({
        next: (user) => {
          console.log('User updated successfully:', user);
          this.closeModal();
          this.loadUsers();
          this.loading = false;
        },
        error: (err: any) => {
          console.error('Error updating user:', err);
          this.error = err.error?.message || 'Ошибка обновления пользователя';
          this.loading = false;
        }
      });
      return;
    }

    // СОЗДАНИЕ
    const createData: UserCreate = {
      email: this.formData.login,
      password: this.formData.password,
      fullName: this.formData.name,
      role: this.mapFormRoleToBackendRole(this.formData.role),
      coffeeShop: coffeeShop._id,
      hourlyRate: parseFloat(this.formData.hourlyRate)
    };

    console.log('Creating user with data:', createData);

    this.loading = true;
    this.userService.createUser(createData).subscribe({
      next: (user) => {
        console.log('User created successfully:', user);
        this.closeModal();
        this.loadUsers();
        this.loading = false;
      },
      error: (err: any) => {
        console.error('Error creating user:', err);
        console.error('Error details:', {
          status: err.status,
          statusText: err.statusText,
          message: err.error?.message,
          errors: err.error?.errors,
          fullError: err.error
        });
        this.error = err.error?.message || err.error?.error || 'Ошибка создания пользователя';
        this.loading = false;
      }
    });
  }

  changePage(page: number): void {
    if (page < 1 || page > this.totalPages) return;
    this.currentPage = page;
    this.loadUsers();
  }

  private markFormGroupTouched(formGroup: FormGroup): void {
    Object.keys(formGroup.controls).forEach(key => {
      const control = formGroup.get(key);
      control?.markAsTouched();
    });
  }

  getPageNumbers(): number[] {
    const pages: number[] = [];
    const maxVisible = 5;
    let start = Math.max(1, this.currentPage - Math.floor(maxVisible / 2));
    let end = Math.min(this.totalPages, start + maxVisible - 1);
    
    if (end - start < maxVisible - 1) {
      start = Math.max(1, end - maxVisible + 1);
    }
    
    for (let i = start; i <= end; i++) {
      pages.push(i);
    }
    
    return pages;
  }
}
