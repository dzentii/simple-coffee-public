import { Request, Response } from 'express';
import { JwtPayload, AuthUserDocument, LoginRequest } from '../types';
import {
  generateToken,
  generateRefreshToken,
  getTokenLifetimeSeconds,
  verifyRefreshToken,
  verifyToken
} from '../utils/jwt';
import { redisClient } from '../infrastructure/redis';
import { getIdentityUserById } from '../services/identityService';
import { extractBearerToken } from '../utils/authHeader';
import { logger } from '../utils/logger';
import { User } from '../models/User';
import { CoffeeShop } from '../models/CoffeeShop';
import {
  authenticateMoodleUser,
  resolveCoffeeShopIdFromMoodleCustomFields
} from '../services/moodleService';
import { Types } from 'mongoose';
import { isManagerLikeRole, isValidUserRole } from '../utils/roles';
import {
  composePersonFullName,
  getPersonNameWithFallback,
  splitMoodleFullName
} from '../utils/personName';

interface AuthRequest extends Request {
  user?: JwtPayload | AuthUserDocument;
}

const MIN_TOKEN_TTL_SECONDS = 60;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MILLISECONDS_IN_DAY = 24 * 60 * 60 * 1000;
const MOODLE_EMAIL_FALLBACK_DOMAIN = (process.env.MOODLE_EMAIL_FALLBACK_DOMAIN || 'moodle.local')
  .trim()
  .toLowerCase();

const normalizeEmail = (value: unknown): string => {
  if (typeof value !== 'string') {
    return '';
  }

  return value.trim().toLowerCase();
};

const normalizeLogin = (value: unknown): string => {
  if (typeof value !== 'string') {
    return '';
  }

  return value.trim();
};

const toStartOfUtcDay = (date: Date): number => {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
};

const isTerminationDatePassed = (value: unknown, now: Date = new Date()): boolean => {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
    return false;
  }

  const daysLeft = Math.floor(
    (toStartOfUtcDay(value) - toStartOfUtcDay(now)) / MILLISECONDS_IN_DAY
  );

  return daysLeft < 0;
};

const isValidEmail = (value: string): boolean => {
  return EMAIL_REGEX.test(value);
};

const toValidEmail = (value: unknown): string => {
  const normalized = normalizeEmail(value);
  return isValidEmail(normalized) ? normalized : '';
};

const getValidEmailCandidates = (values: unknown[]): string[] => {
  return Array.from(new Set(values.map((value) => toValidEmail(value)).filter(Boolean)));
};

const buildMoodleFallbackEmail = (moodleId: number): string => {
  return `moodle-${moodleId}@${MOODLE_EMAIL_FALLBACK_DOMAIN || 'moodle.local'}`;
};

const getMoodleDefaultRole = (): JwtPayload['role'] => {
  const value = process.env.MOODLE_SYNC_DEFAULT_ROLE;
  if (isValidUserRole(value)) {
    return value;
  }

  return 'barista';
};

const getMoodleDefaultHourlyRate = (): number => {
  const parsed = Number(process.env.MOODLE_SYNC_DEFAULT_HOURLY_RATE ?? 0);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return 0;
  }

  return parsed;
};

const getMoodleDefaultCoffeeShopId = async (): Promise<string | null> => {
  const coffeeShopId = process.env.MOODLE_SYNC_DEFAULT_COFFEE_SHOP_ID?.trim();
  if (!coffeeShopId) {
    return null;
  }

  if (!Types.ObjectId.isValid(coffeeShopId)) {
    logger.warn('auth_moodle_default_coffeeshop_invalid_id', { coffeeShopId });
    return null;
  }

  const coffeeShopExists = await CoffeeShop.exists({ _id: coffeeShopId });
  if (!coffeeShopExists) {
    logger.warn('auth_moodle_default_coffeeshop_not_found', { coffeeShopId });
    return null;
  }

  return coffeeShopId;
};

const extractCoffeeShopId = (value: unknown): string | undefined => {
  if (!value) {
    return undefined;
  }

  if (typeof value === 'string') {
    return value;
  }

  if (typeof value === 'object') {
    const typedValue = value as { id?: string; _id?: string | { toString: () => string } };

    if (typedValue.id) {
      return String(typedValue.id);
    }

    if (typedValue._id) {
      return String(typedValue._id);
    }
  }

  return String(value);
};

