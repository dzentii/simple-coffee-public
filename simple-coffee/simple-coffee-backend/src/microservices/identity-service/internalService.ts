import Joi from 'joi';
import { Types } from 'mongoose';
import { User } from '../../models/User';
import { CoffeeShop } from '../../models/CoffeeShop';
import { UserRole, isValidUserRole } from '../../utils/roles';
import {
  composePersonFullName,
  getPersonNameWithFallback
} from '../../utils/personName';
import { decryptPersonalText } from '../../utils/personalDataCrypto';
import { matchesSearchText } from '../../utils/searchText';
import { getSharedCoffeeShopIdsByEntrepreneur, CoffeeShopEntrepreneurScopeSource } from '../../utils/coffeeShopEntrepreneurScope';

export interface IdentityInternalUser {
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

export interface IdentityInternalSearchUser {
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

export interface IdentityInternalCoffeeShop {
  id: string;
  _id: string;
  name: string;
  moodleName?: string | null;
  address: string;
  openTime?: string | null;
  closeTime?: string | null;
  timezone?: string | null;
  isActive: boolean;
  attendanceAllowedIps: string[];
  individualEntrepreneurId?: string | null;
}

export interface IdentityInternalTraineeCreatorCoffeeShop {
  id: string;
  _id: string;
  name: string;
  moodleName?: string | null;
}

export interface IdentityInternalCoffeeShopEntrepreneurGroup {
  coffeeShopIds: string[];
}

const userIdSchema = Joi.object({
  id: Joi.string().hex().length(24).required()
});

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

const MILLISECONDS_IN_DAY = 24 * 60 * 60 * 1000;
const POSITION_ADMIN = 'Администратор';
const POSITION_MANAGER = 'Менеджер';
const POSITION_SUPERVISOR = 'Управляющий';
const POSITION_BARISTA = 'Бариста';
const POSITION_TRAINEE = 'Стажер';

const toStartOfUtcDay = (date: Date): number => {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
};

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

const mapUser = (user: any): IdentityInternalUser => {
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
    isActive: Boolean(user.isActive) && !isTerminationDatePassed(user.terminationDate),
    createdAt: user.createdAt ? new Date(user.createdAt).toISOString() : undefined,
    updatedAt: user.updatedAt ? new Date(user.updatedAt).toISOString() : undefined
  };
};

export const isValidIdentityUserId = (id: string): boolean => {
  const { error } = userIdSchema.validate({ id });
  return !error;
};

export const isValidCoffeeShopId = (coffeeShopId?: string): boolean => {
  if (!coffeeShopId) {
    return true;
  }

  return Types.ObjectId.isValid(coffeeShopId);
};

export const authenticateInternalUser = async (
  emailRaw: string,
  passwordRaw: string
): Promise<IdentityInternalUser | null> => {
  const email = typeof emailRaw === 'string' ? emailRaw.trim().toLowerCase() : '';
  const password = typeof passwordRaw === 'string' ? passwordRaw : '';

  if (!email || !password) {
    return null;
  }

  const user = await User.findOne({ email, isActive: true }).select('+password').populate('coffeeShop');
  if (!user) {
    return null;
  }

  if (isTerminationDatePassed(user.terminationDate)) {
    return null;
  }

  const isValidPassword = await user.comparePassword(password);
  if (!isValidPassword) {
    return null;
  }

  return mapUser(user);
};

export const getInternalUserById = async (id: string): Promise<IdentityInternalUser | null> => {
  if (!isValidIdentityUserId(id)) {
    return null;
  }

  const user = await User.findById(id).select('-password').populate('coffeeShop');
  if (!user) {
    return null;
  }

  return mapUser(user);
};

export const getInternalCoffeeShopById = async (
  id: string
): Promise<IdentityInternalCoffeeShop | null> => {
  if (!id || !isValidCoffeeShopId(id)) {
    return null;
  }

  const coffeeShop = await CoffeeShop.findById(id).select(
    'name moodleName address openTime closeTime timezone isActive attendanceAllowedIps individualEntrepreneurId individualEntrepreneur'
  );
  if (!coffeeShop) {
    return null;
  }

  return {
    id: coffeeShop.id,
    _id: coffeeShop.id,
    name: coffeeShop.name,
    moodleName: coffeeShop.moodleName || null,
    address: coffeeShop.address,
    openTime: coffeeShop.openTime || null,
    closeTime: coffeeShop.closeTime || null,
    timezone: coffeeShop.timezone || null,
    isActive: coffeeShop.isActive,
    attendanceAllowedIps: Array.isArray(coffeeShop.attendanceAllowedIps)
      ? coffeeShop.attendanceAllowedIps
      : [],
    individualEntrepreneurId: normalizeCoffeeShopEntrepreneurId(coffeeShop.individualEntrepreneurId) || null
  };
};

export const getInternalCoffeeShopIdsBySharedEntrepreneur = async (
  id: string
): Promise<string[]> => {
  const normalizedId = typeof id === 'string' ? id.trim() : '';
  if (!normalizedId || !isValidCoffeeShopId(normalizedId)) {
    return [];
  }

  const coffeeShops = await CoffeeShop.find({})
    .select('_id individualEntrepreneurId individualEntrepreneur')
    .lean<Array<CoffeeShopEntrepreneurScopeSource & { _id: Types.ObjectId }>>();

  return getSharedCoffeeShopIdsByEntrepreneur(coffeeShops, normalizedId);
};

export const getInternalCoffeeShopsForTraineeCreator = async ({
  requesterRole,
  requesterCoffeeShopId
}: {
  requesterRole: UserRole;
  requesterCoffeeShopId?: string | null;
}): Promise<IdentityInternalTraineeCreatorCoffeeShop[]> => {
  if (requesterRole === 'admin') {
    const shops = await CoffeeShop.find({ isActive: true })
      .select('name moodleName')
      .sort({ name: 1 })
      .lean<{ _id: Types.ObjectId; name: string; moodleName?: string | null }[]>();

    return shops.map((shop) => {
      const shopId = String(shop._id);
      return {
        id: shopId,
        _id: shopId,
        name: shop.name,
        moodleName: shop.moodleName || null
      };
    });
  }

  if (requesterRole === 'supervisor') {
    const normalizedCoffeeShopId =
      typeof requesterCoffeeShopId === 'string' && requesterCoffeeShopId.trim()
        ? requesterCoffeeShopId.trim()
        : '';

    if (!normalizedCoffeeShopId || !Types.ObjectId.isValid(normalizedCoffeeShopId)) {
      return [];
    }

    const ownShop = await CoffeeShop.findOne({
      _id: normalizedCoffeeShopId,
      isActive: true
    })
      .select('name moodleName')
      .lean<{ _id: Types.ObjectId; name: string; moodleName?: string | null } | null>();

    if (!ownShop) {
      return [];
    }

    const shopId = String(ownShop._id);
    return [
      {
        id: shopId,
        _id: shopId,
        name: ownShop.name,
        moodleName: ownShop.moodleName || null
      }
    ];
  }

  return [];
};

export const countInternalActiveBaristas = async (coffeeShopId?: string): Promise<number> => {
  const normalizedCoffeeShopId =
    typeof coffeeShopId === 'string' && coffeeShopId.trim() ? coffeeShopId.trim() : undefined;
  const todayStart = new Date(toStartOfUtcDay(new Date()));

  const filter: Record<string, unknown> = {
    role: 'barista',
    isActive: true,
    $or: [
      { terminationDate: { $exists: false } },
      { terminationDate: null },
      { terminationDate: { $gte: todayStart } }
    ]
  };

  if (normalizedCoffeeShopId) {
    filter.coffeeShop = new Types.ObjectId(normalizedCoffeeShopId);
  }

  return User.countDocuments(filter);
};

export const searchInternalUsers = async ({
  query,
  role,
  coffeeShopId,
  limit = 15
}: {
  query: string;
  role?: UserRole | 'manager';
  coffeeShopId?: string;
  limit?: number;
}): Promise<IdentityInternalSearchUser[]> => {
  const normalizedQuery = typeof query === 'string' ? query.trim() : '';
  if (!normalizedQuery) {
    return [];
  }

  const normalizedLimit = Math.min(Math.max(limit, 1), 50);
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
    const sharedCoffeeShopIds = await getInternalCoffeeShopIdsBySharedEntrepreneur(coffeeShopId);
    if (sharedCoffeeShopIds.length === 0) {
      return [];
    }

    filter.coffeeShop = { $in: sharedCoffeeShopIds };
  }

  const users = await User.find(filter)
    .select(
      'fullName lastName firstName patronymic email phone medicalBookNumber role coffeeShop trainingCenterCompletedAt'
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
