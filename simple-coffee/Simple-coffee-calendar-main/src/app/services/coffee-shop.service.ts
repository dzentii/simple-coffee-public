import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';

export interface CoffeeShop {
  _id: string;
  name: string;
  moodleName?: string | null;
  individualEntrepreneur?: string | null;
  individualEntrepreneurId?: string | null;
  address: string;
  phone: string;
  manager?: string | null;
  openTime: string;
  closeTime: string;
  timezone: string;
  attendanceAllowedIps: string[];
  maxBaristasPerShift: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CoffeeShopTeamMember {
  _id: string;
  fullName: string;
  role: string;
  coffeeShop: string | null;
  hourlyRate: number;
  isActive: boolean;
}

export interface CoffeeShopTeamMembersResponse {
  coffeeShop?: {
    id?: string;
    _id?: string;
    name?: string | null;
    moodleName?: string | null;
    address?: string | null;
  } | null;
  teamMembers: CoffeeShopTeamMember[];
}

export interface CoffeeShopCreate {
  name: string;
  individualEntrepreneur?: string | null;
  individualEntrepreneurId?: string | null;
  address: string;
  phone: string;
  manager?: string | null;
  openTime?: string;
  closeTime?: string;
  timezone?: string;
  attendanceAllowedIps?: string[];
  maxBaristasPerShift: number;
}

export interface CoffeeShopUpdate {
  name?: string;
  individualEntrepreneur?: string | null;
  individualEntrepreneurId?: string | null;
  address?: string;
  phone?: string;
  manager?: string | null;
  openTime?: string;
  closeTime?: string;
  timezone?: string;
  attendanceAllowedIps?: string[];
  maxBaristasPerShift?: number;
  /** СРСПЧ (ручной ввод, хранится в БД кофейни) */
  srspch?: number;
}

export interface CoffeeShopsListResponse {
  coffeeShops: CoffeeShop[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface BackendResponse<T> {
  success: boolean;
  data: T;
  message?: string;
}

export interface CoffeeShopEntrepreneur {
  _id: string;
  id?: string;
  name: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface CoffeeShopEntrepreneursResponse {
  entrepreneurs: CoffeeShopEntrepreneur[];
}

// Интерфейс для данных кофеен с пагинацией
export interface CoffeeShopsData {
  coffeeShops: CoffeeShop[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

@Injectable({
  providedIn: 'root'
})
export class CoffeeShopService {
  private apiUrl = `${environment.apiUrl}/coffee-shops`;

  constructor(private http: HttpClient) {}

  /**
   * Получить список кофеен с фильтрацией и пагинацией (Admin)
   */
  getCoffeeShops(params?: {
      page?: number;
      limit?: number;
    }): Observable<any> {  // Изменено с CoffeeShopsListResponse на any
      let httpParams = new HttpParams();
      
      if (params?.page) {
        httpParams = httpParams.set('page', params.page.toString());
      }
      if (params?.limit) {
        httpParams = httpParams.set('limit', params.limit.toString());
      }

      return this.http.get<any>(this.apiUrl, { params: httpParams });
  }

  /**
   * Получить команду текущей кофейни (для страницы расписания)
   */
  getTeamMembers(coffeeShopId?: string): Observable<BackendResponse<CoffeeShopTeamMembersResponse>> {
    let httpParams = new HttpParams();

    if (coffeeShopId) {
      httpParams = httpParams.set('coffeeShopId', coffeeShopId);
    }

    return this.http.get<BackendResponse<CoffeeShopTeamMembersResponse>>(
      `${this.apiUrl}/team-members`,
      { params: httpParams }
    );
  }

  /**
   * Получить список ИП для кофеен
   */
  getCoffeeShopEntrepreneurs(params?: { search?: string }): Observable<BackendResponse<CoffeeShopEntrepreneursResponse>> {
    let httpParams = new HttpParams();

    if (params?.search) {
      httpParams = httpParams.set('search', params.search);
    }

    return this.http.get<BackendResponse<CoffeeShopEntrepreneursResponse>>(
      `${this.apiUrl}/individual-entrepreneurs`,
      { params: httpParams }
    );
  }

  /**
   * Создать ИП для кофеен
   */
  createCoffeeShopEntrepreneur(name: string): Observable<BackendResponse<{ entrepreneur: CoffeeShopEntrepreneur }>> {
    return this.http.post<BackendResponse<{ entrepreneur: CoffeeShopEntrepreneur }>>(
      `${this.apiUrl}/individual-entrepreneurs`,
      { name }
    );
  }

  /**
   * Обновить ИП для кофеен
   */
  updateCoffeeShopEntrepreneur(
    id: string,
    name: string
  ): Observable<BackendResponse<{ entrepreneur: CoffeeShopEntrepreneur }>> {
    return this.http.put<BackendResponse<{ entrepreneur: CoffeeShopEntrepreneur }>>(
      `${this.apiUrl}/individual-entrepreneurs/${id}`,
      { name }
    );
  }

  /**
   * Удалить ИП для кофеен
   */
  deleteCoffeeShopEntrepreneur(id: string): Observable<BackendResponse<{ id: string }>> {
    return this.http.delete<BackendResponse<{ id: string }>>(
      `${this.apiUrl}/individual-entrepreneurs/${id}`
    );
  }

  /**
   * Создать новую кофейню (Admin)
   */
  createCoffeeShop(coffeeShopData: CoffeeShopCreate): Observable<CoffeeShop> {
    return this.http.post<CoffeeShop>(this.apiUrl, coffeeShopData);
  }

  /**
   * Получить кофейню по ID (Admin)
   */
  getCoffeeShopById(id: string): Observable<CoffeeShop> {
    return this.http.get<CoffeeShop>(`${this.apiUrl}/${id}`);
  }

  /**
   * Обновить кофейню (Admin)
   */
  updateCoffeeShop(id: string, coffeeShopData: CoffeeShopUpdate): Observable<CoffeeShop> {
    return this.http.put<CoffeeShop>(`${this.apiUrl}/${id}`, coffeeShopData);
  }

  /**
   * Деактивировать (архивировать) кофейню (Admin)
   */
  deleteCoffeeShop(id: string): Observable<void> {
    return this.http.delete<void>(`${this.apiUrl}/${id}`);
  }

  /**
   * Активировать кофейню (Admin)
   */
  activateCoffeeShop(id: string): Observable<CoffeeShop> {
    return this.http.post<CoffeeShop>(`${this.apiUrl}/${id}/activate`, {});
  }
}
