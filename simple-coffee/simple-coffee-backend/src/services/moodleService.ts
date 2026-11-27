import { createDecipheriv, createHash } from 'crypto';
import { IUser, User } from '../models/User';
import { CoffeeShop, normalizeCoffeeShopName } from '../models/CoffeeShop';
import { logger } from '../utils/logger';
import { Types } from 'mongoose';
import { isValidUserRole } from '../utils/roles';
import { splitMoodleFullName } from '../utils/personName';

const DEFAULT_MOODLE_BASE_URL = 'https://learning.example.com';
const DEFAULT_MOODLE_MOBILE_SERVICE = 'moodle_mobile_app';
const DEFAULT_SYNC_CRITERIA_KEY = 'email';
const DEFAULT_SYNC_CRITERIA_VALUE = '%';
const DEFAULT_SYNC_ROLE: IUser['role'] = 'barista';
const DEFAULT_SYNC_HOURLY_RATE = 0;
const DEFAULT_BRANCH_FIELD_SHORTNAME = 'branch';
const DEFAULT_BRANCH_NULL_VALUE = 'Филиал не указан';
const DEFAULT_SERVICE_USER_FIELD_SHORTNAME = 'isserviceuser';
const DEFAULT_NEW_SHOP_ADDRESS = 'Адрес не указан';
const DEFAULT_NEW_SHOP_PHONE = '+7 000 000-00-00';
const DEFAULT_TRAINEE_ROLE_ID = 9;
const DEFAULT_TRAINEE_COURSE_IDS = [14, 15, 17, 30, 26, 31, 18];
const DEFAULT_TRAINEE_COHORT_ID = 8;
const DEFAULT_TRAINEE_LANG = 'ru';
const DEFAULT_TRAINEE_TIMEZONE = 'Asia/Yekaterinburg';
const TRAINEE_PHONE_REGEX = /^8\d{10}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MOODLE_EMAIL_FALLBACK_DOMAIN = (
  process.env.MOODLE_EMAIL_FALLBACK_DOMAIN || 'moodle.local'
)
  .trim()
  .toLowerCase();
const MOODLE_BRANCH_FIELD_SHORTNAME = (
  process.env.MOODLE_BRANCH_FIELD_SHORTNAME || DEFAULT_BRANCH_FIELD_SHORTNAME
)
  .trim()
  .toLowerCase();
const MOODLE_BRANCH_NULL_VALUE = (process.env.MOODLE_BRANCH_NULL_VALUE || DEFAULT_BRANCH_NULL_VALUE)
  .trim()
  .toLowerCase();
const MOODLE_SERVICE_USER_FIELD_SHORTNAME = (
  process.env.MOODLE_SERVICE_USER_FIELD_SHORTNAME || DEFAULT_SERVICE_USER_FIELD_SHORTNAME
)
  .trim()
  .toLowerCase();
const MOODLE_SYNC_NEW_SHOP_ADDRESS = (
  process.env.MOODLE_SYNC_NEW_SHOP_ADDRESS || DEFAULT_NEW_SHOP_ADDRESS
).trim();
const MOODLE_SYNC_NEW_SHOP_PHONE = (
  process.env.MOODLE_SYNC_NEW_SHOP_PHONE || DEFAULT_NEW_SHOP_PHONE
).trim();

interface MoodleErrorPayload {
  error?: string;
  errorcode?: string;
  exception?: string;
  message?: string;
  debuginfo?: string;
}

interface MoodleTokenSuccessResponse {
  token?: string;
}

type MoodleTokenResponse = MoodleTokenSuccessResponse | MoodleErrorPayload;

interface MoodleCustomField {
  type?: string;
  value?: string;
  name?: string;
  shortname?: string;
}

export interface MoodleSiteInfoResponse extends MoodleErrorPayload {
  userid: number;
  fullname: string;
  email?: string;
  username?: string;
  customfields?: MoodleCustomField[];
}

type MoodleUserRecord = Record<string, unknown>;

interface MoodleUsersResponse extends MoodleErrorPayload {
  users?: MoodleUserRecord[];
}

interface SyncMoodleUsersOptions {
  criteriaKey?: string;
  criteriaValue?: string;
}

export interface MoodleSyncCriteria {
  key: string;
  value: string;
}

export interface SyncMoodleUsersResult {
  criteria: MoodleSyncCriteria;
  totalFetched: number;
  created: number;
  updated: number;
  skipped: number;
  skippedServiceUsers: number;
}

type MoodleUsersByFieldResponse = MoodleUserRecord[];

export interface RawMoodleUsersResult {
  criteria: MoodleSyncCriteria;
  payload: MoodleUsersResponse;
}

export interface RawMoodleUsersByFieldResult {
  field: string;
  values: string[];
  payload: MoodleUsersByFieldResponse;
}

