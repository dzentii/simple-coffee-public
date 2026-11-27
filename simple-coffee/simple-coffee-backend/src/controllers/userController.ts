import { Request, Response } from 'express';
import { Types, ClientSession } from 'mongoose';
import { User } from '../models/User';
import { MedicalBook } from '../models/MedicalBook';
import { CoffeeShop } from '../models/CoffeeShop';
import { JwtPayload, AuthUserDocument } from '../types';
import { withMongoTransaction } from '../infrastructure/transaction';
import { isManagerLikeRole, isValidUserRole, UserRole } from '../utils/roles';
import {
  composePersonFullName,
  getPersonNameWithFallback,
  splitMoodleFullName
} from '../utils/personName';
import {
  decryptPersonalDate,
  decryptPersonalText
} from '../utils/personalDataCrypto';
import { matchesSearchText } from '../utils/searchText';

interface AuthRequest extends Request {
  // Поля, добавленные middleware аутентификации
  user?: JwtPayload | AuthUserDocument;

  // Поля, добавленные middleware валидации (Joi/Celebrate)
  validatedBody?: any;
  validatedQuery?: any;
  validatedParams?: any;
}

const makeHttpError = (statusCode: number, message: string): Error & { statusCode: number } => {
  const error = new Error(message) as Error & { statusCode: number };
  error.statusCode = statusCode;
  return error;
};

const normalizeRole = (value: unknown): UserRole => {
  if (isValidUserRole(value)) {
    return value;
  }

  return 'barista';
};

const normalizeHourlyRate = (value: unknown): number => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return 0;
  }

  return parsed;
};

const normalizeMoodleId = (value: unknown): number | undefined => {
  if (value === null || value === undefined || value === '') {
    return undefined;
  }

  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    return undefined;
  }

  return parsed;
};

const DATE_DDMMYYYY_REGEX = /^(\d{2}):(\d{2}):(\d{4})$/;
const USER_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MILLISECONDS_IN_DAY = 24 * 60 * 60 * 1000;

const MEDICAL_STATUS_OK = 'Медосмотр пройден';
const MEDICAL_STATUS_WARNING = 'Нужно пройти медосмотр';
const MEDICAL_STATUS_BLOCK = 'Нельзя допускать до работы';
const MEDICAL_STATUS_NO_DATA = 'Нет данных';

const DISMISSAL_STAGE_AFTER_WORK = 'После работы';
const DISMISSAL_STAGE_AFTER_ADAPTATION_NO_TC = 'После адаптации не дошёл до ТЦ';
const DISMISSAL_STAGE_ADAPTATION = 'На этапе адаптации';
const DISMISSAL_STAGE_TC_TRAINING = 'На этапе обучения в ТЦ';
const POSITION_ADMIN = 'Администратор';
const POSITION_MANAGER = 'Менеджер';
const POSITION_SUPERVISOR = 'Управляющий';
const POSITION_BARISTA = 'Бариста';
const POSITION_TRAINEE = 'Стажер';
const MEDICAL_BOOK_STATUS_PASSED = 'Пройден';
const MEDICAL_BOOK_STATUS_REFERRAL = 'Выдано направление';
const MEDICAL_BOOK_STATUS_EXPIRED = 'Просрочен';
const MEDICAL_BOOK_STATUS_SAN_MINIMUM = 'Сан.Минимум';
const MEDICAL_BOOK_STATUS_VALUES = [
  MEDICAL_BOOK_STATUS_PASSED,
  MEDICAL_BOOK_STATUS_REFERRAL,
  MEDICAL_BOOK_STATUS_EXPIRED,
  MEDICAL_BOOK_STATUS_SAN_MINIMUM
] as const;

type MedicalStatus =
  | typeof MEDICAL_STATUS_OK
  | typeof MEDICAL_STATUS_WARNING
  | typeof MEDICAL_STATUS_BLOCK
  | typeof MEDICAL_STATUS_NO_DATA;

type MedicalBookStatus = (typeof MEDICAL_BOOK_STATUS_VALUES)[number];

type MedicalAlertLevel = 'normal' | 'warning' | 'critical';

interface MedicalCardCertificate {
  name: string;
  date: string | null;
  expiresAt: string | null;
  daysLeft: number | null;
  alertLevel: MedicalAlertLevel;
}

interface WorkDuration {
  years: number;
  months: number;
  days: number;
  totalDays: number;
  formatted: string;
}

interface MedicalCardData {
  status: MedicalStatus;
  certificates: MedicalCardCertificate[];
  nearestExpiryAt: string | null;
  minDaysLeft: number | null;
  reminderDays: number;
  shouldNotifyDaily: boolean;
}

type StaffSortBy =
  | 'coffeeShopName'
  | 'position'
  | 'fullName'
  | 'employmentDate'
  | 'adaptationCompletedAt'
  | 'trainingCenterStartedAt'
  | 'trainingCenterCompletedAt'
  | 'medicalExamExpiresAt'
  | 'medicalExamStatus'
  | 'terminationDate'
  | 'status'
  | 'workDuration'
  | 'dismissedAtStage'
  | 'comment';

type StaffSummarySortBy =
  | 'coffeeShopName'
  | 'srspch'
  | 'working'
  | 'dismissed'
  | 'hired'
  | 'need'
  | 'needPercent'
  | 'turnoverRate'
  | 'dismissedUnder14Days'
  | 'dismissedUnder30Days'
  | 'dismissedAtAdaptation'
  | 'dismissedAfterAdaptationNoTc'
  | 'dismissedDuringTrainingCenter'
  | 'dismissedAfterWork';

type MedicalWorkersSortBy =
  | 'number'
  | 'fullName'
  | 'status'
  | 'admissionAt'
  | 'fluorographyAt'
  | 'therapistAt'
  | 'dermatovenerologistAt'
  | 'syphilisAt'
  | 'lorAt'
  | 'dentistAt'
  | 'bacAnalysisAt'
  | 'typhoidAt'
  | 'helminthsAt'
  | 'staphylococcusAt'
  | 'sanMinimumAt';

const STAFF_TABLE_PROJECTION =
  '_id fullName lastName firstName patronymic role moodleId coffeeShop employmentDate adaptationCompletedAt trainingCenterStartedAt trainingCenterCompletedAt medicalExamExpiresAt medicalReminderDays medicalCertificates terminationDate employmentStatus staffComment isActive';

const MEDICAL_WORKERS_TABLE_PROJECTION =
  '_id fullName lastName firstName patronymic coffeeShop medicalBookStatus medicalBookAdmissionAt medicalBookFluorographyAt medicalBookTherapistAt medicalBookDermatovenerologistAt medicalBookSyphilisAt medicalBookLorAt medicalBookDentistAt medicalBookBacAnalysisAt medicalBookTyphoidAt medicalBookHelminthsAt medicalBookStaphylococcusAt medicalBookSanMinimumAt terminationDate';

const MEDICAL_BOOK_DATE_FIELD_CONFIG = [
  { payloadField: 'medicalBookAdmissionAt', modelField: 'admissionAt', label: 'Допуск', responseField: 'admissionAt' },
  {
    payloadField: 'medicalBookFluorographyAt',
    modelField: 'fluorographyAt',
    label: 'Флюорография',
    responseField: 'fluorographyAt'
  },
  { payloadField: 'medicalBookTherapistAt', modelField: 'therapistAt', label: 'Терапевт', responseField: 'therapistAt' },
  {
    payloadField: 'medicalBookDermatovenerologistAt',
    modelField: 'dermatovenerologistAt',
    label: 'Дерматовенеролог',
    responseField: 'dermatovenerologistAt'
  },
  { payloadField: 'medicalBookSyphilisAt', modelField: 'syphilisAt', label: 'Сифилис', responseField: 'syphilisAt' },
  { payloadField: 'medicalBookLorAt', modelField: 'lorAt', label: 'ЛОР', responseField: 'lorAt' },
  { payloadField: 'medicalBookDentistAt', modelField: 'dentistAt', label: 'Стоматолог', responseField: 'dentistAt' },
  {
    payloadField: 'medicalBookBacAnalysisAt',
    modelField: 'bacAnalysisAt',
    label: 'Баканализ',
    responseField: 'bacAnalysisAt'
  },
  { payloadField: 'medicalBookTyphoidAt', modelField: 'typhoidAt', label: 'Брюшной тиф', responseField: 'typhoidAt' },
  { payloadField: 'medicalBookHelminthsAt', modelField: 'helminthsAt', label: 'Гельминты', responseField: 'helminthsAt' },
  {
    payloadField: 'medicalBookStaphylococcusAt',
    modelField: 'staphylococcusAt',
    label: 'Стафилококк',
    responseField: 'staphylococcusAt'
  },
  { payloadField: 'medicalBookSanMinimumAt', modelField: 'sanMinimumAt', label: 'Санминимум', responseField: 'sanMinimumAt' }
] as const;

type MedicalBookPayloadField = (typeof MEDICAL_BOOK_DATE_FIELD_CONFIG)[number]['payloadField'];
type MedicalBookModelField = (typeof MEDICAL_BOOK_DATE_FIELD_CONFIG)[number]['modelField'];
type MedicalBookResponseField = (typeof MEDICAL_BOOK_DATE_FIELD_CONFIG)[number]['responseField'];
type MedicalBookDatePatch = Partial<Record<MedicalBookModelField, Date | null>>;
type MedicalBookLegacyPayload = Record<MedicalBookPayloadField, Date | null>;
type MedicalBookTableDates = Record<MedicalBookResponseField, Date | null>;
type MedicalBookIsoPayload = Record<MedicalBookPayloadField, string | null>;

const STAFF_TABLE_DB_SORT_FIELDS: Partial<Record<StaffSortBy, string>> = {
  fullName: 'fullName',
  employmentDate: 'employmentDate',
  adaptationCompletedAt: 'adaptationCompletedAt',
  trainingCenterStartedAt: 'trainingCenterStartedAt',
  trainingCenterCompletedAt: 'trainingCenterCompletedAt',
  medicalExamExpiresAt: 'medicalExamExpiresAt',
  terminationDate: 'terminationDate'
};

const toStartOfUtcDay = (date: Date): number => {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
};

const calculateDaysLeft = (targetDate: Date, now: Date = new Date()): number => {
  const todayUtc = toStartOfUtcDay(now);
  const targetUtc = toStartOfUtcDay(targetDate);
  return Math.floor((targetUtc - todayUtc) / MILLISECONDS_IN_DAY);
};

const isTerminationDatePassed = (terminationDate: unknown, now: Date = new Date()): boolean => {
  if (!(terminationDate instanceof Date) || Number.isNaN(terminationDate.getTime())) {
    return false;
  }

  return calculateDaysLeft(terminationDate, now) < 0;
};

const toDateOrNull = (value: unknown): Date | null => {
  return decryptPersonalDate(value);
};

const formatDateDdMmYyyy = (value: unknown): string | null => {
  const date = toDateOrNull(value);
  if (!date) {
    return null;
  }

  const day = String(date.getUTCDate()).padStart(2, '0');
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const year = String(date.getUTCFullYear());

  return `${day}:${month}:${year}`;
};

const toIsoDate = (value: unknown): string | null => {
  const date = toDateOrNull(value);
  return date ? date.toISOString() : null;
};

const normalizeStringOrNull = (
  value: unknown,
  maxLength: number,
  fieldLabel: string
): string | null | undefined => {
  if (value === undefined) {
    return undefined;
  }

  if (value === null) {
    return null;
  }

  if (typeof value !== 'string') {
    throw makeHttpError(400, `${fieldLabel}: ожидается строка`);
  }

  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }

  if (trimmed.length > maxLength) {
    throw makeHttpError(400, `${fieldLabel}: максимум ${maxLength} символов`);
  }

  return trimmed;
};

const normalizeNamePartForCompare = (value: string | null | undefined): string | null => {
  if (typeof value !== 'string') {
    return null;
  }

  const normalized = value.replace(/\s+/g, ' ').trim().toLowerCase().replace(/ё/g, 'е');
  return normalized || null;
};

const validateFullNamePartsConsistency = (
  fullName: string | null | undefined,
  lastName: string | null | undefined,
  firstName: string | null | undefined,
  patronymic: string | null | undefined
): void => {
  if (fullName === undefined || fullName === null) {
    return;
  }

  const hasExplicitPartsInput =
    lastName !== undefined || firstName !== undefined || patronymic !== undefined;
  if (!hasExplicitPartsInput) {
    return;
  }

  const parsed = splitMoodleFullName(fullName);
  const checks: Array<{
    input: string | null | undefined;
    parsed: string | null;
    fieldLabel: 'lastName' | 'firstName' | 'patronymic';
  }> = [
    {
      input: lastName,
      parsed: parsed.lastName,
      fieldLabel: 'lastName'
    },
    {
      input: firstName,
      parsed: parsed.firstName,
      fieldLabel: 'firstName'
    },
    {
      input: patronymic,
      parsed: parsed.patronymic,
      fieldLabel: 'patronymic'
    }
  ];

  for (const check of checks) {
    if (check.input === undefined) {
      continue;
    }

    if (normalizeNamePartForCompare(check.input) !== normalizeNamePartForCompare(check.parsed)) {
      throw makeHttpError(
        400,
        `Поля fullName и ${check.fieldLabel} конфликтуют`
      );
    }
  }
};

