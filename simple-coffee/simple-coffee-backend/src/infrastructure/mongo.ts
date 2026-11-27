import mongoose from 'mongoose';

const DEFAULT_MONGO_URI =
  'mongodb://admin:password@localhost:27017/simple-coffee?authSource=admin&replicaSet=rs0';
const DEFAULT_CONNECT_RETRIES = 30;
const DEFAULT_CONNECT_RETRY_DELAY_MS = 2000;
const DEFAULT_SERVER_SELECTION_TIMEOUT_MS = 5000;

export const getMongoUri = (): string => process.env.MONGODB_URI || DEFAULT_MONGO_URI;
export const getMongoUriForLogs = (): string => {
  const uri = getMongoUri();
  return uri.replace(/\/\/([^:@\/]+):([^@\/]+)@/, '//$1:***@');
};

export const getMongoDbName = (): string | undefined => {
  const dbName = process.env.MONGODB_DB_NAME;
  return dbName && dbName.trim() ? dbName.trim() : undefined;
};

const getConnectRetries = (): number => {
  const value = Number(process.env.MONGO_CONNECT_RETRIES || DEFAULT_CONNECT_RETRIES);
  return Number.isFinite(value) && value > 0 ? value : DEFAULT_CONNECT_RETRIES;
};

const getRetryDelayMs = (): number => {
  const value = Number(process.env.MONGO_CONNECT_RETRY_DELAY_MS || DEFAULT_CONNECT_RETRY_DELAY_MS);
  return Number.isFinite(value) && value > 0 ? value : DEFAULT_CONNECT_RETRY_DELAY_MS;
};

const getServerSelectionTimeoutMs = (): number => {
  const value = Number(
    process.env.MONGO_SERVER_SELECTION_TIMEOUT_MS || DEFAULT_SERVER_SELECTION_TIMEOUT_MS
  );
  return Number.isFinite(value) && value > 0 ? value : DEFAULT_SERVER_SELECTION_TIMEOUT_MS;
};

const sleep = async (ms: number): Promise<void> => {
  await new Promise<void>((resolve) => setTimeout(resolve, ms));
};

export const connectMongo = async (): Promise<typeof mongoose> => {
  if (mongoose.connection.readyState === 1) {
    return mongoose;
  }

  if (mongoose.connection.readyState === 2) {
    await new Promise<void>((resolve, reject) => {
      const onConnected = () => {
        mongoose.connection.off('error', onError);
        resolve();
      };

      const onError = (error: unknown) => {
        mongoose.connection.off('connected', onConnected);
        reject(error);
      };

      mongoose.connection.once('connected', onConnected);
      mongoose.connection.once('error', onError);
    });

    return mongoose;
  }

  const retries = getConnectRetries();
  const retryDelayMs = getRetryDelayMs();
  const dbName = getMongoDbName();
  const connectOptions = {
    serverSelectionTimeoutMS: getServerSelectionTimeoutMs(),
    ...(dbName ? { dbName } : {})
  };

  let lastError: unknown;

  for (let attempt = 1; attempt <= retries; attempt += 1) {
    try {
      return await mongoose.connect(getMongoUri(), connectOptions);
    } catch (error) {
      lastError = error;

      if (attempt === retries) {
        break;
      }

      console.warn(
        `[mongo] connect attempt ${attempt}/${retries} failed, retrying in ${retryDelayMs}ms`
      );
      await sleep(retryDelayMs);
    }
  }

  throw lastError;
};

export const disconnectMongo = async (): Promise<void> => {
  if (mongoose.connection.readyState === 0) {
    return;
  }

  await mongoose.connection.close();
};

export { mongoose };
