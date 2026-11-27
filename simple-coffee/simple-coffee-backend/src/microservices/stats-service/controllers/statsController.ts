import { Request, Response } from 'express';
import { AuthUserDocument } from '../../../types';
import { countActiveBaristas, getIdentityUserById } from '../../../services/identityService';
import {
  getSchedulingDashboardSummary,
  getSchedulingUserSummary
} from '../../../services/schedulingService';
import { isManagerLikeRole } from '../../../utils/roles';

const asSingleString = (value: unknown): string | undefined => {
  if (Array.isArray(value)) {
    return typeof value[0] === 'string' ? value[0] : undefined;
  }

  return typeof value === 'string' ? value : undefined;
};

const extractCoffeeShopId = (coffeeShop: any): string | null => {
  if (!coffeeShop) {
    return null;
  }

  if (typeof coffeeShop === 'string') {
    return coffeeShop;
  }

  if (typeof coffeeShop === 'object') {
    const id = coffeeShop.id || coffeeShop._id;
    return id ? String(id) : null;
  }

  return String(coffeeShop);
};

export const getDashboardSummary = async (req: Request, res: Response) => {
  try {
    const authUser = req.user as AuthUserDocument;
    const dateFrom = asSingleString(req.validatedQuery?.dateFrom);
    const dateTo = asSingleString(req.validatedQuery?.dateTo);
    const coffeeShopId = asSingleString(req.validatedQuery?.coffeeShopId);
    const attendanceScope = asSingleString(req.validatedQuery?.attendanceScope) as
      | 'all'
      | 'home'
      | 'other'
      | undefined;

    let targetCoffeeShopId: string | undefined;

    if (isManagerLikeRole(authUser.role)) {
      const managerCoffeeShopId = extractCoffeeShopId(authUser.coffeeShop);
      if (!managerCoffeeShopId) {
        return res.status(403).json({
          success: false,
          message: 'Manager is not assigned to a coffee shop'
        });
      }
      targetCoffeeShopId = managerCoffeeShopId;
    } else if (authUser.role === 'admin') {
      targetCoffeeShopId = coffeeShopId;
    }

    const [dashboardSummary, activeBaristasCount] = await Promise.all([
      getSchedulingDashboardSummary({
        dateFrom,
        dateTo,
        coffeeShopId: targetCoffeeShopId,
        attendanceScope
      }),
      countActiveBaristas(targetCoffeeShopId)
    ]);

    return res.json({
      success: true,
      data: {
        ...dashboardSummary,
        activeBaristasCount,
        attendanceScope: attendanceScope || 'all'
      }
    });
  } catch (error) {
    console.error('stats-service getDashboardSummary error:', error);
    return res.status(500).json({
      success: false,
      message: 'Ошибка сводки дашборда'
    });
  }
};

export const getUserSummary = async (req: Request, res: Response) => {
  try {
    const authUser = req.user as AuthUserDocument;
    const userId = asSingleString(req.params?.userId);
    const dateFrom = asSingleString(req.validatedQuery?.dateFrom);
    const dateTo = asSingleString(req.validatedQuery?.dateTo);
    const attendanceScope = asSingleString(req.validatedQuery?.attendanceScope) as
      | 'all'
      | 'home'
      | 'other'
      | undefined;

    if (!userId) {
      return res.status(400).json({
        success: false,
        message: 'Некорректный userId'
      });
    }

    if (authUser.role === 'barista' && authUser.userId !== userId) {
      return res.status(403).json({
        success: false,
        message: 'Нет прав'
      });
    }

    const targetUser = await getIdentityUserById(userId);
    if (!targetUser) {
      return res.status(404).json({
        success: false,
        message: 'Пользователь не найден'
      });
    }

    if (isManagerLikeRole(authUser.role)) {
      const managerCoffeeShopId = extractCoffeeShopId(authUser.coffeeShop);
      if (!managerCoffeeShopId || targetUser.coffeeShopId !== managerCoffeeShopId) {
        return res.status(403).json({
          success: false,
          message: 'Нет прав'
        });
      }
    }

    const schedulingSummary = await getSchedulingUserSummary(userId, {
      dateFrom,
      dateTo,
      attendanceScope
    });

    const hourlyRate = targetUser.hourlyRate || 0;
    const totalIncome = schedulingSummary.totalHoursInPeriod * hourlyRate;

    return res.json({
      success: true,
      data: {
        userId,
        hourlyRate,
        totalIncome: Number(totalIncome.toFixed(2)),
        netEarnings: Number((totalIncome - schedulingSummary.totalPenaltiesAmount).toFixed(2)),
        ...schedulingSummary,
        attendanceScope: attendanceScope || 'all',
        attendanceIncome: Number(schedulingSummary.attendancePayroll.toFixed(2)),
        attendanceNetEarnings: Number(
          (schedulingSummary.attendancePayroll - schedulingSummary.totalPenaltiesAmount).toFixed(2)
        )
      }
    });
  } catch (error) {
    console.error('stats-service getUserSummary error:', error);
    return res.status(500).json({
      success: false,
      message: 'Ошибка статистики пользователя'
    });
  }
};
