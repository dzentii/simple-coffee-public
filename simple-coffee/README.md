# Simple Coffee

Веб-приложение для управления работой сети кофеен: сотрудники, графики смен,
учёт рабочего времени, подмены и кадровые процессы. Интерфейс на русском языке,
с отдельными сценариями для администратора, менеджера, управляющего и бариста.

## Возможности

- Создание и просмотр расписаний по кофейням и сотрудникам, проверка пересечений смен.
- Пожелания к графику, заявки на подмену и публикация свободных смен.
- Учёт посещаемости, рабочего времени, ставок и штрафов.
- Управление сотрудниками, кофейнями и привязанными предпринимателями.
- Статистика и выгрузки в Excel.
- Кадровые страницы: персонал, медицинские осмотры и обучение.
- Интеграция с Moodle: синхронизация пользователей и создание аккаунтов стажёров.
- Дополнительные интеграции: медицинские осмотры (Profosmotr), Google Apps Script,
  уведомления о вакансиях в Telegram и VK.
- Обновления через Socket.IO, документация API через Swagger / OpenAPI.

Внешние интеграции требуют отдельных учётных данных. В шаблонах они отключены;
рабочие базы, таблицы сотрудников, токены и настройки конкретного сервера не входят
в публичные исходники. Часть кадровых страниц содержит демонстрационные данные
или заготовки интерфейса; наличие страницы не означает завершённую интеграцию.

## Технологии и устройство

| Часть | Технологии |
| --- | --- |
| Интерфейс | Angular 19, TypeScript, Taiga UI, SCSS, Angular SSR |
| API | Node.js, Express 5, TypeScript, Joi, JWT |
| Хранение данных | MongoDB / Mongoose, Redis |
| Взаимодействие | REST, Socket.IO, внутренний gRPC |
| Развёртывание | Docker Compose, nginx, GitHub Actions |

Бэкенд работает в двух режимах: **монолит** или **микросервисы**.
Микросервисная схема включает API gateway, auth, identity, scheduling и stats.
Сервисы identity и scheduling владеют своими базами данных; внутренние запросы
защищены служебным токеном. MongoDB запускается как replica set для транзакций.

```text
.
├── Simple-coffee-calendar-main/   # Angular: интерфейс и SSR
├── simple-coffee-backend/
│   ├── src/                      # API, модели, сервисы, миграции
│   ├── src/microservices/        # Gateway и доменные сервисы
│   ├── docker/                   # MongoDB и nginx
│   └── docker-compose*.yml       # Схемы запуска
├── .github/workflows/            # Проверки сборки и деплой
├── docs/                         # Настройка CI/CD
└── scripts/                      # Экспорт исходников без истории Git
```

## Быстрый запуск через Docker

Требуются Docker Engine и плагин `docker compose`. Команды выполняются из корня
репозитория, затем из каталога бэкенда. Для первого знакомства удобен монолит.

```bash
cd simple-coffee-backend
cp .env.production.example .env.production
```

Перед запуском отредактируйте `.env.production`:

- Задайте `MONGO_ROOT_PASSWORD` и тот же пароль в `MONGODB_URI`. Для URI используйте
  пароль из безопасных для URL символов, например случайную шестнадцатеричную строку.
- Задайте разные случайные значения `JWT_SECRET`, `JWT_REFRESH_SECRET` и
  `PERSONAL_DATA_ENCRYPTION_KEY`. Для генерации каждого значения можно выполнить
  `openssl rand -hex 32`.
- Для локального интерфейса укажите `CLIENT_URL=http://localhost:8080`.
- Настройте первого администратора по инструкции ниже.

```bash
docker compose --env-file .env.production \
  -f docker-compose.monolith.prod.yml \
  -f docker-compose.frontend.monolith.prod.yml up -d --build
```

Интерфейс: <http://localhost:8080>. Проверка API: <http://localhost:5000/health>.
Swagger: <http://localhost:5000/docs>, OpenAPI: `/docs/openapi.json`.

Ключ replica set MongoDB создаётся при первом запуске и хранится в отдельном
Docker volume `mongo_config`. Для существующей установки сохраните прежний ключ
и согласуйте его замену на всех узлах replica set. Изменения bootstrap не меняют
пароли существующих пользователей. Не удаляйте volumes с рабочими данными.

### Первый администратор

Общего пароля администратора нет. Создание учётной записи нужно включить явно:

```dotenv
SEED_ADMIN_ON_START=true
SEED_ADMIN_EMAIL=admin@example.com
SEED_ADMIN_FULL_NAME=Администратор
SEED_ADMIN_PASSWORD_HASH='<bcrypt-хеш вашего пароля>'
```

Сгенерируйте bcrypt-хеш локально после `npm ci` в каталоге бэкенда. Эта команда
запрашивает пароль без отображения ввода и не помещает его в историю оболочки:

