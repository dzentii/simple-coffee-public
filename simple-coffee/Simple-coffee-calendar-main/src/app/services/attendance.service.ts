import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';

export interface AttendanceRecord {
  _id: string;
  id?: string;
  shiftId: string;
  userId?: string;
  coffeeShopId?: string;
  homeCoffeeShopId?: string | null;
  status: 'active' | 'completed';
  scheduledDate: string;
  scheduledStartAt: string;
  scheduledEndAt: string;
  scheduledMinutes: number;
  actualStartAt: string;
  actualEndAt: string | null;
  actualMinutes: number;
  lateMinutes: number;
  creditedMinutes: number;
  startIp: string | null;
  endIp: string | null;
  completionSource?: 'employee' | 'auto' | 'manager' | 'supervisor' | 'admin' | null;
  isHomeCoffeeShop?: boolean;
  attendanceScope?: 'all' | 'home' | 'other';
}

export interface AttendanceActionResponse {
  success: boolean;
  data: {
    attendance: AttendanceRecord;
  };
  message?: string;
}

export interface AttendanceListResponse {
  success: boolean;
  data: {
    attendances: AttendanceRecord[];
  };
  message?: string;
}

@Injectable({
  providedIn: 'root'
})
export class AttendanceService {
  private apiUrl = `${environment.apiUrl}/attendance`;

  constructor(private http: HttpClient) {}

  getAttendances(params?: {
    dateFrom?: string;
    dateTo?: string;
    coffeeShop?: string;
    user?: string;
  }): Observable<AttendanceListResponse> {
    let httpParams = new HttpParams();

    if (params?.dateFrom) {
      httpParams = httpParams.set('dateFrom', params.dateFrom);
    }

    if (params?.dateTo) {
      httpParams = httpParams.set('dateTo', params.dateTo);
    }

    if (params?.coffeeShop) {
      httpParams = httpParams.set('coffeeShop', params.coffeeShop);
    }

    if (params?.user) {
      httpParams = httpParams.set('user', params.user);
    }

    return this.http.get<AttendanceListResponse>(this.apiUrl, { params: httpParams });
  }

  getMyAttendances(params?: { dateFrom?: string; dateTo?: string }): Observable<AttendanceListResponse> {
    let httpParams = new HttpParams();

    if (params?.dateFrom) {
      httpParams = httpParams.set('dateFrom', params.dateFrom);
    }

    if (params?.dateTo) {
      httpParams = httpParams.set('dateTo', params.dateTo);
    }

    return this.http.get<AttendanceListResponse>(`${this.apiUrl}/mine`, { params: httpParams });
  }

  startAttendance(shiftId: string): Observable<AttendanceActionResponse> {
    return this.http.post<AttendanceActionResponse>(`${this.apiUrl}/start`, { shiftId });
  }

  finishAttendance(shiftId: string): Observable<AttendanceActionResponse> {
    return this.http.post<AttendanceActionResponse>(`${this.apiUrl}/finish`, { shiftId });
  }

  forceFinishAttendance(shiftId: string): Observable<AttendanceActionResponse> {
    return this.http.post<AttendanceActionResponse>(`${this.apiUrl}/force-finish`, { shiftId });
  }
}
