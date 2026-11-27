import { Types } from 'mongoose';
import { MedicalBook } from '../models/MedicalBook';
import { ProfosmotrRecord, ProfosmotrMatchStatus, ProfosmotrMatchStrategy } from '../models/ProfosmotrRecord';
import { User } from '../models/User';
import { encryptPersonalDate, encryptPersonalJson, encryptPersonalText } from '../utils/personalDataCrypto';
import { logger } from '../utils/logger';
import { composePersonFullName, getPersonNameWithFallback } from '../utils/personName';

const DEFAULT_PROFOSMOTR_BASE_URL = 'https://lk.profosmotrekb.ru';
const DEFAULT_PROFOSMOTR_INTERVAL_MS = 24 * 60 * 60 * 1000;
const DEFAULT_PROFOSMOTR_TIMEOUT_MS = 15_000;
const PROFOSMOTR_AUTH_PATH = '/api/auth/csrf';
const PROFOSMOTR_LOGIN_PATH = '/api/auth/callback/credentials?';
const PROFOSMOTR_EXPORT_PATH = '/api/profosmotr/exportOrganization';
const NEXT_AUTH_CALLBACK_COOKIE = '__Secure-next-auth.callback-url';

interface ProfosmotrSchedulerHandle {
  stop: () => void;
}

interface ProfosmotrOrganizationConfig {
  ref: string;
  name: string | null;
}

interface ProfosmotrCsrfResponse {
  csrfToken?: string;
}

interface ProfosmotrAuthResponse {
  error?: string;
  ok?: boolean;
  status?: number;
  url?: string;
}

interface ProfosmotrExportRecordRaw {
  _id?: string;
  ref?: string;
  contragent?: string;
  date?: string;
  department?: string;
  factors?: string;
  files?: string[];
  list?: string;
  patientID?: string;
  post?: string;
  status?: string;
  type?: string;
  name?: string;
  birthday?: string;
  listName?: string;
  [key: string]: unknown;
}

interface ProfosmotrNormalizedRecord {
  externalRef: string;
  organizationRef: string;
  organizationName: string | null;
  contragent: string | null;
  examDate: Date | null;
  examDateRaw: string | null;
  department: string | null;
  status: string | null;
  type: string | null;
  post: string | null;
  name: string;
  normalizedFullName: string;
  birthday: Date | null;
  birthdayRaw: string | null;
  patientId: string | null;
  list: string | null;
  listName: string | null;
  factors: string | null;
  files: string[];
  raw: ProfosmotrExportRecordRaw;
}

interface UserSnapshot {
  id: string;
  fullName: string;
  normalizedFullName: string;
  birthDate: Date | null;
}

interface UserLookup {
  byNameAndBirthDate: Map<string, UserSnapshot[]>;
  byFullName: Map<string, UserSnapshot[]>;
}

interface MatchedUserResult {
  user: UserSnapshot | null;
  status: ProfosmotrMatchStatus;
  strategy: ProfosmotrMatchStrategy;
}

interface SyncProfosmotrOptions {
  organizationRef?: string;
}

interface SyncProfosmotrResult {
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
}

interface RawProfosmotrExportResult {
  organization: ProfosmotrOrganizationConfig;
  totalFetched: number;
  records: ProfosmotrExportRecordRaw[];
}

interface FetchProfosmotrJsonOptions {
  method: 'GET' | 'POST';
  path: string;
  jar: Map<string, string>;
  body?: string;
  contentType?: string;
  referer: string;
  accept?: string;
  authorization?: string;
}

type HeadersWithCookies = Headers & {
  getSetCookie?: () => string[];
};

export class ProfosmotrRequestError extends Error {
  statusCode: number;

  constructor(message: string, statusCode: number = 502) {
    super(message);
    this.name = 'ProfosmotrRequestError';
    this.statusCode = statusCode;
  }
}

const toTrimmedString = (value: unknown): string => {
  if (typeof value !== 'string') {
    return '';
  }

  return value.trim();
};

const normalizeNameForMatch = (value: unknown): string => {
  return toTrimmedString(value)
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/\s+/g, ' ')
    .trim();
};

