import { Socket } from 'socket.io';
import { verifyToken } from '../utils/jwt';
import { getIdentityUserById } from '../services/identityService';
import { composePersonFullName } from '../utils/personName';
import { redisClient } from '../infrastructure/redis';
import { SocketUser } from '../types';
import { logger } from '../utils/logger';

export const authMiddleware = async (socket: Socket, next: any) => {
  try {
    const token = socket.handshake.auth.token;

    if (!token) {
      return next(new Error('Authentication token is required'));
    }

    if (redisClient.isOpen) {
      try {
        const isBlacklisted = await redisClient.get(`blacklist:${token}`);
        if (isBlacklisted) {
          return next(new Error('Token has been invalidated'));
        }
      } catch (error) {
        logger.warn('socket_auth_blacklist_check_failed', { error });
      }
    }

    const decoded = verifyToken(token);
    const user = await getIdentityUserById(decoded.userId);

    if (!user || !user.isActive) {
      return next(new Error('User not found or inactive'));
    }

    // Используем user.id вместо user._id
    const socketUser: SocketUser = {
      id: user.id,
      email: user.email,
      role: user.role,
      coffeeShop: user.coffeeShopId || '',
      fullName: composePersonFullName(
        user.lastName,
        user.firstName,
        user.patronymic,
        user.fullName
      )
    };

    socket.data.user = socketUser;
    next();
  } catch (error) {
    logger.warn('socket_auth_failed', { error });
    next(new Error('Invalid authentication token'));
  }
};
