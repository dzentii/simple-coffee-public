import { createClient, RedisClientType } from 'redis';
import { logger } from '../utils/logger';

const DEFAULT_REDIS_URL = 'redis://localhost:6379';
const redisUrl = process.env.REDIS_URL || DEFAULT_REDIS_URL;

export const redisClient: RedisClientType = createClient({
  url: redisUrl
});

let eventsBound = false;

const bindClientEvents = () => {
  if (eventsBound) {
    return;
  }

  redisClient.on('error', (error) => {
    logger.error('redis_client_error', { error });
  });

  eventsBound = true;
};

export const connectRedis = async (): Promise<void> => {
  bindClientEvents();

  if (redisClient.isOpen) {
    return;
  }

  await redisClient.connect();
  logger.info('redis_connected');
};

export const disconnectRedis = async (): Promise<void> => {
  if (!redisClient.isOpen) {
    return;
  }

  await redisClient.quit();
};
