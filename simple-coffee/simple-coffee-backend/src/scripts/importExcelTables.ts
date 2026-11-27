import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import ExcelJS from 'exceljs';
import { connectMongo, disconnectMongo } from '../infrastructure/mongo';
import { CoffeeShop, normalizeCoffeeShopName } from '../models/CoffeeShop';
import { MedicalBook } from '../models/MedicalBook';
import { User } from '../models/User';
import { UserRole } from '../utils/roles';
import { isTechnicalImportEmail } from '../utils/importEmail';
import { decryptPersonalText, encryptPersonalDate, encryptPersonalText } from '../utils/personalDataCrypto';

dotenv.config();

const ensureMongoDbName = (): void => {
  if (process.env.MONGODB_DB_NAME && process.env.MONGODB_DB_NAME.trim()) {
    return;
  }

  const fallbackDbName =
    process.env.IDENTITY_MONGODB_DB_NAME?.trim() ||
    process.env.SCHEDULING_MONGODB_DB_NAME?.trim();

  if (fallbackDbName) {
    process.env.MONGODB_DB_NAME = fallbackDbName;
  }
};

type MaybeDate = Date | null;

interface CliOptions {
  staffFile: string;
  medicalFile: string;
  staffSheet: string;
  dryRun: boolean;
  createMissingCoffeeShops: boolean;
  defaultHourlyRate: number;
  verbose: boolean;
}

interface StaffCandidate {
  sourceRow: number;
  sourceSheet: string;
  coffeeShopName: string;
  fullName: string;
  lastName: string | null;
  firstName: string | null;
  patronymic: string | null;
  role: UserRole;
  employmentDate: MaybeDate;
  adaptationCompletedAt: MaybeDate;
  trainingCenterStartedAt: MaybeDate;
  trainingCenterCompletedAt: MaybeDate;
  terminationDate: MaybeDate;
  employmentStatus: string | null;
  dismissedStage: string | null;
  comment: string | null;
  isActive: boolean;
}

interface MedicalCandidate {
  sourceSheet: string;
  sourceRow: number;
  fullName: string;
  medicalBookNumber: string | null;
  status: 'Пройден' | 'Выдано направление' | 'Просрочен' | 'Сан.Минимум' | null;
  admissionAt: MaybeDate;
  fluorographyAt: MaybeDate;
  therapistAt: MaybeDate;
  dermatovenerologistAt: MaybeDate;
  syphilisAt: MaybeDate;
  lorAt: MaybeDate;
  dentistAt: MaybeDate;
  bacAnalysisAt: MaybeDate;
  typhoidAt: MaybeDate;
  helminthsAt: MaybeDate;
  staphylococcusAt: MaybeDate;
  sanMinimumAt: MaybeDate;
}

interface UserSnapshot {
  id: string;
  coffeeShopId: string;
  fullName: string;
  role: UserRole;
  email?: string | null;
}

interface UserLookup {
  byFullKey: Map<string, UserSnapshot>;
  byShortKey: Map<string, UserSnapshot[]>;
}

interface UserMatchResult {
  user: UserSnapshot | null;
  matchedBy: 'full' | 'short' | null;
  ambiguousShortMatch: boolean;
}

interface CoffeeShopSnapshot {
  _id: unknown;
  name: string;
  moodleName?: string | null;
}

interface ImportSummary {
  mode: 'dry-run' | 'apply';
  files: {
    staff: string;
    medical: string;
  };
  staff: {
    rowsRead: number;
    rowsParsed: number;
    rowsSkipped: number;
    rowsDeduplicated: number;
    createdUsers: number;
    updatedUsers: number;
    unresolvedCoffeeShops: number;
    unknownRoles: number;
    ambiguousShortNameMatches: number;
  };
  medical: {
    rowsRead: number;
    rowsParsed: number;
    rowsSkipped: number;
    sheetSkippedNoCoffeeShop: number;
    usersMatchedByFullName: number;
    usersMatchedByShortName: number;
    usersNotFound: number;
    usersAmbiguous: number;
    booksUpserted: number;
    statusesUpdated: number;
  };
  managersSynced: {
    coffeeShopsTouched: number;
  };
  warnings: string[];
}

const MAX_WARNINGS = 200;

const DEFAULT_OPTIONS: CliOptions = {
  staffFile: path.resolve(process.cwd(), 'tables', 'Таблица персонала.xlsx'),
  medicalFile: path.resolve(process.cwd(), 'tables', 'Санитарки 2026.xlsx'),
  staffSheet: 'Общий список сотрудников',
  dryRun: true,
  createMissingCoffeeShops: false,
  defaultHourlyRate: 0,
  verbose: false
};

const STAFF_HEADERS = {
  coffeeShop: ['кофейня'],
  position: ['должность'],
  lastName: ['фамилия'],
  firstName: ['имя'],
  patronymic: ['отчество', 'отчетсво'],
  employmentDate: ['дата трудоустройства'],
  adaptationCompletedAt: ['дата завершения адаптации'],
  trainingCenterStartedAt: ['дата начала обучения в тренинг центре'],
  trainingCenterCompletedAt: ['дата аттестации в тренинг центре'],
  terminationDate: ['дата увольнения'],
  employmentStatus: ['статус'],
  dismissedStage: ['уволился на этапе'],
  comment: ['комментарий']
} as const;

const MEDICAL_HEADERS = {
  fullName: ['фио'],
  medicalBookNumber: ['номер медкнижки', 'медкнижка', 'мед книжка'],
  status: ['статус'],
  admissionAt: ['допуск'],
  fluorographyAt: ['флюорография'],
  therapistAt: ['терапевт'],
  dermatovenerologistAt: ['дерматовенеролог'],
  syphilisAt: ['сифилис'],
  lorAt: ['лор'],
  dentistAt: ['стоматолог'],
  bacAnalysisAt: ['баканализ'],
  typhoidAt: ['брюшной тиф'],
  helminthsAt: ['гельминты'],
  staphylococcusAt: ['стафилококк'],
  sanMinimumAt: ['санминимум раз в год', 'санминимум']
} as const;

