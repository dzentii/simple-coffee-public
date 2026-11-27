import { Router } from 'express';
import Joi from 'joi';
import { authMiddleware, requireRole } from '../middleware/auth';
import { validateBody, validateQuery, validateParams } from '../middleware/validation';
import { getDashboardSummary, getUserSummary } from '../controllers/statsController'; // Импортируем новый контроллер
import { exportDashboardSummary, exportSchedule, exportUserSummary } from '../controllers/statsExportController';
import { ADMIN_MANAGER_BARISTA_ROLES, ADMIN_MANAGER_ROLES } from '../utils/roles';

const router = Router();

// Схема для параметра :userId (ObjectId)
const userIdParamSchema = Joi.object({
    userId: Joi.string().hex().length(24).required().description('ID пользователя')
});

// Схема валидации для квери-параметров дашборда (Общая статистика)
const queryDashboardSummarySchema = Joi.object({
    dateFrom: Joi.date().iso().optional().description('Начальная дата диапазона (ISO)'),
    dateTo: Joi.date().iso().optional().description('Конечная дата диапазона (ISO)'),
    coffeeShopId: Joi.string().hex().length(24).optional().description('ID кофейни (только для Admin)'),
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

// Схема валидации для квери-параметров статистики пользователя
const queryUserSummarySchema = Joi.object({
    dateFrom: Joi.date().iso().optional().description('Начальная дата диапазона (ISO)'),
    dateTo: Joi.date().iso().optional().description('Конечная дата диапазона (ISO)'),
    attendanceScope: Joi.string().valid('all', 'home', 'other').optional().description('Фильтр attendance')
});


/* ===========================
        STATS ROUTES
============================ */

// GET /api/stats/dashboard-summary — ключевые метрики для дашборда кофейни
router.get(
    '/dashboard-summary',
    authMiddleware,
    requireRole(ADMIN_MANAGER_ROLES),
    validateQuery(queryDashboardSummarySchema),
    getDashboardSummary
);

// GET /api/stats/user-summary/:userId — статистика по конкретному пользователю
router.get(
    '/user-summary/:userId',
    authMiddleware,
    // Barista может смотреть только СВОЮ статистику (проверка в контроллере)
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

// EXPORT: USER SUMMARY → Excel
router.get(
    '/user-summary/:userId/export',
    authMiddleware,
    requireRole(ADMIN_MANAGER_BARISTA_ROLES),
    validateParams(userIdParamSchema),
    validateQuery(queryUserSummarySchema),
    exportUserSummary
);


export default router;
