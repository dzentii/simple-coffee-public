import { Injectable, inject, PLATFORM_ID } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { isPlatformBrowser } from '@angular/common';
import { Router } from '@angular/router';
import { BehaviorSubject, Observable, tap, catchError, of, map } from 'rxjs';
import { environment } from '../../environments/environment';
import { composeDisplayName } from '../utils/person-name';

export interface User {
  id?: string;
  _id?: string; // Для совместимости с MongoDB
  email: string;
  fullName: string;
  lastName?: string | null;
  firstName?: string | null;
  patronymic?: string | null;
  role: 'barista' | 'manager' | 'supervisor' | 'admin';
  coffeeShop?: any;
  hourlyRate?: number;
  isActive?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface AuthResponse {
  success: boolean;
  message?: string;
  data: {
    user: User;
    token: string;
    refreshToken: string;
  };
}

export interface LoginRequest {
  login: string;
  password: string;
}

export interface RegisterRequest {
  email: string;
  password: string;
  fullName: string;
}

@Injectable({
  providedIn: 'root'
})
export class AuthService {
  private http = inject(HttpClient);
  private router = inject(Router);
  private platformId = inject(PLATFORM_ID);
  private readonly isBrowser = isPlatformBrowser(this.platformId);
  
  private apiUrl = `${environment.apiUrl}/auth`;
  
  private currentUserSubject = new BehaviorSubject<User | null>(null);
  public currentUser$ = this.currentUserSubject.asObservable();
  
  private isAuthenticatedSubject = new BehaviorSubject<boolean>(false);
  public isAuthenticated$ = this.isAuthenticatedSubject.asObservable();

  private normalizeUser(user: User | null | undefined): User | null {
    if (!user) {
      return null;
    }

    const normalizedFullName = composeDisplayName(user) || user.email || 'Пользователь';
    return {
      ...user,
      fullName: normalizedFullName
    };
  }

  constructor() {
    if (this.isBrowser) {
      this.checkAuth();
    }
  }

  private checkAuth(): void {
    const token = this.getToken();
    if (token) {
      this.getCurrentUser().subscribe({
        next: (user) => {
          this.currentUserSubject.next(user);
          this.isAuthenticatedSubject.next(true);
        },
        error: () => {
          this.clearAuth();
        }
      });
    }
  }

  getCurrentUser(): Observable<User> {
    return this.http.get<any>(`${this.apiUrl}/me`).pipe(
      map(response => {
        // Поддержка разных структур ответа от бэкенда
        const user = this.normalizeUser(response.data?.user || response.user || response);
        if (!user) {
          throw new Error('User not found');
        }
        this.setUser(user);
        this.currentUserSubject.next(user);
        return user;
      }),
      catchError(error => {
        console.error('Get current user error:', error);
        this.clearAuth();
        throw error;
      })
    );
  }

  login(login: string, password: string): Observable<AuthResponse> {
    return this.http.post<AuthResponse>(`${this.apiUrl}/login`, {
      login,
      password
    }).pipe(
      tap(response => {
        if (response.success && response.data) {
          const user = this.normalizeUser(response.data.user);
          if (user) {
            this.setToken(response.data.token);
            this.setRefreshToken(response.data.refreshToken);
            this.setUser(user);
            this.currentUserSubject.next(user);
            this.isAuthenticatedSubject.next(true);
          }
        }
      }),
      catchError(error => {
        console.error('Login error:', error);
        throw error;
      })
    );
  }

  register(name: string, email: string, password: string): Observable<AuthResponse> {
    return this.http.post<AuthResponse>(`${this.apiUrl}/register`, {
      email,
      password,
      fullName: name
    }).pipe(
      tap(response => {
        if (response.success && response.data) {
          const user = this.normalizeUser(response.data.user);
          if (user) {
            this.setToken(response.data.token);
            this.setRefreshToken(response.data.refreshToken);
            this.setUser(user);
            this.currentUserSubject.next(user);
            this.isAuthenticatedSubject.next(true);
          }
        }
      }),
      catchError(error => {
        console.error('Register error:', error);
        throw error;
      })
    );
  }

  logout(): Observable<void> {
    return this.http.post<void>(`${this.apiUrl}/logout`, {}).pipe(
      tap(() => {
        this.clearAuth();
        this.router.navigate(['/login']);
      }),
      catchError(() => {
        // Даже если запрос на logout провалился, очищаем локальные данные
        this.clearAuth();
        this.router.navigate(['/login']);
        return of(void 0);
      })
    );
  }

  refreshToken(): Observable<{ accessToken: string }> {
    const refreshToken = this.getRefreshToken();
    return this.http.post<any>(`${this.apiUrl}/refresh`, { 
      refreshToken 
    }).pipe(
      map(response => {
        // Поддержка разных структур ответа
        const token = response.data?.token || response.data?.accessToken || response.accessToken || response.token;
        if (token) {
          this.setToken(token);
        }
        return { accessToken: token };
      })
    );
  }

  // Геттеры и сеттеры для токенов
  getToken(): string | null {
    return this.readStorage('auth_token');
  }

  private setToken(token: string): void {
    this.writeStorage('auth_token', token);
  }

  getRefreshToken(): string | null {
    return this.readStorage('refresh_token');
  }

  private setRefreshToken(token: string): void {
    this.writeStorage('refresh_token', token);
  }

  private setUser(user: User): void {
    const normalizedUser = this.normalizeUser(user);
    if (!normalizedUser) {
      return;
    }

    this.writeStorage('user', JSON.stringify(normalizedUser));
  }

  private getUserFromStorage(): User | null {
    const userStr = this.readStorage('user');
    if (!userStr) {
      return null;
    }

    try {
      return this.normalizeUser(JSON.parse(userStr) as User) || null;
    } catch {
      return null;
    }
  }

  private clearAuth(): void {
    this.removeStorage('auth_token');
    this.removeStorage('refresh_token');
    this.removeStorage('user');
    this.currentUserSubject.next(null);
    this.isAuthenticatedSubject.next(false);
  }

  private readStorage(key: string): string | null {
    if (!this.isBrowser) {
      return null;
    }
    return localStorage.getItem(key);
  }

  private writeStorage(key: string, value: string): void {
    if (!this.isBrowser) {
      return;
    }
    localStorage.setItem(key, value);
  }

  private removeStorage(key: string): void {
    if (!this.isBrowser) {
      return;
    }
    localStorage.removeItem(key);
  }

  // Проверки авторизации и ролей
  isAuthenticated(): boolean {
    return !!this.getToken();
  }

  isLoggedIn(): boolean {
    const token = this.getToken();
    const user = this.getUserFromStorage();
    return !!token && !!user;
  }

  getCurrentUserValue(): User | null {
    const currentUser = this.currentUserSubject.value;
    const normalizedCurrentUser = this.normalizeUser(currentUser);
    if (normalizedCurrentUser && normalizedCurrentUser !== currentUser) {
      this.currentUserSubject.next(normalizedCurrentUser);
      return normalizedCurrentUser;
    }

    return normalizedCurrentUser || this.getUserFromStorage();
  }

  hasRole(roles: string[]): boolean {
    const currentUser = this.getCurrentUserValue();
    return currentUser ? roles.includes(currentUser.role) : false;
  }

  isAdmin(): boolean {
    return this.hasRole(['admin']);
  }

  isManagerOrAdmin(): boolean {
    return this.hasRole(['manager', 'supervisor', 'admin']);
  }

  isBarista(): boolean {
    return this.hasRole(['barista']);
  }
}