const normalizeWhitespace = (value: string): string => value.replace(/\s+/g, ' ').trim();

const LATIN_TO_CYRILLIC_SIMILAR: Record<string, string> = {
  A: 'А',
  B: 'В',
  C: 'С',
  E: 'Е',
  H: 'Н',
  K: 'К',
  M: 'М',
  O: 'О',
  P: 'Р',
  T: 'Т',
  X: 'Х',
  Y: 'У',
  a: 'а',
  b: 'в',
  c: 'с',
  e: 'е',
  h: 'н',
  k: 'к',
  m: 'м',
  o: 'о',
  p: 'р',
  t: 'т',
  x: 'х',
  y: 'у'
};

const replaceLatinConfusables = (value: string): string =>
  value
    .split('')
    .map((char) => LATIN_TO_CYRILLIC_SIMILAR[char] || char)
    .join('');

const normalizeCoffeeShopNameForImport = (value: unknown): string => {
  if (typeof value !== 'string') {
    return '';
  }

  return normalizeCoffeeShopName(replaceLatinConfusables(value));
};

const normalizeHeader = (value: unknown): string => {
  if (typeof value !== 'string') {
    return '';
  }

  return normalizeWhitespace(
    value
      .toLowerCase()
      .replace(/ё/g, 'е')
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
  );
};

const normalizeNameForMatch = (value: unknown): string => {
  if (typeof value !== 'string') {
    return '';
  }

  return normalizeWhitespace(
    value
      .replace(/\([^)]*\)/g, ' ')
      .replace(/[\t\r\n]+/g, ' ')
      .replace(/ё/g, 'е')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
  );
};

const normalizeStatus = (value: unknown): string => {
  if (typeof value !== 'string') {
    return '';
  }

  return normalizeWhitespace(value.toLowerCase().replace(/ё/g, 'е'));
};

const trimOrNull = (value: unknown): string | null => {
  if (typeof value !== 'string') {
    return null;
  }

  const normalized = normalizeWhitespace(value);
  return normalized || null;
};

const toDateFromExcelSerial = (serial: number): MaybeDate => {
  if (!Number.isFinite(serial) || serial <= 0) {
    return null;
  }

  const utcDays = Math.floor(serial - 25569);
  const utcValue = utcDays * 86400;
  const dateInfo = new Date(utcValue * 1000);
  return new Date(Date.UTC(dateInfo.getUTCFullYear(), dateInfo.getUTCMonth(), dateInfo.getUTCDate()));
};

const toUtcDate = (year: number, month: number, day: number): MaybeDate => {
  if (year < 1900 || year > 2100) {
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

const parseDateValue = (value: unknown): MaybeDate => {
  if (value === null || value === undefined || value === '') {
    return null;
  }

  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      return null;
    }
    return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
  }

  if (typeof value === 'number') {
    return toDateFromExcelSerial(value);
  }

  if (typeof value !== 'string') {
    return null;
  }

  const normalized = normalizeWhitespace(value);
  if (!normalized) {
    return null;
  }

  if (/^-+$/.test(normalized) || normalized.toLowerCase() === 'null') {
    return null;
  }

  const ddMmYyyy = normalized.match(/^(\d{1,2})[.\-/](\d{1,2})[.\-/](\d{2,4})$/);
  if (ddMmYyyy) {
    const day = Number(ddMmYyyy[1]);
    const month = Number(ddMmYyyy[2]);
    let year = Number(ddMmYyyy[3]);
    if (year < 100) {
      year += 2000;
    }
    return toUtcDate(year, month, day);
  }

  const yyyyMmDd = normalized.match(/^(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})$/);
  if (yyyyMmDd) {
    const year = Number(yyyyMmDd[1]);
    const month = Number(yyyyMmDd[2]);
    const day = Number(yyyyMmDd[3]);
    return toUtcDate(year, month, day);
  }

  const nativeParsed = new Date(normalized);
  if (!Number.isNaN(nativeParsed.getTime())) {
    return new Date(
      Date.UTC(nativeParsed.getUTCFullYear(), nativeParsed.getUTCMonth(), nativeParsed.getUTCDate())
    );
  }

  return null;
};

const extractCellValue = (cell: ExcelJS.Cell): unknown => {
  const raw = (cell as unknown as { value: unknown }).value;

  if (raw === null || raw === undefined) {
    return null;
  }

  if (raw instanceof Date || typeof raw === 'number' || typeof raw === 'string') {
    return raw;
  }

  if (typeof raw === 'boolean') {
    return raw ? 'true' : 'false';
  }

  if (Array.isArray(raw)) {
    return raw.map((item) => String(item)).join(' ');
  }

  if (typeof raw === 'object') {
    const rawRecord = raw as Record<string, unknown>;

    if (rawRecord.result !== undefined) {
      return rawRecord.result;
    }

    if (typeof rawRecord.text === 'string') {
      return rawRecord.text;
    }

    if (Array.isArray(rawRecord.richText)) {
      return rawRecord.richText
        .map((item) => (item && typeof item === 'object' ? (item as { text?: unknown }).text : ''))
        .map((item) => (typeof item === 'string' ? item : ''))
        .join('');
    }
  }

  const text = trimOrNull(cell.text);
  return text;
};