export interface CreateMoodleTraineeAccountInput {
  lastName: string;
  firstName: string;
  patronymic: string;
  email: string;
  phone: string;
  branchName: string;
}

export interface CreateMoodleTraineeAccountResult {
  moodleUserId: number;
  login: string;
  generatedPassword: string;
  email: string;
  fullName: string;
  branchName: string;
  enrolledCourseIds: number[];
  cohortId: number | null;
}

interface MoodleSyncSchedulerHandle {
  stop: () => void;
}

type MoodleBranchResolution =
  | { kind: 'absent' }
  | { kind: 'none' }
  | { kind: 'name'; name: string };

export class MoodleRequestError extends Error {
  statusCode: number;

  constructor(message: string, statusCode: number = 502) {
    super(message);
    this.name = 'MoodleRequestError';
    this.statusCode = statusCode;
  }
}

const normalizeEmail = (value: unknown): string => {
  if (typeof value !== 'string') {
    return '';
  }

  return value.trim().toLowerCase();
};

const isValidEmail = (value: string): boolean => {
  return EMAIL_REGEX.test(value);
};

const toValidEmail = (value: unknown): string => {
  const normalized = normalizeEmail(value);
  return isValidEmail(normalized) ? normalized : '';
};

const buildMoodleFallbackEmail = (moodleId: number): string => {
  return `moodle-${moodleId}@${MOODLE_EMAIL_FALLBACK_DOMAIN || 'moodle.local'}`;
};

const getValidEmailCandidates = (values: unknown[]): string[] => {
  return Array.from(new Set(values.map((value) => toValidEmail(value)).filter(Boolean)));
};

const getCustomFields = (value: unknown): MoodleCustomField[] => {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
    .map((entry) => ({
      type: typeof entry.type === 'string' ? entry.type : undefined,
      value: typeof entry.value === 'string' ? entry.value : undefined,
      name: typeof entry.name === 'string' ? entry.name : undefined,
      shortname: typeof entry.shortname === 'string' ? entry.shortname : undefined
    }));
};

const isTruthyCustomFieldValue = (valueRaw: unknown): boolean => {
  const value = toTrimmedString(valueRaw).toLowerCase();
  return value === '1' || value === 'true' || value === 'yes' || value === 'on';
};

const isMoodleServiceUser = (customFieldsRaw: unknown): boolean => {
  if (!MOODLE_SERVICE_USER_FIELD_SHORTNAME) {
    return false;
  }

  const customFields = getCustomFields(customFieldsRaw);
  const serviceUserField = customFields.find(
    (field) =>
      typeof field.shortname === 'string' &&
      field.shortname.trim().toLowerCase() === MOODLE_SERVICE_USER_FIELD_SHORTNAME
  );

  if (!serviceUserField) {
    return false;
  }

  return isTruthyCustomFieldValue(serviceUserField.value);
};

const resolveBranchFromCustomFields = (customFieldsRaw: unknown): MoodleBranchResolution => {
  const customFields = getCustomFields(customFieldsRaw);
  const branchField = customFields.find(
    (field) =>
      typeof field.shortname === 'string' &&
      field.shortname.trim().toLowerCase() === MOODLE_BRANCH_FIELD_SHORTNAME
  );

  if (!branchField) {
    return { kind: 'absent' };
  }

  const rawValue = toTrimmedString(branchField.value);
  if (!rawValue || rawValue.toLowerCase() === MOODLE_BRANCH_NULL_VALUE) {
    return { kind: 'none' };
  }

  return {
    kind: 'name',
    name: rawValue
  };
};

const normalizeFullName = (value: unknown): string => {
  if (typeof value !== 'string') {
    return '';
  }

  return value.trim();
};

const getMoodleBaseUrl = (): string => {
  return (process.env.MOODLE_BASE_URL || DEFAULT_MOODLE_BASE_URL).replace(/\/+$/, '');
};

const getMoodleMobileServiceName = (): string => {
  const raw = process.env.MOODLE_MOBILE_SERVICE;
  return raw && raw.trim() ? raw.trim() : DEFAULT_MOODLE_MOBILE_SERVICE;
};

const getSyncCriteriaFromEnv = (): MoodleSyncCriteria => {
  const key = (process.env.MOODLE_SYNC_CRITERIA_KEY || DEFAULT_SYNC_CRITERIA_KEY).trim();
  const value = (process.env.MOODLE_SYNC_CRITERIA_VALUE || DEFAULT_SYNC_CRITERIA_VALUE).trim();

  return { key, value };
};

const parsePositiveInt = (value: unknown): number | null => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return null;
  }

  const intValue = Math.floor(parsed);
  return intValue > 0 ? intValue : null;
};

const getEnvPositiveInt = (envName: string, fallback: number): number => {
  const rawValue = process.env[envName];
  const parsed = parsePositiveInt(rawValue);
  return parsed ?? fallback;
};

