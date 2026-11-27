import authRoutes from '../../routes/auth';
import { errorHandler } from '../../middleware/errorHandler';
import { createBaseApp } from '../common/createBaseApp';
import { notFoundHandler } from '../common/notFound';
import { setupSwaggerDocs } from '../../common/swagger';
import { authServiceSwagger } from './swagger';

const app = createBaseApp('auth-service');

setupSwaggerDocs(app, authServiceSwagger);
app.use('/api/auth', authRoutes);
app.use(notFoundHandler);
app.use(errorHandler);

export default app;
