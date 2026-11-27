# CI/CD для `simple-coffee` (пошагово)

Этот документ объясняет настройку с нуля.

## Что уже добавлено в репозиторий

- CI workflow: `.github/workflows/ci.yml`
- CD workflow: `.github/workflows/deploy.yml`

Логика:

- `CI` запускается на `push` и `pull_request` в `main`.
- `Deploy` запускается:
  - автоматически только после успешного `CI` на `main`,
  - вручную из GitHub Actions (`workflow_dispatch`).
- Деплой выполняется через SSH на ваш сервер и запускает `simple-coffee-backend/deploy.sh`.

## Как работает CI

### Backend

- установка зависимостей (`npm ci`, если есть lock-файл, иначе `npm install`);
- `npm run build`;
- `npm test` запускается только если тесты реально настроены.

### Frontend

- установка зависимостей;
- `npm run build`;
- headless тесты через Chrome (`xvfb-run ... npm test -- --watch=false --browsers=ChromeHeadless`).

## Как работает CD

1. GitHub Actions подключается по SSH к серверу.
2. Загружает папки `simple-coffee-backend` и `Simple-coffee-calendar-main` на сервер.
3. Создает продовый env-файл из GitHub Secret:
   - `ENV_MICROSERVICES_PRODUCTION` для режима `microservices`,
   - `ENV_MONOLITH_PRODUCTION` для режима `monolith`.
4. Запускает `./deploy.sh --mode ...`.

## 1) Подготовка сервера

Нужен Linux-сервер (VPS) с Docker.

### Установите Docker + compose plugin

Следуйте официальной инструкции Docker для вашей ОС.

Проверьте:

```bash
docker --version
docker compose version
```

### Создайте директорию проекта

```bash
sudo mkdir -p /opt/simple-coffee
sudo chown -R $USER:$USER /opt/simple-coffee
```

`/opt/simple-coffee` мы используем как пример пути для `SERVER_APP_PATH`.

## 2) Подготовка SSH-ключа для GitHub Actions

На локальной машине (или там, где вам удобно):

```bash
ssh-keygen -t ed25519 -C "github-actions-deploy" -f ./github_actions_deploy_key
```

Получите 2 файла:

- `github_actions_deploy_key` (приватный ключ)
- `github_actions_deploy_key.pub` (публичный ключ)

### Добавьте публичный ключ на сервер

Содержимое `github_actions_deploy_key.pub` добавьте в:

```bash
~/.ssh/authorized_keys
```

Права:

```bash
chmod 700 ~/.ssh
chmod 600 ~/.ssh/authorized_keys
```

## 3) Настройка Secrets в GitHub

Откройте:

- `Repo -> Settings -> Secrets and variables -> Actions -> New repository secret`

Создайте секреты:

1. `SERVER_HOST`
Пример: `203.0.113.10`

2. `SERVER_USER`
Пример: `ubuntu` или ваш Linux user

3. `SERVER_SSH_KEY`
Вставьте содержимое файла `github_actions_deploy_key` (полностью, с `BEGIN/END`).

4. `SERVER_APP_PATH`
Пример: `/opt/simple-coffee`

5. `SERVER_PORT` (опционально)
Пример: `22` (если не указать, workflow сам использует `22`).

6. `ENV_MICROSERVICES_PRODUCTION`
Полный текст вашего `.env.microservices.production` (многострочно).

7. `ENV_MONOLITH_PRODUCTION` (опционально, если будете деплоить `monolith`)
Полный текст `.env.production`.

## 4) Как подготовить `ENV_MICROSERVICES_PRODUCTION`

Локально откройте шаблон:

- `simple-coffee-backend/.env.microservices.production.example`

Скопируйте значения в рабочий `.env.microservices.production`, заполните реальные секреты, затем этот итоговый текст вставьте в GitHub Secret `ENV_MICROSERVICES_PRODUCTION`.

Важно:

- не коммитьте реальный `.env`;
- используйте длинные уникальные значения для `JWT_SECRET`, `JWT_REFRESH_SECRET`, `INTERNAL_SERVICE_TOKEN`, `PERSONAL_DATA_ENCRYPTION_KEY`, `MONGO_ROOT_PASSWORD`.

## 5) Environment protection (очень рекомендую)

Чтобы не было случайного деплоя:

1. Откройте `Repo -> Settings -> Environments`.
2. Создайте environment `production`.
3. Включите `Required reviewers` (например, себя).

Workflow `Deploy` уже использует `environment: production`.

## 6) Первый запуск

### Проверка CI

1. Сделайте коммит и пуш.
2. Откройте вкладку `Actions`.
3. Убедитесь, что workflow `CI` зеленый.

### Ручной запуск деплоя

1. `Actions -> Deploy -> Run workflow`.
2. Выберите:
   - `deploy_mode`: `microservices`
   - `deploy_frontend`: `true` (или `false`, если только backend)
3. Нажмите `Run workflow`.

После завершения проверьте сервисы на сервере:

```bash
cd /opt/simple-coffee/simple-coffee-backend
docker compose --env-file .env.microservices.production -f docker-compose.microservices.prod.yml ps
```

## 7) Автоматический деплой

После настройки pipeline работает так:

1. `push` в `main` -> запускается `CI`;
2. если `CI` зеленый -> автоматически запускается `Deploy`.

Рекомендация:

- включить branch protection для `main`,
- запретить прямые push в `main`,
- требовать успешный `CI` перед merge.

## 8) Откат (rollback)

Скрипт уже есть: `simple-coffee-backend/rollback.sh`.

На сервере:

```bash
cd /opt/simple-coffee/simple-coffee-backend
./rollback.sh --mode microservices --list
./rollback.sh --mode microservices --backup-id <timestamp>
```

## 9) Частые проблемы

1. `Missing required secret ...`
Проверьте, что все секреты созданы и без пустых значений.

2. `Permission denied (publickey)`
Неверный `SERVER_SSH_KEY` или публичный ключ не добавлен в `authorized_keys`.

3. `Docker CLI is not installed`
На сервере не установлен Docker/compose plugin.

4. Ошибки env вида `Set JWT_SECRET in env file`
Неполный `ENV_MICROSERVICES_PRODUCTION` в GitHub Secrets.

5. Frontend тесты падают в CI
Можно временно закомментировать тестовый шаг в `ci.yml`, но лучше исправить тесты и оставить их обязательными.

## 10) Что улучшить дальше

- Добавить lock-файлы (`package-lock.json`) в backend и frontend.
- Добавить реальные backend-тесты (сейчас тесты не настроены).
- Добавить staging окружение (`develop` -> staging deploy).
- Перейти к image-based деплою (GHCR + immutable tags) для еще более предсказуемых релизов.
