import { Request, Response, NextFunction } from 'express';
import { JwtPayload, AuthUserDocument } from '../types';
import { verifyToken } from '../utils/jwt';
import { getIdentityUserById } from '../services/identityService';
import { redisClient } from '../infrastructure/redis';
import { extractBearerToken } from '../utils/authHeader';
import { logger } from '../utils/logger';

// Определяем AuthRequest для использования в этом файле
interface AuthRequest extends Request {
  user?: JwtPayload | AuthUserDocument;
}


export const authMiddleware = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const token = extractBearerToken(req.header('Authorization') || undefined);

    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'Access token is required'
      });
    }

    if (redisClient.isOpen) {
      try {
        const isBlacklisted = await redisClient.get(`blacklist:${token}`);
        if (isBlacklisted) {
          return res.status(401).json({
            success: false,
            message: 'Token has been invalidated'
          });
        }
      } catch (error) {
        logger.warn('auth_blacklist_check_failed', {
          requestId: req.requestId,
          error
        });
      }
    }

    const decoded = verifyToken(token) as JwtPayload;
    const user = await getIdentityUserById(decoded.userId);

    if (!user || !user.isActive) {
      return res.status(401).json({
        success: false,
        message: 'User not found or inactive'
      });
    }

    const coffeeShopId =
      user.coffeeShopId || (typeof decoded.coffeeShop === 'string' ? decoded.coffeeShop : '');

    const authUser = {
      id: user.id,
      userId: user.id,
      email: user.email,
      role: user.role,
      isActive: user.isActive,
      coffeeShop: coffeeShopId
    } as AuthUserDocument;

    req.user = authUser;
    next();
  } catch (error) {
    logger.warn('auth_middleware_failed', {
      requestId: req.requestId,
      path: req.originalUrl,
      method: req.method,
      error
    });
    return res.status(401).json({
      success: false,
      message: 'Invalid or expired token'
    });
  }
};

export const requireRole = (roles: ReadonlyArray<string>) => {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    // req.user теперь гарантированно имеет поле 'role'
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: 'Insufficient permissions'
      });
    }

    next();
  };
};
