import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { connectMongo, disconnectMongo } from '../infrastructure/mongo';
import { User } from '../models/User';

type MigrationMode = 'dry-run' | 'apply';

interface CliOptions {
  mode: MigrationMode;
  verbose: boolean;
  envFile?: string;
}

interface CleanupSummary {
  mode: MigrationMode;
  matched: number;
  changed: number;
  warnings: string[];
}

const TECHNICAL_EMAIL_QUERY = {
  $or: [
    { email: { $regex: /^(?:import\.)?[a-f0-9]{16,}@(simplecoffee\.local|simplecoffee\.ru)$/i } },
    { email: '' }
  ]
};

const DEFAULT_OPTIONS: CliOptions = {
  mode: 'dry-run',
  verbose: false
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
  const options: CliOptions = { ...DEFAULT_OPTIONS };
  const args = process.argv.slice(2);

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];

    if (arg === '--help' || arg === '-h') {
      console.log(`Usage:
  ts-node src/scripts/cleanupImportedEmails.ts [options]

Options:
  --dry-run       Only show what would change (default)
  --apply         Remove technical emails from imported users
  --verbose       Print extended progress logs
  --env-file      Path to dotenv file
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

    if (arg === '--env-file') {
      const next = args[index + 1];
      if (!next || next.startsWith('--')) {
        throw new Error(`Value is missing for ${arg}`);
      }

      options.envFile = path.resolve(process.cwd(), next);
      index += 1;
      continue;
    }

    if (arg.startsWith('--env-file=')) {
      options.envFile = path.resolve(process.cwd(), arg.split('=').slice(1).join('='));
      continue;
    }

    throw new Error(`Unknown argument: ${arg}`);
  }

  return options;
};

const log = (message: string): void => {
  console.log(`[cleanup-imported-emails] ${message}`);
};

const maybeLogVerbose = (options: CliOptions, message: string): void => {
  if (options.verbose) {
    console.log(`[cleanup-imported-emails] ${message}`);
  }
};

const makeSummary = (mode: MigrationMode): CleanupSummary => ({
  mode,
  matched: 0,
  changed: 0,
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

const main = async (): Promise<void> => {
  const options = parseCliOptions();
  const summary = makeSummary(options.mode);

  maybeLogVerbose(options, `mode=${options.mode}`);

  const loadedEnvFile = loadEnv(options.envFile);
  if (loadedEnvFile) {
    log(`Loaded env file: ${loadedEnvFile}`);
  }

  ensureMongoDbName();
  await connectMongo();

  try {
    if (!options.mode || options.mode === 'apply') {
      log('Syncing User indexes...');
      await User.syncIndexes();
    }

    const users = await User.find(TECHNICAL_EMAIL_QUERY)
      .select('_id email fullName')
      .lean({ getters: true });

    summary.matched = users.length;

    if (options.mode === 'dry-run') {
      for (const user of users.slice(0, 10)) {
        summary.warnings.push(
          `Would clear email for ${typeof user.fullName === 'string' ? user.fullName : String(user._id)} (${typeof user.email === 'string' ? user.email : ''})`
        );
      }
    } else {
      const result = await User.updateMany(TECHNICAL_EMAIL_QUERY, {
        $unset: { email: '' }
      });

      summary.changed = result.modifiedCount || 0;
    }

    console.log(JSON.stringify(summary, null, 2));
  } finally {
    await disconnectMongo().catch((error) => {
      console.error('[cleanup-imported-emails] disconnect failed', error);
    });
  }
};

main().catch((error) => {
  console.error('[cleanup-imported-emails] failed');
  console.error(error instanceof Error ? error.stack || error.message : error);
  process.exitCode = 1;
});