const parseDateInput = (value: unknown, fieldLabel: string): Date | null | undefined => {
  if (value === undefined) {
    return undefined;
  }

  if (value === null || value === '') {
    return null;
  }

  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      throw makeHttpError(400, `${fieldLabel}: некорректная дата`);
    }
    return value;
  }

  if (typeof value === 'string') {
    const raw = value.trim();
    if (!raw) {
      return null;
    }

    const ddMmMatch = DATE_DDMMYYYY_REGEX.exec(raw);
    if (ddMmMatch) {
      const day = Number(ddMmMatch[1]);
      const month = Number(ddMmMatch[2]);
      const year = Number(ddMmMatch[3]);
      const parsed = new Date(Date.UTC(year, month - 1, day));

      if (
        Number.isNaN(parsed.getTime()) ||
        parsed.getUTCDate() !== day ||
        parsed.getUTCMonth() !== month - 1 ||
        parsed.getUTCFullYear() !== year
      ) {
        throw makeHttpError(400, `${fieldLabel}: некорректная дата`);
      }

      return parsed;
    }

    const parsed = new Date(raw);
    if (Number.isNaN(parsed.getTime())) {
      throw makeHttpError(400, `${fieldLabel}: ожидается ISO дата или DD:MM:YYYY`);
    }

    return parsed;
  }

  throw makeHttpError(400, `${fieldLabel}: ожидается ISO дата или DD:MM:YYYY`);
};

const toMedicalBookLegacyPayload = (
  medicalBookRaw?: Record<string, unknown> | null,
  legacyUserRaw?: Record<string, unknown> | null
): MedicalBookLegacyPayload => {
  return MEDICAL_BOOK_DATE_FIELD_CONFIG.reduce((acc, field) => {
    const valueFromMedicalBook = medicalBookRaw ? toDateOrNull(medicalBookRaw[field.modelField]) : null;
    const valueFromLegacyUser = legacyUserRaw ? toDateOrNull(legacyUserRaw[field.payloadField]) : null;
    const value = valueFromMedicalBook ?? valueFromLegacyUser ?? null;
    acc[field.payloadField] = value;
    return acc;
  }, {} as MedicalBookLegacyPayload);
};

const toMedicalBookTableDates = (
  medicalBookRaw?: Record<string, unknown> | null,
  legacyUserRaw?: Record<string, unknown> | null
): MedicalBookTableDates => {
  return MEDICAL_BOOK_DATE_FIELD_CONFIG.reduce((acc, field) => {
    const valueFromMedicalBook = medicalBookRaw ? toDateOrNull(medicalBookRaw[field.modelField]) : null;
    const valueFromLegacyUser = legacyUserRaw ? toDateOrNull(legacyUserRaw[field.payloadField]) : null;
    const value = valueFromMedicalBook ?? valueFromLegacyUser ?? null;
    acc[field.responseField] = value;
    return acc;
  }, {} as MedicalBookTableDates);
};

const toMedicalBookIsoPayload = (
  medicalBookRaw?: Record<string, unknown> | null,
  legacyUserRaw?: Record<string, unknown> | null
): MedicalBookIsoPayload => {
  const rawPayload = toMedicalBookLegacyPayload(medicalBookRaw, legacyUserRaw);

  return MEDICAL_BOOK_DATE_FIELD_CONFIG.reduce((acc, field) => {
    acc[field.payloadField] = toIsoDate(rawPayload[field.payloadField]);
    return acc;
  }, {} as MedicalBookIsoPayload);
};

const toExternalProfosmotrPayload = (
  medicalBookRaw?: Record<string, unknown> | null
): {
  organizationRef: string | null;
  organizationName: string | null;
  department: string | null;
  examDate: string | null;
  status: string | null;
  type: string | null;
  birthday: string | null;
  syncedAt: string | null;
} | null => {
  if (
    !medicalBookRaw ||
    !medicalBookRaw.externalProfosmotr ||
    typeof medicalBookRaw.externalProfosmotr !== 'object'
  ) {
    return null;
  }

  const raw = medicalBookRaw.externalProfosmotr as Record<string, unknown>;
  const hasAnyValue =
    raw.organizationRef !== undefined ||
    raw.organizationName !== undefined ||
    raw.department !== undefined ||
    raw.examDate !== undefined ||
    raw.status !== undefined ||
    raw.type !== undefined ||
    raw.birthday !== undefined ||
    raw.syncedAt !== undefined;

  if (!hasAnyValue) {
    return null;
  }

  return {
    organizationRef:
      typeof raw.organizationRef === 'string' && raw.organizationRef.trim()
        ? raw.organizationRef.trim()
        : null,
    organizationName:
      typeof raw.organizationName === 'string' && raw.organizationName.trim()
        ? raw.organizationName.trim()
        : null,
    department:
      typeof raw.department === 'string' && raw.department.trim() ? raw.department.trim() : null,
    examDate: formatDateDdMmYyyy(raw.examDate),
    status: typeof raw.status === 'string' && raw.status.trim() ? raw.status.trim() : null,
    type: typeof raw.type === 'string' && raw.type.trim() ? raw.type.trim() : null,
    birthday: formatDateDdMmYyyy(raw.birthday),
    syncedAt: toIsoDate(raw.syncedAt)
  };
};

const extractMedicalBookDatePatch = (source: Record<string, unknown>): MedicalBookDatePatch => {
  const patch: MedicalBookDatePatch = {};

  for (const field of MEDICAL_BOOK_DATE_FIELD_CONFIG) {
    const parsedValue = parseDateInput(source[field.payloadField], field.label);
    if (parsedValue !== undefined) {
      patch[field.modelField] = parsedValue;
    }
  }

  return patch;
};

const hasMedicalBookDatePatch = (patch: MedicalBookDatePatch): boolean => {
  return Object.keys(patch).length > 0;
};

const upsertMedicalBookByUserId = async (
  userId: unknown,
  patch: MedicalBookDatePatch,
  session: ClientSession
): Promise<void> => {
  if (!hasMedicalBookDatePatch(patch)) {
    return;
  }

  await MedicalBook.updateOne(
    { user: userId },
    {
      $set: patch,
      $setOnInsert: { user: userId }
    },
    {
      upsert: true,
      session
    }
  );
};

const getMedicalBookMapByUserIds = async (
  userIds: unknown[]
): Promise<Map<string, Record<string, unknown>>> => {
  const normalizedIds = userIds
    .map((id) => extractId(id))
    .filter((id): id is string => Boolean(id && Types.ObjectId.isValid(id)))
    .map((id) => new Types.ObjectId(id));

  if (!normalizedIds.length) {
    return new Map();
  }

  const medicalBooks = await MedicalBook.find({ user: { $in: normalizedIds } })
    .select(
      '_id user admissionAt fluorographyAt therapistAt dermatovenerologistAt syphilisAt lorAt dentistAt bacAnalysisAt typhoidAt helminthsAt staphylococcusAt sanMinimumAt externalProfosmotr'
    )
    .lean({ getters: true });

  const byUserId = new Map<string, Record<string, unknown>>();
  for (const medicalBook of medicalBooks) {
    const userId = extractId((medicalBook as Record<string, unknown>).user);
    if (userId) {
      byUserId.set(userId, medicalBook as Record<string, unknown>);
    }
  }

  return byUserId;
};

const normalizeMedicalReminderDays = (value: unknown): number | undefined => {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }

  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 365) {
    throw makeHttpError(400, 'medicalReminderDays должен быть целым числом от 1 до 365');
  }

  return parsed;
};

const normalizeMedicalBookStatus = (value: unknown): MedicalBookStatus | null | undefined => {
  if (value === undefined) {
    return undefined;
  }

  if (value === null || value === '') {
    return null;
  }

  if (typeof value !== 'string') {
    throw makeHttpError(400, 'Статус медкнижки: ожидается строка');
  }

  const normalized = value.trim();
  if (!normalized) {
    return null;
  }

  if (MEDICAL_BOOK_STATUS_VALUES.includes(normalized as MedicalBookStatus)) {
    return normalized as MedicalBookStatus;
  }

  throw makeHttpError(
    400,
    `Статус медкнижки должен быть одним из: ${MEDICAL_BOOK_STATUS_VALUES.join(', ')}`
  );
};

const normalizeMedicalCertificates = (
  value: unknown
): Array<{ name: string; expiresAt: Date }> | undefined => {
  if (value === undefined) {
    return undefined;
  }

  if (value === null) {
    return [];
  }

  if (!Array.isArray(value)) {
    throw makeHttpError(400, 'medicalCertificates должен быть массивом');
  }

  if (value.length > 20) {
    throw makeHttpError(400, 'Можно передать не более 20 справок');
  }

  const certificates = value.map((rawEntry, index) => {
    if (!rawEntry || typeof rawEntry !== 'object') {
      throw makeHttpError(400, `medicalCertificates[${index}] должен быть объектом`);
    }

    const entry = rawEntry as Record<string, unknown>;
    const name = normalizeStringOrNull(entry.name, 120, `medicalCertificates[${index}].name`);
    if (!name) {
      throw makeHttpError(400, `medicalCertificates[${index}].name обязателен`);
    }

    const expiresAt = parseDateInput(
      entry.date !== undefined ? entry.date : entry.expiresAt,
      `medicalCertificates[${index}].date`
    );

    if (!expiresAt) {
      throw makeHttpError(400, `medicalCertificates[${index}].date обязателен`);
    }

    return {
      name,
      expiresAt
    };
  });

  certificates.sort((a, b) => a.expiresAt.getTime() - b.expiresAt.getTime());
  return certificates;
};

const normalizeMultiFilterValues = (
  value: unknown,
  options: { lowercase?: boolean } = {}
): string[] => {
  if (value === undefined || value === null) {
    return [];
  }

  const { lowercase = true } = options;
  const chunks: string[] = [];

  if (typeof value === 'string') {
    chunks.push(value);
  } else if (Array.isArray(value)) {
    for (const entry of value) {
      if (typeof entry === 'string') {
        chunks.push(entry);
      } else if (entry !== null && entry !== undefined) {
        chunks.push(String(entry));
      }
    }
  } else {
    chunks.push(String(value));
  }

  const values = chunks
    .flatMap((chunk) => chunk.split(','))
    .map((chunk) => chunk.trim())
    .filter(Boolean)
    .map((chunk) => (lowercase ? chunk.toLowerCase() : chunk));

  return Array.from(new Set(values));
};

const resolveMedicalExamExpiresAt = (
  explicitValue: Date | null | undefined,
  normalizedCertificates: Array<{ name: string; expiresAt: Date }> | undefined
): Date | null | undefined => {
  if (explicitValue !== undefined) {
    return explicitValue;
  }

  if (normalizedCertificates === undefined) {
    return undefined;
  }

  if (!normalizedCertificates.length) {
    return null;
  }

  return normalizedCertificates.reduce((minDate, certificate) =>
    certificate.expiresAt.getTime() < minDate.getTime() ? certificate.expiresAt : minDate
  , normalizedCertificates[0].expiresAt);
};

const extractId = (value: unknown): string | null => {
  if (!value) {
    return null;
  }

  if (typeof value === 'string') {
    return value;
  }

  if (value instanceof Types.ObjectId) {
    return value.toHexString();
  }

  if (typeof value === 'object') {
    const typedValue = value as { id?: string; _id?: string | { toString: () => string } };
    if (typedValue.id) {
      return String(typedValue.id);
    }

    if (typedValue._id) {
      return String(typedValue._id);
    }
  }

  return String(value);
};

const areObjectIdsEqual = (left: unknown, right: unknown): boolean => {
  const leftId = extractId(left);
  const rightId = extractId(right);
  return Boolean(leftId && rightId && leftId === rightId);
};

const ensureUserIsAccessibleForManager = (
  authUser: AuthUserDocument | JwtPayload | undefined,
  userCoffeeShop: unknown
): void => {
  if (!authUser || !isManagerLikeRole(authUser.role)) {
    return;
  }

  const managerCoffeeShop = extractId(authUser.coffeeShop);
  if (!managerCoffeeShop || !areObjectIdsEqual(managerCoffeeShop, userCoffeeShop)) {
    throw makeHttpError(403, 'Недостаточно прав для доступа к сотруднику другой кофейни');
  }
};

