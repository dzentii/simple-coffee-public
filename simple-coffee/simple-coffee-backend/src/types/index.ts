import { Request } from 'express';
import { IUser } from '../models/User';
import { Document, Types } from 'mongoose';
import { UserRole } from '../utils/roles';


// Интерфейс для JWT-payload, который будет декодирован
export interface JwtPayload {
  userId: string;
  email: string;
  role: UserRole;
  coffeeShop?: string; // ID кофейни, если есть
  iat?: number;
  exp?: number;
}

export interface AuthUserDocument {
  id: string;
  userId: string;

  email: string;
  role: string;
  isActive: boolean;

  coffeeShop?: any; // если есть
}


export interface LoginRequest {
  login?: string;
  email?: string;
  password: string;
}

export interface AuthResponse {
  success: boolean;
  message: string;
  data?: {
    user: Omit<IUser, 'password'>;
    token: string;
    refreshToken: string;
  };
}

export interface SocketUser {
  id: string;
  email: string;
  role: string;
  coffeeShop: string;
  fullName: string;
}
