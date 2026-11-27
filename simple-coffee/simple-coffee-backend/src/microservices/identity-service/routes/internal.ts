import { Router } from 'express';
import { internalAuth } from '../../common/internalAuth';
import { logger } from '../../../utils/logger';
import {
  authenticateInternalUser,
  countInternalActiveBaristas,
  getInternalCoffeeShopById,
  getInternalCoffeeShopIdsBySharedEntrepreneur,
  getInternalCoffeeShopsForTraineeCreator,
  getInternalUserById,
  isValidCoffeeShopId,
  isValidIdentityUserId,
  searchInternalUsers
} from '../internalService';
import {
  createMoodleTraineeAccount,
  getRawMoodleUsers,
  getRawMoodleUsersByField,
  MoodleRequestError,
  type SyncMoodleUsersResult,
  syncMoodleUsers
} from '../../../services/moodleService';
import { appendTraineeToGoogleSheet } from '../../../services/googleTraineeSheetService';
import {
  getRawProfosmotrOrganizationExport,
  ProfosmotrRequestError,
  syncProfosmotrRecords
} from '../../../services/profosmotrService';

const router = Router();

router.use(internalAuth);

const getQueryString = (value: unknown): string | undefined => {
  if (typeof value !== 'string') {
    return undefined;
  }

  const trimmed = value.trim();
  return trimmed || undefined;
};

const getQueryStringArray = (value: unknown): string[] => {
  if (typeof value === 'string') {
    return value
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);
  }

  if (Array.isArray(value)) {
    return value
      .flatMap((part) => (typeof part === 'string' ? part.split(',') : []))
      .map((part) => part.trim())
      .filter(Boolean);
  }

  return [];
};

const getBodyString = (value: unknown): string => {
  if (typeof value !== 'string') {
    return '';
  }

  return value.trim();
};

router.post('/authenticate', async (req, res) => {
  try {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Email and password are required'
      });
    }

    const user = await authenticateInternalUser(email, password);
    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Invalid credentials'
      });
    }

    return res.json({
      success: true,
      data: {
        user
      }
    });
  } catch (error) {
    logger.error('identity_internal_auth_failed', { error });
    return res.status(500).json({
      success: false,
      message: 'Internal error'
    });
  }
});

router.get('/users/search', async (req, res) => {
  try {
    const query = getQueryString(req.query.query);
    const roleRaw = getQueryString(req.query.role);
    const limitRaw = getQueryString(req.query.limit);
    const coffeeShopId = getQueryString(req.query.coffeeShopId);

    if (!query) {
      return res.status(400).json({
        success: false,
        message: 'query is required'
      });
    }

    if (roleRaw && !['barista', 'manager', 'supervisor'].includes(roleRaw)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid role'
      });
    }

    if (coffeeShopId && !isValidCoffeeShopId(coffeeShopId)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid coffeeShopId'
      });
    }

    let limit = 15;
    if (limitRaw) {
      const parsed = Number(limitRaw);
      if (!Number.isNaN(parsed) && parsed > 0) {
        limit = Math.min(parsed, 50);
      }
    }

    const users = await searchInternalUsers({
      query,
      role: roleRaw as any,
      coffeeShopId: coffeeShopId || undefined,
      limit
    });

    return res.json({
      success: true,
      data: {
        users
      }
    });
  } catch (error) {
    logger.error('identity_internal_search_users_failed', { error });
    return res.status(500).json({
      success: false,
      message: 'Internal error'
    });
  }
});

router.get('/coffee-shops/:id/entrepreneur-group', async (req, res) => {
  try {
    const coffeeShopId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
    if (!coffeeShopId || !isValidCoffeeShopId(coffeeShopId)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid coffeeShopId'
      });
    }

    const coffeeShopIds = await getInternalCoffeeShopIdsBySharedEntrepreneur(coffeeShopId);

    return res.json({
      success: true,
      data: {
        coffeeShopIds
      }
    });
  } catch (error) {
    logger.error('identity_internal_get_coffee_shop_entrepreneur_group_failed', { error });
    return res.status(500).json({
      success: false,
      message: 'Internal error'
    });
  }
});

router.get('/users/:id', async (req, res) => {
  try {
    if (!isValidIdentityUserId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid user id'
      });
    }

    const user = await getInternalUserById(req.params.id);
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }

    return res.json({
      success: true,
      data: {
        user
      }
    });
  } catch (error) {
    logger.error('identity_internal_get_user_failed', { error });
    return res.status(500).json({
      success: false,
      message: 'Internal error'
    });
  }
});

