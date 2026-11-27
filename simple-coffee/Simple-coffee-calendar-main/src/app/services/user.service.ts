import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { environment } from '../../environments/environment';
import { composeDisplayName } from '../utils/person-name';

export interface User {
  _id: string;
  email: string;
  fullName: string;
  lastName?: string | null;
  firstName?: string | null;
  patronymic?: string | null;
  role: 'barista' | 'manager' | 'supervisor' | 'admin';
  coffeeShop: string;
  hourlyRate: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UserCreate {
  email: string;
  password: string;
  fullName: string;
  role: 'barista' | 'manager' | 'supervisor' | 'admin';
  coffeeShop: string;
  hourlyRate: number;
}

export interface UserUpdate {
  email?: string;
  password?: string;
  fullName?: string;
  role?: 'barista' | 'manager' | 'supervisor' | 'admin';
  coffeeShop?: string;
  hourlyRate?: number;
}

export interface UsersListResponse {
  users: User[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

@Injectable({
  providedIn: 'root'
})
export class UserService {
  private apiUrl = `${environment.apiUrl}/users`;

  constructor(private http: HttpClient) {}

  private normalizeUser(user: User | null | undefined): User | null {
    if (!user) {
      return null;
    }

    return {
      ...user,
      fullName: composeDisplayName(user) || user.email || 'Пользователь'
    };
  }

  private normalizeUsersResponse(response: any): any {
    if (!response) {
      return response;
    }

    const normalizeList = (users: any[]): any[] => users.map((user) => this.normalizeUser(user) || user);

    if (response.data?.users && Array.isArray(response.data.users)) {
      return {
        ...response,
        data: {
          ...response.data,
          users: normalizeList(response.data.users)
        }
      };
    }

    if (Array.isArray(response.users)) {
      return {
        ...response,
        users: normalizeList(response.users)
      };
    }

    return response;
  }

  private normalizeUserResponse(response: any): User | any {
    const user = response?.data?.user || response?.user || response;
    return this.normalizeUser(user) || response;
  }

  /**
   * Получить список пользователей с фильтрацией и пагинацией (Admin)
   */
  getUsers(params?: {
    page?: number;
    limit?: number;
    coffeeShop?: string;
  }): Observable<UsersListResponse> {
    let httpParams = new HttpParams();
    
    if (params?.page) {
      httpParams = httpParams.set('page', params.page.toString());
    }
    if (params?.limit) {
      httpParams = httpParams.set('limit', params.limit.toString());
    }
    if (params?.coffeeShop) {
      httpParams = httpParams.set('coffeeShop', params.coffeeShop);
    }

    return this.http.get<UsersListResponse>(this.apiUrl, { params: httpParams }).pipe(
      map((response: any) => this.normalizeUsersResponse(response))
    );
  }

  /**
   * Создать нового пользователя (Admin)
   */
  createUser(userData: UserCreate): Observable<User> {
    return this.http.post<User>(this.apiUrl, userData).pipe(map((response: any) => this.normalizeUserResponse(response)));
  }

  /**
   * Получить пользователя по ID (Admin)
   */
  getUserById(id: string): Observable<User> {
    return this.http.get<User>(`${this.apiUrl}/${id}`).pipe(map((response: any) => this.normalizeUserResponse(response)));
  }

  /**
   * Обновить пользователя (Admin)
   */
  updateUser(id: string, userData: UserUpdate): Observable<User> {
    return this.http.put<User>(`${this.apiUrl}/${id}`, userData).pipe(map((response: any) => this.normalizeUserResponse(response)));
  }

  /**
   * Деактивировать (удалить) пользователя (Admin)
   */
  deleteUser(id: string): Observable<void> {
    return this.http.delete<void>(`${this.apiUrl}/${id}`);
  }

  /**
   * Активировать пользователя (Admin)
   */
  activateUser(id: string): Observable<User> {
    return this.http.patch<User>(`${this.apiUrl}/${id}/activate`, {}).pipe(map((response: any) => this.normalizeUserResponse(response)));
  }
}