const getEnvPositiveIntList = (envName: string, fallback: number[]): number[] => {
  const rawValue = process.env[envName];
  if (!rawValue || !rawValue.trim()) {
    return [...fallback];
  }

  const items = rawValue
    .split(',')
    .map((part) => parsePositiveInt(part.trim()))
    .filter((value): value is number => value !== null);

  return Array.from(new Set(items.length ? items : fallback));
};

const getTraineeMoodleRoleId = (): number => {
  return getEnvPositiveInt('MOODLE_TRAINEE_ROLE_ID', DEFAULT_TRAINEE_ROLE_ID);
};

const getTraineeMoodleCourseIds = (): number[] => {
  return getEnvPositiveIntList('MOODLE_TRAINEE_COURSE_IDS', DEFAULT_TRAINEE_COURSE_IDS);
};

const getTraineeMoodleCohortId = (): number | null => {
  const rawValue = process.env.MOODLE_TRAINEE_COHORT_ID;
  if (rawValue === undefined || rawValue === null || rawValue.trim() === '') {
    return DEFAULT_TRAINEE_COHORT_ID;
  }

  return parsePositiveInt(rawValue);
};

const getTraineeMoodleLang = (): string => {
  const value = toTrimmedString(process.env.MOODLE_TRAINEE_LANG);
  return value || DEFAULT_TRAINEE_LANG;
};

const getTraineeMoodleTimezone = (): string => {
  const value = toTrimmedString(process.env.MOODLE_TRAINEE_TIMEZONE);
  return value || DEFAULT_TRAINEE_TIMEZONE;
};

const toTrimmedString = (value: unknown): string => {
  if (typeof value !== 'string') {
    return '';
  }

  return value.trim();
};

const resolveSyncCriteria = (
  criteriaKeyOverride?: string,
  criteriaValueOverride?: string
): MoodleSyncCriteria => {
  const envCriteria = getSyncCriteriaFromEnv();

  return {
    key: toTrimmedString(criteriaKeyOverride) || envCriteria.key,
    value: toTrimmedString(criteriaValueOverride) || envCriteria.value
  };
};

const getSyncDefaultRole = (): IUser['role'] => {
  const rawRole = process.env.MOODLE_SYNC_DEFAULT_ROLE;
  if (isValidUserRole(rawRole)) {
    return rawRole;
  }

  return DEFAULT_SYNC_ROLE;
};

const getSyncDefaultHourlyRate = (): number => {
  const parsed = Number(process.env.MOODLE_SYNC_DEFAULT_HOURLY_RATE ?? DEFAULT_SYNC_HOURLY_RATE);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return DEFAULT_SYNC_HOURLY_RATE;
  }

  return parsed;
};

const parseJson = async <T>(response: { text: () => Promise<string> }): Promise<T> => {
  const raw = await response.text();
  if (!raw) {
    throw new MoodleRequestError('Empty Moodle response');
  }

  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new MoodleRequestError('Invalid Moodle response format');
  }
};

const isMoodleErrorPayload = (payload: unknown): payload is MoodleErrorPayload => {
  if (!payload || typeof payload !== 'object') {
    return false;
  }

  const typedPayload = payload as MoodleErrorPayload;
  return Boolean(typedPayload.error || typedPayload.exception || typedPayload.errorcode);
};

const getMoodleErrorMessage = (payload: MoodleErrorPayload): string => {
  return payload.error || payload.message || payload.exception || 'Moodle request failed';
};

const isDuplicateKeyError = (error: unknown): boolean => {
  return Boolean(
    error &&
      typeof error === 'object' &&
      'code' in error &&
      (error as { code?: unknown }).code === 11000
  );
};

const requestMoodleToken = async (username: string, password: string): Promise<string> => {
  const baseUrl = getMoodleBaseUrl();
  const serviceName = getMoodleMobileServiceName();
  const endpoint = `${baseUrl}/login/token.php?service=${encodeURIComponent(serviceName)}`;

  const body = new URLSearchParams();
  body.set('username', username);
  body.set('password', password);

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded'
    },
    body: body.toString()
  });

  if (!response.ok) {
    throw new MoodleRequestError('Failed to get Moodle token', response.status);
  }

  const payload = await parseJson<MoodleTokenResponse>(response);
  if (isMoodleErrorPayload(payload)) {
    throw new MoodleRequestError(getMoodleErrorMessage(payload), 401);
  }

  if (!payload.token) {
    throw new MoodleRequestError('Moodle token is missing in response', 401);
  }

  return payload.token;
};