router.get('/coffee-shops/:id', async (req, res) => {
  try {
    const coffeeShopId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
    if (!coffeeShopId || !isValidCoffeeShopId(coffeeShopId)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid coffeeShopId'
      });
    }

    const coffeeShop = await getInternalCoffeeShopById(coffeeShopId);
    if (!coffeeShop) {
      return res.status(404).json({
        success: false,
        message: 'Coffee shop not found'
      });
    }

    return res.json({
      success: true,
      data: {
        coffeeShop
      }
    });
  } catch (error) {
    logger.error('identity_internal_get_coffee_shop_failed', { error });
    return res.status(500).json({
      success: false,
      message: 'Internal error'
    });
  }
});

router.get('/trainee-creator/coffee-shops', async (req, res) => {
  try {
    const role = getQueryString(req.query.role);
    const coffeeShopId = getQueryString(req.query.coffeeShopId);

    if (!role || !['admin', 'supervisor'].includes(role)) {
      return res.status(400).json({
        success: false,
        message: 'role must be admin or supervisor'
      });
    }

    const coffeeShops = await getInternalCoffeeShopsForTraineeCreator({
      requesterRole: role as 'admin' | 'supervisor',
      requesterCoffeeShopId: coffeeShopId || null
    });

    return res.json({
      success: true,
      data: {
        coffeeShops
      }
    });
  } catch (error) {
    logger.error('identity_internal_get_trainee_creator_shops_failed', { error });
    return res.status(500).json({
      success: false,
      message: 'Internal error'
    });
  }
});

router.get('/baristas/count', async (req, res) => {
  try {
    const coffeeShopId =
      typeof req.query.coffeeShopId === 'string' ? req.query.coffeeShopId.trim() : undefined;

    if (!isValidCoffeeShopId(coffeeShopId)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid coffeeShopId'
      });
    }

    const count = await countInternalActiveBaristas(coffeeShopId);

    return res.json({
      success: true,
      data: {
        count
      }
    });
  } catch (error) {
    logger.error('identity_internal_count_baristas_failed', { error });
    return res.status(500).json({
      success: false,
      message: 'Internal error'
    });
  }
});

router.post('/moodle/create-trainee', async (req, res) => {
  try {
    const requesterRole = getBodyString(req.body?.requesterRole);
    const requesterCoffeeShopId = getBodyString(req.body?.requesterCoffeeShopId);
    const requestedCoffeeShopId = getBodyString(req.body?.coffeeShopId);

    if (!['admin', 'supervisor'].includes(requesterRole)) {
      return res.status(400).json({
        success: false,
        message: 'requesterRole must be admin or supervisor'
      });
    }

    const targetCoffeeShopId =
      requesterRole === 'supervisor' ? requesterCoffeeShopId : requestedCoffeeShopId;

    if (!targetCoffeeShopId || !isValidCoffeeShopId(targetCoffeeShopId)) {
      return res.status(400).json({
        success: false,
        message: 'Valid coffeeShopId is required'
      });
    }

    if (
      requesterRole === 'supervisor' &&
      requestedCoffeeShopId &&
      requestedCoffeeShopId !== requesterCoffeeShopId
    ) {
      return res.status(403).json({
        success: false,
        message: 'Supervisor can create trainee account only for own coffee shop'
      });
    }

    const coffeeShop = await getInternalCoffeeShopById(targetCoffeeShopId);
    if (!coffeeShop) {
      return res.status(404).json({
        success: false,
        message: 'Coffee shop not found'
      });
    }

    const branchName = getBodyString(coffeeShop.moodleName) || coffeeShop.name;

    const result = await createMoodleTraineeAccount({
      lastName: getBodyString(req.body?.lastName),
      firstName: getBodyString(req.body?.firstName),
      patronymic: getBodyString(req.body?.patronymic),
      email: getBodyString(req.body?.email),
      phone: getBodyString(req.body?.phone),
      branchName
    });

    try {
      await appendTraineeToGoogleSheet({
        coffeeShopName: branchName,
        lastName: getBodyString(req.body?.lastName),
        firstName: getBodyString(req.body?.firstName),
        patronymic: getBodyString(req.body?.patronymic)
      });
    } catch (error) {
      logger.warn('identity_internal_google_trainee_sheet_sync_failed', {
        error: error instanceof Error ? error.message : error,
        coffeeShopId: coffeeShop.id,
        coffeeShopName: branchName
      });
    }

    let moodleSync: SyncMoodleUsersResult | null = null;
    let moodleSyncError: string | null = null;
    try {
      moodleSync = await syncMoodleUsers({
        criteriaKey: 'email',
        criteriaValue: result.email
      });
    } catch (error) {
      moodleSyncError = error instanceof Error ? error.message : 'Moodle sync failed';
      logger.warn('identity_internal_moodle_create_trainee_followup_sync_failed', {
        error: moodleSyncError,
        email: result.email,
        coffeeShopId: coffeeShop.id,
        coffeeShopName: branchName
      });
    }

    return res.status(201).json({
      success: true,
      data: {
        ...result,
        moodleSync,
        moodleSyncError,
        coffeeShop: {
          id: coffeeShop.id,
          _id: coffeeShop._id,
          name: coffeeShop.name
        }
      }
    });
  } catch (error) {
    if (error instanceof MoodleRequestError) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message
      });
    }

    logger.error('identity_internal_moodle_create_trainee_failed', { error });
    return res.status(500).json({
      success: false,
      message: 'Moodle trainee account create failed'
    });
  }
});

