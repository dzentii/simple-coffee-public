import {
  ChannelCredentials,
  Client,
  credentials,
  ServiceError,
  status as grpcStatus
} from '@grpc/grpc-js';
import { createInternalServiceMetadata } from '../grpc/internalMetadata';
import { loadGrpcPackage } from '../grpc/loadProto';
import { callInternalService } from './internalClient';
import { InternalServiceError } from './internalClient';

export interface SchedulingDashboardSummary {
  totalShifts: number;
  totalShiftHours: number;
  pendingWishesCount: number;
  totalPayroll: number;
  totalPenaltiesInPeriod: number;
  netLaborCost: number;
  attendanceSessionsCount: number;
  attendanceCompletedSessionsCount: number;
  attendanceActiveSessionsCount: number;
  attendanceTotalMinutesInPeriod: number;
  attendanceTotalHoursInPeriod: number;
  attendanceHomeMinutesInPeriod: number;
  attendanceHomeHoursInPeriod: number;
  attendanceOtherMinutesInPeriod: number;
  attendanceOtherHoursInPeriod: number;
  attendanceLateMinutesInPeriod: number;
  attendancePayroll: number;
  attendanceScope: 'all' | 'home' | 'other';
}

export interface SchedulingUserSummary {
  totalShiftsInPeriod: number;
  totalHoursInPeriod: number;
  wishesSubmitted: number;
  totalPenaltiesAmount: number;
  pastShiftsCount: number;
  futureShiftsCount: number;
  attendanceSessionsCount: number;
  attendanceCompletedSessionsCount: number;
  attendanceActiveSessionsCount: number;
  attendanceTotalMinutesInPeriod: number;
  attendanceTotalHoursInPeriod: number;
  attendanceHomeMinutesInPeriod: number;
  attendanceHomeHoursInPeriod: number;
  attendanceOtherMinutesInPeriod: number;
  attendanceOtherHoursInPeriod: number;
  attendanceLateMinutesInPeriod: number;
  attendancePayroll: number;
  attendanceScope: 'all' | 'home' | 'other';
}

interface SchedulingDashboardResponse {
  success: boolean;
  data?: SchedulingDashboardSummary;
}

interface SchedulingUserResponse {
  success: boolean;
  data?: SchedulingUserSummary;
}

interface SchedulingDashboardGrpcResponse {
  totalShifts: number;
  totalShiftHours: number;
  pendingWishesCount: number;
  totalPayroll: number;
  totalPenaltiesInPeriod: number;
  netLaborCost: number;
  attendanceSessionsCount: number;
  attendanceCompletedSessionsCount: number;
  attendanceActiveSessionsCount: number;
  attendanceTotalMinutesInPeriod: number;
  attendanceTotalHoursInPeriod: number;
  attendanceHomeMinutesInPeriod: number;
  attendanceHomeHoursInPeriod: number;
  attendanceOtherMinutesInPeriod: number;
  attendanceOtherHoursInPeriod: number;
  attendanceLateMinutesInPeriod: number;
  attendancePayroll: number;
  attendanceScope: 'all' | 'home' | 'other';
}

interface SchedulingUserGrpcResponse {
  totalShiftsInPeriod: number;
  totalHoursInPeriod: number;
  wishesSubmitted: number;
  totalPenaltiesAmount: number;
  pastShiftsCount: number;
  futureShiftsCount: number;
  attendanceSessionsCount: number;
  attendanceCompletedSessionsCount: number;
  attendanceActiveSessionsCount: number;
  attendanceTotalMinutesInPeriod: number;
  attendanceTotalHoursInPeriod: number;
  attendanceHomeMinutesInPeriod: number;
  attendanceHomeHoursInPeriod: number;
  attendanceOtherMinutesInPeriod: number;
  attendanceOtherHoursInPeriod: number;
  attendanceLateMinutesInPeriod: number;
  attendancePayroll: number;
  attendanceScope: 'all' | 'home' | 'other';
}

interface SchedulingGrpcClient extends Client {
  getDashboardSummary(
    request: {
      dateFrom?: string;
      dateTo?: string;
      coffeeShopId?: string;
      attendanceScope?: 'all' | 'home' | 'other';
    },
    metadata: ReturnType<typeof createInternalServiceMetadata>,
    callback: (error: ServiceError | null, response: SchedulingDashboardGrpcResponse) => void
  ): void;
  getUserSummary(
    request: {
      userId: string;
      dateFrom?: string;
      dateTo?: string;
      attendanceScope?: 'all' | 'home' | 'other';
    },
    metadata: ReturnType<typeof createInternalServiceMetadata>,
    callback: (error: ServiceError | null, response: SchedulingUserGrpcResponse) => void
  ): void;
}

