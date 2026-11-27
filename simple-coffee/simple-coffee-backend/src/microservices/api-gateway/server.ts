import { config } from 'dotenv';
import { createServer } from 'http';
import { Server as SocketServer } from 'socket.io';
import app from './app';
import { setupSocketHandlers } from '../../sockets';
import { startSocketRedisRelay } from '../../sockets/redisRelay';
import { setIoInstance } from '../../utils/socketEmitter';
import { connectRedis, disconnectRedis } from '../../infrastructure/redis';
import { logger } from '../../utils/logger';

config({ quiet: true });
process.env.SERVICE_NAME = 'api-gateway';

const port = Number(process.env.GATEWAY_PORT || process.env.PORT || 5000);
const httpServer = createServer(app);
const io = new SocketServer(httpServer, {
  cors: {
    origin: process.env.CLIENT_URL || 'http://localhost:3000',
    methods: ['GET', 'POST']
  }
});

setIoInstance(io);
setupSocketHandlers(io);

let stopRelay: (() => Promise<void>) | null = null;

const startGateway = async () => {
  try {
    await connectRedis();
  } catch (error) {
    logger.warn('gateway_redis_connect_failed', { error });
  }

  try {
    const relay = await startSocketRedisRelay(io);
    stopRelay = relay.stop;
  } catch (error) {
    logger.warn('gateway_socket_relay_start_failed', { error });
  }

  httpServer.listen(port, () => {
    logger.info('service_started', {
      serviceName: 'api-gateway',
      port,
      environment: process.env.NODE_ENV || 'development'
    });
  });
};

void startGateway();

let isShuttingDown = false;

const shutdown = () => {
  if (isShuttingDown) {
    return;
  }

  isShuttingDown = true;
  logger.info('service_shutdown', { serviceName: 'api-gateway' });

  io.close();
  httpServer.close(async () => {
    try {
      if (stopRelay) {
        await stopRelay();
      }
      await disconnectRedis();
    } finally {
      process.exit(0);
    }
  });
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