router.post('/moodle/sync', async (req, res) => {
  try {
    const criteriaKey = getQueryString(req.query.criteriaKey);
    const criteriaValue = getQueryString(req.query.criteriaValue);
    const result = await syncMoodleUsers({
      criteriaKey,
      criteriaValue
    });

    return res.json({
      success: true,
      data: result
    });
  } catch (error) {
    if (error instanceof MoodleRequestError) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message
      });
    }

    logger.error('identity_internal_moodle_sync_failed', { error });
    return res.status(500).json({
      success: false,
      message: 'Moodle sync failed'
    });
  }
});

router.post('/profosmotr/sync', async (req, res) => {
  try {
    const organizationRef = getQueryString(req.query.organizationRef);
    const result = await syncProfosmotrRecords({
      organizationRef
    });

    return res.json({
      success: true,
      data: result
    });
  } catch (error) {
    if (error instanceof ProfosmotrRequestError) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message
      });
    }

    logger.error('identity_internal_profosmotr_sync_failed', { error });
    return res.status(500).json({
      success: false,
      message: 'Profosmotr sync failed'
    });
  }
});

router.get('/profosmotr/raw', async (req, res) => {
  try {
    const organizationRef = getQueryString(req.query.organizationRef);
    if (!organizationRef) {
      return res.status(400).json({
        success: false,
        message: 'organizationRef query parameter is required'
      });
    }

    const result = await getRawProfosmotrOrganizationExport(organizationRef);

    return res.json({
      success: true,
      data: result
    });
  } catch (error) {
    if (error instanceof ProfosmotrRequestError) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message
      });
    }

    logger.error('identity_internal_profosmotr_raw_failed', { error });
    return res.status(500).json({
      success: false,
      message: 'Profosmotr raw export request failed'
    });
  }
});

router.get('/moodle/raw-users', async (req, res) => {
  try {
    const criteriaKey = getQueryString(req.query.criteriaKey);
    const criteriaValue = getQueryString(req.query.criteriaValue);
    const result = await getRawMoodleUsers({
      criteriaKey,
      criteriaValue
    });

    return res.json({
      success: true,
      data: result
    });
  } catch (error) {
    if (error instanceof MoodleRequestError) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message
      });
    }

    logger.error('identity_internal_moodle_raw_users_failed', { error });
    return res.status(500).json({
      success: false,
      message: 'Moodle raw users request failed'
    });
  }
});

router.get('/moodle/raw-users-by-field', async (req, res) => {
  try {
    const field = getQueryString(req.query.field);
    const values = getQueryStringArray(req.query.values);

    if (!field || !values.length) {
      return res.status(400).json({
        success: false,
        message: 'field and values query parameters are required'
      });
    }

    const result = await getRawMoodleUsersByField(field, values);

    return res.json({
      success: true,
      data: result
    });
  } catch (error) {
    if (error instanceof MoodleRequestError) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message
      });
    }

    logger.error('identity_internal_moodle_raw_users_by_field_failed', { error });
    return res.status(500).json({
      success: false,
      message: 'Moodle raw users by field request failed'
    });
  }
});

export default router;