const getRoleDisplayName = (role: UserRole): string => {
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

const normalizePositionInput = (value: unknown): string | undefined => {
  if (value === undefined) {
    return undefined;
  }

  if (value === null) {
    throw makeHttpError(400, 'Должность не может быть пустой');
  }

  if (typeof value !== 'string') {
    throw makeHttpError(400, 'Должность: ожидается строка');
  }

  const raw = value.trim();
  if (!raw) {
    throw makeHttpError(400, 'Должность не может быть пустой');
  }

  return raw.toLowerCase().replace(/ё/g, 'е');
};

const isTraineePositionInput = (value: unknown): boolean => {
  const normalized = normalizePositionInput(value);
  if (normalized === undefined) {
    return false;
  }

  return normalized === 'stager' || normalized === 'trainee' || normalized === 'стажер';
};

const resolveRoleFromPosition = (value: unknown): UserRole | undefined => {
  const normalized = normalizePositionInput(value);
  if (normalized === undefined) {
    return undefined;
  }

  if (normalized === 'admin' || normalized === 'администратор') {
    return 'admin';
  }

  if (normalized === 'manager' || normalized === 'менеджер') {
    return 'manager';
  }

  if (normalized === 'supervisor' || normalized === 'управляющий') {
    return 'supervisor';
  }

  if (
    normalized === 'barista' ||
    normalized === 'бариста'
  ) {
    return 'barista';
  }

  throw makeHttpError(
    400,
    'Должность должна быть одной из: Администратор, Менеджер, Управляющий, Бариста, Стажер'
  );
};

const getSyncedPositionByRole = (role: UserRole, trainingCenterCompletedAtRaw: unknown): string => {
  if (role === 'barista' || role === 'manager') {
    // Стажер определяется отсутствием даты аттестации.
    return toDateOrNull(trainingCenterCompletedAtRaw) ? getRoleDisplayName(role) : POSITION_TRAINEE;
  }

  return getRoleDisplayName(role);
};

const calculateWorkDuration = (
  employmentDateRaw: unknown,
  terminationDateRaw: unknown,
  now: Date = new Date()
): WorkDuration | null => {
  const employmentDate = toDateOrNull(employmentDateRaw);
  if (!employmentDate) {
    return null;
  }

  const terminationDate = toDateOrNull(terminationDateRaw);
  const endDate = terminationDate || now;
  if (endDate.getTime() < employmentDate.getTime()) {
    return {
      years: 0,
      months: 0,
      days: 0,
      totalDays: 0,
      formatted: '0:0:00'
    };
  }

  let startYear = employmentDate.getUTCFullYear();
  let startMonth = employmentDate.getUTCMonth();
  let startDay = employmentDate.getUTCDate();
  let endYear = endDate.getUTCFullYear();
  let endMonth = endDate.getUTCMonth();
  let endDay = endDate.getUTCDate();

  let years = endYear - startYear;
  let months = endMonth - startMonth;
  let days = endDay - startDay;

  if (days < 0) {
    months -= 1;
    const daysInPreviousMonth = new Date(Date.UTC(endYear, endMonth, 0)).getUTCDate();
    days += daysInPreviousMonth;
  }

  if (months < 0) {
    years -= 1;
    months += 12;
  }

  const totalDays = Math.floor((toStartOfUtcDay(endDate) - toStartOfUtcDay(employmentDate)) / MILLISECONDS_IN_DAY);

  return {
    years: Math.max(0, years),
    months: Math.max(0, months),
    days: Math.max(0, days),
    totalDays: Math.max(0, totalDays),
    formatted: `${Math.max(0, years)}:${Math.max(0, months)}:${String(Math.max(0, days)).padStart(2, '0')}`
  };
};

const formatWorkDurationHuman = (duration: WorkDuration | null): string | null => {
  if (!duration) {
    return null;
  }

  return `${duration.years}г ${duration.months}м ${duration.days}д`;
};

const calculateDismissalStage = (user: Record<string, unknown>): string | null => {
  const terminationDate = toDateOrNull(user.terminationDate);
  if (!terminationDate) {
    return null;
  }

  const adaptationCompletedAt = toDateOrNull(user.adaptationCompletedAt);
  if (!adaptationCompletedAt || adaptationCompletedAt.getTime() > terminationDate.getTime()) {
    return DISMISSAL_STAGE_ADAPTATION;
  }

  const trainingCenterStartedAt = toDateOrNull(user.trainingCenterStartedAt);
  if (!trainingCenterStartedAt || trainingCenterStartedAt.getTime() > terminationDate.getTime()) {
    return DISMISSAL_STAGE_AFTER_ADAPTATION_NO_TC;
  }

  const trainingCenterCompletedAt = toDateOrNull(user.trainingCenterCompletedAt);
  if (!trainingCenterCompletedAt || trainingCenterCompletedAt.getTime() > terminationDate.getTime()) {
    return DISMISSAL_STAGE_TC_TRAINING;
  }

  return DISMISSAL_STAGE_AFTER_WORK;
};

const buildMedicalCardData = (
  user: Record<string, unknown>,
  now: Date = new Date()
): MedicalCardData => {
  const reminderDaysRaw = Number(user.medicalReminderDays);
  const reminderDays =
    Number.isInteger(reminderDaysRaw) && reminderDaysRaw >= 1 && reminderDaysRaw <= 365
      ? reminderDaysRaw
      : 14;

  const rawCertificates = Array.isArray(user.medicalCertificates)
    ? user.medicalCertificates
    : [];

  const certificates: MedicalCardCertificate[] = rawCertificates
    .filter((entry) => entry && typeof entry === 'object')
    .map((entry) => {
      const typedEntry = entry as { name?: unknown; expiresAt?: unknown };
      const date = toDateOrNull(typedEntry.expiresAt);
      const daysLeft = date ? calculateDaysLeft(date, now) : null;

      let alertLevel: MedicalAlertLevel = 'normal';
      if (typeof daysLeft === 'number' && daysLeft < 0) {
        alertLevel = 'critical';
      } else if (typeof daysLeft === 'number' && daysLeft <= 14) {
        alertLevel = 'warning';
      }

      return {
        name: typeof typedEntry.name === 'string' && typedEntry.name.trim()
          ? typedEntry.name.trim()
          : 'Справка',
        date: formatDateDdMmYyyy(date),
        expiresAt: toIsoDate(date),
        daysLeft,
        alertLevel
      };
    })
    .filter((entry) => entry.expiresAt !== null);

  if (!certificates.length) {
    const fallbackExamDate = toDateOrNull(user.medicalExamExpiresAt);
    if (fallbackExamDate) {
      const daysLeft = calculateDaysLeft(fallbackExamDate, now);
      certificates.push({
        name: 'Общий медосмотр',
        date: formatDateDdMmYyyy(fallbackExamDate),
        expiresAt: fallbackExamDate.toISOString(),
        daysLeft,
        alertLevel: daysLeft < 0 ? 'critical' : daysLeft <= 14 ? 'warning' : 'normal'
      });
    }
  }

  if (!certificates.length) {
    return {
      status: MEDICAL_STATUS_NO_DATA,
      certificates: [],
      nearestExpiryAt: null,
      minDaysLeft: null,
      reminderDays,
      shouldNotifyDaily: false
    };
  }

  const sortedByExpiry = [...certificates].sort((left, right) => {
    const leftTs = left.expiresAt ? new Date(left.expiresAt).getTime() : Number.MAX_SAFE_INTEGER;
    const rightTs = right.expiresAt ? new Date(right.expiresAt).getTime() : Number.MAX_SAFE_INTEGER;
    return leftTs - rightTs;
  });

  const daysLeftValues = certificates
    .map((certificate) => certificate.daysLeft)
    .filter((value): value is number => typeof value === 'number');

  const minDaysLeft = daysLeftValues.length ? Math.min(...daysLeftValues) : null;

  let status: MedicalStatus = MEDICAL_STATUS_NO_DATA;
  if (typeof minDaysLeft === 'number') {
    if (minDaysLeft < 0) {
      status = MEDICAL_STATUS_BLOCK;
    } else if (minDaysLeft <= 14) {
      status = MEDICAL_STATUS_WARNING;
    } else {
      status = MEDICAL_STATUS_OK;
    }
  }

  return {
    status,
    certificates: sortedByExpiry,
    nearestExpiryAt: sortedByExpiry[0]?.expiresAt || null,
    minDaysLeft,
    reminderDays,
    shouldNotifyDaily: typeof minDaysLeft === 'number' && minDaysLeft >= 0 && minDaysLeft <= reminderDays
  };
};

const calculateEffectiveStatus = (user: Record<string, unknown>, now: Date = new Date()): string => {
  if (isTerminationDatePassed(user.terminationDate, now)) {
    return 'Уволен';
  }

  const customStatus =
    typeof user.employmentStatus === 'string' && user.employmentStatus.trim()
      ? user.employmentStatus.trim()
      : null;

  if (customStatus) {
    return customStatus;
  }

  return user.isActive ? 'Активен' : 'Неактивен';
};

const applyStaffProfileFields = (
  targetUser: any,
  source: Record<string, unknown>
): MedicalBookDatePatch => {
  const fullName = normalizeStringOrNull(source.fullName, 100, 'ФИО');
  if (fullName !== undefined && !fullName) {
    throw makeHttpError(400, 'ФИО не может быть пустым');
  }

  const lastName = normalizeStringOrNull(source.lastName, 100, 'Фамилия');
  const firstName = normalizeStringOrNull(source.firstName, 100, 'Имя');
  const patronymic = normalizeStringOrNull(source.patronymic, 100, 'Отчество');

  validateFullNamePartsConsistency(fullName, lastName, firstName, patronymic);

  if (fullName !== undefined) {
    targetUser.fullName = fullName;
  }

  if (lastName !== undefined) {
    targetUser.lastName = lastName;
  }

  if (firstName !== undefined) {
    targetUser.firstName = firstName;
  }

  if (patronymic !== undefined) {
    targetUser.patronymic = patronymic;
  }

  const requestedRole = source.role !== undefined ? normalizeRole(source.role) : undefined;
  const roleFromPosition = resolveRoleFromPosition(source.position);
  const isTraineePosition = isTraineePositionInput(source.position);

  if (requestedRole !== undefined && roleFromPosition !== undefined && requestedRole !== roleFromPosition) {
    throw makeHttpError(
      400,
      `Поля role и position конфликтуют: role=${requestedRole}, position соответствует role=${roleFromPosition}`
    );
  }

  if (requestedRole !== undefined) {
    targetUser.role = requestedRole;
  } else if (roleFromPosition !== undefined) {
    targetUser.role = roleFromPosition;
  }

  const employmentDate = parseDateInput(source.employmentDate, 'Дата трудоустройства');
  if (employmentDate !== undefined) {
    targetUser.employmentDate = employmentDate;
  }

  const adaptationCompletedAt = parseDateInput(
    source.adaptationCompletedAt,
    'Дата завершения адаптации'
  );
  if (adaptationCompletedAt !== undefined) {
    targetUser.adaptationCompletedAt = adaptationCompletedAt;
  }

  const trainingCenterStartedAt = parseDateInput(
    source.trainingCenterStartedAt,
    'Дата начала обучения в ТЦ'
  );
  if (trainingCenterStartedAt !== undefined) {
    targetUser.trainingCenterStartedAt = trainingCenterStartedAt;
  }

  const trainingCenterCompletedAt = parseDateInput(
    source.trainingCenterCompletedAt,
    'Дата завершения обучения в ТЦ'
  );
  if (isTraineePosition && trainingCenterCompletedAt !== undefined && trainingCenterCompletedAt !== null) {
    throw makeHttpError(
      400,
      'Позиция "Стажер" конфликтует с датой аттестации: trainingCenterCompletedAt должен быть null'
    );
  }

  if (trainingCenterCompletedAt !== undefined) {
    targetUser.trainingCenterCompletedAt = trainingCenterCompletedAt;
  }

  if (isTraineePosition) {
    const effectiveRole = normalizeRole(targetUser.role);
    if (effectiveRole !== 'barista' && effectiveRole !== 'manager') {
      throw makeHttpError(400, 'Позиция "Стажер" доступна только для ролей barista и manager');
    }

    targetUser.trainingCenterCompletedAt = null;
  }

  const birthDate = parseDateInput(source.birthDate, 'Дата рождения');
  if (birthDate !== undefined) {
    targetUser.birthDate = birthDate;
  }

  const phone = normalizeStringOrNull(source.phone, 30, 'Номер телефона');
  if (phone !== undefined) {
    targetUser.phone = phone;
  }

  const medicalBookNumber = normalizeStringOrNull(
    source.medicalBookNumber,
    100,
    'Номер медкнижки'
  );
  if (medicalBookNumber !== undefined) {
    targetUser.medicalBookNumber = medicalBookNumber;
  }

  const medicalReminderDays = normalizeMedicalReminderDays(source.medicalReminderDays);
  if (medicalReminderDays !== undefined) {
    targetUser.medicalReminderDays = medicalReminderDays;
  }

  const normalizedCertificates = normalizeMedicalCertificates(source.medicalCertificates);
  if (normalizedCertificates !== undefined) {
    targetUser.medicalCertificates = normalizedCertificates;
  }

  const medicalExamExpiresAt = parseDateInput(
    source.medicalExamExpiresAt,
    'Дата окончания медосмотра'
  );
  const resolvedMedicalExamExpiresAt = resolveMedicalExamExpiresAt(
    medicalExamExpiresAt,
    normalizedCertificates
  );
  if (resolvedMedicalExamExpiresAt !== undefined) {
    targetUser.medicalExamExpiresAt = resolvedMedicalExamExpiresAt;
  }

  const medicalBookStatus = normalizeMedicalBookStatus(source.medicalBookStatus);
  if (medicalBookStatus !== undefined) {
    targetUser.medicalBookStatus = medicalBookStatus;
  }

  const medicalBookDatePatch = extractMedicalBookDatePatch(source);

  const terminationDate = parseDateInput(source.terminationDate, 'Дата увольнения');
  if (terminationDate !== undefined) {
    targetUser.terminationDate = terminationDate;
  }

  const employmentStatusRaw =
    source.employmentStatus !== undefined ? source.employmentStatus : source.status;
  const employmentStatus = normalizeStringOrNull(employmentStatusRaw, 100, 'Статус');
  if (employmentStatus !== undefined) {
    targetUser.employmentStatus = employmentStatus;
  }

  const staffCommentRaw = source.staffComment !== undefined ? source.staffComment : source.comment;
  const staffComment = normalizeStringOrNull(staffCommentRaw, 250, 'Комментарий');
  if (staffComment !== undefined) {
    targetUser.staffComment = staffComment;
  }

  if (isTerminationDatePassed(targetUser.terminationDate)) {
    targetUser.isActive = false;
  }

  targetUser.role = normalizeRole(targetUser.role);

  return medicalBookDatePatch;
};

interface StaffTableRow {
  id: string;
  userId: string;
  hasMoodleAccount: boolean;
  coffeeShop: {
    id: string | null;
    name: string | null;
  };
  coffeeShopName: string | null;
  position: string | null;
  fullName: string;
  lastName: string | null;
  firstName: string | null;
  patronymic: string | null;
  employmentDate: string | null;
  adaptationCompletedAt: string | null;
  trainingCenterStartedAt: string | null;
  trainingCenterCompletedAt: string | null;
  medicalExamExpiresAt: string | null;
  medicalExamStatus: {
    status: MedicalStatus;
    link: string;
    nearestExpiryAt: string | null;
    minDaysLeft: number | null;
    shouldNotifyDaily: boolean;
    reminderDays: number;
  };
  terminationDate: string | null;
  status: string;
  workDuration: {
    formatted: string;
    years: number;
    months: number;
    days: number;
    totalDays: number;
  } | null;
  dismissedAtStage: string | null;
  comment: string | null;
  isActive: boolean;
  role: UserRole;
  sortValues: Record<string, string | number | null>;
}

interface StaffSummaryRow {
  coffeeShop: {
    id: string | null;
    name: string | null;
  };
  coffeeShopName: string;
  srspch: number;
  working: number;
  dismissed: number;
  hired: number;
  need: number;
  needPercent: number;
  turnoverRate: number;
  dismissedUnder14Days: number;
  dismissedUnder30Days: number;
  dismissedAtAdaptation: number;
  dismissedAfterAdaptationNoTc: number;
  dismissedDuringTrainingCenter: number;
  dismissedAfterWork: number;
}

interface MedicalWorkersTableRow {
  number: number;
  userId: string;
  fullName: string;
  coffeeShop: {
    id: string | null;
    name: string | null;
  };
  medicalBookNumber: string | null;
  status: MedicalBookStatus | null;
  admissionAt: string | null;
  fluorographyAt: string | null;
  therapistAt: string | null;
  dermatovenerologistAt: string | null;
  syphilisAt: string | null;
  lorAt: string | null;
  dentistAt: string | null;
  bacAnalysisAt: string | null;
  typhoidAt: string | null;
  helminthsAt: string | null;
  staphylococcusAt: string | null;
  sanMinimumAt: string | null;
  terminationDate: string | null;
  externalProfosmotr: {
    organizationRef: string | null;
    organizationName: string | null;
    department: string | null;
    examDate: string | null;
    status: string | null;
    type: string | null;
    birthday: string | null;
    syncedAt: string | null;
  } | null;
}

const toStaffTableRow = (user: Record<string, any>, now: Date = new Date()): StaffTableRow => {
  const userId = String(user._id || user.id);
  const moodleId = Number(user.moodleId);
  const hasMoodleAccount = Number.isInteger(moodleId) && moodleId > 0;
  const coffeeShopId = extractId(user.coffeeShop);
  const coffeeShopName =
    user.coffeeShop && typeof user.coffeeShop === 'object' && typeof user.coffeeShop.name === 'string'
      ? user.coffeeShop.name
      : null;
  const medicalCard = buildMedicalCardData(user, now);
  const workDuration = calculateWorkDuration(user.employmentDate, user.terminationDate, now);
  const dismissedAtStage = calculateDismissalStage(user);
  const status = calculateEffectiveStatus(user, now);
  const normalizedRole = normalizeRole(user.role);
  const personName = getPersonNameWithFallback(
    user.fullName,
    user.lastName,
    user.firstName,
    user.patronymic
  );
  const fullName = composePersonFullName(
    user.lastName,
    user.firstName,
    user.patronymic,
    user.fullName
  );
  const position = getSyncedPositionByRole(normalizedRole, user.trainingCenterCompletedAt);

  return {
    id: userId,
    userId,
    hasMoodleAccount,
    coffeeShop: {
      id: coffeeShopId,
      name: coffeeShopName
    },
    coffeeShopName,
    position,
    fullName,
    lastName: personName.lastName,
    firstName: personName.firstName,
    patronymic: personName.patronymic,
    employmentDate: formatDateDdMmYyyy(user.employmentDate),
    adaptationCompletedAt: formatDateDdMmYyyy(user.adaptationCompletedAt),
    trainingCenterStartedAt: formatDateDdMmYyyy(user.trainingCenterStartedAt),
    trainingCenterCompletedAt: formatDateDdMmYyyy(user.trainingCenterCompletedAt),
    medicalExamExpiresAt: formatDateDdMmYyyy(user.medicalExamExpiresAt),
    medicalExamStatus: {
      status: medicalCard.status,
      link: `/api/users/${userId}/medical-card`,
      nearestExpiryAt: medicalCard.nearestExpiryAt,
      minDaysLeft: medicalCard.minDaysLeft,
      shouldNotifyDaily: medicalCard.shouldNotifyDaily,
      reminderDays: medicalCard.reminderDays
    },
    terminationDate: formatDateDdMmYyyy(user.terminationDate),
    status,
    workDuration: workDuration
      ? {
          formatted: workDuration.formatted,
          years: workDuration.years,
          months: workDuration.months,
          days: workDuration.days,
          totalDays: workDuration.totalDays
        }
      : null,
    dismissedAtStage,
    comment: decryptPersonalText(user.staffComment),
    isActive: Boolean(user.isActive),
    role: normalizedRole,
    sortValues: {
      coffeeShopName: coffeeShopName ? coffeeShopName.toLowerCase() : null,
      position: position ? position.toLowerCase() : null,
      fullName: fullName.toLowerCase(),
      employmentDate: toDateOrNull(user.employmentDate)?.getTime() ?? null,
      adaptationCompletedAt: toDateOrNull(user.adaptationCompletedAt)?.getTime() ?? null,
      trainingCenterStartedAt: toDateOrNull(user.trainingCenterStartedAt)?.getTime() ?? null,
      trainingCenterCompletedAt: toDateOrNull(user.trainingCenterCompletedAt)?.getTime() ?? null,
      medicalExamExpiresAt: toDateOrNull(user.medicalExamExpiresAt)?.getTime() ?? null,
      medicalExamStatus: medicalCard.status,
      terminationDate: toDateOrNull(user.terminationDate)?.getTime() ?? null,
      status: status.toLowerCase(),
      workDuration: workDuration?.totalDays ?? null,
      dismissedAtStage: dismissedAtStage ? dismissedAtStage.toLowerCase() : null,
      comment: decryptPersonalText(user.staffComment)?.toLowerCase() ?? null
    }
  };
};

const compareSortValues = (
  left: string | number | null,
  right: string | number | null,
  sortOrder: 'asc' | 'desc'
): number => {
  const direction = sortOrder === 'asc' ? 1 : -1;
  const leftIsNull = left === null || left === undefined;
  const rightIsNull = right === null || right === undefined;

  if (leftIsNull && rightIsNull) {
    return 0;
  }

  if (leftIsNull) {
    return 1;
  }

  if (rightIsNull) {
    return -1;
  }

  if (typeof left === 'number' && typeof right === 'number') {
    return (left - right) * direction;
  }

  return String(left).localeCompare(String(right), 'ru', { sensitivity: 'base' }) * direction;
};

const toMedicalWorkersTableRow = (
  user: Record<string, any>,
  medicalBookRaw?: Record<string, unknown> | null
): MedicalWorkersTableRow & { sortValues: Record<string, string | number | null> } => {
  const userId = String(user._id || user.id);
  const fullName = composePersonFullName(
    user.lastName,
    user.firstName,
    user.patronymic,
    user.fullName
  );
  const coffeeShopId = extractId(user.coffeeShop);
  const coffeeShopName =
    user.coffeeShop && typeof user.coffeeShop === 'object' && typeof user.coffeeShop.name === 'string'
      ? user.coffeeShop.name
      : null;
  const status =
    typeof user.medicalBookStatus === 'string' &&
    MEDICAL_BOOK_STATUS_VALUES.includes(user.medicalBookStatus as MedicalBookStatus)
      ? (user.medicalBookStatus as MedicalBookStatus)
      : null;
  const medicalBookDates = toMedicalBookTableDates(medicalBookRaw, user);
  const externalProfosmotr = toExternalProfosmotrPayload(medicalBookRaw);

  return {
    number: 0,
    userId,
    fullName,
    coffeeShop: {
      id: coffeeShopId,
      name: coffeeShopName
    },
    medicalBookNumber: decryptPersonalText(user.medicalBookNumber),
    status,
    admissionAt: formatDateDdMmYyyy(medicalBookDates.admissionAt),
    fluorographyAt: formatDateDdMmYyyy(medicalBookDates.fluorographyAt),
    therapistAt: formatDateDdMmYyyy(medicalBookDates.therapistAt),
    dermatovenerologistAt: formatDateDdMmYyyy(medicalBookDates.dermatovenerologistAt),
    syphilisAt: formatDateDdMmYyyy(medicalBookDates.syphilisAt),
    lorAt: formatDateDdMmYyyy(medicalBookDates.lorAt),
    dentistAt: formatDateDdMmYyyy(medicalBookDates.dentistAt),
    bacAnalysisAt: formatDateDdMmYyyy(medicalBookDates.bacAnalysisAt),
    typhoidAt: formatDateDdMmYyyy(medicalBookDates.typhoidAt),
    helminthsAt: formatDateDdMmYyyy(medicalBookDates.helminthsAt),
    staphylococcusAt: formatDateDdMmYyyy(medicalBookDates.staphylococcusAt),
    sanMinimumAt: formatDateDdMmYyyy(medicalBookDates.sanMinimumAt),
    terminationDate: formatDateDdMmYyyy(user.terminationDate),
    externalProfosmotr,
    sortValues: {
      number: null,
      fullName: fullName.toLowerCase(),
      status: status ? status.toLowerCase() : null,
      admissionAt: toDateOrNull(medicalBookDates.admissionAt)?.getTime() ?? null,
      fluorographyAt: toDateOrNull(medicalBookDates.fluorographyAt)?.getTime() ?? null,
      therapistAt: toDateOrNull(medicalBookDates.therapistAt)?.getTime() ?? null,
      dermatovenerologistAt: toDateOrNull(medicalBookDates.dermatovenerologistAt)?.getTime() ?? null,
      syphilisAt: toDateOrNull(medicalBookDates.syphilisAt)?.getTime() ?? null,
      lorAt: toDateOrNull(medicalBookDates.lorAt)?.getTime() ?? null,
      dentistAt: toDateOrNull(medicalBookDates.dentistAt)?.getTime() ?? null,
      bacAnalysisAt: toDateOrNull(medicalBookDates.bacAnalysisAt)?.getTime() ?? null,
      typhoidAt: toDateOrNull(medicalBookDates.typhoidAt)?.getTime() ?? null,
      helminthsAt: toDateOrNull(medicalBookDates.helminthsAt)?.getTime() ?? null,
      staphylococcusAt: toDateOrNull(medicalBookDates.staphylococcusAt)?.getTime() ?? null,
      sanMinimumAt: toDateOrNull(medicalBookDates.sanMinimumAt)?.getTime() ?? null
    }
  };
};

const toUtcDayStartDate = (date: Date): Date =>
  new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));

