import { errorHandler } from '../../middleware/errorHandler';
import { createBaseApp } from '../common/createBaseApp';
import { createProxyMiddleware } from '../common/createProxyMiddleware';
import { notFoundHandler } from '../common/notFound';
import { setupSwaggerDocs } from '../../common/swagger';
import { gatewaySwagger } from './swagger';
import { authMiddleware, requireRole } from '../../middleware/auth';
import { callInternalService, InternalServiceError } from '../../services/internalClient';
import { logger } from '../../utils/logger';

const app = createBaseApp('api-gateway');
setupSwaggerDocs(app, gatewaySwagger);

const authServiceUrl = process.env.AUTH_SERVICE_URL || 'http://localhost:5001';
const identityServiceUrl = process.env.IDENTITY_SERVICE_URL || 'http://localhost:5002';
const schedulingServiceUrl = process.env.SCHEDULING_SERVICE_URL || 'http://localhost:5003';
const statsServiceUrl = process.env.STATS_SERVICE_URL || 'http://localhost:5004';

app.use('/api/auth', createProxyMiddleware(authServiceUrl));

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

const resolveInternalServiceErrorMessage = (
  error: InternalServiceError,
  fallbackMessage: string
): string => {
  if (
    error.responseBody &&
    typeof error.responseBody === 'object' &&
    'message' in error.responseBody &&
    typeof (error.responseBody as { message?: unknown }).message === 'string'
  ) {
    return (error.responseBody as { message: string }).message;
  }

  return fallbackMessage;
};

app.post('/api/admin/moodle/sync', authMiddleware, requireRole(['admin']), async (req, res) => {
  try {
    const criteriaKey = getQueryString(req.query.criteriaKey);
    const criteriaValue = getQueryString(req.query.criteriaValue);

    const response = await callInternalService<{
      success: boolean;
      data?: {
        criteria: {
          key: string;
          value: string;
        };
        totalFetched: number;
        created: number;
        updated: number;
        skipped: number;
        skippedServiceUsers: number;
      };
      message?: string;
    }>(identityServiceUrl, '/internal/identity/moodle/sync', {
      method: 'POST',
      query: {
        criteriaKey,
        criteriaValue
      }
    });

    return res.json(response);
  } catch (error) {
    if (error instanceof InternalServiceError) {
      return res.status(error.statusCode).json({
        success: false,
        message: resolveInternalServiceErrorMessage(error, 'Failed to run Moodle sync')
      });
    }

    logger.error('gateway_admin_moodle_sync_failed', { error });
    return res.status(500).json({
      success: false,
      message: 'Failed to run Moodle sync'
    });
  }
});

app.post('/api/admin/profosmotr/sync', authMiddleware, requireRole(['admin']), async (req, res) => {
  try {
    const organizationRef = getQueryString(req.query.organizationRef);

    const response = await callInternalService<{
      success: boolean;
      data?: {
        organizationsProcessed: number;
        totalFetched: number;
        createdRecords: number;
        updatedRecords: number;
        matchedRecords: number;
        unmatchedRecords: number;
        ambiguousRecords: number;
        birthDateConflicts: number;
        userBirthDatesUpdated: number;
        medicalBooksUpdated: number;
      };
      message?: string;
    }>(identityServiceUrl, '/internal/identity/profosmotr/sync', {
      method: 'POST',
      query: {
        organizationRef
      }
    });

    return res.json(response);
  } catch (error) {
    if (error instanceof InternalServiceError) {
      return res.status(error.statusCode).json({
        success: false,
        message: resolveInternalServiceErrorMessage(error, 'Failed to run Profosmotr sync')
      });
    }

    logger.error('gateway_admin_profosmotr_sync_failed', { error });
    return res.status(500).json({
      success: false,
      message: 'Failed to run Profosmotr sync'
    });
  }
});

app.get('/api/admin/profosmotr/raw', authMiddleware, requireRole(['admin']), async (req, res) => {
  try {
    const organizationRef = getQueryString(req.query.organizationRef);
    if (!organizationRef) {
      return res.status(400).json({
        success: false,
        message: 'organizationRef query parameter is required'
      });
    }

    const response = await callInternalService<{
      success: boolean;
      data?: unknown;
      message?: string;
    }>(identityServiceUrl, '/internal/identity/profosmotr/raw', {
      method: 'GET',
      query: {
        organizationRef
      }
    });

    return res.json(response);
  } catch (error) {
    if (error instanceof InternalServiceError) {
      return res.status(error.statusCode).json({
        success: false,
        message: resolveInternalServiceErrorMessage(error, 'Failed to fetch raw Profosmotr data')
      });
    }

    logger.error('gateway_admin_profosmotr_raw_failed', { error });
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch raw Profosmotr data'
    });
  }
});

