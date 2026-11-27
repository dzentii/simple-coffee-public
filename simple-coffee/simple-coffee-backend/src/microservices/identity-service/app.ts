import userRoutes from '../../routes/users';
import coffeeShopRoutes from '../../routes/coffeeShop';
import { authMiddleware } from '../../middleware/auth';
import { errorHandler } from '../../middleware/errorHandler';
import { createBaseApp } from '../common/createBaseApp';
import { notFoundHandler } from '../common/notFound';
import internalRoutes from './routes/internal';
import { setupSwaggerDocs } from '../../common/swagger';
import { identityServiceSwagger } from './swagger';

const app = createBaseApp('identity-service');

setupSwaggerDocs(app, identityServiceSwagger);
app.use('/internal/identity', internalRoutes);
app.use('/api/users', authMiddleware, userRoutes);
app.use('/api/coffee-shops', authMiddleware, coffeeShopRoutes);
app.use(notFoundHandler);
app.use(errorHandler);

export default app;
