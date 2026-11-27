import { Injectable, inject } from '@angular/core';
import {
  HttpRequest,
  HttpHandler,
  HttpEvent,
  HttpInterceptor,
  HttpErrorResponse,
  HttpInterceptorFn
} from '@angular/common/http';
import { Observable, throwError, BehaviorSubject } from 'rxjs';
import { catchError, filter, take, switchMap } from 'rxjs/operators';
import { Router } from '@angular/router';

const hasBrowserStorage = (): boolean =>
  typeof window !== 'undefined' && typeof localStorage !== 'undefined';

const clearAuthStorage = (): void => {
  if (!hasBrowserStorage()) {
    return;
  }
  localStorage.removeItem('auth_token');
  localStorage.removeItem('refresh_token');
  localStorage.removeItem('user');
};

// Функциональный interceptor (современный подход Angular 17+)
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const router = inject(Router);
  
  // Получаем токен из localStorage напрямую
  const token = hasBrowserStorage() ? localStorage.getItem('auth_token') : null;
  
  // Добавляем токен к запросу если он есть
  if (token && !req.url.includes('/auth/refresh')) {
    req = req.clone({
      setHeaders: {
        Authorization: `Bearer ${token}`
      }
    });
  }

  return next(req).pipe(
    catchError((error: HttpErrorResponse) => {
      if (error.status === 401 && !req.url.includes('/auth/login')) {
        // Если 401 ошибка - очищаем токены и перенаправляем на login,
        // сохраняя текущий адрес, чтобы можно было вернуться обратно после входа.
        clearAuthStorage();
        if (typeof window !== 'undefined') {
          router.navigate(['/login'], {
            queryParams: {
              returnUrl: router.url,
            },
          });
        }
      }
      
      return throwError(() => error);
    })
  );
};

// Старый класс-based interceptor (если нужен для совместимости)
@Injectable()
export class AuthInterceptor implements HttpInterceptor {
  private isRefreshing = false;
  private refreshTokenSubject: BehaviorSubject<any> = new BehaviorSubject<any>(null);

  constructor(private router: Router) {}

  intercept(request: HttpRequest<unknown>, next: HttpHandler): Observable<HttpEvent<unknown>> {
    // Получаем токен напрямую из localStorage, чтобы избежать циклической зависимости
    const token = hasBrowserStorage() ? localStorage.getItem('auth_token') : null;
    
    if (token && !request.url.includes('/auth/refresh')) {
      request = this.addToken(request, token);
    }

    return next.handle(request).pipe(
      catchError((error) => {
        if (error instanceof HttpErrorResponse && error.status === 401) {
          return this.handle401Error(request, next);
        }
        
        return throwError(() => error);
      })
    );
  }

  private addToken(request: HttpRequest<any>, token: string): HttpRequest<any> {
    return request.clone({
      setHeaders: {
        Authorization: `Bearer ${token}`
      }
    });
  }

  private handle401Error(request: HttpRequest<any>, next: HttpHandler): Observable<HttpEvent<any>> {
    // Простое решение - очищаем токены и редиректим на login,
    // сохраняя текущий адрес, чтобы можно было вернуться обратно после входа.
    clearAuthStorage();
    if (typeof window !== 'undefined') {
      this.router.navigate(['/login'], {
        queryParams: {
          returnUrl: this.router.url,
        },
      });
    }
    
    return throwError(() => new Error('Unauthorized'));
  }
}