const parseDdMmYyyy = (value: unknown): Date | null => {
  const raw = toTrimmedString(value);
  if (!raw) {
    return null;
  }

  const parts = raw.split('.');
  if (parts.length !== 3) {
    return null;
  }

  const [dayRaw, monthRaw, yearRaw] = parts;
  const day = Number(dayRaw);
  const month = Number(monthRaw);
  const year = Number(yearRaw);

  if (!Number.isInteger(day) || !Number.isInteger(month) || !Number.isInteger(year)) {
    return null;
  }

  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }

  return date;
};

const toUtcDayKey = (date: Date | null): string => {
  if (!date) {
    return '';
  }

  return date.toISOString().slice(0, 10);
};

const getProfosmotrBaseUrl = (): string => {
  const value = toTrimmedString(process.env.PROFOSMOTR_BASE_URL);
  return value || DEFAULT_PROFOSMOTR_BASE_URL;
};

const getProfosmotrLogin = (): string => {
  return toTrimmedString(process.env.PROFOSMOTR_LOGIN);
};

const getProfosmotrPassword = (): string => {
  return toTrimmedString(process.env.PROFOSMOTR_PASSWORD);
};

const getProfosmotrIntervalMs = (): number => {
  const parsed = Number(process.env.PROFOSMOTR_SYNC_INTERVAL_MS || DEFAULT_PROFOSMOTR_INTERVAL_MS);
  if (!Number.isFinite(parsed) || parsed < 60_000) {
    return DEFAULT_PROFOSMOTR_INTERVAL_MS;
  }

  return parsed;
};

const getProfosmotrTimeoutMs = (): number => {
  const parsed = Number(process.env.PROFOSMOTR_REQUEST_TIMEOUT_MS || DEFAULT_PROFOSMOTR_TIMEOUT_MS);
  if (!Number.isFinite(parsed) || parsed < 1_000) {
    return DEFAULT_PROFOSMOTR_TIMEOUT_MS;
  }

  return parsed;
};

const isProfosmotrSyncEnabled = (): boolean => {
  return process.env.PROFOSMOTR_SYNC_ENABLED === 'true';
};

const shouldRunProfosmotrSyncOnStart = (): boolean => {
  return process.env.PROFOSMOTR_SYNC_RUN_ON_START !== 'false';
};

const parseOrganizationsFromEnv = (): ProfosmotrOrganizationConfig[] => {
  const raw = toTrimmedString(process.env.PROFOSMOTR_ORGANIZATIONS);
  if (!raw) {
    return [];
  }

  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      throw new Error('PROFOSMOTR_ORGANIZATIONS must be a JSON array');
    }

    const organizations = parsed
      .map((item) => {
        if (typeof item === 'string') {
          const ref = item.trim();
          return ref ? { ref, name: null } : null;
        }

        if (!item || typeof item !== 'object') {
          return null;
        }

        const ref = toTrimmedString((item as Record<string, unknown>).ref);
        const name = toTrimmedString((item as Record<string, unknown>).name) || null;
        if (!ref) {
          return null;
        }

        return { ref, name };
      })
      .filter((item): item is ProfosmotrOrganizationConfig => Boolean(item));

    const byRef = new Map<string, ProfosmotrOrganizationConfig>();
    for (const organization of organizations) {
      if (!byRef.has(organization.ref)) {
        byRef.set(organization.ref, organization);
      }
    }

    return Array.from(byRef.values());
  } catch (error) {
    logger.error('profosmotr_invalid_organizations_config', { error });
    return [];
  }
};

const ensureProfosmotrConfigured = (): ProfosmotrOrganizationConfig[] => {
  const login = getProfosmotrLogin();
  const password = getProfosmotrPassword();
  const organizations = parseOrganizationsFromEnv();

  if (!login || !password) {
    throw new ProfosmotrRequestError(
      'Profosmotr sync is not configured: PROFOSMOTR_LOGIN and PROFOSMOTR_PASSWORD are required',
      500
    );
  }

  if (!organizations.length) {
    throw new ProfosmotrRequestError(
      'Profosmotr sync is not configured: PROFOSMOTR_ORGANIZATIONS is empty',
      500
    );
  }

  return organizations;
};