const getCellString = (cell: ExcelJS.Cell): string | null => {
  const value = extractCellValue(cell);
  if (value === null || value === undefined) {
    return null;
  }

  if (typeof value === 'string') {
    const trimmed = normalizeWhitespace(value);
    return trimmed || null;
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  return null;
};

const findHeaderRow = (
  worksheet: ExcelJS.Worksheet,
  requiredAliases: ReadonlyArray<ReadonlyArray<string>>,
  maxRows = 10
): number | null => {
  const rowLimit = Math.min(maxRows, worksheet.rowCount || maxRows);

  for (let rowNumber = 1; rowNumber <= rowLimit; rowNumber += 1) {
    const row = worksheet.getRow(rowNumber);
    const rowHeaders = new Map<string, number>();

    for (let col = 1; col <= row.cellCount; col += 1) {
      const headerRaw = getCellString(row.getCell(col));
      const normalized = normalizeHeader(headerRaw);
      if (normalized) {
        rowHeaders.set(normalized, col);
      }
    }

    const hasAllRequired = requiredAliases.every((aliases) =>
      aliases.some((alias) => rowHeaders.has(normalizeHeader(alias)))
    );

    if (hasAllRequired) {
      return rowNumber;
    }
  }

  return null;
};

const buildColumnIndex = (
  worksheet: ExcelJS.Worksheet,
  headerRowNumber: number,
  aliases: Record<string, ReadonlyArray<string>>
): Record<string, number | null> => {
  const headerRow = worksheet.getRow(headerRowNumber);
  const headerMap = new Map<string, number>();

  for (let col = 1; col <= headerRow.cellCount; col += 1) {
    const headerRaw = getCellString(headerRow.getCell(col));
    const normalized = normalizeHeader(headerRaw);
    if (normalized && !headerMap.has(normalized)) {
      headerMap.set(normalized, col);
    }
  }

  const result: Record<string, number | null> = {};
  for (const [key, possibleAliases] of Object.entries(aliases)) {
    const foundAlias = possibleAliases.find((alias) => headerMap.has(normalizeHeader(alias)));
    result[key] = foundAlias ? headerMap.get(normalizeHeader(foundAlias)) || null : null;
  }

  return result;
};

const cellStringByIndex = (row: ExcelJS.Row, columnIndex: number | null): string | null => {
  if (!columnIndex) {
    return null;
  }
  return getCellString(row.getCell(columnIndex));
};

const cellDateByIndex = (row: ExcelJS.Row, columnIndex: number | null): MaybeDate => {
  if (!columnIndex) {
    return null;
  }
  return parseDateValue(extractCellValue(row.getCell(columnIndex)));
};

const roleFromPosition = (value: string | null): UserRole | null => {
  const normalized = normalizeStatus(value);
  if (!normalized) {
    return null;
  }

  if (normalized.includes('управля')) {
    return 'supervisor';
  }

  if (normalized.includes('менедж')) {
    return 'manager';
  }

  if (normalized.includes('админ')) {
    return 'admin';
  }

  if (normalized.includes('бариста') || normalized.includes('стаж')) {
    return 'barista';
  }

  return null;
};

const normalizeMedicalBookStatus = (
  value: string | null
): 'Пройден' | 'Выдано направление' | 'Просрочен' | 'Сан.Минимум' | null => {
  const normalized = normalizeStatus(value);
  if (!normalized) {
    return null;
  }

  if (normalized.includes('пройден')) {
    return 'Пройден';
  }
  if (normalized.includes('выдано направление') || normalized.includes('направлен')) {
    return 'Выдано направление';
  }
  if (normalized.includes('просроч')) {
    return 'Просрочен';
  }
  if (normalized.includes('сан')) {
    return 'Сан.Минимум';
  }

  return null;
};

const composeFullName = (
  lastName: string | null,
  firstName: string | null,
  patronymic: string | null
): string => {
  return [lastName, firstName, patronymic]
    .filter((part): part is string => Boolean(part && part.trim()))
    .map((part) => normalizeWhitespace(part))
    .join(' ')
    .trim();
};

const shortNameForMatch = (fullName: string): string => {
  const normalized = normalizeNameForMatch(fullName);
  if (!normalized) {
    return '';
  }

  const parts = normalized.split(' ').filter(Boolean);
  return parts.slice(0, 2).join(' ');
};

const tokenizeFullName = (value: string): string[] =>
  normalizeWhitespace(value)
    .split(' ')
    .map((part) => part.trim())
    .filter(Boolean);

const isLikelyNameText = (value: string): boolean => {
  const normalized = normalizeWhitespace(value);
  if (!normalized) {
    return false;
  }

  return /^[\p{L}\s-]+$/u.test(normalized);
};

const tryComposeMedicalSplitName = (
  row: ExcelJS.Row,
  fullNameColumn: number | null
): string | null => {
  if (!fullNameColumn || fullNameColumn < 3) {
    return null;
  }

  const lastName = trimOrNull(cellStringByIndex(row, fullNameColumn - 2));
  const firstName = trimOrNull(cellStringByIndex(row, fullNameColumn - 1));
  const patronymic = trimOrNull(cellStringByIndex(row, fullNameColumn));

  if (!lastName || !firstName || !patronymic) {
    return null;
  }

  if (!isLikelyNameText(lastName) || !isLikelyNameText(firstName) || !isLikelyNameText(patronymic)) {
    return null;
  }

  return composeFullName(lastName, firstName, patronymic) || null;
};

const resolveMedicalFullName = (
  row: ExcelJS.Row,
  fullNameColumn: number | null
): string | null => {
  const fromMainColumn = trimOrNull(cellStringByIndex(row, fullNameColumn));
  if (fromMainColumn) {
    const tokens = tokenizeFullName(fromMainColumn);
    if (tokens.length >= 2) {
      return normalizeWhitespace(fromMainColumn);
    }
  }

  return tryComposeMedicalSplitName(row, fullNameColumn);
};

const makeLookupKey = (coffeeShopId: string, normalizedName: string): string =>
  `${coffeeShopId}|${normalizedName}`;

const encryptImportUserUpdatePayload = (payload: Record<string, unknown>): Record<string, unknown> => {
  return {
    ...payload,
    fullName: encryptPersonalText(payload.fullName, { collapseWhitespace: true }),
    lastName: encryptPersonalText(payload.lastName),
    firstName: encryptPersonalText(payload.firstName),
    patronymic: encryptPersonalText(payload.patronymic),
    birthDate: encryptPersonalDate(payload.birthDate),
    phone: encryptPersonalText(payload.phone),
    medicalBookNumber: encryptPersonalText(payload.medicalBookNumber),
    staffComment: encryptPersonalText(payload.staffComment)
  };
};

const shouldReplaceCandidate = (previous: StaffCandidate, next: StaffCandidate): boolean => {
  if (previous.isActive !== next.isActive) {
    return next.isActive;
  }

  if (next.isActive) {
    const prevEmployment = previous.employmentDate?.getTime() || 0;
    const nextEmployment = next.employmentDate?.getTime() || 0;
    if (prevEmployment !== nextEmployment) {
      return nextEmployment > prevEmployment;
    }
    return next.sourceRow > previous.sourceRow;
  }

  const prevTermination = previous.terminationDate?.getTime() || 0;
  const nextTermination = next.terminationDate?.getTime() || 0;
  if (prevTermination !== nextTermination) {
    return nextTermination > prevTermination;
  }

  const prevEmployment = previous.employmentDate?.getTime() || 0;
  const nextEmployment = next.employmentDate?.getTime() || 0;
  if (prevEmployment !== nextEmployment) {
    return nextEmployment > prevEmployment;
  }

  return next.sourceRow > previous.sourceRow;
};

const parseCliOptions = (): CliOptions => {
  const options: CliOptions = { ...DEFAULT_OPTIONS };
  const args = process.argv.slice(2);

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];

    const readValue = (): string => {
      const next = args[index + 1];
      if (!next || next.startsWith('--')) {
        throw new Error(`Value is missing for ${arg}`);
      }
      index += 1;
      return next;
    };

    if (arg === '--help' || arg === '-h') {
      console.log(`Usage:
  ts-node src/scripts/importExcelTables.ts [options]

Options:
  --dry-run                          Only show what would change (default)
  --apply                            Apply changes to DB
  --staff-file <path>                Path to staff workbook
  --medical-file <path>              Path to medical workbook
  --staff-sheet <name>               Staff sheet name (default: "Общий список сотрудников")
  --create-missing-coffee-shops      Auto-create coffee shops that are missing in DB
  --default-hourly-rate <number>     Hourly rate for created users (default: 0)
  --verbose                          Print extended progress logs
`);
      process.exit(0);
    }

    if (arg === '--dry-run') {
      options.dryRun = true;
      continue;
    }

    if (arg === '--apply') {
      options.dryRun = false;
      continue;
    }

    if (arg === '--create-missing-coffee-shops') {
      options.createMissingCoffeeShops = true;
      continue;
    }

    if (arg === '--verbose') {
      options.verbose = true;
      continue;
    }

    if (arg === '--staff-file') {
      options.staffFile = path.resolve(process.cwd(), readValue());
      continue;
    }

    if (arg.startsWith('--staff-file=')) {
      options.staffFile = path.resolve(process.cwd(), arg.split('=').slice(1).join('='));
      continue;
    }

    if (arg === '--medical-file') {
      options.medicalFile = path.resolve(process.cwd(), readValue());
      continue;
    }

    if (arg.startsWith('--medical-file=')) {
      options.medicalFile = path.resolve(process.cwd(), arg.split('=').slice(1).join('='));
      continue;
    }

    if (arg === '--staff-sheet') {
      options.staffSheet = readValue();
      continue;
    }

    if (arg.startsWith('--staff-sheet=')) {
      options.staffSheet = arg.split('=').slice(1).join('=');
      continue;
    }

    if (arg === '--default-hourly-rate') {
      options.defaultHourlyRate = Number(readValue());
      continue;
    }

    if (arg.startsWith('--default-hourly-rate=')) {
      options.defaultHourlyRate = Number(arg.split('=').slice(1).join('='));
      continue;
    }

    throw new Error(`Unknown argument: ${arg}`);
  }

  if (!Number.isFinite(options.defaultHourlyRate) || options.defaultHourlyRate < 0) {
    throw new Error('default-hourly-rate must be a non-negative number');
  }

  return options;
};

