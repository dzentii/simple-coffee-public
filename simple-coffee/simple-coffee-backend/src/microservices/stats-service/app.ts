import { errorHandler } from '../../middleware/errorHandler';
import { createBaseApp } from '../common/createBaseApp';
import { notFoundHandler } from '../common/notFound';
import statsRoutes from './routes/stats';
import { setupSwaggerDocs } from '../../common/swagger';
import { statsServiceSwagger } from './swagger';

const app = createBaseApp('stats-service');

setupSwaggerDocs(app, statsServiceSwagger);
app.use('/api/stats', statsRoutes);
app.use(notFoundHandler);
app.use(errorHandler);

export default app;