const getSetCookieValues = (headers: Headers): string[] => {
  const typedHeaders = headers as HeadersWithCookies;
  if (typeof typedHeaders.getSetCookie === 'function') {
    return typedHeaders.getSetCookie();
  }

  const single = headers.get('set-cookie');
  return single ? [single] : [];
};

const updateCookieJarFromHeaders = (jar: Map<string, string>, headers: Headers): void => {
  for (const rawCookie of getSetCookieValues(headers)) {
    const [cookiePair] = rawCookie.split(';');
    const separatorIndex = cookiePair.indexOf('=');
    if (separatorIndex <= 0) {
      continue;
    }

    const name = cookiePair.slice(0, separatorIndex).trim();
    const value = cookiePair.slice(separatorIndex + 1).trim();
    if (!name || !value) {
      continue;
    }

    jar.set(name, value);
  }
};

const buildCookieHeader = (jar: Map<string, string>): string => {
  return Array.from(jar.entries())
    .map(([key, value]) => `${key}=${value}`)
    .join('; ');
};

const safeJson = async <T>(response: Response): Promise<T | null> => {
  try {
    return (await response.json()) as T;
  } catch {
    return null;
  }
};

const fetchProfosmotrJson = async <T>({
  method,
  path,
  jar,
  body,
  contentType,
  referer,
  accept = 'application/json, text/plain, */*',
  authorization
}: FetchProfosmotrJsonOptions): Promise<T> => {
  const baseUrl = getProfosmotrBaseUrl();
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      Accept: accept,
      'Accept-Language': 'ru-RU,ru;q=0.9,en-US;q=0.8,en;q=0.7',
      ...(contentType ? { 'Content-Type': contentType } : {}),
      ...(authorization ? { Authorization: authorization } : {}),
      Cookie: buildCookieHeader(jar),
      Origin: baseUrl,
      Referer: referer,
      'User-Agent':
        'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/147.0.0.0 Safari/537.36'
    },
    body,
    redirect: 'manual',
    signal: AbortSignal.timeout(getProfosmotrTimeoutMs())
  });

  updateCookieJarFromHeaders(jar, response.headers);

  const payload = await safeJson<T & { message?: string; error?: string }>(response);
  if (!response.ok) {
    const errorMessage =
      (payload && typeof payload === 'object' && (payload.message || payload.error)) ||
      `Profosmotr request failed with status ${response.status}`;
    throw new ProfosmotrRequestError(String(errorMessage), response.status >= 500 ? 502 : response.status);
  }

  if (!payload) {
    throw new ProfosmotrRequestError('Profosmotr returned an empty response');
  }

  return payload;
};

const createAuthorizedProfosmotrSession = async (): Promise<Map<string, string>> => {
  const baseUrl = getProfosmotrBaseUrl();
  const login = getProfosmotrLogin();
  const password = getProfosmotrPassword();
  const jar = new Map<string, string>();

  jar.set(NEXT_AUTH_CALLBACK_COOKIE, encodeURIComponent(`${baseUrl}/signin`));

  const csrfPayload = await fetchProfosmotrJson<ProfosmotrCsrfResponse>({
    method: 'GET',
    path: PROFOSMOTR_AUTH_PATH,
    jar,
    referer: `${baseUrl}/signin`,
    accept: '*/*'
  });

  const csrfToken = toTrimmedString(csrfPayload.csrfToken);
  if (!csrfToken) {
    throw new ProfosmotrRequestError('Profosmotr csrf token is missing');
  }

  const loginBody = new URLSearchParams({
    redirect: 'false',
    phone: login,
    password,
    csrfToken,
    callbackUrl: `${baseUrl}/signin`,
    json: 'true'
  });

  const authPayload = await fetchProfosmotrJson<ProfosmotrAuthResponse>({
    method: 'POST',
    path: PROFOSMOTR_LOGIN_PATH,
    jar,
    referer: `${baseUrl}/signin`,
    contentType: 'application/x-www-form-urlencoded',
    accept: '*/*',
    body: loginBody.toString()
  });

  if (toTrimmedString(authPayload.error)) {
    throw new ProfosmotrRequestError(`Profosmotr auth failed: ${authPayload.error}`, 401);
  }

  const hasSessionCookie = Array.from(jar.keys()).some((name) => name.includes('session-token'));
  if (!hasSessionCookie) {
    throw new ProfosmotrRequestError('Profosmotr auth failed: session cookie was not received', 401);
  }

  return jar;
};