const maybeLogVerbose = (options: CliOptions, message: string): void => {
  if (options.verbose) {
    console.log(message);
  }
};

const warningPush = (summary: ImportSummary, message: string): void => {
  if (summary.warnings.length < MAX_WARNINGS) {
    summary.warnings.push(message);
  }
};

const resolveCoffeeShopByName = (
  coffeeShopsByStrictName: Map<string, CoffeeShopSnapshot>,
  coffeeShopsByLooseName: Map<string, CoffeeShopSnapshot>,
  rawName: string
): CoffeeShopSnapshot | null => {
  const strict = normalizeCoffeeShopNameForImport(rawName);
  if (!strict) {
    return null;
  }

  const strictMatch = coffeeShopsByStrictName.get(strict);
  if (strictMatch) {
    return strictMatch;
  }

  const loose = strict.replace(/[^a-zа-я0-9]/gi, '');
  if (!loose) {
    return null;
  }

  return coffeeShopsByLooseName.get(loose) || null;
};

const indexCoffeeShops = (
  coffeeShops: CoffeeShopSnapshot[]
): { byStrict: Map<string, CoffeeShopSnapshot>; byLoose: Map<string, CoffeeShopSnapshot> } => {
  const byStrict = new Map<string, CoffeeShopSnapshot>();
  const byLoose = new Map<string, CoffeeShopSnapshot>();

  for (const coffeeShop of coffeeShops) {
    const nameValues = [coffeeShop.name, coffeeShop.moodleName]
      .filter((item): item is string => typeof item === 'string' && Boolean(item.trim()))
      .map((item) => normalizeCoffeeShopNameForImport(item))
      .filter(Boolean);

    for (const normalized of nameValues) {
      if (!byStrict.has(normalized)) {
        byStrict.set(normalized, coffeeShop);
      }

      const loose = normalized.replace(/[^a-zа-я0-9]/gi, '');
      if (loose && !byLoose.has(loose)) {
        byLoose.set(loose, coffeeShop);
      }
    }
  }

  return { byStrict, byLoose };
};