const toUtcDayEndDate = (date: Date): Date =>
  new Date(
    Date.UTC(
      date.getUTCFullYear(),
      date.getUTCMonth(),
      date.getUTCDate(),
      23,
      59,
      59,
      999
    )
  );

const parseDateRangeValue = (
  value: unknown,
  fieldLabel: string,
  mode: 'start' | 'end'
): Date | null => {
  const parsed = parseDateInput(value, fieldLabel);
  if (parsed === undefined || parsed === null) {
    return null;
  }

  return mode === 'start' ? toUtcDayStartDate(parsed) : toUtcDayEndDate(parsed);
};

const isDateInRange = (value: Date | null, dateFrom: Date | null, dateTo: Date | null): boolean => {
  if (!value) {
    return false;
  }

  const timestamp = value.getTime();
  if (dateFrom && timestamp < dateFrom.getTime()) {
    return false;
  }

  if (dateTo && timestamp > dateTo.getTime()) {
    return false;
  }

  return true;
};

const isWorkingNow = (user: Record<string, unknown>, now: Date = new Date()): boolean => {
  const employmentDate = toDateOrNull(user.employmentDate);
  if (!employmentDate) {
    return false;
  }

  const nowDayTs = toStartOfUtcDay(now);
  if (toStartOfUtcDay(employmentDate) > nowDayTs) {
    return false;
  }

  const terminationDate = toDateOrNull(user.terminationDate);
  if (!terminationDate) {
    return true;
  }

  return toStartOfUtcDay(terminationDate) >= nowDayTs;
};

