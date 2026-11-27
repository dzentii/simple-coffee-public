import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { connectMongo, disconnectMongo } from '../infrastructure/mongo';
import { MedicalBook } from '../models/MedicalBook';
import { ProfosmotrRecord } from '../models/ProfosmotrRecord';
import { User } from '../models/User';
import {
  decryptPersonalText,
  encryptPersonalDate,
  encryptPersonalJson,
  encryptPersonalText
} from '../utils/personalDataCrypto';

type MigrationMode = 'dry-run' | 'apply';

interface CliOptions {
  mode: MigrationMode;
  batchSize: number;
  verbose: boolean;
  envFile?: string;
}

interface MigrationStats {
  scanned: number;
  changed: number;
  unchanged: number;
  errors: number;
}

interface MigrationSummary {
  mode: MigrationMode;
  batchSize: number;
  envFile: string | null;
  users: MigrationStats;
  profosmotrRecords: MigrationStats;
  medicalBooks: MigrationStats;
  warnings: string[];
}

const DEFAULT_BATCH_SIZE = 250;
const MAX_WARNINGS = 50;

const makeStats = (): MigrationStats => ({
  scanned: 0,
  changed: 0,
  unchanged: 0,
  errors: 0
});

const makeSummary = (mode: MigrationMode, batchSize: number, envFile: string | null): MigrationSummary => ({
  mode,
  batchSize,
  envFile,
  users: makeStats(),
  profosmotrRecords: makeStats(),
  medicalBooks: makeStats(),
  warnings: []
});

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

const log = (message: string): void => {
  console.log(`[migrate] ${message}`);
};

const pushWarning = (summary: MigrationSummary, message: string): void => {
  if (summary.warnings.length < MAX_WARNINGS) {
    summary.warnings.push(message);
  }
};

const getArgValue = (args: string[], index: number, name: string): { value: string; nextIndex: number } => {
  const next = args[index + 1];
  if (!next || next.startsWith('--')) {
    throw new Error(`Value is missing for ${name}`);
  }

  return { value: next, nextIndex: index + 1 };
};

const resolveDefaultEnvFile = (): string | null => {
  const candidates = ['.env.microservices.production', '.env.production', '.env'];

  for (const candidate of candidates) {
    const candidatePath = path.resolve(process.cwd(), candidate);
    if (fs.existsSync(candidatePath)) {
      return candidatePath;
    }
  }

  return null;
};

const loadEnv = (explicitEnvFile?: string | null): string | null => {
  const envFile = explicitEnvFile || resolveDefaultEnvFile();

  if (envFile) {
    const result = dotenv.config({ path: envFile });
    if (result.error) {
      throw result.error;
    }
    return envFile;
  }

  const result = dotenv.config();
  if (result.error) {
    throw result.error;
  }

  return null;
};

const parseCliOptions = (): CliOptions => {
  const options: CliOptions = {
    mode: 'dry-run',
    batchSize: DEFAULT_BATCH_SIZE,
    verbose: false
  };

  const args = process.argv.slice(2);
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];

    const readValue = (): string => {
      const { value, nextIndex } = getArgValue(args, index, arg);
      index = nextIndex;
      return value;
    };

    if (arg === '--help' || arg === '-h') {
      console.log(`Usage:
  ts-node src/scripts/migratePersonalData.ts [options]

Options:
  --dry-run                  Show what would be migrated (default)
  --apply                    Apply the migration to MongoDB
  --batch-size <number>      Number of documents per bulk write batch (default: ${DEFAULT_BATCH_SIZE})
  --verbose                  Print per-collection progress updates
  --env-file <path>          Load environment variables from a specific file
`);
      process.exit(0);
    }

    if (arg === '--dry-run') {
      options.mode = 'dry-run';
      continue;
    }

    if (arg === '--apply') {
      options.mode = 'apply';
      continue;
    }

    if (arg === '--verbose') {
      options.verbose = true;
      continue;
    }

    if (arg === '--batch-size') {
      options.batchSize = Number(readValue());
      continue;
    }

    if (arg.startsWith('--batch-size=')) {
      options.batchSize = Number(arg.split('=').slice(1).join('='));
      continue;
    }

    if (arg === '--env-file') {
      options.envFile = path.resolve(process.cwd(), readValue());
      continue;
    }

    if (arg.startsWith('--env-file=')) {
      const value = arg.split('=').slice(1).join('=');
      if (!value) {
        throw new Error('Value is missing for --env-file');
      }
      options.envFile = path.resolve(process.cwd(), value);
      continue;
    }

    throw new Error(`Unknown argument: ${arg}`);
  }

  if (!Number.isFinite(options.batchSize) || options.batchSize < 1) {
    throw new Error('batch-size must be a positive number');
  }

  return options;
};