const getConfiguredOrganizationOrThrow = (
  organizations: ProfosmotrOrganizationConfig[],
  organizationRef: string
): ProfosmotrOrganizationConfig => {
  const organization = organizations.find((entry) => entry.ref === organizationRef);
  if (!organization) {
    throw new ProfosmotrRequestError(`Organization ref "${organizationRef}" is not configured`, 400);
  }

  return organization;
};

const fetchOrganizationExport = async (
  jar: Map<string, string>,
  organization: ProfosmotrOrganizationConfig
): Promise<RawProfosmotrExportResult> => {
  const baseUrl = getProfosmotrBaseUrl();
  const payload = await fetchProfosmotrJson<
    ProfosmotrExportRecordRaw[] | { records?: ProfosmotrExportRecordRaw[]; result?: ProfosmotrExportRecordRaw[] }
  >({
    method: 'POST',
    path: PROFOSMOTR_EXPORT_PATH,
    jar,
    referer: `${baseUrl}/organization/profosmotres`,
    contentType: 'application/json',
    authorization: 'Basic Og==',
    body: JSON.stringify({ ref: organization.ref })
  });

  const records = Array.isArray(payload)
    ? payload
    : Array.isArray(payload.result)
      ? payload.result
      : Array.isArray(payload.records)
        ? payload.records
        : [];

  return {
    organization,
    totalFetched: records.length,
    records
  };
};

const normalizeProfosmotrRecord = (
  organization: ProfosmotrOrganizationConfig,
  raw: ProfosmotrExportRecordRaw
): ProfosmotrNormalizedRecord | null => {
  const externalRef = toTrimmedString(raw.ref) || toTrimmedString(raw._id);
  const name = toTrimmedString(raw.name);

  if (!externalRef || !name) {
    return null;
  }

  return {
    externalRef,
    organizationRef: organization.ref,
    organizationName: organization.name || toTrimmedString(raw.department) || null,
    contragent: toTrimmedString(raw.contragent) || null,
    examDate: parseDdMmYyyy(raw.date),
    examDateRaw: toTrimmedString(raw.date) || null,
    department: toTrimmedString(raw.department) || null,
    status: toTrimmedString(raw.status) || null,
    type: toTrimmedString(raw.type) || null,
    post: toTrimmedString(raw.post) || null,
    name,
    normalizedFullName: normalizeNameForMatch(name),
    birthday: parseDdMmYyyy(raw.birthday),
    birthdayRaw: toTrimmedString(raw.birthday) || null,
    patientId: toTrimmedString(raw.patientID) || null,
    list: toTrimmedString(raw.list) || null,
    listName: toTrimmedString(raw.listName) || null,
    factors: toTrimmedString(raw.factors) || null,
    files: Array.isArray(raw.files)
      ? raw.files
          .map((item) => (typeof item === 'string' ? item.trim() : ''))
          .filter(Boolean)
      : [],
    raw
  };
};

const buildUserLookup = async (): Promise<UserLookup> => {
  const users = (await User.find({ role: { $ne: 'admin' } })
    .select('_id fullName lastName firstName patronymic birthDate')
    .lean({ getters: true })) as Array<Record<string, unknown>>;

  const byNameAndBirthDate = new Map<string, UserSnapshot[]>();
  const byFullName = new Map<string, UserSnapshot[]>();

  for (const user of users) {
    const userId =
      typeof user._id === 'string'
        ? user._id
        : user._id instanceof Types.ObjectId
          ? user._id.toHexString()
          : '';
    if (!userId) {
      continue;
    }

    const personName = getPersonNameWithFallback(
      user.fullName,
      user.lastName,
      user.firstName,
      user.patronymic
    );
    const composedFullName = composePersonFullName(
      user.lastName,
      user.firstName,
      user.patronymic,
      user.fullName
    );
    const normalizedFullName = normalizeNameForMatch(composedFullName);
    if (!normalizedFullName) {
      continue;
    }

    const birthDate = user.birthDate instanceof Date ? user.birthDate : null;
    const snapshot: UserSnapshot = {
      id: userId,
      fullName: composedFullName,
      normalizedFullName,
      birthDate
    };

    const fullNameList = byFullName.get(normalizedFullName) || [];
    fullNameList.push(snapshot);
    byFullName.set(normalizedFullName, fullNameList);

    const birthDateKey = toUtcDayKey(birthDate);
    if (birthDateKey) {
      const fullAndBirthKey = `${normalizedFullName}|${birthDateKey}`;
      const exactMatches = byNameAndBirthDate.get(fullAndBirthKey) || [];
      exactMatches.push(snapshot);
      byNameAndBirthDate.set(fullAndBirthKey, exactMatches);
    }
  }

  return {
    byNameAndBirthDate,
    byFullName
  };
};

