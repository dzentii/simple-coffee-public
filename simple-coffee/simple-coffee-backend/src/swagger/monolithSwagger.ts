import {
  gatewayAdminMoodlePaths,
  gatewayTags,
  healthPath,
  openApiComponents,
  publicApiPaths
} from './openapiCatalog';

export const monolithSwagger = {
  title: 'Simple Coffee API (Monolith)',
  description:
    'Полная документация монолитного API для фронтенда: авторизация, сотрудники, кофейни, смены, пожелания, штрафы и статистика.',
  version: '1.0.0',
  tags: gatewayTags,
  components: openApiComponents,
  paths: {
    ...healthPath,
    ...publicApiPaths,
    ...gatewayAdminMoodlePaths
  }
};
