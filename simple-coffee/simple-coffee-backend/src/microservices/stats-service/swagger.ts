import {
  healthPath,
  openApiComponents,
  statsPaths,
  statsServiceTags
} from '../../swagger/openapiCatalog';

export const statsServiceSwagger = {
  title: 'Simple Coffee Stats Service',
  description:
    'Документация stats-service: сводная статистика по кофейням/сотрудникам и Excel-выгрузки.',
  version: '1.0.0',
  tags: statsServiceTags,
  components: openApiComponents,
  paths: {
    ...healthPath,
    ...statsPaths
  }
};
