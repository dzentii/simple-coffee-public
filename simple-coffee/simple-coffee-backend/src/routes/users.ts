import { Router } from 'express';
import { 
  getStaffTable,
  getMedicalWorkersTable,
  getStaffSummaryTable,
  getUserMedicalCard,
  getUserMedicalBook,
  updateUserMedicalBook,
  updateStaffProfile,
  getUsers, 
  getUserById, 
  createUser, 
  updateUser, 
  deleteUser, 
  //activateUser 
} from '../controllers/userController';
import { requireRole } from '../middleware/auth';
import { 
  validateBody, 
  validateParams, 
  validateQuery 
} from '../middleware/validation';
import {
  createUserSchema,
  exportTableRowsSchema,
  queryMedicalWorkersTableSchema,
  queryStaffSummarySchema,
  updateStaffProfileSchema,
  updateUserMedicalBookSchema,
  queryStaffTableSchema,
  updateUserSchema, 
  userIdSchema, 
  queryUsersSchema 
} from '../validation/userSchemas';
import { ADMIN_MANAGER_ROLES } from '../utils/roles';
import { exportMedicalTable, exportStaffTable } from '../controllers/userExportController';

const router = Router();

router.get(
  '/staff-table',
  requireRole(ADMIN_MANAGER_ROLES),
  validateQuery(queryStaffTableSchema),
  getStaffTable
);

router.post(
  '/staff-table/export',
  requireRole(ADMIN_MANAGER_ROLES),
  validateBody(exportTableRowsSchema),
  exportStaffTable
);

router.get(
  '/medical-table',
  requireRole(ADMIN_MANAGER_ROLES),
  validateQuery(queryMedicalWorkersTableSchema),
  getMedicalWorkersTable
);

router.post(
  '/medical-table/export',
  requireRole(ADMIN_MANAGER_ROLES),
  validateBody(exportTableRowsSchema),
  exportMedicalTable
);

router.get(
  '/staff-summary',
  requireRole(ADMIN_MANAGER_ROLES),
  validateQuery(queryStaffSummarySchema),
  getStaffSummaryTable
);

router.get(
  '/:id/medical-card',
  requireRole(ADMIN_MANAGER_ROLES),
  validateParams(userIdSchema),
  getUserMedicalCard
);

router.get(
  '/:id/medical-book',
  requireRole(ADMIN_MANAGER_ROLES),
  validateParams(userIdSchema),
  getUserMedicalBook
);

router.patch(
  '/:id/medical-book',
  requireRole(ADMIN_MANAGER_ROLES),
  validateParams(userIdSchema),
  validateBody(updateUserMedicalBookSchema),
  updateUserMedicalBook
);

router.patch(
  '/:id/staff-profile',
  requireRole(ADMIN_MANAGER_ROLES),
  validateParams(userIdSchema),
  validateBody(updateStaffProfileSchema),
  updateStaffProfile
);

// Остальные роуты требуют прав администратора
router.use(requireRole(['admin']));

// GET /api/users - список пользователей с фильтрацией и пагинацией
router.get('/', validateQuery(queryUsersSchema), getUsers);

// GET /api/users/:id - получить пользователя по ID
router.get('/:id', validateParams(userIdSchema), getUserById);

// POST /api/users - создать нового пользователя
router.post('/', validateBody(createUserSchema), createUser);

// PUT /api/users/:id - обновить пользователя
router.put('/:id', validateParams(userIdSchema), validateBody(updateUserSchema), updateUser);

// DELETE /api/users/:id - деактивировать пользователя
router.delete('/:id', validateParams(userIdSchema), deleteUser);

// // PATCH /api/users/:id/activate - активировать пользователя
// router.patch('/:id/activate', validateParams(userIdSchema), activateUser);

export default router;
