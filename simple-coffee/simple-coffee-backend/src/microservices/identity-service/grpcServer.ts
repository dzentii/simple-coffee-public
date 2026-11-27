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
import { composePersonFullName } from '../../utils/personName';
import {
  authenticateInternalUser,
  countInternalActiveBaristas,
  getInternalUserById,
  isValidCoffeeShopId,
  isValidIdentityUserId
} from './internalService';

interface AuthenticateRequest {
  email: string;
  password: string;
}

interface GetUserByIdRequest {
  userId: string;
}

interface CountActiveBaristasRequest {
  coffeeShopId: string;
}

interface IdentityUser {
  id: string;
  email: string;
  fullName: string;
  lastName: string;
  firstName: string;
  patronymic: string;
  role: string;
  coffeeShopId: string;
  hourlyRate: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

interface IdentityUserResponse {
  user?: IdentityUser;
}

interface CountActiveBaristasResponse {
  count: number;
}

interface StartedGrpcServer {
  shutdown: () => Promise<void>;
}

const grpcPackage = loadGrpcPackage('identity.proto') as any;
const identityServiceDefinition = grpcPackage.simplecoffee.identity.v1.IdentityInternalService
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

const mapUserResponse = (user: any): IdentityUserResponse => {
  return {
    user: {
      id: user.id,
      email: user.email,
      fullName: composePersonFullName(
        user.lastName,
        user.firstName,
        user.patronymic,
        user.fullName
      ),
      lastName: user.lastName || '',
      firstName: user.firstName || '',
      patronymic: user.patronymic || '',
      role: user.role,
      coffeeShopId: user.coffeeShopId || '',
      hourlyRate: user.hourlyRate,
      isActive: user.isActive,
      createdAt: user.createdAt || '',
      updatedAt: user.updatedAt || ''
    }
  };
};

const getGrpcPort = (): number => {
  const parsed = Number(process.env.IDENTITY_GRPC_PORT || 6002);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 6002;
};

export const startIdentityGrpcServer = async (): Promise<StartedGrpcServer> => {
  const server = new Server();

  server.addService(identityServiceDefinition, {
    authenticate: async (
      call: ServerUnaryCall<AuthenticateRequest, IdentityUserResponse>,
      callback: sendUnaryData<IdentityUserResponse>
    ) => {
      if (denyIfUnauthorized(call, callback)) {
        return;
      }

      try {
        const email = typeof call.request.email === 'string' ? call.request.email : '';
        const password = typeof call.request.password === 'string' ? call.request.password : '';

        if (!email || !password) {
          callback(toServiceError(status.INVALID_ARGUMENT, 'Email and password are required'));
          return;
        }

        const user = await authenticateInternalUser(email, password);
        if (!user) {
          callback(toServiceError(status.UNAUTHENTICATED, 'Invalid credentials'));
          return;
        }

        callback(null, mapUserResponse(user));
      } catch (error) {
        logger.error('identity_grpc_authenticate_failed', { error });
        callback(toServiceError(status.INTERNAL, 'Internal error'));
      }
    },

    getUserById: async (
      call: ServerUnaryCall<GetUserByIdRequest, IdentityUserResponse>,
      callback: sendUnaryData<IdentityUserResponse>
    ) => {
      if (denyIfUnauthorized(call, callback)) {
        return;
      }

      try {
        const userId = typeof call.request.userId === 'string' ? call.request.userId : '';
        if (!isValidIdentityUserId(userId)) {
          callback(toServiceError(status.INVALID_ARGUMENT, 'Invalid user id'));
          return;
        }

        const user = await getInternalUserById(userId);
        if (!user) {
          callback(toServiceError(status.NOT_FOUND, 'User not found'));
          return;
        }

        callback(null, mapUserResponse(user));
      } catch (error) {
        logger.error('identity_grpc_get_user_failed', { error });
        callback(toServiceError(status.INTERNAL, 'Internal error'));
      }
    },

    countActiveBaristas: async (
      call: ServerUnaryCall<CountActiveBaristasRequest, CountActiveBaristasResponse>,
      callback: sendUnaryData<CountActiveBaristasResponse>
    ) => {
      if (denyIfUnauthorized(call, callback)) {
        return;
      }

      try {
        const coffeeShopId =
          typeof call.request.coffeeShopId === 'string' && call.request.coffeeShopId.trim()
            ? call.request.coffeeShopId.trim()
            : undefined;

        if (!isValidCoffeeShopId(coffeeShopId)) {
          callback(toServiceError(status.INVALID_ARGUMENT, 'Invalid coffeeShopId'));
          return;
        }

        const count = await countInternalActiveBaristas(coffeeShopId);
        callback(null, { count });
      } catch (error) {
        logger.error('identity_grpc_count_baristas_failed', { error });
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

      logger.info('identity_grpc_started', { bindAddress });
      return resolve();
    });
  });

  return {
    shutdown: async () => {
      await new Promise<void>((resolve) => {
        server.tryShutdown(() => {
          logger.info('identity_grpc_stopped');
          resolve();
        });
      });
    }
  };
};
