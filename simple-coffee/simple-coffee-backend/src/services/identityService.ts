import { Types } from 'mongoose';
import {
  ChannelCredentials,
  Client,
  credentials,
  ServiceError,
  status as grpcStatus
} from '@grpc/grpc-js';
import { User } from '../models/User';
import { CoffeeShop } from '../models/CoffeeShop';
import { callInternalService, InternalServiceError } from './internalClient';
import { createInternalServiceMetadata } from '../grpc/internalMetadata';
import { loadGrpcPackage } from '../grpc/loadProto';
import { UserRole, isValidUserRole } from '../utils/roles';
import {
  composePersonFullName,
  getPersonNameWithFallback
} from '../utils/personName';
import { decryptPersonalText } from '../utils/personalDataCrypto';
import { matchesSearchText } from '../utils/searchText';
import { getSharedCoffeeShopIdsByEntrepreneur, CoffeeShopEntrepreneurScopeSource } from '../utils/coffeeShopEntrepreneurScope';

export interface IdentityUserSnapshot {
  id: string;
  email: string;
  fullName: string;
  lastName?: string | null;
  firstName?: string | null;
  patronymic?: string | null;
  role: UserRole;
  coffeeShopId: string | null;
  hourlyRate: number;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface IdentityUserSearchResult {
  id: string;
  _id: string;
  fullName: string;
  position?: string | null;
  coffeeShop: {
    id: string;
    _id: string;
    name?: string | null;
  } | null;
}

export interface IdentityCoffeeShopSnapshot {
  id: string;
  _id: string;
  name?: string | null;
  address?: string | null;
  openTime?: string | null;
  closeTime?: string | null;
  timezone?: string | null;
  isActive?: boolean;
  attendanceAllowedIps?: string[];
  individualEntrepreneurId?: string | null;
}

const normalizeUserId = (user: any): string => {
  if (!user) {
    return '';
  }

  if (typeof user.id === 'string' && user.id.trim()) {
    return user.id.trim();
  }

  const rawId = user._id;
  if (!rawId) {
    return '';
  }

  if (typeof rawId === 'string') {
    return rawId.trim();
  }

  if (rawId instanceof Types.ObjectId) {
    return rawId.toHexString();
  }

  if (typeof rawId === 'object') {
    const nestedId = (rawId as { $oid?: unknown; toString?: () => string }).$oid;
    if (typeof nestedId === 'string' && nestedId.trim()) {
      return nestedId.trim();
    }

    if (typeof (rawId as { toString?: () => string }).toString === 'function') {
      const asString = rawId.toString();
      if (asString && asString !== '[object Object]') {
        return asString.trim();
      }
    }
  }

  return String(rawId).trim();
};

interface IdentityUserResponse {
  success: boolean;
  data?: {
    user: IdentityUserSnapshot;
  };
}

interface IdentityUserSearchResponse {
  success: boolean;
  data?: {
    users: IdentityUserSearchResult[];
  };
}

interface IdentityCoffeeShopResponse {
  success: boolean;
  data?: {
    coffeeShop: IdentityCoffeeShopSnapshot;
  };
}

interface IdentityCoffeeShopEntrepreneurGroupResponse {
  success: boolean;
  data?: {
    coffeeShopIds: string[];
  };
}

interface IdentityBaristaCountResponse {
  success: boolean;
  data?: {
    count: number;
  };
}

interface IdentityGrpcUser {
  id: string;
  email: string;
  fullName: string;
  lastName?: string;
  firstName?: string;
  patronymic?: string;
  role: UserRole;
  coffeeShopId: string;
  hourlyRate: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

interface IdentityGrpcUserResponse {
  user?: IdentityGrpcUser;
}

interface CountActiveBaristasGrpcResponse {
  count: number;
}

const POSITION_ADMIN = 'Администратор';
const POSITION_MANAGER = 'Менеджер';
const POSITION_SUPERVISOR = 'Управляющий';
const POSITION_BARISTA = 'Бариста';
const POSITION_TRAINEE = 'Стажер';

const toDateOrNull = (value: unknown): Date | null => {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }

