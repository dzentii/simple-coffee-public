import { Request, Response } from 'express';
import { AuthUserDocument } from '../types';
import {
  AttendanceServiceError,
  collectRequestIpCandidates,
  finishAttendance,
  forceFinishAttendance,
  getAttendances,
  getMyAttendances,
  startAttendance
} from '../services/attendanceService';
import { isManagerLikeRole } from '../utils/roles';

interface AttendanceRequest extends Request {
  validatedBody?: {
    shiftId?: string;
  };
  validatedQuery?: {
    dateFrom?: string | Date;
    dateTo?: string | Date;
    coffeeShop?: string;
    user?: string;
  };
}

const getUserId = (user?: AuthUserDocument | null): string => {
  return typeof user?.userId === 'string' ? user.userId : '';
};

const buildIpCandidates = (req: Request): string[] => {
  return collectRequestIpCandidates({
    ip: req.ip,
    ips: req.ips,
    headers: req.headers as Record<string, unknown>,
    socketRemoteAddress: req.socket?.remoteAddress || null
  });
};

const getCoffeeShopId = (user?: AuthUserDocument | null): string | null => {
  const coffeeShop = user?.coffeeShop;
  if (!coffeeShop) {
    return null;
  }

  if (typeof coffeeShop === 'string') {
    return coffeeShop.trim() || null;
  }

  if (typeof coffeeShop === 'object') {
    const typedCoffeeShop = coffeeShop as { id?: unknown; _id?: unknown };
    const value = typedCoffeeShop.id ?? typedCoffeeShop._id;
    return value ? String(value).trim() || null : null;
  }

  return String(coffeeShop).trim() || null;
};

const handleAttendanceError = (res: Response, error: unknown, fallbackMessage: string): Response => {
  if (error instanceof AttendanceServiceError) {
    return res.status(error.statusCode).json({
      success: false,
      message: error.message
    });
  }

  if (
    Boolean(error) &&
    typeof error === 'object' &&
    (error as { name?: string }).name === 'MongoServerError' &&
    (error as { code?: number }).code === 11000
  ) {
    return res.status(409).json({
      success: false,
      message: 'У сотрудника уже есть незавершенная смена. Сначала завершите её.'
    });
  }

  console.error(fallbackMessage, error);
  return res.status(500).json({
    success: false,
    message: fallbackMessage
  });
};

const normalizeQueryDate = (value: unknown): string | undefined => {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString();
  }

  if (typeof value === 'string' && value.trim()) {
    return value.trim();
  }

  return undefined;
};

const normalizeObjectId = (value: unknown): string | undefined => {
  if (typeof value !== 'string') {
    return undefined;
  }

  const trimmed = value.trim();
  return trimmed || undefined;
};

export const getAttendancesHandler = async (req: AttendanceRequest, res: Response) => {
  try {
    const authUser = req.user as AuthUserDocument | undefined;
    if (!authUser) {
      return res.status(401).json({
        success: false,
        message: 'Пользователь не авторизован'
      });
    }

    const requestedCoffeeShopId = normalizeObjectId(req.validatedQuery?.coffeeShop);
    const requestedUserId = normalizeObjectId(req.validatedQuery?.user);
    const ownCoffeeShopId = getCoffeeShopId(authUser);

    let coffeeShopId = requestedCoffeeShopId;
    if (isManagerLikeRole(authUser.role)) {
      if (!ownCoffeeShopId) {
        return res.status(403).json({
          success: false,
          message: 'Пользователь не привязан к кофейне'
        });
      }

      coffeeShopId = ownCoffeeShopId;
    }

    const attendances = await getAttendances({
      dateFrom: normalizeQueryDate(req.validatedQuery?.dateFrom),
      dateTo: normalizeQueryDate(req.validatedQuery?.dateTo),
      coffeeShopId,
      userId: requestedUserId
    });

    return res.json({
      success: true,
      data: {
        attendances
      }
    });
  } catch (error) {
    return handleAttendanceError(res, error, 'Ошибка при получении списка attendance');
  }
};

export const getMyAttendancesHandler = async (req: AttendanceRequest, res: Response) => {
  try {
    const userId = getUserId(req.user as AuthUserDocument | undefined);
    if (!userId) {
      return res.status(401).json({
        success: false,
        message: 'Пользователь не авторизован'
      });
    }

    const attendances = await getMyAttendances({
      userId,
      dateFrom: normalizeQueryDate(req.validatedQuery?.dateFrom),
      dateTo: normalizeQueryDate(req.validatedQuery?.dateTo)
    });

    return res.json({
      success: true,
      data: {
        attendances
      }
    });
  } catch (error) {
    return handleAttendanceError(res, error, 'Ошибка при получении attendance');
  }
};

export const startAttendanceHandler = async (req: AttendanceRequest, res: Response) => {
  try {
    const userId = getUserId(req.user as AuthUserDocument | undefined);
    const shiftId = req.validatedBody?.shiftId;
    if (!userId || !shiftId) {
      return res.status(400).json({
        success: false,
        message: 'shiftId обязателен'
      });
    }

    const attendance = await startAttendance({
      shiftId,
      userId,
      userCoffeeShopId: getCoffeeShopId(req.user as AuthUserDocument | undefined),
      requestIpCandidates: buildIpCandidates(req)
    });

    return res.status(201).json({
      success: true,
      data: {
        attendance
      }
    });
  } catch (error) {
    return handleAttendanceError(res, error, 'Ошибка при начале смены');
  }
};

export const finishAttendanceHandler = async (req: AttendanceRequest, res: Response) => {
  try {
    const userId = getUserId(req.user as AuthUserDocument | undefined);
    const shiftId = req.validatedBody?.shiftId;
    if (!userId || !shiftId) {
      return res.status(400).json({
        success: false,
        message: 'shiftId обязателен'
      });
    }

    const attendance = await finishAttendance({
      shiftId,
      userId,
      userCoffeeShopId: getCoffeeShopId(req.user as AuthUserDocument | undefined),
      requestIpCandidates: buildIpCandidates(req)
    });

    return res.json({
      success: true,
      data: {
        attendance
      }
    });
  } catch (error) {
    return handleAttendanceError(res, error, 'Ошибка при завершении смены');
  }
};

export const forceFinishAttendanceHandler = async (req: AttendanceRequest, res: Response) => {
  try {
    const authUser = req.user as AuthUserDocument | undefined;
    const userId = getUserId(authUser);
    const shiftId = req.validatedBody?.shiftId;
    if (!userId || !shiftId) {
      return res.status(400).json({
        success: false,
        message: 'shiftId обязателен'
      });
    }

    const attendance = await forceFinishAttendance({
      shiftId,
      actorUserId: userId,
      actorRole: authUser?.role || '',
      actorCoffeeShopId: getCoffeeShopId(authUser)
    });

    return res.json({
      success: true,
      data: {
        attendance
      }
    });
  } catch (error) {
    return handleAttendanceError(res, error, 'Ошибка при принудительном завершении смены');
  }
};
