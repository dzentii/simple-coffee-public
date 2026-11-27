import { config } from 'dotenv';
import app from './app';
import { startService } from '../common/startService';

config({ quiet: true });

const port = Number(process.env.AUTH_SERVICE_PORT || 5001);

void startService({
  app,
  serviceName: 'auth-service',
  port,
  useMongo: true,
  useRedis: true
});
