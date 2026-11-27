import { Express } from 'express';
import { Server } from 'http';
import { connectMongo, disconnectMongo } from '../../infrastructure/mongo';
import { connectRedis, disconnectRedis } from '../../infrastructure/redis';
import { logger } from '../../utils/logger';

interface StartServiceOptions {
  app: Express;
  serviceName: string;
  port: number;
  useMongo?: boolean;
  useRedis?: boolean;
  onMongoReady?: () => Promise<void> | void;
  onShutdown?: () => Promise<void> | void;
}

export const startService = async ({
  app,
  serviceName,
  port,
  useMongo = true,
  useRedis = false,
  onMongoReady,
  onShutdown
}: StartServiceOptions): Promise<Server> => {
  process.env.SERVICE_NAME = serviceName;

  if (useMongo) {
    await connectMongo();
  }

  if (useMongo && onMongoReady) {
    await onMongoReady();
  }

  if (useRedis) {
    await connectRedis();
  }

  const server = app.listen(port, () => {
    logger.info('service_started', {
      serviceName,
      port,
      environment: process.env.NODE_ENV || 'development'
    });
  });

  let isShuttingDown = false;

  const shutdown = async () => {
    if (isShuttingDown) {
      return;
    }

    isShuttingDown = true;
    logger.info('service_shutdown', { serviceName });

    server.close(async () => {
      try {
        if (useMongo) {
          await disconnectMongo();
        }

        if (useRedis) {
          await disconnectRedis();
        }

        if (onShutdown) {
          await onShutdown();
        }
      } finally {
        process.exit(0);
      }
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  return server;
};