```bash
read -rs -p 'Пароль администратора: ' ADMIN_PASSWORD
printf '\n'
printf '%s' "$ADMIN_PASSWORD" | node -e 'let s="";process.stdin.on("data",c=>s+=c);process.stdin.on("end",()=>console.log(require("bcryptjs").hashSync(s,12)))'
unset ADMIN_PASSWORD
```

Вставьте результат в env-файл **в одинарных кавычках**, чтобы Compose сохранил
символы `$`. После первого успешного запуска верните `SEED_ADMIN_ON_START=false`
и пересоздайте контейнер приложения. Bootstrap поддерживается монолитом и
identity-service; он создаёт администратора только при отсутствии такого email.

### Микросервисы

Используйте `.env.microservices.production.example` вместо монолитного шаблона.
Дополнительно задайте случайный `INTERNAL_SERVICE_TOKEN`, остальные секреты и
параметры администратора по инструкции выше.

```bash
cp .env.microservices.production.example .env.microservices.production
# Заполните .env.microservices.production перед запуском.
docker compose --env-file .env.microservices.production \
  -f docker-compose.microservices.prod.yml \
  -f docker-compose.frontend.microservices.prod.yml up -d --build
```

Подробнее: [архитектура микросервисов](simple-coffee-backend/MICROSERVICES.md),
[развёртывание и откат](simple-coffee-backend/DEPLOY.md),
[настройка CI/CD](docs/CI_CD_SETUP_RU.md),
[синхронизация Moodle](simple-coffee-backend/MOODLE_SYNC.md).

## Локальная разработка

Для npm-команд используйте Node.js 22 и npm; CI проверяет сборку на Node.js 22.
MongoDB должна работать как replica set, Redis должен быть доступен приложению.
Docker-схемы разработки содержат демонстрационные пароли и предназначены для
изолированной локальной среды.

Установите зависимости и запустите бэкенд с локальным `.env`:

```bash
cd simple-coffee-backend
npm ci
cp .env.production.example .env
# Задайте секреты, NODE_ENV=development, CLIENT_URL=http://localhost:4200,
# MONGODB_URI и REDIS_URL с адресами ваших локальных MongoDB и Redis.
npm run dev
```

В другом терминале запустите интерфейс:

```bash
cd Simple-coffee-calendar-main
npm ci
npm start
```

Откройте <http://localhost:4200>. Angular dev server перенаправляет `/api` на
`http://localhost:5000`; URL API в development-конфигурации — `/api`.
Ссылка на платформу обучения задаётся в `legacy-layout.component.ts`, а адрес
Moodle для бэкенда — через `MOODLE_BASE_URL`.

## Сборка и проверки

```bash
cd simple-coffee-backend
npm run build

cd ../Simple-coffee-calendar-main
npm run build
npm test -- --watch=false --browsers=ChromeHeadlessNoSandbox
```

Для фронтенд-тестов нужен Chrome / Chromium (`CHROME_BIN`, если браузер не найден
автоматически). Полноценный набор тестов бэкенда пока не настроен: `npm test`
содержит стандартную заглушку. CI собирает обе части и запускает тесты интерфейса.

## Данные и внешние интеграции

Секреты хранятся в локальных env-файлах или GitHub Secrets. Домены `example.com`,
email и контакты в примерах — демонстрационные. Настройте свои адреса и идентификаторы
курсов Moodle. Для Moodle service token предусмотрено шифрование:
`npm run encrypt:moodle-token` (см. документацию интеграции).

`PERSONAL_DATA_ENCRYPTION_KEY` используется для шифрования персональных полей:
сохраните его отдельно от базы и не меняйте без процедуры миграции. Скрипты
`import:excel:*`, `migrate:personal-data:*` и другие команды обслуживания доступны
в `simple-coffee-backend/package.json`. Сначала выполняйте режим `dry`, проверяйте
результат и только затем применяйте изменения к своей базе. Импортируемые таблицы
и выгрузки исключены из Git и Docker build context.

## Публикация исходников

**Старую историю этого репозитория нельзя публиковать вместе с очищенными файлами:**
в ней остаются удалённые учётные данные, персональные данные и метаданные авторов.
Обычный коммит с удалением файлов не очищает предыдущие коммиты.

Создайте архив текущих исходников без `.git` и игнорируемых файлов:

```bash
python3 scripts/export-public-source.py ../simple-coffee-public.tar.gz
```

Распакуйте архив в новый каталог и создайте **новый** репозиторий через `git init`.
Перед первым коммитом задайте желаемые публичные `user.name` и `user.email`.
Не переносите ветки, теги и `.git` из исходного клона. Если сохраняете старую
историю, её потребуется отдельно очистить перед публикацией. Замените ранее
использовавшиеся раскрытые ключи и пароли в работающих системах; удаление из Git
не отзывает их.

Отдельный файл лицензии пока отсутствует. Перед распространением выберите лицензию
с учётом прав на исходный код, название проекта и графические материалы.