export const login = async (req: Request<{}, {}, LoginRequest>, res: Response) => {
  try {
    const { login: loginRaw, email, password } = req.body || {};
    const normalizedLogin = normalizeLogin(loginRaw);
    const normalizedEmail = normalizeEmail(email);
    const emailAsLogin = normalizeLogin(email);
    const moodleLogin = normalizedLogin || emailAsLogin;
    const normalizedPassword = typeof password === 'string' ? password : '';

    // Валидация входных данных
    if (!moodleLogin || !normalizedPassword) {
      return res.status(400).json({
        success: false,
        message: 'Login/email and password are required'
      });
    }

    let user: any = null;
    let moodleAuthFailed = false;
    let moodleSiteInfo: Awaited<ReturnType<typeof authenticateMoodleUser>> | null = null;

    try {
      moodleSiteInfo = await authenticateMoodleUser(moodleLogin, normalizedPassword);
    } catch (error) {
      moodleAuthFailed = true;
      logger.warn('auth_moodle_login_failed', {
        login: moodleLogin,
        error: error instanceof Error ? error.message : error
      });
    }

    if (moodleSiteInfo) {
      const moodleId = Number(moodleSiteInfo.userid);
      const emailCandidates = getValidEmailCandidates([
        moodleSiteInfo.email,
        moodleSiteInfo.username,
        normalizedEmail,
        moodleLogin
      ]);
      const moodleEmail = emailCandidates[0] || buildMoodleFallbackEmail(moodleId);
      const moodleFullName = moodleSiteInfo.fullname?.trim() || moodleEmail;
      const moodleNameParts = splitMoodleFullName(moodleFullName);
      const coffeeShopFromBranch = await resolveCoffeeShopIdFromMoodleCustomFields(
        moodleSiteInfo.customfields
      );
      const userLookupOr: Array<Record<string, unknown>> = [{ moodleId }];

      for (const candidate of emailCandidates) {
        userLookupOr.push({ email: candidate });
      }

      user = await User.findOne({
        $or: userLookupOr
      }).populate('coffeeShop');

      if (!user) {
        const userRole = getMoodleDefaultRole();
        const assignedCoffeeShop =
          coffeeShopFromBranch === undefined
            ? await getMoodleDefaultCoffeeShopId()
            : coffeeShopFromBranch;

        user = await new User({
          email: moodleEmail,
          moodleId,
          fullName: moodleFullName,
          lastName: moodleNameParts.lastName,
          firstName: moodleNameParts.firstName,
          patronymic: moodleNameParts.patronymic,
          role: userRole,
          coffeeShop: assignedCoffeeShop,
          hourlyRate: getMoodleDefaultHourlyRate(),
          isActive: true
        }).save();

        if (isManagerLikeRole(userRole) && assignedCoffeeShop) {
          await CoffeeShop.findByIdAndUpdate(assignedCoffeeShop, {
            $addToSet: { managers: user._id }
          });
        }
      }
    }

    if (!user) {
      if (moodleAuthFailed) {
        const fallbackEmail = getValidEmailCandidates([normalizedEmail, moodleLogin])[0];
        if (fallbackEmail) {
          // TODO: Remove after testing - fallback to local password verification.
          const fallbackUser = await User.findOne({
            email: fallbackEmail,
            isActive: true
          })
            .select('+password')
            .populate('coffeeShop');

          if (fallbackUser && (await fallbackUser.comparePassword(normalizedPassword))) {
            user = fallbackUser;
          }
        }
      }

      if (!user) {
        return res.status(401).json({
          success: false,
          message: 'Invalid credentials'
        });
      }
    }

    if (isTerminationDatePassed(user.terminationDate)) {
      if (user.isActive) {
        user.isActive = false;
        await user.save();
      }

      return res.status(403).json({
        success: false,
        message: 'User is inactive'
      });
    }

    if (!user.isActive) {
      return res.status(403).json({
        success: false,
        message: 'User is inactive'
      });
    }

    const userCoffeeShopId = extractCoffeeShopId(user.coffeeShop);
    const tokenPayload = {
      userId: user.id,
      email: user.email,
      role: user.role,
      coffeeShop: userCoffeeShopId
    };

    const token = generateToken(tokenPayload);
    const refreshToken = generateRefreshToken(tokenPayload);
    const refreshPayload = verifyRefreshToken(refreshToken);
    const refreshTtlSeconds = getTokenLifetimeSeconds(refreshPayload, MIN_TOKEN_TTL_SECONDS);

    // Сохраняем refresh token на фактический срок его жизни.
    await redisClient.setEx(
      `refresh:${user.id}`,
      refreshTtlSeconds,
      refreshToken
    );

    const userResponse = {
      ...getPersonNameWithFallback(
        user.fullName,
        user.lastName,
        user.firstName,
        user.patronymic
      ),
      id: user.id,
      email: user.email,
      fullName: composePersonFullName(
        user.lastName,
        user.firstName,
        user.patronymic,
        user.fullName
      ),
      role: user.role,
      moodleId: user.moodleId,
      coffeeShop: userCoffeeShopId || null,
      hourlyRate: user.hourlyRate,
      isActive: user.isActive,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt
    };

    res.json({
      success: true,
      message: 'Login successful',
      data: {
        user: userResponse,
        token,
        refreshToken
      }
    });

  } catch (error) {
    logger.error('auth_login_failed', { error });
    res.status(500).json({
      success: false,
      message: 'Internal server error during login'
    });
  }
};