const buildUserLookup = (users: UserSnapshot[]): UserLookup => {
  const byFullKey = new Map<string, UserSnapshot>();
  const byShortKey = new Map<string, UserSnapshot[]>();

  for (const user of users) {
    const normalizedFull = normalizeNameForMatch(user.fullName);
    if (normalizedFull) {
      byFullKey.set(makeLookupKey(user.coffeeShopId, normalizedFull), user);
    }

    const short = shortNameForMatch(user.fullName);
    if (short) {
      const key = makeLookupKey(user.coffeeShopId, short);
      const list = byShortKey.get(key) || [];
      list.push(user);
      byShortKey.set(key, list);
    }
  }

  return { byFullKey, byShortKey };
};

const matchUserForCoffeeShopAndName = (
  lookup: UserLookup,
  coffeeShopId: string,
  fullName: string
): UserMatchResult => {
  const normalizedFull = normalizeNameForMatch(fullName);
  const fullKey = makeLookupKey(coffeeShopId, normalizedFull);
  const fullMatch = lookup.byFullKey.get(fullKey);
  if (fullMatch) {
    return {
      user: fullMatch,
      matchedBy: 'full',
      ambiguousShortMatch: false
    };
  }

  const shortKey = makeLookupKey(coffeeShopId, shortNameForMatch(fullName));
  const shortMatches = lookup.byShortKey.get(shortKey) || [];
  if (shortMatches.length === 1) {
    return {
      user: shortMatches[0],
      matchedBy: 'short',
      ambiguousShortMatch: false
    };
  }

  if (shortMatches.length > 1) {
    return {
      user: null,
      matchedBy: null,
      ambiguousShortMatch: true
    };
  }

  return {
    user: null,
    matchedBy: null,
    ambiguousShortMatch: false
  };
};

const parseStaffCandidates = (
  worksheet: ExcelJS.Worksheet,
  summary: ImportSummary
): Map<string, StaffCandidate> => {
  const requiredAliases = [
    STAFF_HEADERS.coffeeShop,
    STAFF_HEADERS.position,
    STAFF_HEADERS.lastName,
    STAFF_HEADERS.firstName
  ];
  const headerRow = findHeaderRow(worksheet, requiredAliases);
  if (!headerRow) {
    throw new Error(`Cannot find header row in sheet "${worksheet.name}"`);
  }

  const columns = buildColumnIndex(worksheet, headerRow, STAFF_HEADERS);
  const byPersonKey = new Map<string, StaffCandidate>();

  for (let rowNumber = headerRow + 1; rowNumber <= worksheet.rowCount; rowNumber += 1) {
    summary.staff.rowsRead += 1;
    const row = worksheet.getRow(rowNumber);

    const coffeeShopNameRaw = cellStringByIndex(row, columns.coffeeShop);
    const positionRaw = cellStringByIndex(row, columns.position);
    const lastNameRaw = trimOrNull(cellStringByIndex(row, columns.lastName));
    const firstNameRaw = trimOrNull(cellStringByIndex(row, columns.firstName));
    const patronymicRaw = trimOrNull(cellStringByIndex(row, columns.patronymic));

    if (!coffeeShopNameRaw && !positionRaw && !lastNameRaw && !firstNameRaw && !patronymicRaw) {
      summary.staff.rowsSkipped += 1;
      continue;
    }

    if (!coffeeShopNameRaw || !lastNameRaw || !firstNameRaw) {
      summary.staff.rowsSkipped += 1;
      continue;
    }

    const role = roleFromPosition(positionRaw);
    if (!role) {
      summary.staff.unknownRoles += 1;
      summary.staff.rowsSkipped += 1;
      warningPush(
        summary,
        `[staff:${worksheet.name}:row ${rowNumber}] Unknown position "${positionRaw || ''}" for "${composeFullName(lastNameRaw, firstNameRaw, patronymicRaw)}"`
      );
      continue;
    }

    const employmentDate = cellDateByIndex(row, columns.employmentDate);
    const adaptationCompletedAt = cellDateByIndex(row, columns.adaptationCompletedAt);
    const trainingCenterStartedAt = cellDateByIndex(row, columns.trainingCenterStartedAt);
    const trainingCenterCompletedAt = cellDateByIndex(row, columns.trainingCenterCompletedAt);
    const terminationDate = cellDateByIndex(row, columns.terminationDate);
    const employmentStatusRaw = trimOrNull(cellStringByIndex(row, columns.employmentStatus));
    const dismissedStageRaw = trimOrNull(cellStringByIndex(row, columns.dismissedStage));
    const commentRaw = trimOrNull(cellStringByIndex(row, columns.comment));

    const status = employmentStatusRaw;
    const statusNormalized = normalizeStatus(status);
    const isDismissedByStatus =
      statusNormalized.includes('уволен') || statusNormalized.includes('неактив');
    const isActive = !terminationDate && !isDismissedByStatus;

    const fullName = composeFullName(lastNameRaw, firstNameRaw, patronymicRaw);
    if (!fullName) {
      summary.staff.rowsSkipped += 1;
      continue;
    }

    const dedupeKey = `${normalizeCoffeeShopName(coffeeShopNameRaw)}|${normalizeNameForMatch(fullName)}`;
    const candidate: StaffCandidate = {
      sourceRow: rowNumber,
      sourceSheet: worksheet.name,
      coffeeShopName: coffeeShopNameRaw,
      fullName,
      lastName: lastNameRaw,
      firstName: firstNameRaw,
      patronymic: patronymicRaw,
      role,
      employmentDate,
      adaptationCompletedAt,
      trainingCenterStartedAt,
      trainingCenterCompletedAt,
      terminationDate,
      employmentStatus: status,
      dismissedStage: dismissedStageRaw,
      comment: commentRaw,
      isActive
    };

    const previous = byPersonKey.get(dedupeKey);
    if (!previous || shouldReplaceCandidate(previous, candidate)) {
      byPersonKey.set(dedupeKey, candidate);
    }

    summary.staff.rowsParsed += 1;
  }

  summary.staff.rowsDeduplicated = byPersonKey.size;
  return byPersonKey;
};

