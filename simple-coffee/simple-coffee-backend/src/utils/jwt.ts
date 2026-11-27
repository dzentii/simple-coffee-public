import jwt from 'jsonwebtoken';
import { JwtPayload } from '../types';
import { isValidUserRole } from './roles';

const DEV_FALLBACK_SECRETS: Record<'JWT_SECRET' | 'JWT_REFRESH_SECRET', string> = {
  JWT_SECRET: 'dev-jwt-secret',
  JWT_REFRESH_SECRET: 'dev-refresh-jwt-secret'
};
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '24h';
const JWT_REFRESH_EXPIRES_IN = process.env.JWT_REFRESH_EXPIRES_IN || '7d';

const getSecret = (envKey: 'JWT_SECRET' | 'JWT_REFRESH_SECRET'): string => {
  const value = process.env[envKey]?.trim();
  if (value) {
    return value;
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error(`${envKey} is required in production environment`);
  }

  return DEV_FALLBACK_SECRETS[envKey];
};

const JWT_SECRET = getSecret('JWT_SECRET');
const JWT_REFRESH_SECRET = getSecret('JWT_REFRESH_SECRET');

const toPayload = (raw: string | jwt.JwtPayload): JwtPayload => {
  if (!raw || typeof raw === 'string') {
    throw new Error('Invalid token payload');
  }

  if (typeof raw.userId !== 'string' || typeof raw.email !== 'string') {
    throw new Error('Invalid token payload');
  }

  if (!isValidUserRole(raw.role)) {
    throw new Error('Invalid token payload');
  }

  return {
    userId: raw.userId,
    email: raw.email,
    role: raw.role,
    coffeeShop: typeof raw.coffeeShop === 'string' ? raw.coffeeShop : undefined,
    exp: typeof raw.exp === 'number' ? raw.exp : undefined,
    iat: typeof raw.iat === 'number' ? raw.iat : undefined
  };
};

export const getTokenLifetimeSeconds = (payload: Pick<JwtPayload, 'exp'>, min = 1): number => {
  if (!payload.exp) {
    return min;
  }

  const now = Math.floor(Date.now() / 1000);
  return Math.max(payload.exp - now, min);
};

export const generateToken = (payload: JwtPayload): string => {
  return jwt.sign(payload, JWT_SECRET, {
    expiresIn: JWT_EXPIRES_IN
  } as jwt.SignOptions);
};

export const generateRefreshToken = (payload: JwtPayload): string => {
  return jwt.sign(payload, JWT_REFRESH_SECRET, {
    expiresIn: JWT_REFRESH_EXPIRES_IN
  } as jwt.SignOptions);
};

export const verifyToken = (token: string): JwtPayload => {
  return toPayload(jwt.verify(token, JWT_SECRET));
};

export const verifyRefreshToken = (token: string): JwtPayload => {
  return toPayload(jwt.verify(token, JWT_REFRESH_SECRET));
};
