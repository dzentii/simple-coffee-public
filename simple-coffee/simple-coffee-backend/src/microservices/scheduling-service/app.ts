import shiftRoutes from '../../routes/shift';
import attendanceRoutes from '../../routes/attendance';
import vacancyRoutes from '../../routes/vacancy';
import wishRoutes from '../../routes/wish';
import penaltyRoutes from '../../routes/penalty';
import { errorHandler } from '../../middleware/errorHandler';
import { createBaseApp } from '../common/createBaseApp';
import { notFoundHandler } from '../common/notFound';
import internalRoutes from './routes/internal';
import { setupSwaggerDocs } from '../../common/swagger';
import { schedulingServiceSwagger } from './swagger';
import { startAttendanceMaintenanceWorker } from '../../services/attendanceService';

const app = createBaseApp('scheduling-service');

setupSwaggerDocs(app, schedulingServiceSwagger);
startAttendanceMaintenanceWorker();
app.use('/internal/scheduling', internalRoutes);
app.use('/api/shifts', shiftRoutes);
app.use('/api/attendance', attendanceRoutes);
app.use('/api/vacancies', vacancyRoutes);
app.use('/api/wishes', wishRoutes);
app.use('/api/penalties', penaltyRoutes);
app.use(notFoundHandler);
app.use(errorHandler);

export default app;