const hasEmploymentOverlapInRange = (
  user: Record<string, unknown>,
  rangeStart: Date,
  rangeEnd: Date
): boolean => {
  const employmentDate = toDateOrNull(user.employmentDate);
  if (!employmentDate) {
    return false;
  }

  const employmentDayTs = toStartOfUtcDay(employmentDate);
  const startDayTs = toStartOfUtcDay(rangeStart);
  const endDayTs = toStartOfUtcDay(rangeEnd);

  if (employmentDayTs > endDayTs) {
    return false;
  }

  const terminationDate = toDateOrNull(user.terminationDate);
  if (!terminationDate) {
    return true;
  }

  return toStartOfUtcDay(terminationDate) >= startDayTs;
};

const calculatePercent = (numerator: number, denominator: number): number => {
  if (denominator <= 0) {
    return 0;
  }

  return Number(((numerator / denominator) * 100).toFixed(2));
};

const getSummarySortValue = (row: StaffSummaryRow, sortBy: StaffSummarySortBy): string | number => {
  if (sortBy === 'coffeeShopName') {
    return row.coffeeShopName.toLowerCase();
  }

  return row[sortBy];
};

const withPersonNameFallback = (
  userRaw: any,
  medicalBookRaw?: Record<string, unknown> | null
): any => {
  if (!userRaw) {
    return userRaw;
  }

  const user = typeof userRaw.toObject === 'function' ? userRaw.toObject() : { ...userRaw };
  const normalizedRole = normalizeRole(user.role);
  const personName = getPersonNameWithFallback(
    user.fullName,
    user.lastName,
    user.firstName,
    user.patronymic
  );
  const fullName = composePersonFullName(
    user.lastName,
    user.firstName,
    user.patronymic,
    user.fullName
  );
  const position = getSyncedPositionByRole(normalizedRole, user.trainingCenterCompletedAt);
  const medicalBookPayload = toMedicalBookLegacyPayload(
    medicalBookRaw,
    user as Record<string, unknown>
  );

  return {
    ...user,
    ...medicalBookPayload,
    ...personName,
    fullName: composePersonFullName(
      user.lastName,
      user.firstName,
      user.patronymic,
      user.fullName
    ),
    birthDate: toDateOrNull(user.birthDate),
    phone: decryptPersonalText(user.phone),
    medicalBookNumber: decryptPersonalText(user.medicalBookNumber),
    staffComment: decryptPersonalText(user.staffComment),
    role: normalizedRole,
    position
  };
};

const matchesUserSearch = (user: Record<string, unknown>, query: unknown): boolean => {
  return matchesSearchText(query, [
    user.fullName,
    user.lastName,
    user.firstName,
    user.patronymic,
    user.email,
    user.phone,
    user.medicalBookNumber,
    user.employmentStatus,
    user.staffComment,
    user.position,
    user.status,
    user.dismissedAtStage,
    user.comment,
    typeof user.coffeeShop === 'object' && user.coffeeShop
      ? (user.coffeeShop as Record<string, unknown>).name
      : null
  ]);
};

export const getStaffTable = async (req: AuthRequest, res: Response) => {
  try {
    const authUser = req.user as AuthUserDocument | undefined;
    const {
      page = 1,
      limit = 20,
      coffeeShop,
      position,
      medicalExamStatus,
      employeeStatus,
      status: employeeStatusAlias,
      role,
      isActive,
      search,
      sortBy = 'fullName',
      sortOrder = 'asc'
    } = req.validatedQuery || {};

    const pageNumber = Number(page) > 0 ? Number(page) : 1;
    const limitNumber = Number(limit) > 0 ? Number(limit) : 20;
    const normalizedSortBy = sortBy as StaffSortBy;
    const normalizedSortOrder = sortOrder === 'desc' ? 'desc' : 'asc';
    const coffeeShopFilters = normalizeMultiFilterValues(coffeeShop, { lowercase: false });
    const positionFilters = normalizeMultiFilterValues(position);
    const medicalExamStatusFilters = normalizeMultiFilterValues(medicalExamStatus);
    const employeeStatusFilters = normalizeMultiFilterValues(
      employeeStatus !== undefined ? employeeStatus : employeeStatusAlias
    );
    const skip = (pageNumber - 1) * limitNumber;

    const filter: Record<string, unknown> = {};

    if (role) {
      filter.role = role;
    }

    if (isActive !== undefined) {
      filter.isActive = typeof isActive === 'boolean' ? isActive : isActive === 'true';
    }

    if (isManagerLikeRole(authUser?.role)) {
      const managerCoffeeShop = extractId(authUser.coffeeShop);
      if (!managerCoffeeShop) {
        return res.json({
          success: true,
          data: {
            rows: [],
            pagination: {
              page: pageNumber,
              limit: limitNumber,
              total: 0,
              totalPages: 0,
              hasNext: false,
              hasPrev: false
            }
          }
        });
      }

      if (
        coffeeShopFilters.length &&
        coffeeShopFilters.some((coffeeShopId) => !areObjectIdsEqual(coffeeShopId, managerCoffeeShop))
      ) {
        return res.status(403).json({
          success: false,
          message: 'Менеджер/управляющий может просматривать только свою кофейню'
        });
      }

      filter.coffeeShop = managerCoffeeShop;
    } else if (coffeeShopFilters.length === 1) {
      filter.coffeeShop = coffeeShopFilters[0];
    } else if (coffeeShopFilters.length > 1) {
      filter.coffeeShop = { $in: coffeeShopFilters };
    }

    const dbSortField = STAFF_TABLE_DB_SORT_FIELDS[normalizedSortBy];
    const canUseDbOptimizedPath =
      Boolean(dbSortField) &&
      normalizedSortBy !== 'fullName' &&
      positionFilters.length === 0 &&
      medicalExamStatusFilters.length === 0 &&
      employeeStatusFilters.length === 0 &&
      !search;

    if (canUseDbOptimizedPath && dbSortField) {
      const sortDirection = normalizedSortOrder === 'desc' ? -1 : 1;
      const total = await User.countDocuments(filter);
      const totalPages = total === 0 ? 0 : Math.ceil(total / limitNumber);

      const users = await User.find(filter)
        .select(STAFF_TABLE_PROJECTION)
        .sort({
          [dbSortField]: sortDirection,
          _id: sortDirection
        })
        .collation({ locale: 'ru', strength: 1 })
        .skip(skip)
        .limit(limitNumber)
        .populate('coffeeShop', 'name')
        .lean({ getters: true });

      const now = new Date();
      const paginatedRows = users.map((user) => {
        const { sortValues, ...publicRow } = toStaffTableRow(user as Record<string, any>, now);
        return publicRow;
      });

      return res.json({
        success: true,
        data: {
          rows: paginatedRows,
          pagination: {
            page: pageNumber,
            limit: limitNumber,
            total,
            totalPages,
            hasNext: totalPages > 0 && pageNumber < totalPages,
            hasPrev: pageNumber > 1 && totalPages > 0
          }
        }
      });
    }

    const users = await User.find(filter)
      .select(STAFF_TABLE_PROJECTION)
      .populate('coffeeShop', 'name')
      .lean({ getters: true });

    const now = new Date();
    let rows = users.map((user) => toStaffTableRow(user as Record<string, any>, now));

    if (positionFilters.length) {
      rows = rows.filter((row) => {
        const rowPosition = row.position ? row.position.toLowerCase() : '';
        return positionFilters.includes(rowPosition);
      });
    }

    if (medicalExamStatusFilters.length) {
      rows = rows.filter((row) =>
        medicalExamStatusFilters.includes(row.medicalExamStatus.status.toLowerCase())
      );
    }

    if (employeeStatusFilters.length) {
      rows = rows.filter((row) => employeeStatusFilters.includes(row.status.toLowerCase()));
    }

    if (search) {
      const searchLower = String(search).trim().toLowerCase();
      rows = rows.filter((row) => {
        const searchableValues = [
          row.fullName,
          row.position || '',
          row.coffeeShopName || '',
          row.status,
          row.dismissedAtStage || '',
          row.comment || ''
        ];

        return searchableValues.some((value) => value.toLowerCase().includes(searchLower));
      });
    }

    rows.sort((left, right) =>
      compareSortValues(
        left.sortValues[normalizedSortBy] ?? null,
        right.sortValues[normalizedSortBy] ?? null,
        normalizedSortOrder
      )
    );

    const total = rows.length;
    const totalPages = total === 0 ? 0 : Math.ceil(total / limitNumber);
    const paginatedRows = rows.slice(skip, skip + limitNumber).map((row) => {
      const { sortValues, ...publicRow } = row;
      return publicRow;
    });

    return res.json({
      success: true,
      data: {
        rows: paginatedRows,
        pagination: {
          page: pageNumber,
          limit: limitNumber,
          total,
          totalPages,
          hasNext: totalPages > 0 && pageNumber < totalPages,
          hasPrev: pageNumber > 1 && totalPages > 0
        }
      }
    });
  } catch (error) {
    console.error('Get staff table error:', error);
    const statusCode = (error as any)?.statusCode || 500;
    return res.status(statusCode).json({
      success: false,
      message: statusCode === 500 ? 'Ошибка при получении таблицы сотрудников' : (error as Error).message
    });
  }
};

export const getMedicalWorkersTable = async (req: AuthRequest, res: Response) => {
  try {
    const authUser = req.user as AuthUserDocument | undefined;
    const {
      page = 1,
      limit = 50,
      coffeeShop,
      status,
      search,
      sortBy = 'fullName',
      sortOrder = 'asc'
    } = req.validatedQuery || {};

    const pageNumber = Number(page) > 0 ? Number(page) : 1;
    const limitNumber = Number(limit) > 0 ? Number(limit) : 50;
    const skip = (pageNumber - 1) * limitNumber;
    const normalizedSortBy = (sortBy === 'number' ? 'fullName' : sortBy) as MedicalWorkersSortBy;
    const normalizedSortOrder = sortOrder === 'desc' ? 'desc' : 'asc';
    const coffeeShopFilters = normalizeMultiFilterValues(coffeeShop, { lowercase: false });
    const statusFilters = normalizeMultiFilterValues(status);

    const filter: Record<string, unknown> = { role: { $ne: 'admin' } };

    if (isManagerLikeRole(authUser?.role)) {
      const managerCoffeeShop = extractId(authUser.coffeeShop);
      if (!managerCoffeeShop) {
        return res.json({
          success: true,
          data: {
            rows: [],
            pagination: {
              page: pageNumber,
              limit: limitNumber,
              total: 0,
              totalPages: 0,
              hasNext: false,
              hasPrev: false
            }
          }
        });
      }

      if (
        coffeeShopFilters.length &&
        coffeeShopFilters.some((coffeeShopId) => !areObjectIdsEqual(coffeeShopId, managerCoffeeShop))
      ) {
        return res.status(403).json({
          success: false,
          message: 'Менеджер/управляющий может просматривать только свою кофейню'
        });
      }

      filter.coffeeShop = managerCoffeeShop;
    } else if (coffeeShopFilters.length === 1) {
      filter.coffeeShop = coffeeShopFilters[0];
    } else if (coffeeShopFilters.length > 1) {
      filter.coffeeShop = { $in: coffeeShopFilters };
    }

    const users = await User.find(filter)
      .select(MEDICAL_WORKERS_TABLE_PROJECTION)
      .populate('coffeeShop', 'name')
      .lean({ getters: true });

    const medicalBookByUserId = await getMedicalBookMapByUserIds(
      users.map((user) => (user as Record<string, unknown>)._id)
    );

    let rows = users.map((user) => {
      const userRecord = user as Record<string, any>;
      const userId = extractId(userRecord._id);
      const medicalBook = userId ? medicalBookByUserId.get(userId) : null;
      return toMedicalWorkersTableRow(userRecord, medicalBook);
    });

    if (statusFilters.length) {
      rows = rows.filter((row) => {
        const statusValue = row.status ? row.status.toLowerCase() : '';
        return statusFilters.includes(statusValue);
      });
    }

    if (search) {
      const searchLower = String(search).trim().toLowerCase();
      rows = rows.filter((row) => {
        const values = [row.fullName, row.coffeeShop.name || '', row.status || ''];
        return values.some((value) => value.toLowerCase().includes(searchLower));
      });
    }

    rows.sort((left, right) =>
      compareSortValues(
        left.sortValues[normalizedSortBy] ?? null,
        right.sortValues[normalizedSortBy] ?? null,
        normalizedSortOrder
      )
    );

    const total = rows.length;
    const totalPages = total === 0 ? 0 : Math.ceil(total / limitNumber);
    const paginatedRows = rows.slice(skip, skip + limitNumber).map((row, index) => {
      const { sortValues, ...publicRow } = row;
      return {
        ...publicRow,
        number: skip + index + 1
      };
    });

    return res.json({
      success: true,
      data: {
        rows: paginatedRows,
        pagination: {
          page: pageNumber,
          limit: limitNumber,
          total,
          totalPages,
          hasNext: totalPages > 0 && pageNumber < totalPages,
          hasPrev: pageNumber > 1 && totalPages > 0
        }
      }
    });
  } catch (error) {
    console.error('Get medical workers table error:', error);
    const statusCode = (error as any)?.statusCode || 500;
    return res.status(statusCode).json({
      success: false,
      message:
        statusCode === 500
          ? 'Ошибка при получении таблицы медицинских книжек сотрудников'
          : (error as Error).message
    });
  }
};