const grpcPackage = loadGrpcPackage('scheduling.proto') as any;
const SchedulingGrpcService = grpcPackage.simplecoffee.scheduling.v1
  .SchedulingInternalService as new (
  address: string,
  channelCredentials: ChannelCredentials
) => SchedulingGrpcClient;

let cachedSchedulingGrpcClient: SchedulingGrpcClient | null = null;

const mapGrpcCodeToHttp = (code?: number): number => {
  switch (code) {
    case grpcStatus.INVALID_ARGUMENT:
      return 400;
    case grpcStatus.UNAUTHENTICATED:
      return 401;
    case grpcStatus.PERMISSION_DENIED:
      return 403;
    case grpcStatus.NOT_FOUND:
      return 404;
    case grpcStatus.UNAVAILABLE:
      return 503;
    default:
      return 500;
  }
};

const toInternalServiceError = (error: ServiceError): InternalServiceError => {
  return new InternalServiceError(
    `Scheduling gRPC request failed: ${error.code}`,
    mapGrpcCodeToHttp(error.code),
    {
      message: error.message,
      code: error.code
    }
  );
};

const getSchedulingGrpcUrl = (): string => process.env.SCHEDULING_GRPC_URL || 'localhost:6003';

const getSchedulingGrpcClient = (): SchedulingGrpcClient => {
  if (!cachedSchedulingGrpcClient) {
    cachedSchedulingGrpcClient = new SchedulingGrpcService(
      getSchedulingGrpcUrl(),
      credentials.createInsecure()
    );
  }

  return cachedSchedulingGrpcClient;
};

const grpcUnary = <T>(
  invoke: (
    metadata: ReturnType<typeof createInternalServiceMetadata>,
    callback: (error: ServiceError | null, response: T) => void
  ) => void
): Promise<T> => {
  return new Promise<T>((resolve, reject) => {
    const metadata = createInternalServiceMetadata();
    invoke(metadata, (error, response) => {
      if (error) {
        return reject(toInternalServiceError(error));
      }
      return resolve(response);
    });
  });
};

const getSchedulingUrl = (): string => {
  if (process.env.USE_SCHEDULING_SERVICE !== 'true') {
    throw new Error('USE_SCHEDULING_SERVICE is disabled');
  }

  const url = process.env.SCHEDULING_SERVICE_URL;
  if (!url) {
    throw new Error('SCHEDULING_SERVICE_URL is not configured');
  }
  return url;
};

const useSchedulingGrpc = (): boolean => {
  return process.env.USE_SCHEDULING_GRPC === 'true';
};

export const getSchedulingDashboardSummary = async (params: {
  dateFrom?: string;
  dateTo?: string;
  coffeeShopId?: string;
  attendanceScope?: 'all' | 'home' | 'other';
}): Promise<SchedulingDashboardSummary> => {
  if (useSchedulingGrpc()) {
    const client = getSchedulingGrpcClient();
    const response = await grpcUnary<SchedulingDashboardGrpcResponse>((metadata, callback) =>
      client.getDashboardSummary(
        {
          dateFrom: params.dateFrom,
          dateTo: params.dateTo,
          coffeeShopId: params.coffeeShopId,
          attendanceScope: params.attendanceScope
        },
        metadata,
        callback
      )
    );

    return {
      totalShifts: response.totalShifts || 0,
      totalShiftHours: response.totalShiftHours || 0,
      pendingWishesCount: response.pendingWishesCount || 0,
      totalPayroll: response.totalPayroll || 0,
      totalPenaltiesInPeriod: response.totalPenaltiesInPeriod || 0,
      netLaborCost: response.netLaborCost || 0,
      attendanceSessionsCount: response.attendanceSessionsCount || 0,
      attendanceCompletedSessionsCount: response.attendanceCompletedSessionsCount || 0,
      attendanceActiveSessionsCount: response.attendanceActiveSessionsCount || 0,
      attendanceTotalMinutesInPeriod: response.attendanceTotalMinutesInPeriod || 0,
      attendanceTotalHoursInPeriod: response.attendanceTotalHoursInPeriod || 0,
      attendanceHomeMinutesInPeriod: response.attendanceHomeMinutesInPeriod || 0,
      attendanceHomeHoursInPeriod: response.attendanceHomeHoursInPeriod || 0,
      attendanceOtherMinutesInPeriod: response.attendanceOtherMinutesInPeriod || 0,
      attendanceOtherHoursInPeriod: response.attendanceOtherHoursInPeriod || 0,
      attendanceLateMinutesInPeriod: response.attendanceLateMinutesInPeriod || 0,
      attendancePayroll: response.attendancePayroll || 0,
      attendanceScope: response.attendanceScope || 'all'
    };
  }

  const response = await callInternalService<SchedulingDashboardResponse>(
    getSchedulingUrl(),
    '/internal/scheduling/dashboard-summary',
    {
      query: params
    }
  );

  return (
    response.data || {
      totalShifts: 0,
      totalShiftHours: 0,
      pendingWishesCount: 0,
      totalPayroll: 0,
      totalPenaltiesInPeriod: 0,
      netLaborCost: 0,
      attendanceSessionsCount: 0,
      attendanceCompletedSessionsCount: 0,
      attendanceActiveSessionsCount: 0,
      attendanceTotalMinutesInPeriod: 0,
      attendanceTotalHoursInPeriod: 0,
      attendanceHomeMinutesInPeriod: 0,
      attendanceHomeHoursInPeriod: 0,
      attendanceOtherMinutesInPeriod: 0,
      attendanceOtherHoursInPeriod: 0,
      attendanceLateMinutesInPeriod: 0,
      attendancePayroll: 0,
      attendanceScope: params.attendanceScope || 'all'
    }
  );
};

