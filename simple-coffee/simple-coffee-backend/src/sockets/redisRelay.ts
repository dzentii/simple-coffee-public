import { Server as SocketServer } from 'socket.io';
import { createClient, RedisClientType } from 'redis';
import { logger } from '../utils/logger';

const DEFAULT_REDIS_URL = 'redis://localhost:6379';
const SOCKET_EVENTS_CHANNEL = process.env.SOCKET_EVENTS_CHANNEL || 'socket:events';
const redisUrl = process.env.REDIS_URL || DEFAULT_REDIS_URL;

interface SocketRelayEvent {
  room?: unknown;
  event?: unknown;
  payload?: unknown;
}

const isSocketRelayEvent = (value: SocketRelayEvent): value is {
  room: string;
  event: string;
  payload: unknown;
} => {
  return (
    typeof value.room === 'string' &&
    value.room.length > 0 &&
    typeof value.event === 'string' &&
    value.event.length > 0
  );
};

export interface SocketRelayHandle {
  stop: () => Promise<void>;
}

export const startSocketRedisRelay = async (io: SocketServer): Promise<SocketRelayHandle> => {
  const subscriber: RedisClientType = createClient({ url: redisUrl });

  subscriber.on('error', (error) => {
    logger.error('socket_relay_redis_error', { error });
  });

  await subscriber.connect();

  await subscriber.subscribe(SOCKET_EVENTS_CHANNEL, (message: string) => {
    try {
      const parsed = JSON.parse(message) as SocketRelayEvent;

      if (!isSocketRelayEvent(parsed)) {
        logger.warn('socket_relay_invalid_event_payload', {
          channel: SOCKET_EVENTS_CHANNEL
        });
        return;
      }

      io.to(parsed.room).emit(parsed.event, parsed.payload);
    } catch (error) {
      logger.warn('socket_relay_message_parse_failed', {
        channel: SOCKET_EVENTS_CHANNEL,
        error
      });
    }
  });

  logger.info('socket_relay_started', {
    channel: SOCKET_EVENTS_CHANNEL
  });

  return {
    stop: async () => {
      try {
        await subscriber.unsubscribe(SOCKET_EVENTS_CHANNEL);
      } finally {
        if (subscriber.isOpen) {
          await subscriber.quit();
        }
        logger.info('socket_relay_stopped', {
          channel: SOCKET_EVENTS_CHANNEL
        });
      }
    }
  };
};