export const getStaffSummaryTable = async (req: AuthRequest, res: Response) => {
  try {
    const authUser = req.user as AuthUserDocument | undefined;
    const {
      dateFrom: dateFromRaw,
      dateTo: dateToRaw,
      coffeeShop,
      sortBy = 'coffeeShopName',
      sortOrder = 'asc'
    } = req.validatedQuery || {};

    const dateFrom = parseDateRangeValue(dateFromRaw, 'dateFrom', 'start');
    const dateTo = parseDateRangeValue(dateToRaw, 'dateTo', 'end');
    const coffeeShopFilters = normalizeMultiFilterValues(coffeeShop, { lowercase: false });

    if (dateFrom && dateTo && dateFrom.getTime() > dateTo.getTime()) {
      throw makeHttpError(400, 'dateFrom не может быть больше dateTo');
    }

    const normalizedSortBy = sortBy as StaffSummarySortBy;
    const normalizedSortOrder = sortOrder === 'desc' ? 'desc' : 'asc';
    const now = new Date();
    const periodSpecified = Boolean(dateFrom || dateTo);
    const periodStart = dateFrom || new Date(Date.UTC(1970, 0, 1));
    const periodEnd = dateTo || toUtcDayEndDate(now);

    const coffeeShopFilter: Record<string, unknown> = {};
    if (coffeeShopFilters.length === 1) {
      coffeeShopFilter._id = coffeeShopFilters[0];
    } else if (coffeeShopFilters.length > 1) {
      coffeeShopFilter._id = { $in: coffeeShopFilters };
    }

    if (isManagerLikeRole(authUser?.role)) {
      const managerCoffeeShop = extractId(authUser?.coffeeShop);

      if (!managerCoffeeShop) {
        return res.json({
          success: true,
          data: {
            period: {
              dateFrom: dateFrom ? dateFrom.toISOString() : null,
              dateTo: dateTo ? dateTo.toISOString() : null
            },
            rows: [],
            totals: {
              coffeeShop: {
                id: null,
                name: 'Итого'
              },
              coffeeShopName: 'Итого',
              srspch: 0,
              working: 0,
              dismissed: 0,
              hired: 0,
              need: 0,
              needPercent: 0,
              turnoverRate: 0,
              dismissedUnder14Days: 0,
              dismissedUnder30Days: 0,
              dismissedAtAdaptation: 0,
              dismissedAfterAdaptationNoTc: 0,
              dismissedDuringTrainingCenter: 0,
              dismissedAfterWork: 0
            }
          }
        });
      }

      if (
        coffeeShopFilters.length &&
        coffeeShopFilters.some((coffeeShopId) => !areObjectIdsEqual(coffeeShopId, managerCoffeeShop))
      ) {
        return res.status(403).json({
          success: false,
          message: 'Менеджер/управляющий может просматривать только свою кофейню'
        });
      }

      coffeeShopFilter._id = managerCoffeeShop;
    } else if (authUser?.role !== 'admin') {
      return res.status(403).json({
        success: false,
        message: 'Недостаточно прав. Доступно только администратору'
      });
    }

    const coffeeShops = await CoffeeShop.find(coffeeShopFilter)
      .select('name srspch')
      .sort({ name: 1 })
      .lean({ getters: true });

    const summaryByCoffeeShop = new Map<
      string,
      {
        coffeeShop: { id: string; name: string | null };
        srspch: number;
        working: number;
        dismissed: number;
        hired: number;
        dismissedUnder14Days: number;
        dismissedUnder30Days: number;
        dismissedAtAdaptation: number;
        dismissedAfterAdaptationNoTc: number;
        dismissedDuringTrainingCenter: number;
        dismissedAfterWork: number;
      }
    >();

    for (const coffeeShop of coffeeShops) {
      const coffeeShopId = String(coffeeShop._id);
      summaryByCoffeeShop.set(coffeeShopId, {
        coffeeShop: {
          id: coffeeShopId,
          name: typeof coffeeShop.name === 'string' ? coffeeShop.name : null
        },
        srspch:
          Number.isInteger(coffeeShop.srspch) && coffeeShop.srspch >= 0
            ? coffeeShop.srspch
            : 0,
        working: 0,
        dismissed: 0,
        hired: 0,
        dismissedUnder14Days: 0,
        dismissedUnder30Days: 0,
        dismissedAtAdaptation: 0,
        dismissedAfterAdaptationNoTc: 0,
        dismissedDuringTrainingCenter: 0,
        dismissedAfterWork: 0
      });
    }

    const usersFilter: Record<string, unknown> = {
      coffeeShop: { $ne: null },
      role: { $ne: 'admin' }
    };

    if (coffeeShopFilters.length === 1) {
      usersFilter.coffeeShop = coffeeShopFilters[0];
    } else if (coffeeShopFilters.length > 1) {
      usersFilter.coffeeShop = { $in: coffeeShopFilters };
    }

    const users = await User.find(usersFilter)
      .select(
        '_id role isActive coffeeShop employmentDate terminationDate adaptationCompletedAt trainingCenterStartedAt trainingCenterCompletedAt'
      )
      .lean({ getters: true });

    for (const user of users) {
      const coffeeShopId = extractId(user.coffeeShop);
      if (!coffeeShopId) {
        continue;
      }

      const existingSummary = summaryByCoffeeShop.get(coffeeShopId);
      const summary =
        existingSummary ||
        {
          coffeeShop: {
            id: coffeeShopId,
            name: null
          },
          srspch: 0,
          working: 0,
          dismissed: 0,
          hired: 0,
          dismissedUnder14Days: 0,
          dismissedUnder30Days: 0,
          dismissedAtAdaptation: 0,
          dismissedAfterAdaptationNoTc: 0,
          dismissedDuringTrainingCenter: 0,
          dismissedAfterWork: 0
        };

      const employmentDate = toDateOrNull(user.employmentDate);
      const terminationDate = toDateOrNull(user.terminationDate);

      const shouldCountAsWorking = periodSpecified
        ? hasEmploymentOverlapInRange(user as Record<string, unknown>, periodStart, periodEnd)
        : isWorkingNow(user as Record<string, unknown>, now);

      if (shouldCountAsWorking) {
        summary.working += 1;
      }

      if (isDateInRange(employmentDate, dateFrom, dateTo)) {
        summary.hired += 1;
      }

      if (isDateInRange(terminationDate, dateFrom, dateTo)) {
        summary.dismissed += 1;

        if (employmentDate) {
          const daysWorked = Math.floor(
            (toStartOfUtcDay(terminationDate as Date) - toStartOfUtcDay(employmentDate)) /
              MILLISECONDS_IN_DAY
          );

          if (daysWorked >= 0 && daysWorked < 14) {
            summary.dismissedUnder14Days += 1;
          }

          if (daysWorked >= 0 && daysWorked < 30) {
            summary.dismissedUnder30Days += 1;
          }
        }

        const dismissedAtStage = calculateDismissalStage(user as Record<string, unknown>);
        if (dismissedAtStage === DISMISSAL_STAGE_ADAPTATION) {
          summary.dismissedAtAdaptation += 1;
        } else if (dismissedAtStage === DISMISSAL_STAGE_AFTER_ADAPTATION_NO_TC) {
          summary.dismissedAfterAdaptationNoTc += 1;
        } else if (dismissedAtStage === DISMISSAL_STAGE_TC_TRAINING) {
          summary.dismissedDuringTrainingCenter += 1;
        } else if (dismissedAtStage === DISMISSAL_STAGE_AFTER_WORK) {
          summary.dismissedAfterWork += 1;
        }
      }

      if (!existingSummary) {
        summaryByCoffeeShop.set(coffeeShopId, summary);
      }
    }

    const rows: StaffSummaryRow[] = Array.from(summaryByCoffeeShop.values()).map((entry) => {
      const need = Math.max(entry.srspch - entry.working, 0);

      return {
        coffeeShop: {
          id: entry.coffeeShop.id,
          name: entry.coffeeShop.name
        },
        coffeeShopName: entry.coffeeShop.name || '',
        srspch: entry.srspch,
        working: entry.working,
        dismissed: entry.dismissed,
        hired: entry.hired,
        need,
        needPercent: calculatePercent(need, entry.srspch),
        turnoverRate: calculatePercent(entry.dismissed, entry.srspch),
        dismissedUnder14Days: entry.dismissedUnder14Days,
        dismissedUnder30Days: entry.dismissedUnder30Days,
        dismissedAtAdaptation: entry.dismissedAtAdaptation,
        dismissedAfterAdaptationNoTc: entry.dismissedAfterAdaptationNoTc,
        dismissedDuringTrainingCenter: entry.dismissedDuringTrainingCenter,
        dismissedAfterWork: entry.dismissedAfterWork
      };
    });

    rows.sort((left, right) =>
      compareSortValues(
        getSummarySortValue(left, normalizedSortBy),
        getSummarySortValue(right, normalizedSortBy),
        normalizedSortOrder
      )
    );

    const totals = rows.reduce(
      (acc, row) => {
        acc.srspch += row.srspch;
        acc.working += row.working;
        acc.dismissed += row.dismissed;
        acc.hired += row.hired;
        acc.dismissedUnder14Days += row.dismissedUnder14Days;
        acc.dismissedUnder30Days += row.dismissedUnder30Days;
        acc.dismissedAtAdaptation += row.dismissedAtAdaptation;
        acc.dismissedAfterAdaptationNoTc += row.dismissedAfterAdaptationNoTc;
        acc.dismissedDuringTrainingCenter += row.dismissedDuringTrainingCenter;
        acc.dismissedAfterWork += row.dismissedAfterWork;
        return acc;
      },
      {
        srspch: 0,
        working: 0,
        dismissed: 0,
        hired: 0,
        dismissedUnder14Days: 0,
        dismissedUnder30Days: 0,
        dismissedAtAdaptation: 0,
        dismissedAfterAdaptationNoTc: 0,
        dismissedDuringTrainingCenter: 0,
        dismissedAfterWork: 0
      }
    );

    const totalNeed = Math.max(totals.srspch - totals.working, 0);

    return res.json({
      success: true,
      data: {
        period: {
          dateFrom: dateFrom ? dateFrom.toISOString() : null,
          dateTo: dateTo ? dateTo.toISOString() : null
        },
        rows,
        totals: {
          coffeeShop: {
            id: null,
            name: 'Итого'
          },
          coffeeShopName: 'Итого',
          srspch: totals.srspch,
          working: totals.working,
          dismissed: totals.dismissed,
          hired: totals.hired,
          need: totalNeed,
          needPercent: calculatePercent(totalNeed, totals.srspch),
          turnoverRate: calculatePercent(totals.dismissed, totals.srspch),
          dismissedUnder14Days: totals.dismissedUnder14Days,
          dismissedUnder30Days: totals.dismissedUnder30Days,
          dismissedAtAdaptation: totals.dismissedAtAdaptation,
          dismissedAfterAdaptationNoTc: totals.dismissedAfterAdaptationNoTc,
          dismissedDuringTrainingCenter: totals.dismissedDuringTrainingCenter,
          dismissedAfterWork: totals.dismissedAfterWork
        }
      }
    });
  } catch (error) {
    console.error('Get staff summary table error:', error);
    const statusCode = (error as any)?.statusCode || 500;
    return res.status(statusCode).json({
      success: false,
      message:
        statusCode === 500
          ? 'Ошибка при получении сводной таблицы по персоналу'
          : (error as Error).message
    });
  }
};

