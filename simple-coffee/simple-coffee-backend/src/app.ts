import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { createServer } from 'http';
import { Server as SocketServer } from 'socket.io';
import { config } from 'dotenv';

import authRoutes from './routes/auth';
import userRoutes from './routes/users';
import coffeeShopRoutes from './routes/coffeeShop';
import shiftRoutes from './routes/shift';
import attendanceRoutes from './routes/attendance';
import vacancyRoutes from './routes/vacancy';
import wishRoutes from './routes/wish';
import statsRoutes from './routes/stats';
import penaltyRoutes from './routes/penalty';
import { errorHandler } from './middleware/errorHandler';
import { authMiddleware } from './middleware/auth';
import { setupSocketHandlers } from './sockets';
import { setIoInstance } from './utils/socketEmitter';
import { connectRedis } from './infrastructure/redis';
import { requestLogger } from './middleware/requestLogger';
import { logger } from './utils/logger';
import { startAttendanceMaintenanceWorker } from './services/attendanceService';
import { setupSwaggerDocs } from './common/swagger';
import { monolithSwagger } from './swagger/monolithSwagger';

config({ quiet: true });
process.env.SERVICE_NAME = process.env.SERVICE_NAME || 'monolith';

const app = express();
const server = createServer(app);

export const io = new SocketServer(server, {
  cors: {
    origin: process.env.CLIENT_URL || 'http://localhost:3000',
    methods: ['GET', 'POST']
  }
});

setIoInstance(io);

app.use(helmet());
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(requestLogger('monolith'));
setupSwaggerDocs(app, monolithSwagger);

const limiter = rateLimit({
  windowMs: 2 * 60 * 1000,
  max: 100
});
app.use(limiter);

void connectRedis().catch((error) => {
  logger.error('redis_connect_failed', { error });
});

startAttendanceMaintenanceWorker();

app.get('/health', (req, res) => {
  res.status(200).json({
    status: 'OK',
    timestamp: new Date().toISOString(),
    environment: process.env.NODE_ENV
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/users', authMiddleware, userRoutes);
app.use('/api/coffee-shops', authMiddleware, coffeeShopRoutes);
app.use('/api/shifts', authMiddleware, shiftRoutes);
app.use('/api/attendance', attendanceRoutes);
app.use('/api/vacancies', authMiddleware, vacancyRoutes);
app.use('/api/wishes', authMiddleware, wishRoutes);
app.use('/api/stats', statsRoutes);
app.use('/api/penalties', penaltyRoutes);

app.use((req, res) => {
  if (req.accepts('json')) {
    return res.status(404).json({
      success: false,
      message: 'API endpoint not found',
      path: req.originalUrl
    });
  }

  return res.status(404).type('txt').send('Not found');
});

app.use(errorHandler);
setupSocketHandlers(io);

export default server;