const hasSameUtcDay = (left: Date | null, right: Date | null): boolean => {
  return toUtcDayKey(left) !== '' && toUtcDayKey(left) === toUtcDayKey(right);
};

const matchUserForRecord = (
  record: ProfosmotrNormalizedRecord,
  lookup: UserLookup
): MatchedUserResult => {
  const birthDateKey = toUtcDayKey(record.birthday);
  if (birthDateKey) {
    const exactKey = `${record.normalizedFullName}|${birthDateKey}`;
    const exactMatches = lookup.byNameAndBirthDate.get(exactKey) || [];
    if (exactMatches.length === 1) {
      return {
        user: exactMatches[0],
        status: 'matched',
        strategy: 'full_name_and_birth_date'
      };
    }

    if (exactMatches.length > 1) {
      return {
        user: null,
        status: 'ambiguous',
        strategy: 'none'
      };
    }
  }

  const fullNameMatches = lookup.byFullName.get(record.normalizedFullName) || [];
  if (!fullNameMatches.length) {
    return {
      user: null,
      status: 'unmatched',
      strategy: 'none'
    };
  }

  const conflictingByBirthDate = record.birthday
    ? fullNameMatches.some((user) => user.birthDate && !hasSameUtcDay(user.birthDate, record.birthday))
    : false;

  const compatibleMatches = fullNameMatches.filter((user) => {
    if (!record.birthday) {
      return true;
    }

    if (!user.birthDate) {
      return true;
    }

    return hasSameUtcDay(user.birthDate, record.birthday);
  });

  if (compatibleMatches.length === 1) {
    return {
      user: compatibleMatches[0],
      status: 'matched',
      strategy: 'unique_full_name'
    };
  }

  if (conflictingByBirthDate) {
    return {
      user: null,
      status: 'birth_date_conflict',
      strategy: 'none'
    };
  }

  if (compatibleMatches.length > 1 || fullNameMatches.length > 1) {
    return {
      user: null,
      status: 'ambiguous',
      strategy: 'none'
    };
  }

  return {
    user: null,
    status: 'unmatched',
    strategy: 'none'
  };
};

const compareRecordsByActuality = (
  left: { examDate: Date | null; lastSyncedAt: Date; id: string },
  right: { examDate: Date | null; lastSyncedAt: Date; id: string }
): number => {
  const leftDate = left.examDate ? left.examDate.getTime() : 0;
  const rightDate = right.examDate ? right.examDate.getTime() : 0;
  if (leftDate !== rightDate) {
    return leftDate - rightDate;
  }

  const leftSyncTs = left.lastSyncedAt.getTime();
  const rightSyncTs = right.lastSyncedAt.getTime();
  if (leftSyncTs !== rightSyncTs) {
    return leftSyncTs - rightSyncTs;
  }

  return left.id.localeCompare(right.id);
};

