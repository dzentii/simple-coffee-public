import { Router } from 'express';
import {
    getShifts,
    getShiftById,
    createShift,
    updateShift,
    deleteShift
} from '../controllers/shiftController';
import { authMiddleware, requireRole } from '../middleware/auth';
import {
    queryShiftsSchema,
    createShiftSchema,
    updateShiftSchema
} from '../validation/schedulingSchemas';
import {
    validateBody,
    validateParams,
    validateQuery
} from '../middleware/validation';
import Joi from 'joi';
import { ADMIN_MANAGER_ROLES } from '../utils/roles';

const objectIdParamSchema = Joi.object({
    id: Joi.string().hex().length(24).required()
});

const router = Router();

// GET /api/shifts — список смен
router.get(
    '/',
    authMiddleware,
    validateQuery(queryShiftsSchema),
    getShifts
);

// GET /api/shifts/:id — получение смены
router.get(
    '/:id',
    authMiddleware,
    validateParams(objectIdParamSchema),
    getShiftById
);

// POST /api/shifts — создание смены (Admin, Manager)
router.post(
    '/',
    authMiddleware,
    requireRole(ADMIN_MANAGER_ROLES),
    validateBody(createShiftSchema),
    createShift
);

// PUT /api/shifts/:id — обновление смены (Admin, Manager)
router.put(
    '/:id',
    authMiddleware,
    requireRole(ADMIN_MANAGER_ROLES),
    validateParams(objectIdParamSchema),
    validateBody(updateShiftSchema),
    updateShift
);

// DELETE /api/shifts/:id — удаление смены (Admin, Manager)
router.delete(
    '/:id',
    authMiddleware,
    requireRole(ADMIN_MANAGER_ROLES),
    validateParams(objectIdParamSchema),
    deleteShift
);

export default router;