  if (typeof value === 'string' || typeof value === 'number') {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  return null;
};

const getRoleDisplayPosition = (role: UserRole): string => {
  if (role === 'admin') {
    return POSITION_ADMIN;
  }

  if (role === 'manager') {
    return POSITION_MANAGER;
  }

  if (role === 'supervisor') {
    return POSITION_SUPERVISOR;
  }

  return POSITION_BARISTA;
};

const getComputedPosition = (roleRaw: unknown, trainingCenterCompletedAtRaw: unknown): string => {
  const role: UserRole = isValidUserRole(roleRaw) ? roleRaw : 'barista';
  if ((role === 'barista' || role === 'manager') && !toDateOrNull(trainingCenterCompletedAtRaw)) {
    return POSITION_TRAINEE;
  }

  return getRoleDisplayPosition(role);
};

interface IdentityGrpcClient extends Client {
  authenticate(
    request: { email: string; password: string },
    metadata: ReturnType<typeof createInternalServiceMetadata>,
    callback: (error: ServiceError | null, response: IdentityGrpcUserResponse) => void
  ): void;
  getUserById(
    request: { userId: string },
    metadata: ReturnType<typeof createInternalServiceMetadata>,
    callback: (error: ServiceError | null, response: IdentityGrpcUserResponse) => void
  ): void;
  countActiveBaristas(
    request: { coffeeShopId?: string },
    metadata: ReturnType<typeof createInternalServiceMetadata>,
    callback: (error: ServiceError | null, response: CountActiveBaristasGrpcResponse) => void
  ): void;
}

const grpcPackage = loadGrpcPackage('identity.proto') as any;
const IdentityGrpcService = grpcPackage.simplecoffee.identity.v1
  .IdentityInternalService as new (
  address: string,
  channelCredentials: ChannelCredentials
) => IdentityGrpcClient;

let cachedIdentityGrpcClient: IdentityGrpcClient | null = null;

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
    `Identity gRPC request failed: ${error.code}`,
    mapGrpcCodeToHttp(error.code),
    {
      message: error.message,
      code: error.code
    }
  );
};

const getIdentityGrpcUrl = (): string => process.env.IDENTITY_GRPC_URL || 'localhost:6002';