const callMoodleRest = async <T>(
  token: string,
  wsFunction: string,
  params: Record<string, string> = {}
): Promise<T> => {
  const baseUrl = getMoodleBaseUrl();
  const endpoint = `${baseUrl}/webservice/rest/server.php`;

  const body = new URLSearchParams();
  body.set('wstoken', token);
  body.set('wsfunction', wsFunction);
  body.set('moodlewsrestformat', 'json');

  for (const [key, value] of Object.entries(params)) {
    body.set(key, value);
  }

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded'
    },
    body: body.toString()
  });

  if (!response.ok) {
    throw new MoodleRequestError(`Moodle ${wsFunction} request failed`, response.status);
  }

  const payload = await parseJson<T>(response);
  if (isMoodleErrorPayload(payload)) {
    throw new MoodleRequestError(getMoodleErrorMessage(payload), 502);
  }

  return payload;
};

export const authenticateMoodleUser = async (
  usernameRaw: string,
  passwordRaw: string
): Promise<MoodleSiteInfoResponse> => {
  const username = toTrimmedString(usernameRaw);
  const password = typeof passwordRaw === 'string' ? passwordRaw : '';

  if (!username || !password) {
    throw new MoodleRequestError('Username and password are required', 400);
  }

  const token = await requestMoodleToken(username, password);
  const siteInfo = await callMoodleRest<MoodleSiteInfoResponse>(token, 'core_webservice_get_site_info');
  const moodleUserId = Number(siteInfo.userid);

  if (!Number.isFinite(moodleUserId)) {
    throw new MoodleRequestError('Invalid Moodle user id in site info response', 502);
  }

  const fullProfile = await getMoodleUserByIdWithToken(token, moodleUserId);
  const profileEmail = toValidEmail(fullProfile?.email);
  const profileUsername = toTrimmedString(fullProfile?.username);
  const profileFullName = normalizeFullName(fullProfile?.fullname);
  const profileCustomFields = getCustomFields(fullProfile?.customfields);
  const siteInfoCustomFields = getCustomFields(siteInfo.customfields);

  return {
    ...siteInfo,
    userid: moodleUserId,
    email: toValidEmail(siteInfo.email) || profileEmail || undefined,
    username: toTrimmedString(siteInfo.username) || profileUsername || undefined,
    fullname: normalizeFullName(siteInfo.fullname) || profileFullName || username,
    customfields: siteInfoCustomFields.length ? siteInfoCustomFields : profileCustomFields
  };
};

const decryptMoodleServiceToken = (): string => {
  // Never store Moodle service WS token in plain text.
  const encryptedToken = process.env.MOODLE_SERVICE_TOKEN_ENCRYPTED;
  const encryptionKey = process.env.MOODLE_SERVICE_TOKEN_KEY;

  if (!encryptedToken || !encryptionKey) {
    throw new MoodleRequestError(
      'MOODLE_SERVICE_TOKEN_ENCRYPTED and MOODLE_SERVICE_TOKEN_KEY must be set'
    );
  }

  const parts = encryptedToken.split(':');
  if (parts.length !== 3) {
    throw new MoodleRequestError(
      'Invalid MOODLE_SERVICE_TOKEN_ENCRYPTED format. Expected ivHex:authTagHex:cipherHex'
    );
  }

  const [ivHex, authTagHex, cipherHex] = parts;
  const iv = Buffer.from(ivHex, 'hex');
  const authTag = Buffer.from(authTagHex, 'hex');
  const cipherText = Buffer.from(cipherHex, 'hex');
  const key = createHash('sha256').update(encryptionKey).digest();

  try {
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(authTag);

    const decrypted = Buffer.concat([decipher.update(cipherText), decipher.final()]).toString('utf8');
    const token = decrypted.trim();

    if (!token) {
      throw new Error('Decrypted token is empty');
    }

    return token;
  } catch {
    throw new MoodleRequestError('Unable to decrypt Moodle service token');
  }
};

const getSyncDefaultCoffeeShopId = async (): Promise<string | null> => {
  const coffeeShopId = process.env.MOODLE_SYNC_DEFAULT_COFFEE_SHOP_ID?.trim();
  if (!coffeeShopId) {
    return null;
  }

  if (!Types.ObjectId.isValid(coffeeShopId)) {
    logger.warn('moodle_sync_default_coffeeshop_invalid_id', { coffeeShopId });
    return null;
  }

  const coffeeShopExists = await CoffeeShop.exists({ _id: coffeeShopId });
  if (!coffeeShopExists) {
    logger.warn('moodle_sync_default_coffeeshop_not_found', { coffeeShopId });
    return null;
  }

  return coffeeShopId;
};

const escapeRegExp = (value: string): string => {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
};

