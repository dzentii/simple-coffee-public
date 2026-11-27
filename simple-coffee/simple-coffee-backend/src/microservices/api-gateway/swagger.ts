import {
  gatewayAdminMoodlePaths,
  gatewayTags,
  healthPath,
  openApiComponents,
  publicApiPaths
} from '../../swagger/openapiCatalog';

export const gatewaySwagger = {
  title: 'Simple Coffee API Gateway',
  description:
    'Публичная документация API через gateway. Для фронтенда используйте именно эти endpoint-ы.',
  version: '1.0.0',
  tags: gatewayTags,
  components: openApiComponents,
  paths: {
    ...healthPath,
    ...publicApiPaths,
    ...gatewayAdminMoodlePaths
  }
};