export const getSchedulingUserSummary = async (
  userId: string,
  params: { dateFrom?: string; dateTo?: string; attendanceScope?: 'all' | 'home' | 'other' }
): Promise<SchedulingUserSummary> => {
  if (useSchedulingGrpc()) {
    const client = getSchedulingGrpcClient();
    const response = await grpcUnary<SchedulingUserGrpcResponse>((metadata, callback) =>
      client.getUserSummary(
        {
          userId,
          dateFrom: params.dateFrom,
          dateTo: params.dateTo,
          attendanceScope: params.attendanceScope
        },
        metadata,
        callback
      )
    );

    return {
      totalShiftsInPeriod: response.totalShiftsInPeriod || 0,
      totalHoursInPeriod: response.totalHoursInPeriod || 0,
      wishesSubmitted: response.wishesSubmitted || 0,
      totalPenaltiesAmount: response.totalPenaltiesAmount || 0,
      pastShiftsCount: response.pastShiftsCount || 0,
      futureShiftsCount: response.futureShiftsCount || 0,
      attendanceSessionsCount: response.attendanceSessionsCount || 0,
      attendanceCompletedSessionsCount: response.attendanceCompletedSessionsCount || 0,
      attendanceActiveSessionsCount: response.attendanceActiveSessionsCount || 0,
      attendanceTotalMinutesInPeriod: response.attendanceTotalMinutesInPeriod || 0,
      attendanceTotalHoursInPeriod: response.attendanceTotalHoursInPeriod || 0,
      attendanceHomeMinutesInPeriod: response.attendanceHomeMinutesInPeriod || 0,
      attendanceHomeHoursInPeriod: response.attendanceHomeHoursInPeriod || 0,
      attendanceOtherMinutesInPeriod: response.attendanceOtherMinutesInPeriod || 0,
      attendanceOtherHoursInPeriod: response.attendanceOtherHoursInPeriod || 0,
      attendanceLateMinutesInPeriod: response.attendanceLateMinutesInPeriod || 0,
      attendancePayroll: response.attendancePayroll || 0,
      attendanceScope: response.attendanceScope || 'all'
    };
  }

  const response = await callInternalService<SchedulingUserResponse>(
    getSchedulingUrl(),
    `/internal/scheduling/users/${userId}/summary`,
    {
      query: params
    }
  );

  return (
    response.data || {
      totalShiftsInPeriod: 0,
      totalHoursInPeriod: 0,
      wishesSubmitted: 0,
      totalPenaltiesAmount: 0,
      pastShiftsCount: 0,
      futureShiftsCount: 0,
      attendanceSessionsCount: 0,
      attendanceCompletedSessionsCount: 0,
      attendanceActiveSessionsCount: 0,
      attendanceTotalMinutesInPeriod: 0,
      attendanceTotalHoursInPeriod: 0,
      attendanceHomeMinutesInPeriod: 0,
      attendanceHomeHoursInPeriod: 0,
      attendanceOtherMinutesInPeriod: 0,
      attendanceOtherHoursInPeriod: 0,
      attendanceLateMinutesInPeriod: 0,
      attendancePayroll: 0,
      attendanceScope: params.attendanceScope || 'all'
    }
  );
};
