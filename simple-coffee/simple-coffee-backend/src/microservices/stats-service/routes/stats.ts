import { Router } from 'express';
import Joi from 'joi';
import { authMiddleware, requireRole } from '../../../middleware/auth';
import { validateBody, validateParams, validateQuery } from '../../../middleware/validation';
import { getDashboardSummary, getUserSummary } from '../controllers/statsController';
import { exportDashboardSummary, exportSchedule, exportUserSummary } from '../controllers/statsExportController';
import { ADMIN_MANAGER_BARISTA_ROLES, ADMIN_MANAGER_ROLES } from '../../../utils/roles';

const router = Router();

const userIdParamSchema = Joi.object({
  userId: Joi.string().hex().length(24).required().description('ID пользователя')
});

const queryDashboardSummarySchema = Joi.object({
  dateFrom: Joi.date().iso().optional().description('Начальная дата диапазона (ISO)'),
  dateTo: Joi.date().iso().optional().description('Конечная дата диапазона (ISO)'),
  coffeeShopId: Joi.string().hex().length(24).optional().description('ID кофейни (только для Admin)'),
  attendanceScope: Joi.string().valid('all', 'home', 'other').optional().description('Фильтр attendance')
});

const queryUserSummarySchema = Joi.object({
  dateFrom: Joi.date().iso().optional().description('Начальная дата диапазона (ISO)'),
  dateTo: Joi.date().iso().optional().description('Конечная дата диапазона (ISO)'),
  attendanceScope: Joi.string().valid('all', 'home', 'other').optional().description('Фильтр attendance')
});

const employeeIdsCsvRegex = /^([a-fA-F0-9]{24})(,[a-fA-F0-9]{24})*$/;
const shiftTypesCsvRegex = /^(work|barista|manager)(,(work|barista|manager))*$/;

const queryScheduleExportSchema = Joi.object({
  dateFrom: Joi.date().iso().required().description('Начальная дата диапазона (ISO)'),
  dateTo: Joi.date().iso().required().description('Конечная дата диапазона (ISO)'),
  coffeeShopId: Joi.string().hex().length(24).optional().description('ID кофейни (только для Admin)'),
  employeeIds: Joi.string().pattern(employeeIdsCsvRegex).allow('').optional().description('CSV со списком ID сотрудников'),
  shiftTypes: Joi.string().pattern(shiftTypesCsvRegex).allow('').optional().description('CSV со списком типов смен')
});

const scheduleExportBodySchema = Joi.object({
  dateFrom: Joi.date().iso().required().description('Начальная дата диапазона (ISO)'),
  dateTo: Joi.date().iso().required().description('Конечная дата диапазона (ISO)'),
  coffeeShopId: Joi.string().hex().length(24).optional().description('ID кофейни (только для Admin)'),
  employeeIds: Joi.array().items(Joi.string().hex().length(24)).optional().description('Список ID сотрудников'),
  shiftTypes: Joi.array().items(Joi.string().valid('work', 'barista', 'manager')).optional().description('Список типов смен')
});

router.get(
  '/dashboard-summary',
  authMiddleware,
  requireRole(ADMIN_MANAGER_ROLES),
  validateQuery(queryDashboardSummarySchema),
  getDashboardSummary
);

router.get(
  '/user-summary/:userId',
  authMiddleware,
  requireRole(ADMIN_MANAGER_BARISTA_ROLES),
  validateParams(userIdParamSchema),
  validateQuery(queryUserSummarySchema),
  getUserSummary
);

router.get(
  '/dashboard-summary/export',
  authMiddleware,
  requireRole(ADMIN_MANAGER_ROLES),
  validateQuery(queryDashboardSummarySchema),
  exportDashboardSummary
);

router.post(
  '/schedule/export',
  authMiddleware,
  requireRole(ADMIN_MANAGER_ROLES),
  validateBody(scheduleExportBodySchema),
  exportSchedule
);

router.get(
  '/schedule/export',
  authMiddleware,
  requireRole(ADMIN_MANAGER_ROLES),
  validateQuery(queryScheduleExportSchema),
  exportSchedule
);

router.get(
  '/user-summary/:userId/export',
  authMiddleware,
  requireRole(ADMIN_MANAGER_BARISTA_ROLES),
  validateParams(userIdParamSchema),
  validateQuery(queryUserSummarySchema),
  exportUserSummary
);

export default router;
