type LogLevel = 'debug' | 'info' | 'warn' | 'error';

interface LogMeta {
  [key: string]: unknown;
}

const LOG_LEVEL_WEIGHT: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40
};

const getCurrentLogLevel = (): LogLevel => {
  const level = (process.env.LOG_LEVEL || 'info').toLowerCase();
  if (level === 'debug' || level === 'info' || level === 'warn' || level === 'error') {
    return level;
  }
  return 'info';
};

const safeMeta = (meta?: LogMeta): LogMeta | undefined => {
  if (!meta) {
    return undefined;
  }

  const prepared: LogMeta = {};

  for (const [key, value] of Object.entries(meta)) {
    if (value instanceof Error) {
      prepared[key] = {
        name: value.name,
        message: value.message,
        stack: value.stack
      };
    } else {
      prepared[key] = value;
    }
  }

  return prepared;
};

const emitLog = (level: LogLevel, message: string, meta?: LogMeta) => {
  if (LOG_LEVEL_WEIGHT[level] < LOG_LEVEL_WEIGHT[getCurrentLogLevel()]) {
    return;
  }

  const preparedMeta = safeMeta(meta);

  const payload = {
    timestamp: new Date().toISOString(),
    level,
    service: process.env.SERVICE_NAME || 'simple-coffee',
    message,
    ...(preparedMeta ? { meta: preparedMeta } : {})
  };

  const line = JSON.stringify(payload);

  if (level === 'error') {
    console.error(line);
    return;
  }

  if (level === 'warn') {
    console.warn(line);
    return;
  }

  console.log(line);
};

export const logger = {
  debug: (message: string, meta?: LogMeta) => emitLog('debug', message, meta),
  info: (message: string, meta?: LogMeta) => emitLog('info', message, meta),
  warn: (message: string, meta?: LogMeta) => emitLog('warn', message, meta),
  error: (message: string, meta?: LogMeta) => emitLog('error', message, meta)
};