const ensureCoffeeShopByName = async (
  branchName: string,
  cache?: Map<string, string>
): Promise<string> => {
  const normalizedKey = normalizeCoffeeShopName(branchName);
  const branchDisplayName = branchName.replace(/\s+/g, ' ').trim();
  if (!normalizedKey || !branchDisplayName) {
    throw new MoodleRequestError('Moodle branch name is empty', 400);
  }

  if (cache?.has(normalizedKey)) {
    return cache.get(normalizedKey)!;
  }

  const existingCoffeeShopByMoodleName = await CoffeeShop.findOne({
    moodleNormalizedName: normalizedKey
  }).select('_id');
  if (existingCoffeeShopByMoodleName) {
    const existingId = String(existingCoffeeShopByMoodleName._id);
    cache?.set(normalizedKey, existingId);
    return existingId;
  }

  const existingCoffeeShopByNormalized = await CoffeeShop.findOne({
    normalizedName: normalizedKey
  })
    .select('_id +moodleName +moodleNormalizedName')
    .lean<{ _id: Types.ObjectId; moodleName?: string; moodleNormalizedName?: string }>();
  if (existingCoffeeShopByNormalized) {
    const existingId = String(existingCoffeeShopByNormalized._id);
    if (
      existingCoffeeShopByNormalized.moodleNormalizedName !== normalizedKey ||
      !existingCoffeeShopByNormalized.moodleName
    ) {
      try {
        await CoffeeShop.updateOne(
          { _id: existingCoffeeShopByNormalized._id },
          {
            $set: {
              moodleName: branchDisplayName,
              moodleNormalizedName: normalizedKey
            }
          }
        );
      } catch (error) {
        if (!isDuplicateKeyError(error)) {
          throw error;
        }
      }
    }

    cache?.set(normalizedKey, existingId);
    return existingId;
  }

  const exactNameRegex = new RegExp(`^${escapeRegExp(branchDisplayName)}$`, 'i');
  const existingCoffeeShopByLegacyName = await CoffeeShop.findOne({
    name: exactNameRegex
  })
    .select('_id +normalizedName +moodleName +moodleNormalizedName')
    .lean<{
      _id: Types.ObjectId;
      normalizedName?: string;
      moodleName?: string;
      moodleNormalizedName?: string;
    }>();

  if (existingCoffeeShopByLegacyName) {
    const existingId = String(existingCoffeeShopByLegacyName._id);
    const shouldUpdateNormalizedName = existingCoffeeShopByLegacyName.normalizedName !== normalizedKey;
    const shouldUpdateMoodleFields =
      existingCoffeeShopByLegacyName.moodleNormalizedName !== normalizedKey ||
      !existingCoffeeShopByLegacyName.moodleName;

    if (shouldUpdateNormalizedName || shouldUpdateMoodleFields) {
      try {
        const setPayload: Record<string, unknown> = {};
        if (shouldUpdateNormalizedName) {
          setPayload.normalizedName = normalizedKey;
        }
        if (shouldUpdateMoodleFields) {
          setPayload.moodleName = branchDisplayName;
          setPayload.moodleNormalizedName = normalizedKey;
        }

        await CoffeeShop.updateOne(
          { _id: existingCoffeeShopByLegacyName._id },
          { $set: setPayload }
        );
      } catch (error) {
        if (!isDuplicateKeyError(error)) {
          throw error;
        }
      }
    }

    cache?.set(normalizedKey, existingId);
    return existingId;
  }

  let created = false;
  try {
    const upsertResult = await CoffeeShop.updateOne(
      { moodleNormalizedName: normalizedKey },
      {
        $setOnInsert: {
          name: branchDisplayName,
          moodleName: branchDisplayName,
          moodleNormalizedName: normalizedKey,
          normalizedName: normalizedKey,
          address: MOODLE_SYNC_NEW_SHOP_ADDRESS || DEFAULT_NEW_SHOP_ADDRESS,
          phone: MOODLE_SYNC_NEW_SHOP_PHONE || DEFAULT_NEW_SHOP_PHONE
        }
      },
      { upsert: true }
    );

    created = upsertResult.upsertedCount > 0;
  } catch (error) {
    if (!isDuplicateKeyError(error)) {
      throw error;
    }
  }

  const createdCoffeeShop = await CoffeeShop.findOne({ moodleNormalizedName: normalizedKey }).select('_id');
  if (!createdCoffeeShop) {
    throw new MoodleRequestError('Unable to resolve coffee shop by branch name', 500);
  }

  const createdId = String(createdCoffeeShop._id);
  cache?.set(normalizedKey, createdId);

  if (created) {
    logger.info('moodle_sync_coffeeshop_created', {
      branchName: branchDisplayName,
      coffeeShopId: createdId
    });
  }

  return createdId;
};

export const resolveCoffeeShopIdFromMoodleCustomFields = async (
  customFieldsRaw: unknown,
  cache?: Map<string, string>
): Promise<string | null | undefined> => {
  const branchResolution = resolveBranchFromCustomFields(customFieldsRaw);

  if (branchResolution.kind === 'absent') {
    return undefined;
  }

  if (branchResolution.kind === 'none') {
    return null;
  }

  return ensureCoffeeShopByName(branchResolution.name, cache);
};