const upsertProfosmotrRecord = async (
  record: ProfosmotrNormalizedRecord,
  match: MatchedUserResult,
  syncedAt: Date
): Promise<{ id: string; wasCreated: boolean }> => {
  const existing = await ProfosmotrRecord.findOne({
    organizationRef: record.organizationRef,
    externalRef: record.externalRef
  }).select('_id');

  if (existing) {
    await ProfosmotrRecord.updateOne(
      { _id: existing._id },
      {
          $set: {
            user: match.user ? new Types.ObjectId(match.user.id) : null,
            organizationName: record.organizationName,
            contragent: record.contragent,
            department: record.department,
            status: record.status,
            type: record.type,
            post: record.post,
            name: encryptPersonalText(record.name, { collapseWhitespace: true }),
            normalizedFullName: record.normalizedFullName,
            birthday: encryptPersonalDate(record.birthday),
            birthdayRaw: encryptPersonalText(record.birthdayRaw),
            examDate: record.examDate,
            examDateRaw: encryptPersonalText(record.examDateRaw),
            patientId: record.patientId,
            list: record.list,
            listName: record.listName,
            factors: record.factors,
            files: record.files,
            matchStatus: match.status,
            matchStrategy: match.strategy,
            raw: encryptPersonalJson(record.raw),
            lastSyncedAt: syncedAt
          }
        }
    );

    return {
      id: existing._id.toHexString(),
      wasCreated: false
    };
  }

  const created = await ProfosmotrRecord.create({
    user: match.user ? new Types.ObjectId(match.user.id) : null,
    externalRef: record.externalRef,
    organizationRef: record.organizationRef,
    organizationName: record.organizationName,
    contragent: record.contragent,
    department: record.department,
    status: record.status,
    type: record.type,
    post: record.post,
    name: encryptPersonalText(record.name, { collapseWhitespace: true }),
    normalizedFullName: record.normalizedFullName,
    birthday: encryptPersonalDate(record.birthday),
    birthdayRaw: encryptPersonalText(record.birthdayRaw),
    examDate: record.examDate,
    examDateRaw: encryptPersonalText(record.examDateRaw),
    patientId: record.patientId,
    list: record.list,
    listName: record.listName,
    factors: record.factors,
    files: record.files,
    matchStatus: match.status,
    matchStrategy: match.strategy,
    raw: encryptPersonalJson(record.raw),
    lastSyncedAt: syncedAt
  });

  return {
    id: created._id.toHexString(),
    wasCreated: true
  };
};

export const getRawProfosmotrOrganizationExport = async (
  organizationRef: string
): Promise<RawProfosmotrExportResult> => {
  const organizations = ensureProfosmotrConfigured();
  const organization = getConfiguredOrganizationOrThrow(organizations, organizationRef);
  const jar = await createAuthorizedProfosmotrSession();
  return fetchOrganizationExport(jar, organization);
};