const isDifferent = (left: unknown, right: unknown): boolean => {
  return JSON.stringify(left) !== JSON.stringify(right);
};

const resolveUserFullName = (doc: Record<string, unknown>): string | null => {
  const fullName = decryptPersonalText(doc.fullName);
  if (fullName) {
    return fullName;
  }

  const fallbackParts = [doc.lastName, doc.firstName, doc.patronymic]
    .map((value) => decryptPersonalText(value))
    .filter((value): value is string => Boolean(value && value.trim()))
    .map((value) => value.trim());

  return fallbackParts.length ? fallbackParts.join(' ') : null;
};

const queueEncryptedTextField = (
  patch: Record<string, unknown>,
  fieldPath: string,
  rawValue: unknown,
  options: { collapseWhitespace?: boolean } = {}
): void => {
  if (rawValue === undefined) {
    return;
  }

  const nextValue = encryptPersonalText(rawValue, options);
  if (nextValue === undefined) {
    return;
  }

  if (!isDifferent(rawValue, nextValue)) {
    return;
  }

  patch[fieldPath] = nextValue;
};

const queueEncryptedDateField = (
  patch: Record<string, unknown>,
  fieldPath: string,
  rawValue: unknown
): void => {
  if (rawValue === undefined) {
    return;
  }

  const nextValue = encryptPersonalDate(rawValue);
  if (nextValue === undefined) {
    return;
  }

  if (!isDifferent(rawValue, nextValue)) {
    return;
  }

  patch[fieldPath] = nextValue;
};

const queueEncryptedJsonField = (
  patch: Record<string, unknown>,
  fieldPath: string,
  rawValue: unknown
): void => {
  if (rawValue === undefined) {
    return;
  }

  const nextValue = encryptPersonalJson(rawValue);
  if (nextValue === undefined) {
    return;
  }

  if (!isDifferent(rawValue, nextValue)) {
    return;
  }

  patch[fieldPath] = nextValue;
};

const buildUserPatch = (doc: Record<string, unknown>): Record<string, unknown> => {
  const patch: Record<string, unknown> = {};
  const fullName = resolveUserFullName(doc);

  if (!fullName) {
    throw new Error('User document has no resolvable fullName');
  }

  queueEncryptedTextField(patch, 'fullName', fullName, { collapseWhitespace: true });
  queueEncryptedTextField(patch, 'lastName', doc.lastName);
  queueEncryptedTextField(patch, 'firstName', doc.firstName);
  queueEncryptedTextField(patch, 'patronymic', doc.patronymic);
  queueEncryptedDateField(patch, 'birthDate', doc.birthDate);
  queueEncryptedTextField(patch, 'phone', doc.phone);
  queueEncryptedTextField(patch, 'medicalBookNumber', doc.medicalBookNumber);
  queueEncryptedTextField(patch, 'staffComment', doc.staffComment);

  return patch;
};

const buildProfosmotrRecordPatch = (doc: Record<string, unknown>): Record<string, unknown> => {
  const patch: Record<string, unknown> = {};

  queueEncryptedTextField(patch, 'name', doc.name, { collapseWhitespace: true });
  queueEncryptedDateField(patch, 'birthday', doc.birthday);
  queueEncryptedTextField(patch, 'birthdayRaw', doc.birthdayRaw);
  queueEncryptedTextField(patch, 'examDateRaw', doc.examDateRaw);
  queueEncryptedJsonField(patch, 'raw', doc.raw);

  return patch;
};

const buildMedicalBookPatch = (doc: Record<string, unknown>): Record<string, unknown> => {
  const patch: Record<string, unknown> = {};
  const externalProfosmotr = doc.externalProfosmotr as Record<string, unknown> | null | undefined;

  if (!externalProfosmotr || typeof externalProfosmotr !== 'object') {
    return patch;
  }

  const birthday = externalProfosmotr.birthday;
  const birthdayRaw = externalProfosmotr.birthdayRaw;

  if (birthday !== undefined) {
    const nextBirthday = encryptPersonalDate(birthday);
    if (nextBirthday !== undefined && isDifferent(birthday, nextBirthday)) {
      patch['externalProfosmotr.birthday'] = nextBirthday;
    }
  }

  if (birthdayRaw !== undefined) {
    const nextBirthdayRaw = encryptPersonalText(birthdayRaw);
    if (nextBirthdayRaw !== undefined && isDifferent(birthdayRaw, nextBirthdayRaw)) {
      patch['externalProfosmotr.birthdayRaw'] = nextBirthdayRaw;
    }
  }

  return patch;
};

