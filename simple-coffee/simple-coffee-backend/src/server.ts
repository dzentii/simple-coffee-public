import { ensureAdminUser } from './microservices/identity-service/seedAdmin';
import { config } from 'dotenv';
import server from './app';
import { connectMongo, disconnectMongo, getMongoDbName, getMongoUriForLogs } from './infrastructure/mongo';
import { syncShiftIndexes } from './infrastructure/shiftIndexes';
import { syncCoffeeShopEntrepreneurIndexes } from './infrastructure/coffeeShopEntrepreneurIndexes';
import { logger } from './utils/logger';
import { startVacancyPublicSyncScheduler } from './controllers/vacancyController';
import { startProfosmotrSyncScheduler } from './services/profosmotrService';
import { startVkVacancySubscriptionBot } from './services/vkVacancySubscriberService';

config({ quiet: true });
process.env.SERVICE_NAME = process.env.SERVICE_NAME || 'monolith';

const port = Number(process.env.PORT || 5000);
let vacancySchedulerHandle: ReturnType<typeof startVacancyPublicSyncScheduler> | null = null;
let profosmotrSchedulerHandle: ReturnType<typeof startProfosmotrSyncScheduler> | null = null;
let vkSubscriptionBotHandle: ReturnType<typeof startVkVacancySubscriptionBot> | null = null;

const startServer = async () => {
  try {
    await connectMongo();
    await ensureAdminUser();
    logger.info('mongo_connected');
    await syncShiftIndexes();
    await syncCoffeeShopEntrepreneurIndexes();
    vkSubscriptionBotHandle = startVkVacancySubscriptionBot();
    vacancySchedulerHandle = startVacancyPublicSyncScheduler();
    profosmotrSchedulerHandle = startProfosmotrSyncScheduler();

    server.listen(port, () => {
      logger.info('service_started', {
        serviceName: 'monolith',
        port,
        environment: process.env.NODE_ENV || 'development',
        mongoUri: getMongoUriForLogs()
      });
      if (getMongoDbName()) {
        logger.info('mongo_db_name', {
          dbName: getMongoDbName()
        });
      }
    });
  } catch (error) {
    vkSubscriptionBotHandle?.stop();
    vacancySchedulerHandle?.stop();
    profosmotrSchedulerHandle?.stop();
    logger.error('mongo_connection_error', { error });
    process.exit(1);
  }
};

void startServer();

let isShuttingDown = false;

const shutdown = async () => {
  if (isShuttingDown) {
    return;
  }

  isShuttingDown = true;
  vkSubscriptionBotHandle?.stop();
  vacancySchedulerHandle?.stop();
  profosmotrSchedulerHandle?.stop();
  logger.info('service_shutdown', { serviceName: 'monolith' });

  server.close(async () => {
    await disconnectMongo();
    process.exit(0);
  });
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
