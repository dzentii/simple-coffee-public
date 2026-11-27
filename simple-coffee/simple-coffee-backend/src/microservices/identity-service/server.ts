import { config } from 'dotenv';
import app from './app';
import { startService } from '../common/startService';
import { logger } from '../../utils/logger';
import { ensureAdminUser } from './seedAdmin';
import { startIdentityGrpcServer } from './grpcServer';
import { startMoodleUsersSyncScheduler } from '../../services/moodleService';
import { startProfosmotrSyncScheduler } from '../../services/profosmotrService';
import { syncCoffeeShopEntrepreneurIndexes } from '../../infrastructure/coffeeShopEntrepreneurIndexes';

config({ quiet: true });

const port = Number(process.env.IDENTITY_SERVICE_PORT || 5002);

void (async () => {
  let grpcServer: Awaited<ReturnType<typeof startIdentityGrpcServer>> | null = null;
  let moodleSyncScheduler: ReturnType<typeof startMoodleUsersSyncScheduler> | null = null;
  let profosmotrSyncScheduler: ReturnType<typeof startProfosmotrSyncScheduler> | null = null;

  try {
    grpcServer = await startIdentityGrpcServer();

    await startService({
      app,
      serviceName: 'identity-service',
      port,
      useRedis: true,
      onMongoReady: syncCoffeeShopEntrepreneurIndexes,
      onShutdown: async () => {
        if (moodleSyncScheduler) {
          moodleSyncScheduler.stop();
        }

        if (profosmotrSyncScheduler) {
          profosmotrSyncScheduler.stop();
        }

        if (grpcServer) {
          await grpcServer.shutdown();
        }
      }
    });

    moodleSyncScheduler = startMoodleUsersSyncScheduler();
    profosmotrSyncScheduler = startProfosmotrSyncScheduler();
    await ensureAdminUser();
  } catch (error) {
    if (moodleSyncScheduler) {
      moodleSyncScheduler.stop();
    }

    if (profosmotrSyncScheduler) {
      profosmotrSyncScheduler.stop();
    }

    if (grpcServer) {
      await grpcServer.shutdown().catch(() => undefined);
    }

    logger.error('identity_service_start_failed', { error });
    process.exit(1);
  }
})();
