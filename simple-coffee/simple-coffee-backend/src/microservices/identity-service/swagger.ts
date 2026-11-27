import {
  coffeeShopsPaths,
  healthPath,
  identityServiceTags,
  internalIdentityPaths,
  openApiComponents,
  usersPaths
} from '../../swagger/openapiCatalog';

export const identityServiceSwagger = {
  title: 'Simple Coffee Identity Service',
  description:
    'Документация identity-service: управление пользователями и кофейнями, а также внутренние служебные endpoint-ы.',
  version: '1.0.0',
  tags: identityServiceTags,
  components: openApiComponents,
  paths: {
    ...healthPath,
    ...usersPaths,
    ...coffeeShopsPaths,
    ...internalIdentityPaths
  }
};
