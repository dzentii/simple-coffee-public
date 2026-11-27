import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { connectMongo, disconnectMongo } from '../infrastructure/mongo';
import { CoffeeShop } from '../models/CoffeeShop';
import { resolveCoffeeShopEntrepreneurSelection } from '../utils/coffeeShopEntrepreneur';

type MigrationMode = 'dry-run' | 'apply';

interface CliOptions {
	mode: MigrationMode;
	verbose: boolean;
	envFile?: string;
}

interface MigrationSummary {
	mode: MigrationMode;
	scanned: number;
	changed: number;
	warnings: string[];
}

const MAX_WARNINGS = 100;

const log = (message: string): void => {
	console.log(`[migrate-coffee-shop-entrepreneurs] ${message}`);
};

const maybeLogVerbose = (options: CliOptions, message: string): void => {
	if (options.verbose) {
		console.log(`[migrate-coffee-shop-entrepreneurs] ${message}`);
	}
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

const getArgValue = (args: string[], index: number, name: string): { value: string; nextIndex: number } => {
	const next = args[index + 1];
	if (!next || next.startsWith('--')) {
		throw new Error(`Value is missing for ${name}`);
	}

	return { value: next, nextIndex: index + 1 };
};

const parseCliOptions = (): CliOptions => {
	const options: CliOptions = {
		mode: 'dry-run',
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
  ts-node src/scripts/migrateCoffeeShopEntrepreneurs.ts [options]

Options:
  --dry-run       Show what would be changed (default)
  --apply         Apply the migration to MongoDB
  --verbose       Print per-shop progress updates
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

	return options;
};

const makeSummary = (mode: MigrationMode): MigrationSummary => ({
	mode,
	scanned: 0,
	changed: 0,
	warnings: []
});

const pushWarning = (summary: MigrationSummary, message: string): void => {
	if (summary.warnings.length < MAX_WARNINGS) {
		summary.warnings.push(message);
	}
};

const normalizeDisplayName = (value: unknown): string => {
	if (typeof value !== 'string') {
		return '';
	}

	return value.replace(/\s+/g, ' ').trim();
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
		const coffeeShops = await CoffeeShop.find({})
			.select('_id name individualEntrepreneur individualEntrepreneurId')
			.lean({ getters: true });

		summary.scanned = coffeeShops.length;
		log(`Found ${coffeeShops.length} coffee shops to inspect.`);

		for (const shop of coffeeShops) {
			const shopId = String((shop as any)._id);
			const legacyName = normalizeDisplayName((shop as any).individualEntrepreneur);
			const currentId = typeof (shop as any).individualEntrepreneurId === 'string'
				? (shop as any).individualEntrepreneurId
				: (shop as any).individualEntrepreneurId && typeof (shop as any).individualEntrepreneurId.toHexString === 'function'
					? (shop as any).individualEntrepreneurId.toHexString()
					: '';

			let resolved;

			try {
				resolved = await resolveCoffeeShopEntrepreneurSelection({
					individualEntrepreneurId: currentId || undefined,
					individualEntrepreneur: legacyName || undefined,
					createByName: options.mode === 'apply'
				});
			} catch (error) {
				if (legacyName) {
					resolved = {
						individualEntrepreneurId: null,
						individualEntrepreneur: legacyName
					};
					if (options.mode === 'apply') {
						try {
							resolved = await resolveCoffeeShopEntrepreneurSelection({
								individualEntrepreneur: legacyName,
								createByName: true
							});
						} catch (fallbackError) {
							pushWarning(
								summary,
								`Skipping ${shopId}: ${(fallbackError instanceof Error ? fallbackError.message : String(fallbackError))}`
							);
							continue;
						}
					}
				} else {
					resolved = {
						individualEntrepreneurId: null,
						individualEntrepreneur: null
					};
					pushWarning(
						summary,
						`Clearing broken entrepreneur reference for ${shopId}: ${(error instanceof Error ? error.message : String(error))}`
					);
				}
			}

			const nextId = resolved.individualEntrepreneurId;
			const nextName = resolved.individualEntrepreneur;
			const nextNameNormalized = normalizeDisplayName(nextName);
			const currentNameNormalized = normalizeDisplayName(legacyName);
			const shouldUpdate =
				currentId !== String(nextId || '') ||
				currentNameNormalized !== nextNameNormalized ||
				(!currentId && Boolean(nextNameNormalized));

			if (!shouldUpdate) {
				continue;
			}

			maybeLogVerbose(options, `${shopId}: ${legacyName || 'null'} -> ${nextName || 'null'} (${currentId || 'no-id'} -> ${nextId || 'no-id'})`);

			if (options.mode === 'apply') {
				await CoffeeShop.updateOne(
					{ _id: shopId },
					{
						$set: {
							individualEntrepreneurId: nextId || null,
							individualEntrepreneur: nextName || null
						}
					}
				);
			}

			summary.changed += 1;
		}

		console.log(JSON.stringify(summary, null, 2));
	} finally {
		await disconnectMongo().catch((error) => {
			console.error('[migrate-coffee-shop-entrepreneurs] disconnect failed', error);
		});
	}
};

main().catch((error) => {
	console.error('[migrate-coffee-shop-entrepreneurs] failed');
	console.error(error instanceof Error ? error.stack || error.message : error);
	process.exitCode = 1;
});