const parseMedicalCandidates = (
  worksheet: ExcelJS.Worksheet,
  summary: ImportSummary
): MedicalCandidate[] => {
  const requiredAliases = [MEDICAL_HEADERS.fullName, MEDICAL_HEADERS.status, MEDICAL_HEADERS.admissionAt];
  const headerRow = findHeaderRow(worksheet, requiredAliases);
  if (!headerRow) {
    return [];
  }

  const columns = buildColumnIndex(worksheet, headerRow, MEDICAL_HEADERS);
  const medicalBookNumberColumn = columns.medicalBookNumber ?? 2;
  const candidates: MedicalCandidate[] = [];

  for (let rowNumber = headerRow + 1; rowNumber <= worksheet.rowCount; rowNumber += 1) {
    summary.medical.rowsRead += 1;
    const row = worksheet.getRow(rowNumber);

    const fullNameRaw = resolveMedicalFullName(row, columns.fullName);
    if (!fullNameRaw) {
      summary.medical.rowsSkipped += 1;
      continue;
    }

    const candidate: MedicalCandidate = {
      sourceSheet: worksheet.name,
      sourceRow: rowNumber,
      fullName: fullNameRaw,
      medicalBookNumber: trimOrNull(cellStringByIndex(row, medicalBookNumberColumn)),
      status: normalizeMedicalBookStatus(trimOrNull(cellStringByIndex(row, columns.status))),
      admissionAt: cellDateByIndex(row, columns.admissionAt),
      fluorographyAt: cellDateByIndex(row, columns.fluorographyAt),
      therapistAt: cellDateByIndex(row, columns.therapistAt),
      dermatovenerologistAt: cellDateByIndex(row, columns.dermatovenerologistAt),
      syphilisAt: cellDateByIndex(row, columns.syphilisAt),
      lorAt: cellDateByIndex(row, columns.lorAt),
      dentistAt: cellDateByIndex(row, columns.dentistAt),
      bacAnalysisAt: cellDateByIndex(row, columns.bacAnalysisAt),
      typhoidAt: cellDateByIndex(row, columns.typhoidAt),
      helminthsAt: cellDateByIndex(row, columns.helminthsAt),
      staphylococcusAt: cellDateByIndex(row, columns.staphylococcusAt),
      sanMinimumAt: cellDateByIndex(row, columns.sanMinimumAt)
    };

    candidates.push(candidate);
    summary.medical.rowsParsed += 1;
  }

  return candidates;
};

const loadExistingUsers = async (): Promise<UserSnapshot[]> => {
  const users = await User.find({ role: { $ne: 'admin' } })
    .select('_id fullName lastName firstName patronymic role coffeeShop email')
    .lean({ getters: true });

  const snapshots: UserSnapshot[] = [];
  for (const user of users) {
    const coffeeShopId =
      user.coffeeShop && typeof user.coffeeShop === 'object' && '_id' in user.coffeeShop
        ? String((user.coffeeShop as { _id: unknown })._id)
        : user.coffeeShop
          ? String(user.coffeeShop)
          : '';

    if (!coffeeShopId) {
      continue;
    }

    const decryptedLastName = decryptPersonalText(user.lastName);
    const decryptedFirstName = decryptPersonalText(user.firstName);
    const decryptedPatronymic = decryptPersonalText(user.patronymic);
    const decryptedFullName = decryptPersonalText(user.fullName);

    const fullName =
      composeFullName(decryptedLastName, decryptedFirstName, decryptedPatronymic) || decryptedFullName || '';

    if (!fullName) {
      continue;
    }

    snapshots.push({
      id: String(user._id),
      coffeeShopId,
      fullName,
      role: user.role as UserRole,
      email: typeof user.email === 'string' ? user.email : null
    });
  }

  return snapshots;
};