export const syncProfosmotrRecords = async (
  options: SyncProfosmotrOptions = {}
): Promise<SyncProfosmotrResult> => {
  const organizations = ensureProfosmotrConfigured();
  const selectedOrganizations = options.organizationRef
    ? [getConfiguredOrganizationOrThrow(organizations, options.organizationRef)]
    : organizations;
  const jar = await createAuthorizedProfosmotrSession();
  const lookup = await buildUserLookup();
  const syncedAt = new Date();

  let totalFetched = 0;
  let createdRecords = 0;
  let updatedRecords = 0;
  let matchedRecords = 0;
  let unmatchedRecords = 0;
  let ambiguousRecords = 0;
  let birthDateConflicts = 0;
  let userBirthDatesUpdated = 0;
  let medicalBooksUpdated = 0;

  const latestRecordByUserId = new Map<
    string,
    {
      sourceRecordId: string;
      organizationRef: string;
      organizationName: string | null;
      department: string | null;
      examDate: Date | null;
      status: string | null;
      type: string | null;
      birthday: Date | null;
      birthdayRaw: string | null;
      lastSyncedAt: Date;
    }
  >();

  for (const organization of selectedOrganizations) {
    const exportResult = await fetchOrganizationExport(jar, organization);
    totalFetched += exportResult.totalFetched;

    for (const rawRecord of exportResult.records) {
      const normalizedRecord = normalizeProfosmotrRecord(organization, rawRecord);
      if (!normalizedRecord) {
        continue;
      }

      const match = matchUserForRecord(normalizedRecord, lookup);
      const upsertResult = await upsertProfosmotrRecord(normalizedRecord, match, syncedAt);

      if (upsertResult.wasCreated) {
        createdRecords += 1;
      } else {
        updatedRecords += 1;
      }

      if (match.status === 'matched' && match.user) {
        matchedRecords += 1;

        if (!match.user.birthDate && normalizedRecord.birthday) {
          const birthDateUpdate = await User.updateOne(
            {
              _id: new Types.ObjectId(match.user.id),
              $or: [{ birthDate: null }, { birthDate: { $exists: false } }]
            },
            {
              $set: {
                birthDate: encryptPersonalDate(normalizedRecord.birthday)
              }
            }
          );

          if (birthDateUpdate.modifiedCount > 0) {
            userBirthDatesUpdated += 1;
            match.user.birthDate = normalizedRecord.birthday;
          }
        }

        const candidateSnapshot = {
          sourceRecordId: upsertResult.id,
          organizationRef: normalizedRecord.organizationRef,
          organizationName: normalizedRecord.organizationName,
          department: normalizedRecord.department,
          examDate: normalizedRecord.examDate,
          status: normalizedRecord.status,
          type: normalizedRecord.type,
          birthday: normalizedRecord.birthday,
          birthdayRaw: normalizedRecord.birthdayRaw,
          lastSyncedAt: syncedAt
        };

        const existingSnapshot = latestRecordByUserId.get(match.user.id);
        if (
          !existingSnapshot ||
          compareRecordsByActuality(
            {
              id: existingSnapshot.sourceRecordId,
              examDate: existingSnapshot.examDate,
              lastSyncedAt: existingSnapshot.lastSyncedAt
            },
            {
              id: candidateSnapshot.sourceRecordId,
              examDate: candidateSnapshot.examDate,
              lastSyncedAt: candidateSnapshot.lastSyncedAt
            }
          ) < 0
        ) {
          latestRecordByUserId.set(match.user.id, candidateSnapshot);
        }
      } else if (match.status === 'ambiguous') {
        ambiguousRecords += 1;
      } else if (match.status === 'birth_date_conflict') {
        birthDateConflicts += 1;
      } else {
        unmatchedRecords += 1;
      }
    }
  }

  for (const [userId, snapshot] of latestRecordByUserId.entries()) {
    await MedicalBook.updateOne(
      { user: new Types.ObjectId(userId) },
      {
        $set: {
          externalProfosmotr: {
            sourceRecord: new Types.ObjectId(snapshot.sourceRecordId),
            organizationRef: snapshot.organizationRef,
            organizationName: snapshot.organizationName,
            department: snapshot.department,
            examDate: snapshot.examDate,
            status: snapshot.status,
            type: snapshot.type,
            birthday: encryptPersonalDate(snapshot.birthday),
            birthdayRaw: encryptPersonalText(snapshot.birthdayRaw),
            syncedAt: snapshot.lastSyncedAt
          }
        },
        $setOnInsert: {
          user: new Types.ObjectId(userId)
        }
      },
      { upsert: true }
    );
    medicalBooksUpdated += 1;
  }

  return {
    organizationsProcessed: selectedOrganizations.length,
    totalFetched,
    createdRecords,
    updatedRecords,
    matchedRecords,
    unmatchedRecords,
    ambiguousRecords,
    birthDateConflicts,
    userBirthDatesUpdated,
    medicalBooksUpdated
  };
};

export const startProfosmotrSyncScheduler = (): ProfosmotrSchedulerHandle => {
  if (!isProfosmotrSyncEnabled()) {
    logger.info('profosmotr_sync_scheduler_disabled');
    return { stop: () => undefined };
  }

  let timer: NodeJS.Timeout | null = null;
  let isSyncRunning = false;
  const intervalMs = getProfosmotrIntervalMs();

  const executeSync = async (trigger: 'startup' | 'interval') => {
    if (isSyncRunning) {
      logger.warn('profosmotr_sync_scheduler_skip_overlap', { trigger });
      return;
    }

    isSyncRunning = true;
    try {
      const result = await syncProfosmotrRecords();
      logger.info('profosmotr_sync_scheduler_completed', {
        trigger,
        ...result
      });
    } catch (error) {
      logger.error('profosmotr_sync_scheduler_failed', { trigger, error });
    } finally {
      isSyncRunning = false;
    }
  };

  if (shouldRunProfosmotrSyncOnStart()) {
    void executeSync('startup');
  }

  timer = setInterval(() => {
    void executeSync('interval');
  }, intervalMs);

  logger.info('profosmotr_sync_scheduler_started', { intervalMs });

  return {
    stop: () => {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }

      logger.info('profosmotr_sync_scheduler_stopped');
    }
  };
};
