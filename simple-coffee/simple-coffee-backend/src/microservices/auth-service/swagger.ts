import {
  authPaths,
  authServiceTags,
  healthPath,
  openApiComponents
} from '../../swagger/openapiCatalog';

export const authServiceSwagger = {
  title: 'Simple Coffee Auth Service',
  description:
    'Документация auth-service: вход, обновление токена, выход и профиль текущего пользователя.',
  version: '1.0.0',
  tags: authServiceTags,
  components: openApiComponents,
  paths: {
    ...healthPath,
    ...authPaths
  }
};
