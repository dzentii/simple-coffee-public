import {
  healthPath,
  internalSchedulingPaths,
  openApiComponents,
  penaltiesPaths,
  schedulingServiceTags,
  shiftsPaths,
  vacanciesPaths,
  wishesPaths
} from '../../swagger/openapiCatalog';

export const schedulingServiceSwagger = {
  title: 'Simple Coffee Scheduling Service',
  description:
    'Документация scheduling-service: смены, пожелания, штрафы и внутренние endpoint-ы для статистики.',
  version: '1.0.0',
  tags: schedulingServiceTags,
  components: openApiComponents,
  paths: {
    ...healthPath,
    ...shiftsPaths,
    ...vacanciesPaths,
    ...wishesPaths,
    ...penaltiesPaths,
    ...internalSchedulingPaths
  }
};
