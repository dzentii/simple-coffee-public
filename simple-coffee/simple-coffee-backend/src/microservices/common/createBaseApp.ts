import express, { Express } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { requestLogger } from '../../middleware/requestLogger';

export const createBaseApp = (serviceName: string): Express => {
  process.env.SERVICE_NAME = serviceName;

  const app = express();

  app.use(helmet());
  app.use(cors());
  app.use(express.json({ limit: '10mb' }));
  app.use(requestLogger(serviceName));

  const limiter = rateLimit({
    windowMs: 2 * 60 * 1000,
    max: 200
  });

  app.use(limiter);

  app.get('/health', (req, res) => {
    res.status(200).json({
      status: 'OK',
      service: serviceName,
      timestamp: new Date().toISOString(),
      environment: process.env.NODE_ENV
    });
  });

  return app;
};