app.get('/api/admin/moodle/raw-users', authMiddleware, requireRole(['admin']), async (req, res) => {
  try {
    const criteriaKey = getQueryString(req.query.criteriaKey);
    const criteriaValue = getQueryString(req.query.criteriaValue);

    const response = await callInternalService<{
      success: boolean;
      data?: unknown;
      message?: string;
    }>(identityServiceUrl, '/internal/identity/moodle/raw-users', {
      method: 'GET',
      query: {
        criteriaKey,
        criteriaValue
      }
    });

    return res.json(response);
  } catch (error) {
    if (error instanceof InternalServiceError) {
      return res.status(error.statusCode).json({
        success: false,
        message: resolveInternalServiceErrorMessage(error, 'Failed to fetch raw Moodle users')
      });
    }

    logger.error('gateway_admin_moodle_raw_users_failed', { error });
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch raw Moodle users'
    });
  }
});

app.get(
  '/api/admin/moodle/raw-users-by-field',
  authMiddleware,
  requireRole(['admin']),
  async (req, res) => {
    try {
      const field = getQueryString(req.query.field);
      const values = getQueryStringArray(req.query.values);

      if (!field || !values.length) {
        return res.status(400).json({
          success: false,
          message: 'field and values query parameters are required'
        });
      }

      const response = await callInternalService<{
        success: boolean;
        data?: unknown;
        message?: string;
      }>(identityServiceUrl, '/internal/identity/moodle/raw-users-by-field', {
        method: 'GET',
        query: {
          field,
          values: values.join(',')
        }
      });

      return res.json(response);
    } catch (error) {
      if (error instanceof InternalServiceError) {
        return res.status(error.statusCode).json({
          success: false,
          message: resolveInternalServiceErrorMessage(
            error,
            'Failed to fetch raw Moodle users by field'
          )
        });
      }

      logger.error('gateway_admin_moodle_raw_users_by_field_failed', { error });
      return res.status(500).json({
        success: false,
        message: 'Failed to fetch raw Moodle users by field'
      });
    }
  }
);

app.get('/api/admin/moodle/trainee/coffee-shops', authMiddleware, requireRole(['admin', 'supervisor']), async (req, res) => {
  try {
    const userRole = typeof req.user?.role === 'string' ? req.user.role : '';
    const userCoffeeShop =
      typeof req.user?.coffeeShop === 'string' ? req.user.coffeeShop : undefined;

    const response = await callInternalService<{
      success: boolean;
      data?: {
        coffeeShops: Array<{
          id: string;
          _id: string;
          name: string;
          moodleName?: string | null;
        }>;
      };
      message?: string;
    }>(identityServiceUrl, '/internal/identity/trainee-creator/coffee-shops', {
      method: 'GET',
      query: {
        role: userRole,
        coffeeShopId: userCoffeeShop
      }
    });

    return res.json(response);
  } catch (error) {
    if (error instanceof InternalServiceError) {
      return res.status(error.statusCode).json({
        success: false,
        message: resolveInternalServiceErrorMessage(
          error,
          'Failed to fetch coffee shops for trainee creator'
        )
      });
    }

    logger.error('gateway_admin_moodle_trainee_shops_failed', { error });
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch coffee shops for trainee creator'
    });
  }
});

app.post('/api/admin/moodle/trainees', authMiddleware, requireRole(['admin', 'supervisor']), async (req, res) => {
  try {
    const userRole = typeof req.user?.role === 'string' ? req.user.role : '';
    const userCoffeeShop =
      typeof req.user?.coffeeShop === 'string' ? req.user.coffeeShop : undefined;

    const response = await callInternalService<{
      success: boolean;
      data?: unknown;
      message?: string;
    }>(identityServiceUrl, '/internal/identity/moodle/create-trainee', {
      method: 'POST',
      body: {
        ...req.body,
        requesterRole: userRole,
        requesterCoffeeShopId: userCoffeeShop
      }
    });

    return res.status(201).json(response);
  } catch (error) {
    if (error instanceof InternalServiceError) {
      return res.status(error.statusCode).json({
        success: false,
        message: resolveInternalServiceErrorMessage(
          error,
          'Failed to create Moodle trainee account'
        )
      });
    }

    logger.error('gateway_admin_moodle_create_trainee_failed', { error });
    return res.status(500).json({
      success: false,
      message: 'Failed to create Moodle trainee account'
    });
  }
});

app.use('/api/users', createProxyMiddleware(identityServiceUrl));
app.use('/api/coffee-shops', createProxyMiddleware(identityServiceUrl));
app.use('/api/shifts', createProxyMiddleware(schedulingServiceUrl));
app.use('/api/attendance', createProxyMiddleware(schedulingServiceUrl));
app.use('/api/vacancies', createProxyMiddleware(schedulingServiceUrl));
app.use('/api/wishes', createProxyMiddleware(schedulingServiceUrl));
app.use('/api/penalties', createProxyMiddleware(schedulingServiceUrl));
app.use('/api/stats', createProxyMiddleware(statsServiceUrl));

app.use(notFoundHandler);
app.use(errorHandler);

export default app;
