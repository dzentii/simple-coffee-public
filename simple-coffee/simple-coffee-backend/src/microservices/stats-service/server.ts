import { config } from 'dotenv';
import app from './app';
import { startService } from '../common/startService';

config({ quiet: true });

const port = Number(process.env.STATS_SERVICE_PORT || 5004);

void startService({
  app,
  serviceName: 'stats-service',
  port,
  useMongo: false,
  useRedis: true
});