export const refreshToken = async (req: Request, res: Response) => {
  try {
    const refreshToken = req.body?.refreshToken;

    if (!refreshToken) {
      return res.status(400).json({
        success: false,
        message: 'Refresh token is required'
      });
    }

    const decoded = verifyRefreshToken(refreshToken);
    
    // Проверка refresh token в Redis
    const storedRefreshToken = await redisClient.get(`refresh:${decoded.userId}`);
    if (!storedRefreshToken || storedRefreshToken !== refreshToken) {
      return res.status(401).json({
        success: false,
        message: 'Invalid refresh token'
      });
    }

    // Генерация нового access token
    const newToken = generateToken({
      userId: decoded.userId,
      email: decoded.email,
      role: decoded.role,
      coffeeShop: decoded.coffeeShop
    });

    res.json({
      success: true,
      message: 'Token refreshed successfully',
      data: {
        token: newToken
      }
    });

  } catch (error) {
    logger.warn('auth_refresh_failed', { error });
    res.status(401).json({
      success: false,
      message: 'Invalid or expired refresh token'
    });
  }
};

export const logout = async (req: AuthRequest, res: Response) => {
  try {
    const token = extractBearerToken(req.header('Authorization') || undefined);
    const userId = req.user?.userId; // Используем .id

    if (token && redisClient.isOpen) {
      const decoded = verifyToken(token);
      const blacklistTtlSeconds = getTokenLifetimeSeconds(decoded, MIN_TOKEN_TTL_SECONDS);
      await redisClient.setEx(`blacklist:${token}`, blacklistTtlSeconds, 'true');
    }

    if (userId && redisClient.isOpen) {
      // Удаление refresh token
      await redisClient.del(`refresh:${userId}`);
    }

    res.json({
      success: true,
      message: 'Logout successful'
    });

  } catch (error) {
    logger.error('auth_logout_failed', { error });
    res.status(500).json({
      success: false,
      message: 'Internal server error during logout'
    });
  }
};

export const getMe = async (req: AuthRequest, res: Response) => {
  try {
    const user = req.user?.userId ? await getIdentityUserById(req.user.userId) : null;

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }

    const userResponse = {
      ...getPersonNameWithFallback(
        user.fullName,
        user.lastName,
        user.firstName,
        user.patronymic
      ),
      id: user.id,
      email: user.email,
      fullName: composePersonFullName(
        user.lastName,
        user.firstName,
        user.patronymic,
        user.fullName
      ),
      role: user.role,
      coffeeShop: user.coffeeShopId,
      hourlyRate: user.hourlyRate,
      isActive: user.isActive,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt
    };

    res.json({
      success: true,
      data: {
        user: userResponse
      }
    });

  } catch (error) {
    logger.error('auth_get_me_failed', { error });
    res.status(500).json({
      success: false,
      message: 'Internal server error'
    });
  }
};
