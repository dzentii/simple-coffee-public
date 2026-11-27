import { config } from 'dotenv';
import app from './app';
import { startService } from '../common/startService';
import { logger } from '../../utils/logger';
import { startSchedulingGrpcServer } from './grpcServer';
import { startVacancyPublicSyncScheduler } from '../../controllers/vacancyController';
import { startVkVacancySubscriptionBot } from '../../services/vkVacancySubscriberService';
import { syncShiftIndexes } from '../../infrastructure/shiftIndexes';

config({ quiet: true });

const port = Number(process.env.SCHEDULING_SERVICE_PORT || 5003);

void (async () => {
  let grpcServer: Awaited<ReturnType<typeof startSchedulingGrpcServer>> | null = null;
  let vacancyScheduler: ReturnType<typeof startVacancyPublicSyncScheduler> | null = null;
  let vkSubscriptionBot: ReturnType<typeof startVkVacancySubscriptionBot> | null = null;

  try {
    grpcServer = await startSchedulingGrpcServer();

    await startService({
      app,
      serviceName: 'scheduling-service',
      port,
      useRedis: true,
      onMongoReady: syncShiftIndexes,
      onShutdown: async () => {
        vkSubscriptionBot?.stop();
        vacancyScheduler?.stop();
        if (grpcServer) {
          await grpcServer.shutdown();
        }
      }
    });

    vkSubscriptionBot = startVkVacancySubscriptionBot();
    vacancyScheduler = startVacancyPublicSyncScheduler();
  } catch (error) {
    vkSubscriptionBot?.stop();
    vacancyScheduler?.stop();
    if (grpcServer) {
      await grpcServer.shutdown().catch(() => undefined);
    }

    logger.error('scheduling_service_start_failed', { error });
    process.exit(1);
  }
})();
