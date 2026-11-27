import { Router } from 'express';
import { authMiddleware, requireRole } from '../middleware/auth';
import { validateBody, validateParams, validateQuery } from '../middleware/validation';
import {
  assignVacancyCandidates,
  createVacancy,
  deleteVacancy,
  getMoonlighting,
  getVacancies,
  getVacancyById,
  removeVacancyAssignment,
  searchVacancyCandidates
} from '../controllers/vacancyController';
import {
  assignVacancyCandidatesSchema,
  assignmentIdSchema,
  createVacancySchema,
  deleteVacancySchema,
  queryMoonlightingSchema,
  queryVacanciesSchema,
  searchVacancyCandidatesSchema,
  vacancyIdSchema
} from '../validation/vacancySchemas';
import { ADMIN_MANAGER_ROLES } from '../utils/roles';

const router = Router();

router.get(
  '/candidates',
  authMiddleware,
  requireRole(ADMIN_MANAGER_ROLES),
  validateQuery(searchVacancyCandidatesSchema),
  searchVacancyCandidates
);

router.get(
  '/moonlighting',
  authMiddleware,
  requireRole(ADMIN_MANAGER_ROLES),
  validateQuery(queryMoonlightingSchema),
  getMoonlighting
);

router.get(
  '/',
  authMiddleware,
  requireRole(ADMIN_MANAGER_ROLES),
  validateQuery(queryVacanciesSchema),
  getVacancies
);

router.get(
  '/:id',
  authMiddleware,
  requireRole(ADMIN_MANAGER_ROLES),
  validateParams(vacancyIdSchema),
  getVacancyById
);

router.post(
  '/',
  authMiddleware,
  requireRole(ADMIN_MANAGER_ROLES),
  validateBody(createVacancySchema),
  createVacancy
);

router.post(
  '/:id/assign',
  authMiddleware,
  requireRole(ADMIN_MANAGER_ROLES),
  validateParams(vacancyIdSchema),
  validateBody(assignVacancyCandidatesSchema),
  assignVacancyCandidates
);

router.delete(
  '/:id/assignments/:assignmentId',
  authMiddleware,
  requireRole(ADMIN_MANAGER_ROLES),
  validateParams(assignmentIdSchema),
  removeVacancyAssignment
);

router.delete(
  '/:id',
  authMiddleware,
  requireRole(ADMIN_MANAGER_ROLES),
  validateParams(vacancyIdSchema),
  validateBody(deleteVacancySchema),
  deleteVacancy
);

export default router;