export const getUserMedicalCard = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const authUser = req.user as AuthUserDocument | undefined;

    const user = await User.findById(id)
      .select('-password')
      .populate('coffeeShop', 'name')
      .lean({ getters: true });

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'Пользователь не найден'
      });
    }

    ensureUserIsAccessibleForManager(authUser, user.coffeeShop);

    const medicalBook = await MedicalBook.findOne({ user: id })
      .select('_id user externalProfosmotr')
      .lean({ getters: true });

    const normalizedRole = normalizeRole(user.role);
    const position = getSyncedPositionByRole(normalizedRole, user.trainingCenterCompletedAt);
    const workDuration = calculateWorkDuration(user.employmentDate, user.terminationDate);

    const populatedCoffeeShop =
      user.coffeeShop && typeof user.coffeeShop === 'object'
        ? (user.coffeeShop as { name?: unknown })
        : null;

    const personName = getPersonNameWithFallback(
      user.fullName,
      user.lastName,
      user.firstName,
      user.patronymic
    );

    return res.json({
      success: true,
      data: {
        userId: String(user._id),
        fullName: composePersonFullName(
          user.lastName,
          user.firstName,
          user.patronymic,
          user.fullName
        ),
        lastName: personName.lastName,
        firstName: personName.firstName,
        patronymic: personName.patronymic,
        birthDate: formatDateDdMmYyyy(user.birthDate),
        medicalBookNumber: decryptPersonalText(user.medicalBookNumber),
        coffeeShop: {
          id: extractId(user.coffeeShop),
          name: typeof populatedCoffeeShop?.name === 'string' ? populatedCoffeeShop.name : null
        },
        role: normalizedRole,
        position,
        email: user.email,
        phone: decryptPersonalText(user.phone),
        employmentDate: formatDateDdMmYyyy(user.employmentDate),
        workDuration: workDuration
          ? {
              ...workDuration,
              human: formatWorkDurationHuman(workDuration)
            }
          : null,
        adaptationCompletedAt: formatDateDdMmYyyy(user.adaptationCompletedAt),
        trainingCenterStartedAt: formatDateDdMmYyyy(user.trainingCenterStartedAt),
        trainingCenterCompletedAt: formatDateDdMmYyyy(user.trainingCenterCompletedAt),
        terminationDate: formatDateDdMmYyyy(user.terminationDate),
        externalProfosmotr: toExternalProfosmotrPayload(medicalBook as Record<string, unknown> | null)
      }
    });
  } catch (error) {
    console.error('Get user medical card error:', error);
    const statusCode = (error as any)?.statusCode || 500;
    return res.status(statusCode).json({
      success: false,
      message: statusCode === 500 ? 'Ошибка при получении медкарты сотрудника' : (error as Error).message
    });
  }
};

export const getUserMedicalBook = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const authUser = req.user as AuthUserDocument | undefined;

    const user = await User.findById(id)
      .select(
        '_id coffeeShop medicalBookNumber medicalBookStatus medicalBookAdmissionAt medicalBookFluorographyAt medicalBookTherapistAt medicalBookDermatovenerologistAt medicalBookSyphilisAt medicalBookLorAt medicalBookDentistAt medicalBookBacAnalysisAt medicalBookTyphoidAt medicalBookHelminthsAt medicalBookStaphylococcusAt medicalBookSanMinimumAt'
      )
      .lean({ getters: true });

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'Пользователь не найден'
      });
    }

    ensureUserIsAccessibleForManager(authUser, user.coffeeShop);

    const medicalBook = await MedicalBook.findOne({ user: id })
      .select(
        '_id user admissionAt fluorographyAt therapistAt dermatovenerologistAt syphilisAt lorAt dentistAt bacAnalysisAt typhoidAt helminthsAt staphylococcusAt sanMinimumAt externalProfosmotr'
      )
      .lean({ getters: true });

    const normalizedMedicalBookStatus =
      typeof user.medicalBookStatus === 'string' &&
      MEDICAL_BOOK_STATUS_VALUES.includes(user.medicalBookStatus as MedicalBookStatus)
        ? (user.medicalBookStatus as MedicalBookStatus)
        : null;

    return res.json({
      success: true,
      data: {
        userId: String(user._id),
        medicalBookNumber: decryptPersonalText(user.medicalBookNumber),
        medicalBookStatus: normalizedMedicalBookStatus,
        externalProfosmotr: toExternalProfosmotrPayload(medicalBook as Record<string, unknown> | null),
        ...toMedicalBookIsoPayload(
          medicalBook as Record<string, unknown> | null,
          user as Record<string, unknown>
        )
      }
    });
  } catch (error) {
    console.error('Get user medical book error:', error);
    const statusCode = (error as any)?.statusCode || 500;
    return res.status(statusCode).json({
      success: false,
      message:
        statusCode === 500 ? 'Ошибка при получении медкнижки сотрудника' : (error as Error).message
    });
  }
};

export const updateUserMedicalBook = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const authUser = req.user as AuthUserDocument | undefined;
    const payload = (req.validatedBody || req.body || {}) as Record<string, unknown>;

    await withMongoTransaction(async (session) => {
      const user = await User.findById(id).session(session);
      if (!user) {
        throw makeHttpError(404, 'Пользователь не найден');
      }

      ensureUserIsAccessibleForManager(authUser, user.coffeeShop);

      const medicalBookStatus = normalizeMedicalBookStatus(payload.medicalBookStatus);
      if (medicalBookStatus !== undefined) {
        user.medicalBookStatus = medicalBookStatus;
        await user.save({ session });
      }

      const medicalBookDatePatch = extractMedicalBookDatePatch(payload);
      await upsertMedicalBookByUserId(user._id, medicalBookDatePatch, session);
    });

    const updatedUser = await User.findById(id)
      .select(
        '_id medicalBookNumber medicalBookStatus medicalBookAdmissionAt medicalBookFluorographyAt medicalBookTherapistAt medicalBookDermatovenerologistAt medicalBookSyphilisAt medicalBookLorAt medicalBookDentistAt medicalBookBacAnalysisAt medicalBookTyphoidAt medicalBookHelminthsAt medicalBookStaphylococcusAt medicalBookSanMinimumAt'
      )
      .lean({ getters: true });

    if (!updatedUser) {
      return res.status(404).json({
        success: false,
        message: 'Пользователь не найден'
      });
    }

    const updatedMedicalBook = await MedicalBook.findOne({ user: id })
      .select(
        '_id user admissionAt fluorographyAt therapistAt dermatovenerologistAt syphilisAt lorAt dentistAt bacAnalysisAt typhoidAt helminthsAt staphylococcusAt sanMinimumAt externalProfosmotr'
      )
      .lean({ getters: true });

    const normalizedMedicalBookStatus =
      typeof updatedUser.medicalBookStatus === 'string' &&
      MEDICAL_BOOK_STATUS_VALUES.includes(updatedUser.medicalBookStatus as MedicalBookStatus)
        ? (updatedUser.medicalBookStatus as MedicalBookStatus)
        : null;

    return res.json({
      success: true,
      message: 'Медкнижка сотрудника обновлена',
      data: {
        userId: String(updatedUser._id),
        medicalBookNumber: decryptPersonalText(updatedUser.medicalBookNumber),
        medicalBookStatus: normalizedMedicalBookStatus,
        externalProfosmotr: toExternalProfosmotrPayload(
          updatedMedicalBook as Record<string, unknown> | null
        ),
        ...toMedicalBookIsoPayload(
          updatedMedicalBook as Record<string, unknown> | null,
          updatedUser as Record<string, unknown>
        )
      }
    });
  } catch (error) {
    console.error('Update user medical book error:', error);
    const statusCode = (error as any)?.statusCode || 500;
    return res.status(statusCode).json({
      success: false,
      message:
        statusCode === 500 ? 'Ошибка при обновлении медкнижки сотрудника' : (error as Error).message
    });
  }
};

export const updateStaffProfile = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const authUser = req.user as AuthUserDocument | undefined;
    const payload = (req.validatedBody || req.body || {}) as Record<string, unknown>;
    let updatedUserId = '';

    await withMongoTransaction(async (session) => {
      const user = await User.findById(id).session(session);
      if (!user) {
        throw makeHttpError(404, 'Пользователь не найден');
      }

      ensureUserIsAccessibleForManager(authUser, user.coffeeShop);

      const oldRole = user.role;
      const oldCoffeeShopId = user.coffeeShop ? String(user.coffeeShop) : null;
      const requestedRoleFromPosition = resolveRoleFromPosition(payload.position);
      const requestedRole = payload.role !== undefined ? normalizeRole(payload.role) : undefined;

      if (
        authUser?.role !== 'admin' &&
        requestedRoleFromPosition !== undefined &&
        requestedRoleFromPosition !== oldRole
      ) {
        throw makeHttpError(
          403,
          'Только администратор может менять должность, если это приводит к изменению роли сотрудника'
        );
      }

      if (payload.role !== undefined) {
        if (authUser?.role !== 'admin') {
          throw makeHttpError(403, 'Только администратор может изменять роль сотрудника');
        }

        user.role = requestedRole || normalizeRole(payload.role);
      }

      if (payload.email !== undefined) {
        const email =
          typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';

        if (!email) {
          user.set('email', undefined);
        } else {
          if (!USER_EMAIL_REGEX.test(email)) {
            throw makeHttpError(400, 'Некорректный email');
          }

          const existingUserByEmail = await User.findOne({
            email,
            _id: { $ne: id }
          }).session(session);

          if (existingUserByEmail) {
            throw makeHttpError(409, 'Пользователь с таким email уже существует');
          }

          user.email = email;
        }
      }

      if (payload.coffeeShop !== undefined) {
        if (authUser?.role !== 'admin') {
          throw makeHttpError(403, 'Только администратор может изменять кофейню сотрудника');
        }

        if (payload.coffeeShop === null || payload.coffeeShop === '') {
          user.coffeeShop = null;
        } else {
          const coffeeShopId = String(payload.coffeeShop);
          if (!Types.ObjectId.isValid(coffeeShopId)) {
            throw makeHttpError(400, 'Некорректный ID кофейни');
          }

          const shopExists = await CoffeeShop.findById(coffeeShopId).session(session);
          if (!shopExists) {
            throw makeHttpError(404, 'Кофейня не найдена');
          }

          user.coffeeShop = new Types.ObjectId(coffeeShopId);
        }
      }

      const medicalBookDatePatch = applyStaffProfileFields(user, payload);

      await user.save({ session });
      await upsertMedicalBookByUserId(user._id, medicalBookDatePatch, session);

      const newRole = user.role;
      const newCoffeeShopId = user.coffeeShop ? String(user.coffeeShop) : null;

      if (isManagerLikeRole(oldRole) && oldCoffeeShopId) {
        const hasLeftShop = oldCoffeeShopId !== newCoffeeShopId;
        const isNoLongerManager = !isManagerLikeRole(newRole);

        if (hasLeftShop || isNoLongerManager) {
          await CoffeeShop.findByIdAndUpdate(
            oldCoffeeShopId,
            {
              $pull: { managers: user._id }
            },
            { session }
          );
        }
      }

      if (isManagerLikeRole(newRole) && newCoffeeShopId) {
        const isNewShop = oldCoffeeShopId !== newCoffeeShopId;
        const becameManager = !isManagerLikeRole(oldRole);

        if (isNewShop || becameManager) {
          await CoffeeShop.findByIdAndUpdate(
            newCoffeeShopId,
            {
              $addToSet: { managers: user._id }
            },
            { session }
          );
        }
      }

      updatedUserId = String(user._id);
    });

    const updatedUser = await User.findById(updatedUserId)
      .select('-password')
      .populate('coffeeShop');
    const updatedMedicalBook = await MedicalBook.findOne({ user: updatedUserId })
      .select(
        '_id user admissionAt fluorographyAt therapistAt dermatovenerologistAt syphilisAt lorAt dentistAt bacAnalysisAt typhoidAt helminthsAt staphylococcusAt sanMinimumAt'
      )
      .lean({ getters: true });

    return res.json({
      success: true,
      message: 'Профиль сотрудника обновлен',
      data: {
        user: withPersonNameFallback(updatedUser, updatedMedicalBook as Record<string, unknown> | null)
      }
    });
  } catch (error) {
    console.error('Update staff profile error:', error);
    const statusCode = (error as any)?.statusCode || 500;
    return res.status(statusCode).json({
      success: false,
      message: statusCode === 500 ? 'Ошибка при обновлении профиля сотрудника' : (error as Error).message
    });
  }
};

export const getUsers = async (req: AuthRequest, res: Response) => {
  try {
    const {
      page = 1,
      limit = 10,
      role,
      coffeeShop,
      isActive,
      search
    } = req.validatedQuery;

    const pageNumber = parseInt(page as string);
    const limitNumber = parseInt(limit as string);
    const skip = (pageNumber - 1) * limitNumber;

    // Построение фильтра
    const filter: any = {};

    if (role) filter.role = role;
    if (coffeeShop) filter.coffeeShop = coffeeShop;
    if (isActive !== undefined) {
      filter.isActive = typeof isActive === 'boolean' ? isActive : isActive === 'true';
    }

    const normalizedSearch = typeof search === 'string' ? search.trim() : '';
    const useInMemorySearch = Boolean(normalizedSearch);

    let users: Array<Record<string, unknown>>;
    let total: number;

    if (useInMemorySearch) {
      const allUsers = await User.find(filter)
        .select('-password')
        .populate('coffeeShop', 'name')
        .sort({ createdAt: -1 })
        .lean({ getters: true });

      users = allUsers.filter((user) => matchesUserSearch(user as Record<string, unknown>, normalizedSearch));
      total = users.length;
    } else {
      users = await User.find(filter)
        .select('-password')
        .populate('coffeeShop', 'name')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNumber)
        .lean({ getters: true });
      total = await User.countDocuments(filter);
    }

    const totalPages = total === 0 ? 0 : Math.ceil(total / limitNumber);
    const paginatedUsers = useInMemorySearch ? users.slice(skip, skip + limitNumber) : users;
    const medicalBookByUserId = await getMedicalBookMapByUserIds(
      paginatedUsers.map((user) => user._id)
    );

    res.json({
      success: true,
      data: {
        users: paginatedUsers.map((user) =>
          withPersonNameFallback(
            user,
            medicalBookByUserId.get(String(user._id)) || null
          )
        ),
        pagination: {
          page: pageNumber,
          limit: limitNumber,
          total,
          totalPages,
          hasNext: pageNumber < totalPages,
          hasPrev: pageNumber > 1
        }
      }
    });

  } catch (error) {
    console.error('Get users error:', error);
    res.status(500).json({
      success: false,
      message: 'Ошибка при получении списка пользователей'
    });
  }
};

