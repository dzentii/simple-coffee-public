import { Router } from 'express';
import { authMiddleware, requireRole } from '../middleware/auth';
import { validateBody, validateQuery } from '../middleware/validation';
import {
  finishAttendanceHandler,
  forceFinishAttendanceHandler,
  getAttendancesHandler,
  getMyAttendancesHandler,
  startAttendanceHandler
} from '../controllers/attendanceController';
import {
  queryAttendanceListSchema,
  queryMyAttendanceSchema,
  shiftAttendanceActionSchema
} from '../validation/attendanceSchemas';
import { ADMIN_MANAGER_ROLES } from '../utils/roles';

const router = Router();

router.get('/', authMiddleware, requireRole(ADMIN_MANAGER_ROLES), validateQuery(queryAttendanceListSchema), getAttendancesHandler);
router.get('/mine', authMiddleware, validateQuery(queryMyAttendanceSchema), getMyAttendancesHandler);
router.post('/start', authMiddleware, validateBody(shiftAttendanceActionSchema), startAttendanceHandler);
router.post('/finish', authMiddleware, validateBody(shiftAttendanceActionSchema), finishAttendanceHandler);
router.post('/force-finish', authMiddleware, requireRole(ADMIN_MANAGER_ROLES), validateBody(shiftAttendanceActionSchema), forceFinishAttendanceHandler);

export default router;