const buildMoodleCriteriaParams = (criteria: MoodleSyncCriteria): Record<string, string> => {
  return {
    'criteria[0][key]': criteria.key,
    'criteria[0][value]': criteria.value
  };
};

const buildMoodleUsersByFieldParams = (
  field: string,
  values: string[]
): Record<string, string> => {
  const params: Record<string, string> = {
    field
  };

  values.forEach((value, index) => {
    params[`values[${index}]`] = value;
  });

  return params;
};

const getMoodleUserByIdWithToken = async (
  token: string,
  userId: number
): Promise<MoodleUserRecord | null> => {
  try {
    const payload = await callMoodleRest<MoodleUsersByFieldResponse>(
      token,
      'core_user_get_users_by_field',
      buildMoodleUsersByFieldParams('id', [String(userId)])
    );

    if (!Array.isArray(payload) || payload.length === 0) {
      return null;
    }

    const firstUser = payload[0];
    if (!firstUser || typeof firstUser !== 'object') {
      return null;
    }

    return firstUser as MoodleUserRecord;
  } catch (error) {
    logger.warn('moodle_user_profile_fetch_failed', {
      userId,
      error: error instanceof Error ? error.message : error
    });
    return null;
  }
};

const extractCreatedMoodleUserId = (payload: unknown): number | null => {
  if (Array.isArray(payload)) {
    for (const item of payload) {
      const extracted = extractCreatedMoodleUserId(item);
      if (extracted !== null) {
        return extracted;
      }
    }

    return null;
  }

  if (!payload || typeof payload !== 'object') {
    return null;
  }

  const typedPayload = payload as Record<string, unknown>;
  const directId = parsePositiveInt(typedPayload.id);
  if (directId !== null) {
    return directId;
  }

  if (Array.isArray(typedPayload.users)) {
    for (const user of typedPayload.users) {
      const extracted = extractCreatedMoodleUserId(user);
      if (extracted !== null) {
        return extracted;
      }
    }
  }

  return null;
};

const buildTraineePasswordFromPhone = (phone: string): string => {
  const digits = phone.replace(/\D/g, '');
  const number = Number.parseInt(digits, 10);
  if (!Number.isFinite(number)) {
    throw new MoodleRequestError('Phone number is invalid', 400);
  }

  // Keep formula exactly as in legacy bot scenario.
  const step1 = number + 12345;
  const step2 = step1 * 678;
  const step3 = Math.pow(step2, 2);
  const step4 = step3 % 100000000;
  return (`00000000${Math.floor(step4)}`).slice(-8);
};

export const createMoodleTraineeAccount = async (
  input: CreateMoodleTraineeAccountInput
): Promise<CreateMoodleTraineeAccountResult> => {
  const lastName = toTrimmedString(input.lastName);
  const firstName = toTrimmedString(input.firstName);
  const patronymic = toTrimmedString(input.patronymic);
  const email = toValidEmail(input.email);
  const phone = toTrimmedString(input.phone);
  const branchName = toTrimmedString(input.branchName);

  if (!lastName || !firstName || !patronymic) {
    throw new MoodleRequestError('Last name, first name and patronymic are required', 400);
  }

  if (!email) {
    throw new MoodleRequestError('Email is invalid', 400);
  }

  if (!TRAINEE_PHONE_REGEX.test(phone)) {
    throw new MoodleRequestError('Phone must be in format 8XXXXXXXXXX', 400);
  }

  if (!branchName) {
    throw new MoodleRequestError('Branch name is required', 400);
  }

  const token = decryptMoodleServiceToken();
  const generatedPassword = buildTraineePasswordFromPhone(phone);
  const login = phone;
  const traineeLang = getTraineeMoodleLang();
  const traineeTimezone = getTraineeMoodleTimezone();

  const createdPayload = await callMoodleRest<unknown>(token, 'core_user_create_users', {
    'users[0][username]': login,
    'users[0][password]': generatedPassword,
    'users[0][firstname]': firstName,
    'users[0][lastname]': lastName,
    'users[0][email]': email,
    'users[0][auth]': 'manual',
    'users[0][lang]': traineeLang,
    'users[0][timezone]': traineeTimezone,
    'users[0][mailformat]': '1',
    'users[0][customfields][0][type]': 'branch',
    'users[0][customfields][0][value]': branchName
  });

  const moodleUserId = extractCreatedMoodleUserId(createdPayload);
  if (moodleUserId === null) {
    throw new MoodleRequestError('Moodle did not return created user id', 502);
  }

  const enrolledCourseIds = getTraineeMoodleCourseIds();
  if (enrolledCourseIds.length > 0) {
    const roleId = getTraineeMoodleRoleId();
    const enrolParams: Record<string, string> = {};

    enrolledCourseIds.forEach((courseId, index) => {
      enrolParams[`enrolments[${index}][roleid]`] = String(roleId);
      enrolParams[`enrolments[${index}][userid]`] = String(moodleUserId);
      enrolParams[`enrolments[${index}][courseid]`] = String(courseId);
    });

    await callMoodleRest<unknown>(token, 'enrol_manual_enrol_users', enrolParams);
  }

  const cohortId = getTraineeMoodleCohortId();
  if (cohortId !== null) {
    await callMoodleRest<unknown>(token, 'core_cohort_add_cohort_members', {
      'members[0][cohorttype][type]': 'id',
      'members[0][cohorttype][value]': String(cohortId),
      'members[0][usertype][type]': 'id',
      'members[0][usertype][value]': String(moodleUserId)
    });
  }

  logger.info('moodle_trainee_account_created', {
    moodleUserId,
    login,
    branchName
  });

  return {
    moodleUserId,
    login,
    generatedPassword,
    email,
    fullName: [lastName, firstName, patronymic].join(' ').trim(),
    branchName,
    enrolledCourseIds,
    cohortId
  };
};

