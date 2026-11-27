import { Router } from 'express';
import { internalAuth } from '../../common/internalAuth';
import { logger } from '../../../utils/logger';
import {
  getInternalDashboardSummary,
  getInternalShiftsForExport,
  getInternalUserSummary,
  isValidOptionalObjectId,
  isValidRequiredObjectId
} from '../internalService';

const router = Router();

router.use(internalAuth);

router.get('/dashboard-summary', async (req, res) => {
  try {
    const dateFrom = typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined;
    const dateTo = typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined;
    const coffeeShopIdRaw =
      typeof req.query.coffeeShopId === 'string' ? req.query.coffeeShopId : undefined;
    const attendanceScopeRaw =
      typeof req.query.attendanceScope === 'string' ? req.query.attendanceScope : undefined;

    if (!isValidOptionalObjectId(coffeeShopIdRaw)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid coffeeShopId'
      });
    }

    const summary = await getInternalDashboardSummary({
      dateFrom,
      dateTo,
      coffeeShopId: coffeeShopIdRaw,
      attendanceScope:
        attendanceScopeRaw === 'home' || attendanceScopeRaw === 'other' || attendanceScopeRaw === 'all'
          ? attendanceScopeRaw
          : undefined
    });

    return res.json({
      success: true,
      data: summary
    });
  } catch (error) {
    logger.error('scheduling_internal_dashboard_summary_failed', { error });
    return res.status(500).json({
      success: false,
      message: 'Internal error'
    });
  }
});

router.get('/shifts/export', async (req, res) => {
  try {
    const dateFrom = typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined;
    const dateTo = typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined;
    const coffeeShopIdRaw =
      typeof req.query.coffeeShopId === 'string' ? req.query.coffeeShopId : undefined;
    const employeeIdsRaw =
      typeof req.query.employeeIds === 'string' ? req.query.employeeIds : undefined;
    const shiftTypesRaw =
      typeof req.query.shiftTypes === 'string' ? req.query.shiftTypes : undefined;

    if (!isValidOptionalObjectId(coffeeShopIdRaw)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid coffeeShopId'
      });
    }

    const shifts = await getInternalShiftsForExport({
      dateFrom,
      dateTo,
      coffeeShopId: coffeeShopIdRaw,
      employeeIds: employeeIdsRaw,
      shiftTypes: shiftTypesRaw
    });

    return res.json({
      success: true,
      data: {
        shifts
      }
    });
  } catch (error) {
    logger.error('scheduling_internal_shifts_export_failed', { error });
    return res.status(500).json({
      success: false,
      message: 'Internal error'
    });
  }
});

router.get('/users/:userId/summary', async (req, res) => {
  try {
    const userIdRaw = req.params.userId;
    if (!isValidRequiredObjectId(userIdRaw)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid userId'
      });
    }

    const dateFrom = typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined;
    const dateTo = typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined;
    const attendanceScopeRaw =
      typeof req.query.attendanceScope === 'string' ? req.query.attendanceScope : undefined;
    const summary = await getInternalUserSummary(userIdRaw, {
      dateFrom,
      dateTo,
      attendanceScope:
        attendanceScopeRaw === 'home' || attendanceScopeRaw === 'other' || attendanceScopeRaw === 'all'
          ? attendanceScopeRaw
          : undefined
    });

    return res.json({
      success: true,
      data: summary
    });
  } catch (error) {
    logger.error('scheduling_internal_user_summary_failed', { error });
    return res.status(500).json({
      success: false,
      message: 'Internal error'
    });
  }
});

export default router;
