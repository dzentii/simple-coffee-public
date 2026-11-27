import {
  sendUnaryData,
  Server,
  ServerCredentials,
  ServerUnaryCall,
  ServiceError,
  status
} from '@grpc/grpc-js';
import { isInternalGrpcMetadataAuthorized } from '../../grpc/internalMetadata';
import { loadGrpcPackage } from '../../grpc/loadProto';
import { logger } from '../../utils/logger';
import {
  getInternalDashboardSummary,
  getInternalUserSummary,
  isValidOptionalObjectId,
  isValidRequiredObjectId
} from './internalService';

interface DashboardSummaryRequest {
  dateFrom: string;
  dateTo: string;
  coffeeShopId: string;
}

interface DashboardSummaryResponse {
  totalShifts: number;
  totalShiftHours: number;
  pendingWishesCount: number;
  totalPayroll: number;
  totalPenaltiesInPeriod: number;
  netLaborCost: number;
}

interface UserSummaryRequest {
  userId: string;
  dateFrom: string;
  dateTo: string;
}

interface UserSummaryResponse {
  totalShiftsInPeriod: number;
  totalHoursInPeriod: number;
  wishesSubmitted: number;
  totalPenaltiesAmount: number;
  pastShiftsCount: number;
  futureShiftsCount: number;
}

interface StartedGrpcServer {
  shutdown: () => Promise<void>;
}

const grpcPackage = loadGrpcPackage('scheduling.proto') as any;
const schedulingServiceDefinition = grpcPackage.simplecoffee.scheduling.v1.SchedulingInternalService
  .service as any;

const toServiceError = (code: status, message: string): ServiceError => {
  return {
    name: 'ServiceError',
    message,
    code
  } as ServiceError;
};

const denyIfUnauthorized = <Req, Res>(
  call: ServerUnaryCall<Req, Res>,
  callback: sendUnaryData<Res>
): boolean => {
  if (isInternalGrpcMetadataAuthorized(call.metadata)) {
    return false;
  }

  callback(toServiceError(status.UNAUTHENTICATED, 'Invalid internal service token'));
  return true;
};

const getGrpcPort = (): number => {
  const parsed = Number(process.env.SCHEDULING_GRPC_PORT || 6003);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 6003;
};

export const startSchedulingGrpcServer = async (): Promise<StartedGrpcServer> => {
  const server = new Server();

  server.addService(schedulingServiceDefinition, {
    getDashboardSummary: async (
      call: ServerUnaryCall<DashboardSummaryRequest, DashboardSummaryResponse>,
      callback: sendUnaryData<DashboardSummaryResponse>
    ) => {
      if (denyIfUnauthorized(call, callback)) {
        return;
      }

      try {
        const dateFrom =
          typeof call.request.dateFrom === 'string' && call.request.dateFrom.trim()
            ? call.request.dateFrom.trim()
            : undefined;
        const dateTo =
          typeof call.request.dateTo === 'string' && call.request.dateTo.trim()
            ? call.request.dateTo.trim()
            : undefined;
        const coffeeShopId =
          typeof call.request.coffeeShopId === 'string' && call.request.coffeeShopId.trim()
            ? call.request.coffeeShopId.trim()
            : undefined;

        if (!isValidOptionalObjectId(coffeeShopId)) {
          callback(toServiceError(status.INVALID_ARGUMENT, 'Invalid coffeeShopId'));
          return;
        }

        const summary = await getInternalDashboardSummary({
          dateFrom,
          dateTo,
          coffeeShopId
        });

        callback(null, summary);
      } catch (error) {
        logger.error('scheduling_grpc_dashboard_summary_failed', { error });
        callback(toServiceError(status.INTERNAL, 'Internal error'));
      }
    },

    getUserSummary: async (
      call: ServerUnaryCall<UserSummaryRequest, UserSummaryResponse>,
      callback: sendUnaryData<UserSummaryResponse>
    ) => {
      if (denyIfUnauthorized(call, callback)) {
        return;
      }

      try {
        const userId = typeof call.request.userId === 'string' ? call.request.userId : '';
        const dateFrom =
          typeof call.request.dateFrom === 'string' && call.request.dateFrom.trim()
            ? call.request.dateFrom.trim()
            : undefined;
        const dateTo =
          typeof call.request.dateTo === 'string' && call.request.dateTo.trim()
            ? call.request.dateTo.trim()
            : undefined;

        if (!isValidRequiredObjectId(userId)) {
          callback(toServiceError(status.INVALID_ARGUMENT, 'Invalid userId'));
          return;
        }

        const summary = await getInternalUserSummary(userId, {
          dateFrom,
          dateTo
        });

        callback(null, summary);
      } catch (error) {
        logger.error('scheduling_grpc_user_summary_failed', { error });
        callback(toServiceError(status.INTERNAL, 'Internal error'));
      }
    }
  });

  const port = getGrpcPort();
  const bindAddress = `0.0.0.0:${port}`;

  await new Promise<void>((resolve, reject) => {
    server.bindAsync(bindAddress, ServerCredentials.createInsecure(), (error) => {
      if (error) {
        return reject(error);
      }

      logger.info('scheduling_grpc_started', { bindAddress });
      return resolve();
    });
  });

  return {
    shutdown: async () => {
      await new Promise<void>((resolve) => {
        server.tryShutdown(() => {
          logger.info('scheduling_grpc_stopped');
          resolve();
        });
      });
    }
  };
};