export const getRawMoodleUsers = async (
  options: SyncMoodleUsersOptions = {}
): Promise<RawMoodleUsersResult> => {
  const serviceToken = decryptMoodleServiceToken();
  const criteria = resolveSyncCriteria(options.criteriaKey, options.criteriaValue);

  const payload = await callMoodleRest<MoodleUsersResponse>(
    serviceToken,
    'core_user_get_users',
    buildMoodleCriteriaParams(criteria)
  );

  return {
    criteria,
    payload
  };
};

export const getRawMoodleUsersByField = async (
  fieldRaw: string,
  valuesRaw: string[]
): Promise<RawMoodleUsersByFieldResult> => {
  const serviceToken = decryptMoodleServiceToken();
  const field = toTrimmedString(fieldRaw);
  const values = valuesRaw.map((value) => toTrimmedString(value)).filter(Boolean);

  if (!field) {
    throw new MoodleRequestError('Moodle field is required', 400);
  }

  if (!values.length) {
    throw new MoodleRequestError('At least one value is required', 400);
  }

  const payload = await callMoodleRest<MoodleUsersByFieldResponse>(
    serviceToken,
    'core_user_get_users_by_field',
    buildMoodleUsersByFieldParams(field, values)
  );

  return {
    field,
    values,
    payload
  };
};

const DEFAULT_SYNC_CONCURRENCY = 4;
const MAX_SYNC_CONCURRENCY = 16;

const getSyncConcurrency = (): number => {
  const parsed = Number(process.env.MOODLE_SYNC_CONCURRENCY || DEFAULT_SYNC_CONCURRENCY);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return DEFAULT_SYNC_CONCURRENCY;
  }

  return Math.min(MAX_SYNC_CONCURRENCY, Math.floor(parsed));
};

const getSyncMaxUsersPerRun = (): number => {
  const parsed = Number(process.env.MOODLE_SYNC_MAX_USERS_PER_RUN || 0);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return 0;
  }

  return Math.floor(parsed);
};

type SyncMoodleUserOutcome = 'created' | 'updated' | 'skipped' | 'skippedServiceUser';

interface SyncMoodleUserContext {
  defaultRole: IUser['role'];
  defaultHourlyRate: number;
  defaultCoffeeShopId: string | null;
  coffeeShopByBranchCache: Map<string, string>;
}

const syncSingleMoodleUser = async (
  moodleUser: MoodleUserRecord,
  context: SyncMoodleUserContext
): Promise<SyncMoodleUserOutcome> => {
  const {
    defaultRole,
    defaultHourlyRate,
    defaultCoffeeShopId,
    coffeeShopByBranchCache
  } = context;

  try {
    const moodleId = Number(moodleUser.id);
    if (!Number.isFinite(moodleId) || moodleId <= 0) {
      return 'skipped';
    }

    if (isMoodleServiceUser(moodleUser.customfields)) {
      return 'skippedServiceUser';
    }

    const validCandidates = getValidEmailCandidates([
      moodleUser.email,
      moodleUser.username
    ]);
    const userLookupOr: Array<Record<string, unknown>> = [{ moodleId }];
    for (const candidate of validCandidates) {
      userLookupOr.push({ email: candidate });
    }

    const existingUser = await User.findOne({
      $or: userLookupOr
    }).select('_id');
    if (existingUser) {
      return 'skipped';
    }

    const coffeeShopFromBranch = await resolveCoffeeShopIdFromMoodleCustomFields(
      moodleUser.customfields,
      coffeeShopByBranchCache
    );
    const resolvedEmail = validCandidates[0] || buildMoodleFallbackEmail(moodleId);
    const fullName = normalizeFullName(moodleUser.fullname) || resolvedEmail;
    const nameParts = splitMoodleFullName(fullName);
    const coffeeShopForCreate =
      coffeeShopFromBranch === undefined ? defaultCoffeeShopId : coffeeShopFromBranch;

    await new User({
      moodleId,
      email: resolvedEmail,
      fullName,
      lastName: nameParts.lastName,
      firstName: nameParts.firstName,
      patronymic: nameParts.patronymic,
      role: defaultRole,
      coffeeShop: coffeeShopForCreate,
      hourlyRate: defaultHourlyRate
    }).save();

    return 'created';
  } catch (error) {
    logger.warn('moodle_sync_user_upsert_failed', { error });
    return 'skipped';
  }
};