const getIdentityGrpcClient = (): IdentityGrpcClient => {
  if (!cachedIdentityGrpcClient) {
    cachedIdentityGrpcClient = new IdentityGrpcService(
      getIdentityGrpcUrl(),
      credentials.createInsecure()
    );
  }

  return cachedIdentityGrpcClient;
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

const useIdentityService = (): boolean => {
  return process.env.USE_IDENTITY_SERVICE === 'true' && Boolean(process.env.IDENTITY_SERVICE_URL);
};

const useIdentityGrpc = (): boolean => {
  return process.env.USE_IDENTITY_GRPC === 'true';
};

const normalizeCoffeeShopId = (coffeeShop: any): string | null => {
  if (!coffeeShop) {
    return null;
  }

  if (typeof coffeeShop === 'string') {
    return coffeeShop;
  }

  if (coffeeShop instanceof Types.ObjectId) {
    return coffeeShop.toHexString();
  }

  if (typeof coffeeShop === 'object') {
    const id = coffeeShop.id || coffeeShop._id;
    return id ? String(id) : null;
  }

  return String(coffeeShop);
};

const normalizeCoffeeShopEntrepreneurId = (value: unknown): string => {
  if (!value) {
    return '';
  }

  if (typeof value === 'string') {
    return value.trim();
  }

  if (value instanceof Types.ObjectId) {
    return value.toHexString();
  }

  if (typeof value === 'object') {
    const record = value as { id?: unknown; _id?: unknown; toHexString?: () => string };
    if (typeof record.id === 'string' && record.id.trim()) {
      return record.id.trim();
    }

    if (typeof record._id === 'string' && record._id.trim()) {
      return record._id.trim();
    }

    if (record._id instanceof Types.ObjectId) {
      return record._id.toHexString();
    }

    if (typeof record.toHexString === 'function') {
      return record.toHexString();
    }
  }

  return '';
};

const buildSearchableIdentityUserValues = (user: any): unknown[] => {
  const coffeeShopName =
    typeof user.coffeeShop === 'object' ? (user.coffeeShop as any)?.name ?? null : null;

  return [
    composePersonFullName(user.lastName, user.firstName, user.patronymic, user.fullName),
    decryptPersonalText(user.fullName),
    decryptPersonalText(user.lastName),
    decryptPersonalText(user.firstName),
    decryptPersonalText(user.patronymic),
    decryptPersonalText(user.email),
    decryptPersonalText(user.phone),
    decryptPersonalText(user.medicalBookNumber),
    decryptPersonalText(user.role),
    coffeeShopName
  ];
};

const MILLISECONDS_IN_DAY = 24 * 60 * 60 * 1000;

const toStartOfUtcDay = (date: Date): number => {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
};

const isTerminationDatePassed = (terminationDate: unknown, now: Date = new Date()): boolean => {
  if (!(terminationDate instanceof Date) || Number.isNaN(terminationDate.getTime())) {
    return false;
  }

  const daysLeft = Math.floor(
    (toStartOfUtcDay(terminationDate) - toStartOfUtcDay(now)) / MILLISECONDS_IN_DAY
  );

  return daysLeft < 0;
};

const escapeRegExp = (value: string): string => {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
};

const mapGrpcUser = (user: IdentityGrpcUser): IdentityUserSnapshot => {
  return {
    id: user.id,
    email: user.email,
    fullName: composePersonFullName(
      user.lastName,
      user.firstName,
      user.patronymic,
      user.fullName
    ),
    lastName: user.lastName || null,
    firstName: user.firstName || null,
    patronymic: user.patronymic || null,
    role: user.role,
    coffeeShopId: user.coffeeShopId || null,
    hourlyRate: user.hourlyRate,
    isActive: user.isActive,
    createdAt: user.createdAt || undefined,
    updatedAt: user.updatedAt || undefined
  };
};

const mapLocalUser = (user: any): IdentityUserSnapshot => {
  const isActive = Boolean(user.isActive) && !isTerminationDatePassed(user.terminationDate);
  const personName = getPersonNameWithFallback(
    user.fullName,
    user.lastName,
    user.firstName,
    user.patronymic
  );

  return {
    id: user.id,
    email: user.email,
    fullName: composePersonFullName(
      user.lastName,
      user.firstName,
      user.patronymic,
      user.fullName
    ),
    lastName: personName.lastName,
    firstName: personName.firstName,
    patronymic: personName.patronymic,
    role: user.role,
    coffeeShopId: normalizeCoffeeShopId(user.coffeeShop),
    hourlyRate: user.hourlyRate,
    isActive,
    createdAt: user.createdAt ? new Date(user.createdAt).toISOString() : undefined,
    updatedAt: user.updatedAt ? new Date(user.updatedAt).toISOString() : undefined
  };
};

export const authenticateIdentityUser = async (
  email: string,
  password: string
): Promise<IdentityUserSnapshot | null> => {
  if (useIdentityGrpc()) {
    try {
      const client = getIdentityGrpcClient();
      const response = await grpcUnary<IdentityGrpcUserResponse>((metadata, callback) =>
        client.authenticate(
          {
            email,
            password
          },
          metadata,
          callback
        )
      );

      return response.user ? mapGrpcUser(response.user) : null;
    } catch (error) {
      if (error instanceof InternalServiceError && (error.statusCode === 401 || error.statusCode === 404)) {
        return null;
      }

      throw error;
    }
  }

  if (useIdentityService()) {
    try {
      const response = await callInternalService<IdentityUserResponse>(
        process.env.IDENTITY_SERVICE_URL!,
        '/internal/identity/authenticate',
        {
          method: 'POST',
          body: { email, password }
        }
      );

      return response.data?.user || null;
    } catch (error) {
      if (error instanceof InternalServiceError && (error.statusCode === 401 || error.statusCode === 404)) {
        return null;
      }

      throw error;
    }
  }

  const user = await User.findOne({ email, isActive: true }).select('+password').populate('coffeeShop');
  if (!user) {
    return null;
  }

  const isValidPassword = await user.comparePassword(password);
  if (!isValidPassword) {
    return null;
  }

  return mapLocalUser(user);
};

export const getIdentityUserById = async (userId: string): Promise<IdentityUserSnapshot | null> => {
  if (useIdentityGrpc()) {
    try {
      const client = getIdentityGrpcClient();
      const response = await grpcUnary<IdentityGrpcUserResponse>((metadata, callback) =>
        client.getUserById(
          {
            userId
          },
          metadata,
          callback
        )
      );

      return response.user ? mapGrpcUser(response.user) : null;
    } catch (error) {
      if (error instanceof InternalServiceError && error.statusCode === 404) {
        return null;
      }

      throw error;
    }
  }

  if (useIdentityService()) {
    try {
      const response = await callInternalService<IdentityUserResponse>(
        process.env.IDENTITY_SERVICE_URL!,
        `/internal/identity/users/${userId}`
      );

      return response.data?.user || null;
    } catch (error) {
      if (error instanceof InternalServiceError && error.statusCode === 404) {
        return null;
      }

      throw error;
    }
  }

  const user = await User.findById(userId).select('-password').populate('coffeeShop');
  if (!user) {
    return null;
  }

  return mapLocalUser(user);
};

export const getIdentityCoffeeShopById = async (
  coffeeShopId: string
): Promise<IdentityCoffeeShopSnapshot | null> => {
  const normalizedId = typeof coffeeShopId === 'string' ? coffeeShopId.trim() : '';

  if (!normalizedId) {
    return null;
  }

  if (useIdentityService()) {
    try {
      const response = await callInternalService<IdentityCoffeeShopResponse>(
        process.env.IDENTITY_SERVICE_URL!,
        `/internal/identity/coffee-shops/${normalizedId}`
      );

      return response.data?.coffeeShop || null;
    } catch (error) {
      if (error instanceof InternalServiceError && error.statusCode === 404) {
        return null;
      }

      throw error;
    }
  }

  const coffeeShop = await CoffeeShop.findById(normalizedId).select(
    'name address openTime closeTime timezone isActive attendanceAllowedIps individualEntrepreneurId individualEntrepreneur'
  );
  if (!coffeeShop) {
    return null;
  }

  return {
    id: coffeeShop.id,
    _id: coffeeShop.id,
    name: coffeeShop.name,
    address: coffeeShop.address,
    openTime: coffeeShop.openTime || null,
    closeTime: coffeeShop.closeTime || null,
    timezone: coffeeShop.timezone,
    isActive: coffeeShop.isActive,
    attendanceAllowedIps: Array.isArray(coffeeShop.attendanceAllowedIps)
      ? coffeeShop.attendanceAllowedIps
      : [],
    individualEntrepreneurId: normalizeCoffeeShopEntrepreneurId(coffeeShop.individualEntrepreneurId)
      || null
  };
};

export const getIdentityCoffeeShopIdsBySharedEntrepreneur = async (
  coffeeShopId: string
): Promise<string[]> => {
  const normalizedId = typeof coffeeShopId === 'string' ? coffeeShopId.trim() : '';

  if (!normalizedId) {
    return [];
  }

  if (useIdentityService()) {
    try {
      const response = await callInternalService<IdentityCoffeeShopEntrepreneurGroupResponse>(
        process.env.IDENTITY_SERVICE_URL!,
        `/internal/identity/coffee-shops/${normalizedId}/entrepreneur-group`
      );

      return Array.isArray(response.data?.coffeeShopIds) ? response.data?.coffeeShopIds || [] : [];
    } catch (error) {
      if (error instanceof InternalServiceError && error.statusCode === 404) {
        return [];
      }

      throw error;
    }
  }

  const coffeeShops = await CoffeeShop.find({})
    .select('_id individualEntrepreneurId individualEntrepreneur')
    .lean<Array<CoffeeShopEntrepreneurScopeSource & { _id: Types.ObjectId }>>();

  return getSharedCoffeeShopIdsByEntrepreneur(coffeeShops, normalizedId);
};

export const getIdentityUsersByIds = async (
  userIds: string[]
): Promise<Record<string, IdentityUserSnapshot>> => {
  const uniqueIds = Array.from(new Set(userIds.filter((id) => typeof id === 'string' && id.trim() !== '')));

  if (uniqueIds.length === 0) {
    return {};
  }

  const entries = await Promise.all(
    uniqueIds.map(async (id) => {
      try {
        const user = await getIdentityUserById(id);
        return [id, user] as const;
      } catch (_error) {
        return [id, null] as const;
      }
    })
  );

  const usersById: Record<string, IdentityUserSnapshot> = {};
  for (const [id, user] of entries) {
    if (user) {
      usersById[id] = user;
    }
  }

  return usersById;
};

export const countActiveBaristas = async (coffeeShopId?: string): Promise<number> => {
  if (useIdentityGrpc()) {
    const client = getIdentityGrpcClient();
    const response = await grpcUnary<CountActiveBaristasGrpcResponse>((metadata, callback) =>
      client.countActiveBaristas(
        {
          coffeeShopId
        },
        metadata,
        callback
      )
    );

    return response.count || 0;
  }

  if (useIdentityService()) {
    const response = await callInternalService<IdentityBaristaCountResponse>(
      process.env.IDENTITY_SERVICE_URL!,
      '/internal/identity/baristas/count',
      {
        query: {
          coffeeShopId
        }
      }
    );

    return response.data?.count || 0;
  }

  const filter: Record<string, unknown> = {
    role: 'barista',
    isActive: true
  };

  if (coffeeShopId) {
    filter.coffeeShop = coffeeShopId;
  }

  return User.countDocuments(filter);
};

export const searchIdentityUsers = async ({
  query,
  role,
  coffeeShopId,
  limit = 15
}: {
  query: string;
  role?: string;
  coffeeShopId?: string;
  limit?: number;
}): Promise<IdentityUserSearchResult[]> => {
  const normalizedQuery = typeof query === 'string' ? query.trim() : '';
  if (!normalizedQuery) {
    return [];
  }

  const normalizedLimit = Math.min(Math.max(limit, 1), 15);

  if (useIdentityService()) {
    const response = await callInternalService<IdentityUserSearchResponse>(
      process.env.IDENTITY_SERVICE_URL!,
      '/internal/identity/users/search',
      {
        query: {
          query: normalizedQuery,
          role,
          coffeeShopId,
          limit: normalizedLimit
        }
      }
    );

    return response.data?.users || [];
  }

  const todayStart = new Date(toStartOfUtcDay(new Date()));

  const filter: Record<string, unknown> = {
    isActive: true,
    $or: [
      { terminationDate: { $exists: false } },
      { terminationDate: null },
      { terminationDate: { $gte: todayStart } }
    ]
  };

  if (role) {
    if (role === 'manager') {
      filter.role = { $in: ['manager', 'supervisor'] };
    } else {
      filter.role = role;
    }
  } else {
    filter.role = { $in: ['barista', 'manager', 'supervisor'] };
  }

  if (coffeeShopId) {
    const sharedCoffeeShopIds = await getIdentityCoffeeShopIdsBySharedEntrepreneur(coffeeShopId);
    if (sharedCoffeeShopIds.length === 0) {
      return [];
    }

    filter.coffeeShop = { $in: sharedCoffeeShopIds };
  }

  const users = await User.find(filter)
    .select(
      'fullName lastName firstName patronymic email phone medicalBookNumber role coffeeShop terminationDate isActive trainingCenterCompletedAt'
    )
    .populate('coffeeShop', 'name')
    .lean({ getters: true });

  return users
    .filter((user) => matchesSearchText(normalizedQuery, buildSearchableIdentityUserValues(user)))
    .sort((left, right) =>
      String(left.fullName || '').localeCompare(String(right.fullName || ''), 'ru', {
        sensitivity: 'base'
      })
    )
    .slice(0, normalizedLimit)
    .map((user) => {
      const coffeeShopId = normalizeCoffeeShopId(user.coffeeShop);
      const coffeeShopName =
        typeof user.coffeeShop === 'object' ? (user.coffeeShop as any)?.name : null;

      return {
        id: normalizeUserId(user),
        _id: normalizeUserId(user),
        fullName: composePersonFullName(
          user.lastName,
          user.firstName,
          user.patronymic,
          user.fullName
        ),
        position: getComputedPosition(user.role, user.trainingCenterCompletedAt),
        coffeeShop: coffeeShopId ? { id: coffeeShopId, _id: coffeeShopId, name: coffeeShopName } : null
      };
    });
};