const flushBatch = async (
  mode: MigrationMode,
  collectionName: string,
  collection: typeof User.collection,
  operations: Array<{ updateOne: { filter: { _id: unknown }; update: { $set: Record<string, unknown> } } }>
): Promise<void> => {
  if (mode === 'dry-run' || !operations.length) {
    return;
  }

  await collection.bulkWrite(operations as any, { ordered: false });
};

const migrateCollection = async (
  summary: MigrationSummary,
  label: keyof Pick<MigrationSummary, 'users' | 'profosmotrRecords' | 'medicalBooks'>,
  collection: typeof User.collection,
  projection: Record<string, 0 | 1>,
  buildPatch: (doc: Record<string, unknown>) => Record<string, unknown>,
  options: CliOptions
): Promise<void> => {
  const stats = summary[label];
  const cursor = collection.find({}, { projection }).sort({ _id: 1 });
  const batch: Array<{ updateOne: { filter: { _id: unknown }; update: { $set: Record<string, unknown> } } }> = [];
  const batchSize = options.batchSize;
  const now = new Date();

  for await (const rawDoc of cursor as AsyncIterable<Record<string, unknown>>) {
    stats.scanned += 1;

    try {
      const patch = buildPatch(rawDoc);
      if (!Object.keys(patch).length) {
        stats.unchanged += 1;
        continue;
      }

      stats.changed += 1;

      if (options.mode === 'apply') {
        batch.push({
          updateOne: {
            filter: { _id: rawDoc._id },
            update: {
              $set: {
                ...patch,
                updatedAt: now
              }
            }
          }
        });

        if (batch.length >= batchSize) {
          await flushBatch(options.mode, collection.collectionName, collection, batch.splice(0, batch.length));
        }
      }
    } catch (error) {
      stats.errors += 1;
      const id = typeof rawDoc._id === 'string' ? rawDoc._id : JSON.stringify(rawDoc._id);
      const message = error instanceof Error ? error.message : String(error);
      pushWarning(summary, `[${collection.collectionName}:${id}] ${message}`);
    }

    if (options.verbose && stats.scanned % 250 === 0) {
      log(`${collection.collectionName}: scanned=${stats.scanned} changed=${stats.changed} errors=${stats.errors}`);
    }
  }

  if (options.mode === 'apply' && batch.length) {
    await flushBatch(options.mode, collection.collectionName, collection, batch);
  }
};

const main = async (): Promise<void> => {
  const options = parseCliOptions();
  const envFile = loadEnv(options.envFile);
  if (!envFile) {
    log('No env file was loaded, relying on existing process environment.');
  } else {
    log(`Loaded env file: ${path.relative(process.cwd(), envFile)}`);
  }

  if (!process.env.PERSONAL_DATA_ENCRYPTION_KEY) {
    log('Warning: PERSONAL_DATA_ENCRYPTION_KEY is not set explicitly; fallback key material will be used.');
  }

  ensureMongoDbName();
  await connectMongo();

  const summary = makeSummary(options.mode, options.batchSize, envFile);

  try {
    log(`Starting personal data migration (${options.mode}).`);

    await migrateCollection(
      summary,
      'users',
      User.collection,
      {
        _id: 1,
        fullName: 1,
        lastName: 1,
        firstName: 1,
        patronymic: 1,
        birthDate: 1,
        phone: 1,
        medicalBookNumber: 1,
        staffComment: 1
      },
      buildUserPatch,
      options
    );

    await migrateCollection(
      summary,
      'profosmotrRecords',
      ProfosmotrRecord.collection,
      {
        _id: 1,
        name: 1,
        birthday: 1,
        birthdayRaw: 1,
        examDateRaw: 1,
        raw: 1
      },
      buildProfosmotrRecordPatch,
      options
    );

    await migrateCollection(
      summary,
      'medicalBooks',
      MedicalBook.collection,
      {
        _id: 1,
        externalProfosmotr: 1
      },
      buildMedicalBookPatch,
      options
    );

    log(`Migration finished in ${options.mode} mode.`);
    console.log(JSON.stringify(summary, null, 2));

    if (summary.warnings.length) {
      log('Warnings:');
      for (const warning of summary.warnings) {
        console.log(`  - ${warning}`);
      }
    }

    if (summary.users.errors || summary.profosmotrRecords.errors || summary.medicalBooks.errors) {
      process.exitCode = 1;
    }
  } finally {
    await disconnectMongo();
  }
};

void main().catch((error) => {
  console.error('[migrate] Migration failed:', error);
  process.exitCode = 1;
});