export const syncMoodleUsers = async (
  options: SyncMoodleUsersOptions = {}
): Promise<SyncMoodleUsersResult> => {
  const serviceToken = decryptMoodleServiceToken();
  const criteria = resolveSyncCriteria(options.criteriaKey, options.criteriaValue);
  const defaultRole = getSyncDefaultRole();
  const defaultHourlyRate = getSyncDefaultHourlyRate();
  const defaultCoffeeShopId = await getSyncDefaultCoffeeShopId();

  const response = await callMoodleRest<MoodleUsersResponse>(
    serviceToken,
    'core_user_get_users',
    buildMoodleCriteriaParams(criteria)
  );

  const moodleUsers = Array.isArray(response.users) ? response.users : [];
  const maxUsersPerRun = getSyncMaxUsersPerRun();
  const usersToProcess =
    maxUsersPerRun > 0 ? moodleUsers.slice(0, maxUsersPerRun) : moodleUsers;

  let created = 0;
  let updated = 0;
  let skipped = 0;
  let skippedServiceUsers = 0;
  const coffeeShopByBranchCache = new Map<string, string>();

  if (usersToProcess.length !== moodleUsers.length) {
    skipped += moodleUsers.length - usersToProcess.length;
    logger.warn('moodle_sync_users_truncated', {
      totalFetched: moodleUsers.length,
      processed: usersToProcess.length,
      maxUsersPerRun
    });
  }

  const syncContext: SyncMoodleUserContext = {
    defaultRole,
    defaultHourlyRate,
    defaultCoffeeShopId,
    coffeeShopByBranchCache
  };

  if (usersToProcess.length > 0) {
    const workersCount = Math.min(getSyncConcurrency(), usersToProcess.length);
    let nextIndex = 0;

    const worker = async () => {
      while (true) {
        const currentIndex = nextIndex;
        nextIndex += 1;

        if (currentIndex >= usersToProcess.length) {
          return;
        }

        const outcome = await syncSingleMoodleUser(usersToProcess[currentIndex], syncContext);
        if (outcome === 'created') {
          created += 1;
          continue;
        }

        if (outcome === 'updated') {
          updated += 1;
          continue;
        }

        skipped += 1;
        if (outcome === 'skippedServiceUser') {
          skippedServiceUsers += 1;
        }
      }
    };

    await Promise.all(Array.from({ length: workersCount }, () => worker()));
  }

  return {
    criteria,
    totalFetched: moodleUsers.length,
    created,
    updated,
    skipped,
    skippedServiceUsers
  };
};

const isSyncEnabled = (): boolean => {
  return process.env.MOODLE_SYNC_ENABLED === 'true';
};

const shouldRunSyncOnStart = (): boolean => {
  return process.env.MOODLE_SYNC_RUN_ON_START !== 'false';
};

const getSyncIntervalMs = (): number => {
  const parsed = Number(process.env.MOODLE_SYNC_INTERVAL_MS || 15 * 60 * 1000);
  if (!Number.isFinite(parsed) || parsed < 60_000) {
    return 15 * 60 * 1000;
  }

  return parsed;
};

export const startMoodleUsersSyncScheduler = (): MoodleSyncSchedulerHandle => {
  if (!isSyncEnabled()) {
    logger.info('moodle_sync_scheduler_disabled');
    return { stop: () => undefined };
  }

  const intervalMs = getSyncIntervalMs();
  let timer: NodeJS.Timeout | null = null;
  let isSyncRunning = false;

  const executeSync = async (trigger: 'startup' | 'interval') => {
    if (isSyncRunning) {
      logger.warn('moodle_sync_scheduler_skip_overlap', { trigger });
      return;
    }

    isSyncRunning = true;
    try {
      const result = await syncMoodleUsers();
      logger.info('moodle_sync_scheduler_completed', {
        trigger,
        ...result
      });
    } catch (error) {
      logger.error('moodle_sync_scheduler_failed', { trigger, error });
    } finally {
      isSyncRunning = false;
    }
  };

  if (shouldRunSyncOnStart()) {
    void executeSync('startup');
  }

  timer = setInterval(() => {
    void executeSync('interval');
  }, intervalMs);

  logger.info('moodle_sync_scheduler_started', { intervalMs });

  return {
    stop: () => {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }

      logger.info('moodle_sync_scheduler_stopped');
    }
  };
};