const main = async (): Promise<void> => {
  const options = parseCliOptions();
  const summary: ImportSummary = {
    mode: options.dryRun ? 'dry-run' : 'apply',
    files: {
      staff: options.staffFile,
      medical: options.medicalFile
    },
    staff: {
      rowsRead: 0,
      rowsParsed: 0,
      rowsSkipped: 0,
      rowsDeduplicated: 0,
      createdUsers: 0,
      updatedUsers: 0,
      unresolvedCoffeeShops: 0,
      unknownRoles: 0,
      ambiguousShortNameMatches: 0
    },
    medical: {
      rowsRead: 0,
      rowsParsed: 0,
      rowsSkipped: 0,
      sheetSkippedNoCoffeeShop: 0,
      usersMatchedByFullName: 0,
      usersMatchedByShortName: 0,
      usersNotFound: 0,
      usersAmbiguous: 0,
      booksUpserted: 0,
      statusesUpdated: 0
    },
    managersSynced: {
      coffeeShopsTouched: 0
    },
    warnings: []
  };

  if (!fs.existsSync(options.staffFile)) {
    throw new Error(`Staff file not found: ${options.staffFile}`);
  }
  if (!fs.existsSync(options.medicalFile)) {
    throw new Error(`Medical file not found: ${options.medicalFile}`);
  }

  maybeLogVerbose(options, `[import] mode=${summary.mode}`);
  maybeLogVerbose(options, `[import] staffFile=${options.staffFile}`);
  maybeLogVerbose(options, `[import] medicalFile=${options.medicalFile}`);

  ensureMongoDbName();
  await connectMongo();

  if (!options.dryRun) {
    await User.syncIndexes();
  }

  const staffWorkbook = new ExcelJS.Workbook();
  await staffWorkbook.xlsx.readFile(options.staffFile);
  const staffSheet = staffWorkbook.getWorksheet(options.staffSheet);
  if (!staffSheet) {
    throw new Error(
      `Sheet "${options.staffSheet}" not found in staff file. Available: ${staffWorkbook.worksheets
        .map((sheet) => sheet.name)
        .join(', ')}`
    );
  }

  const medicalWorkbook = new ExcelJS.Workbook();
  await medicalWorkbook.xlsx.readFile(options.medicalFile);

  const coffeeShops = (await CoffeeShop.find({}).select('_id name moodleName managers').lean({ getters: true })) as CoffeeShopSnapshot[];
  const coffeeShopIndex = indexCoffeeShops(coffeeShops);
  const createdCoffeeShops: CoffeeShopSnapshot[] = [];

  const staffCandidatesByKey = parseStaffCandidates(staffSheet, summary);
  const existingUsers = await loadExistingUsers();
  const userSnapshotsById = new Map<string, UserSnapshot>();

  for (const user of existingUsers) {
    userSnapshotsById.set(user.id, user);
  }

  for (const candidate of staffCandidatesByKey.values()) {
    const resolvedCoffeeShop = resolveCoffeeShopByName(
      coffeeShopIndex.byStrict,
      coffeeShopIndex.byLoose,
      candidate.coffeeShopName
    );

    let coffeeShopDoc = resolvedCoffeeShop;
    if (!coffeeShopDoc && options.createMissingCoffeeShops) {
      if (options.dryRun) {
        warningPush(
          summary,
          `[staff:${candidate.sourceSheet}:row ${candidate.sourceRow}] Coffee shop "${candidate.coffeeShopName}" is missing in DB (would be created in apply mode)`
        );
      } else {
        const newCoffeeShop = new CoffeeShop({
          name: candidate.coffeeShopName,
          moodleName: candidate.coffeeShopName,
          srspch: 0,
          address: 'Импорт из Excel',
          phone: '+7 000 000-00-00',
          openTime: '08:00',
          closeTime: '22:00',
          timezone: 'Asia/Yekaterinburg',
          isActive: true
        });
        await newCoffeeShop.save();
        coffeeShopDoc = newCoffeeShop.toObject() as unknown as CoffeeShopSnapshot;
        createdCoffeeShops.push(coffeeShopDoc);
        const updatedIndex = indexCoffeeShops([...coffeeShops, ...createdCoffeeShops]);
        coffeeShopIndex.byStrict = updatedIndex.byStrict;
        coffeeShopIndex.byLoose = updatedIndex.byLoose;
      }
    }

    if (!coffeeShopDoc) {
      summary.staff.unresolvedCoffeeShops += 1;
      warningPush(
        summary,
        `[staff:${candidate.sourceSheet}:row ${candidate.sourceRow}] Coffee shop "${candidate.coffeeShopName}" not found in DB`
      );
      continue;
    }

    const coffeeShopId = String(coffeeShopDoc._id);
    const userLookup = buildUserLookup(Array.from(userSnapshotsById.values()));
    const matchResult = matchUserForCoffeeShopAndName(userLookup, coffeeShopId, candidate.fullName);
    const existingUser = matchResult.user;

    if (matchResult.ambiguousShortMatch) {
      summary.staff.ambiguousShortNameMatches += 1;
      warningPush(
        summary,
        `[staff:${candidate.sourceSheet}:row ${candidate.sourceRow}] Ambiguous short-name match for "${candidate.fullName}" in coffee shop "${candidate.coffeeShopName}"`
      );
      continue;
    }

    const updatePayload: Record<string, unknown> = {
      fullName: candidate.fullName,
      lastName: candidate.lastName,
      firstName: candidate.firstName,
      patronymic: candidate.patronymic,
      role: candidate.role,
      coffeeShop: coffeeShopId,
      hourlyRate: options.defaultHourlyRate,
      employmentDate: candidate.employmentDate,
      adaptationCompletedAt: candidate.adaptationCompletedAt,
      trainingCenterStartedAt: candidate.trainingCenterStartedAt,
      trainingCenterCompletedAt: candidate.trainingCenterCompletedAt,
      terminationDate: candidate.terminationDate,
      employmentStatus: candidate.employmentStatus,
      staffComment: candidate.comment || candidate.dismissedStage || null,
      isActive: candidate.isActive
    };

    if (existingUser) {
      const shouldRemoveTechnicalEmail = isTechnicalImportEmail(existingUser.email);
      if (!options.dryRun) {
        await User.updateOne(
          { _id: existingUser.id },
          {
            $set: encryptImportUserUpdatePayload(updatePayload),
            ...(shouldRemoveTechnicalEmail ? { $unset: { email: '' } } : {})
          }
        );
      }

      userSnapshotsById.set(existingUser.id, {
        id: existingUser.id,
        coffeeShopId,
        fullName: candidate.fullName,
        role: candidate.role,
        email: shouldRemoveTechnicalEmail ? null : existingUser.email ?? null
      });
      summary.staff.updatedUsers += 1;
      continue;
    }

    if (options.dryRun) {
      const dryUserId = `dry-${summary.staff.createdUsers + 1}`;
      userSnapshotsById.set(dryUserId, {
        id: dryUserId,
        coffeeShopId,
        fullName: candidate.fullName,
        role: candidate.role
      });
      summary.staff.createdUsers += 1;
      continue;
    }

    const user = new User({
      ...updatePayload
    });
    await user.save();

    userSnapshotsById.set(String(user._id), {
      id: String(user._id),
      coffeeShopId,
      fullName: candidate.fullName,
      role: candidate.role,
      email: null
    });
    summary.staff.createdUsers += 1;
  }

  const userLookup = buildUserLookup(Array.from(userSnapshotsById.values()));

  for (const worksheet of medicalWorkbook.worksheets) {
    const candidates = parseMedicalCandidates(worksheet, summary);
    if (candidates.length === 0) {
      continue;
    }

    const coffeeShopDoc = resolveCoffeeShopByName(
      coffeeShopIndex.byStrict,
      coffeeShopIndex.byLoose,
      worksheet.name
    );

    if (!coffeeShopDoc) {
      summary.medical.sheetSkippedNoCoffeeShop += 1;
      warningPush(summary, `[medical:${worksheet.name}] Sheet skipped: coffee shop not found in DB`);
      continue;
    }

    const coffeeShopId = String(coffeeShopDoc._id);

    for (const candidate of candidates) {
      const normalizedFullName = normalizeNameForMatch(candidate.fullName);
      if (!normalizedFullName) {
        summary.medical.rowsSkipped += 1;
        continue;
      }

      const fullKey = makeLookupKey(coffeeShopId, normalizedFullName);
      const fullMatch = userLookup.byFullKey.get(fullKey);

      let matchedUser: UserSnapshot | null = fullMatch || null;
      if (matchedUser) {
        summary.medical.usersMatchedByFullName += 1;
      }

      if (!matchedUser) {
        const shortKey = makeLookupKey(coffeeShopId, shortNameForMatch(candidate.fullName));
        const shortMatches = userLookup.byShortKey.get(shortKey) || [];

        if (shortMatches.length === 1) {
          matchedUser = shortMatches[0];
          summary.medical.usersMatchedByShortName += 1;
        } else if (shortMatches.length > 1) {
          summary.medical.usersAmbiguous += 1;
          warningPush(
            summary,
            `[medical:${candidate.sourceSheet}:row ${candidate.sourceRow}] Ambiguous short-name match for "${candidate.fullName}" (${shortMatches.length} users)`
          );
          continue;
        }
      }

      if (!matchedUser) {
        summary.medical.usersNotFound += 1;
        warningPush(
          summary,
          `[medical:${candidate.sourceSheet}:row ${candidate.sourceRow}] User not found for "${candidate.fullName}" in coffee shop "${worksheet.name}"`
        );
        continue;
      }

      if (!options.dryRun) {
        await MedicalBook.updateOne(
          { user: matchedUser.id },
          {
            $set: {
              admissionAt: candidate.admissionAt,
              fluorographyAt: candidate.fluorographyAt,
              therapistAt: candidate.therapistAt,
              dermatovenerologistAt: candidate.dermatovenerologistAt,
              syphilisAt: candidate.syphilisAt,
              lorAt: candidate.lorAt,
              dentistAt: candidate.dentistAt,
              bacAnalysisAt: candidate.bacAnalysisAt,
              typhoidAt: candidate.typhoidAt,
              helminthsAt: candidate.helminthsAt,
              staphylococcusAt: candidate.staphylococcusAt,
              sanMinimumAt: candidate.sanMinimumAt
            }
          },
          { upsert: true }
        );

        await User.updateOne(
          { _id: matchedUser.id },
          {
            $set: {
              medicalBookNumber: encryptPersonalText(candidate.medicalBookNumber)
            }
          }
        );

        summary.medical.booksUpserted += 1;

        if (candidate.status !== null) {
          await User.updateOne(
            { _id: matchedUser.id },
            {
              $set: {
                medicalBookStatus: candidate.status
              }
            }
          );
          summary.medical.statusesUpdated += 1;
        }
      } else {
        summary.medical.booksUpserted += 1;
        if (candidate.status !== null) {
          summary.medical.statusesUpdated += 1;
        }
      }
    }
  }

  const allCoffeeShops = await CoffeeShop.find({}).select('_id').lean({ getters: true });
  summary.managersSynced.coffeeShopsTouched = allCoffeeShops.length;

  if (!options.dryRun) {
    for (const coffeeShop of allCoffeeShops) {
      const managerIds = (
        await User.find({
          coffeeShop: coffeeShop._id,
          role: { $in: ['manager', 'supervisor'] },
          isActive: true
        })
          .select('_id')
          .lean({ getters: true })
      ).map((user) => user._id);

      await CoffeeShop.updateOne(
        { _id: coffeeShop._id },
        {
          $set: { managers: managerIds }
        }
      );
    }
  }

  console.log(JSON.stringify(summary, null, 2));
};

main()
  .catch((error) => {
    console.error('[importExcelTables] failed');
    console.error(error instanceof Error ? error.stack || error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    try {
      await disconnectMongo();
    } catch (error) {
      console.error('[importExcelTables] disconnect failed', error);
    }
  });