export const getUserById = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;

    const user = await User.findById(id)
      .select('-password')
      .populate('coffeeShop')
      .lean({ getters: true });

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'Пользователь не найден'
      });
    }

    const medicalBook = await MedicalBook.findOne({ user: id })
      .select(
        '_id user admissionAt fluorographyAt therapistAt dermatovenerologistAt syphilisAt lorAt dentistAt bacAnalysisAt typhoidAt helminthsAt staphylococcusAt sanMinimumAt'
      )
      .lean({ getters: true });

    res.json({
      success: true,
      data: {
        user: withPersonNameFallback(user, medicalBook as Record<string, unknown> | null)
      }
    });

  } catch (error) {
    console.error('Get user by id error:', error);
    res.status(500).json({
      success: false,
      message: 'Ошибка при получении пользователя'
    });
  }
};

export const createUser = async (req: Request, res: Response) => {
  try {
    const { email, password, fullName, role, coffeeShop, hourlyRate, moodleId } = req.body;
    const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const normalizedFullName = typeof fullName === 'string' ? fullName.trim() : '';
    const normalizedPassword = typeof password === 'string' && password.trim() ? password : undefined;
    const normalizedRole = normalizeRole(role);
    const normalizedHourlyRate = normalizeHourlyRate(hourlyRate);
    const normalizedMoodleId = normalizeMoodleId(moodleId);
    const normalizedCoffeeShop =
      typeof coffeeShop === 'string' && coffeeShop.trim() ? coffeeShop.trim() : null;
    let createdUserId = '';

    if (!normalizedEmail || !normalizedFullName) {
      throw makeHttpError(400, 'Email и ФИО обязательны');
    }

    if (!normalizedPassword && !normalizedMoodleId) {
      throw makeHttpError(400, 'Для локального пользователя нужен пароль или moodleId');
    }

    await withMongoTransaction(async (session) => {
      const existingUser = await User.findOne({ email: normalizedEmail }).session(session);
      if (existingUser) {
        throw makeHttpError(409, 'Пользователь с таким email уже существует');
      }

      if (normalizedMoodleId) {
        const userWithMoodleId = await User.findOne({ moodleId: normalizedMoodleId }).session(session);
        if (userWithMoodleId) {
          throw makeHttpError(409, 'Пользователь с таким moodleId уже существует');
        }
      }

      if (normalizedCoffeeShop) {
        const coffeeShopExists = await CoffeeShop.findById(normalizedCoffeeShop).session(session);
        if (!coffeeShopExists) {
          throw makeHttpError(404, 'Кофейня не найдена');
        }
      }

      const userPayload: Record<string, unknown> = {
        email: normalizedEmail,
        fullName: normalizedFullName,
        role: normalizedRole,
        coffeeShop: normalizedCoffeeShop,
        hourlyRate: normalizedHourlyRate
      };

      if (normalizedPassword) {
        userPayload.password = normalizedPassword;
      }

      if (normalizedMoodleId) {
        userPayload.moodleId = normalizedMoodleId;
      }

      const user = new User(userPayload);
      const medicalBookDatePatch = applyStaffProfileFields(user, req.body as Record<string, unknown>);

      await user.save({ session });
      await upsertMedicalBookByUserId(user._id, medicalBookDatePatch, session);

      if (isManagerLikeRole(normalizedRole) && normalizedCoffeeShop) {
        await CoffeeShop.findByIdAndUpdate(
          normalizedCoffeeShop,
          {
            $addToSet: { managers: user._id }
          },
          { session }
        );
      }

      createdUserId = String(user._id);
    });

    // Получаем созданного пользователя без пароля
    const createdUser = await User.findById(createdUserId)
      .select('-password')
      .populate('coffeeShop');
    const createdMedicalBook = await MedicalBook.findOne({ user: createdUserId })
      .select(
        '_id user admissionAt fluorographyAt therapistAt dermatovenerologistAt syphilisAt lorAt dentistAt bacAnalysisAt typhoidAt helminthsAt staphylococcusAt sanMinimumAt'
      )
      .lean({ getters: true });

    return res.status(201).json({
      success: true,
      message: 'Пользователь успешно создан',
      data: {
        user: withPersonNameFallback(createdUser, createdMedicalBook as Record<string, unknown> | null)
      }
    });

  } catch (error) {
    console.error('Create user error:', error);
    const statusCode = (error as any)?.statusCode || 500;
    return res.status(statusCode).json({
      success: false,
      message: statusCode === 500 ? 'Ошибка при создании пользователя' : (error as Error).message
    });
  }
};

export const updateUser = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const updateData = { ...req.body };

    // Если передается пароль, он автоматически хэшируется в pre-save хуке
    // Если не передается пароль, удаляем его из updateData чтобы не перезаписать
    if (!updateData.password) {
      delete updateData.password;
    }

    let updatedUserId = '';

    await withMongoTransaction(async (session) => {
      const existingUser = await User.findById(id).session(session);
      if (!existingUser) {
        throw makeHttpError(404, 'Пользователь не найден');
      }

      if (updateData.email && updateData.email !== existingUser.email) {
        const normalizedEmail =
          typeof updateData.email === 'string' ? updateData.email.trim().toLowerCase() : '';

        if (normalizedEmail) {
          const userWithEmail = await User.findOne({
            email: normalizedEmail,
            _id: { $ne: id }
          }).session(session);

          if (userWithEmail) {
            throw makeHttpError(409, 'Пользователь с таким email уже существует');
          }
        }
      }

      if (updateData.moodleId !== undefined && updateData.moodleId !== existingUser.moodleId) {
        const userWithMoodleId = await User.findOne({
          moodleId: updateData.moodleId,
          _id: { $ne: id }
        }).session(session);

        if (userWithMoodleId) {
          throw makeHttpError(409, 'Пользователь с таким moodleId уже существует');
        }
      }

      if (updateData.coffeeShop) {
        const shopExists = await CoffeeShop.findById(updateData.coffeeShop).session(session);
        if (!shopExists) {
          throw makeHttpError(404, 'Кофейня не найдена');
        }
      }

      if (updateData.email !== undefined) {
        const normalizedEmail =
          typeof updateData.email === 'string' ? updateData.email.trim().toLowerCase() : '';

        if (!normalizedEmail) {
          existingUser.set('email', undefined);
        } else {
          existingUser.email = normalizedEmail;
        }
      }
      if (updateData.moodleId !== undefined) existingUser.moodleId = updateData.moodleId;

      const oldRole = existingUser.role;
      const oldCoffeeShopId = existingUser.coffeeShop ? existingUser.coffeeShop.toString() : null;

      if (updateData.role) existingUser.role = updateData.role;
      if (updateData.coffeeShop) existingUser.coffeeShop = updateData.coffeeShop;
      if (updateData.coffeeShop !== undefined) existingUser.coffeeShop = updateData.coffeeShop;
      if (updateData.hourlyRate !== undefined) existingUser.hourlyRate = updateData.hourlyRate;

      if (updateData.password) {
        existingUser.password = updateData.password;
      }

      const medicalBookDatePatch = applyStaffProfileFields(existingUser, updateData as Record<string, unknown>);

      await existingUser.save({ session });
      await upsertMedicalBookByUserId(existingUser._id, medicalBookDatePatch, session);

      const newRole = existingUser.role;
      const newCoffeeShopId = existingUser.coffeeShop ? existingUser.coffeeShop.toString() : null;

      if (isManagerLikeRole(oldRole) && oldCoffeeShopId) {
        const hasLeftShop = oldCoffeeShopId !== newCoffeeShopId;
        const isNoLongerManager = !isManagerLikeRole(newRole);

        if (hasLeftShop || isNoLongerManager) {
          await CoffeeShop.findByIdAndUpdate(
            oldCoffeeShopId,
            {
              $pull: { managers: existingUser._id }
            },
            { session }
          );
        }
      }

      if (isManagerLikeRole(newRole) && newCoffeeShopId) {
        const isNewShop = oldCoffeeShopId !== newCoffeeShopId;
        const becameManager = !isManagerLikeRole(oldRole);

        if (isNewShop || becameManager) {
          await CoffeeShop.findByIdAndUpdate(
            newCoffeeShopId,
            {
              $addToSet: { managers: existingUser._id }
            },
            { session }
          );
        }
      }

      updatedUserId = String(existingUser._id);
    });

    const updatedUser = await User.findById(updatedUserId)
      .select('-password')
      .populate('coffeeShop');
    const updatedMedicalBook = await MedicalBook.findOne({ user: updatedUserId })
      .select(
        '_id user admissionAt fluorographyAt therapistAt dermatovenerologistAt syphilisAt lorAt dentistAt bacAnalysisAt typhoidAt helminthsAt staphylococcusAt sanMinimumAt'
      )
      .lean({ getters: true });

    return res.json({
      success: true,
      message: 'Пользователь успешно обновлен',
      data: {
        user: withPersonNameFallback(updatedUser, updatedMedicalBook as Record<string, unknown> | null)
      }
    });

  } catch (error) {
    console.error('Update user error:', error);
    const statusCode = (error as any)?.statusCode || 500;
    return res.status(statusCode).json({
      success: false,
      message: statusCode === 500 ? 'Ошибка при обновлении пользователя' : (error as Error).message
    });
  }
};

export const deleteUser = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;

    await withMongoTransaction(async (session) => {
      const user = await User.findById(id).session(session);
      if (!user) {
        throw makeHttpError(404, 'Пользователь не найден');
      }

      if (req.user && req.user.userId === id) {
        throw makeHttpError(400, 'Нельзя удалить собственный аккаунт');
      }

      if (isManagerLikeRole(user.role) && user.coffeeShop) {
        await CoffeeShop.findByIdAndUpdate(
          user.coffeeShop,
          {
            $pull: { managers: id }
          },
          { session }
        );
      }

      await MedicalBook.deleteOne({ user: id }, { session });
      await User.findByIdAndDelete(id, { session });
    });

    return res.json({
      success: true,
      message: 'Пользователь полностью удален',
      data: { id }
    });

  } catch (error) {
    console.error('Delete user error:', error);
    const statusCode = (error as any)?.statusCode || 500;
    return res.status(statusCode).json({
      success: false,
      message: statusCode === 500 ? 'Ошибка при удалении пользователя' : (error as Error).message
    });
  }
};

// Оставляем activateUser для совместимости роутера, но он может быть не нужен при полном удалении.
// Либо можно использовать его для разблокировки, если вы оставите поле isActive.
export const activateUser = async (req: Request, res: Response) => {
    // Реализация старая, либо просто заглушка, если активация не нужна
    try {
        const { id } = req.params;
        const user = await User.findByIdAndUpdate(id, { isActive: true }, { new: true });
        res.json({ success: true, data: { user } });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Error' });
    }
};

// // DELETE /api/users/:id (Деактивация)
// export const deleteUser = async (req: AuthRequest, res: Response) => {
//   try {
//     const { id } = req.params;

//     // Проверка существования пользователя
//     const user = await User.findById(id);
//     if (!user) {
//       return res.status(404).json({
//         success: false,
//         message: 'Пользователь не найден'
//       });
//     }

//     // Нельзя удалить самого себя
//     if (req.user && req.user.userId === id) {
//       return res.status(400).json({
//         success: false,
//         message: 'Нельзя удалить собственный аккаунт'
//       });
//     }

//     // Мягкое удаление (деактивация)
//     const deletedUser = await User.findByIdAndUpdate(
//       id,
//       { isActive: false },
//       {
//         new: true
//       }
//     ).select('-password').populate('coffeeShop');

//     // Если пользователь был управляющим, удаляем его из кофейни
//     if (user.role === 'manager') {
//       await CoffeeShop.updateOne(
//         { _id: user.coffeeShop, manager: id },
//         { $unset: { manager: 1 } }
//       );
//     }

//     res.json({
//       success: true,
//       message: 'Пользователь успешно деактивирован',
//       data: {
//         user: deletedUser
//       }
//     });

//   } catch (error) {
//     console.error('Delete user error:', error);
//     res.status(500).json({
//       success: false,
//       message: 'Ошибка при деактивации пользователя'
//     });
//   }
// };

// export const activateUser = async (req: Request, res: Response) => {
//   try {
//     const { id } = req.params;

//     const user = await User.findByIdAndUpdate(
//       id,
//       { isActive: true },
//       { new: true }
//     ).select('-password').populate('coffeeShop');

//     if (!user) {
//       return res.status(404).json({
//         success: false,
//         message: 'Пользователь не найден'
//       });
//     }

//     res.json({
//       success: true,
//       message: 'Пользователь успешно активирован',
//       data: {
//         user
//       }
//     });

//   } catch (error) {
//     console.error('Activate user error:', error);
//     res.status(500).json({
//       success: false,
//       message: 'Ошибка при активации пользователя'
//     });
//   }
// };
