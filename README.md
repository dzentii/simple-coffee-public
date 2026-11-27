# Simple Coffee

Веб-приложение для управления сетью кофеен: сотрудниками, расписанием смен,
рабочим временем и кадровыми процессами. Интерфейс на русском языке с отдельными
сценариями для администратора, менеджера, управляющего и бариста.

## Возможности

- Планирование смен и проверка пересечений в расписании.
- Пожелания к графику, заявки на подмену и свободные смены.
- Учёт посещаемости, рабочего времени, ставок и штрафов.
- Управление сотрудниками и кофейнями.
- Статистика и выгрузки в Excel.
- Кадровые страницы: персонал, медицинские осмотры и обучение.
- Интеграции с Moodle, Telegram, VK и Google Apps Script.
- Обновления в реальном времени и документация API через Swagger.

Часть кадровых страниц представлена демонстрационными интерфейсами.
Для внешних интеграций требуется отдельная настройка.

## Технологии

| Часть | Стек |
| --- | --- |
| Интерфейс | Angular 19, TypeScript, Taiga UI, SCSS, SSR |
| Бэкенд | Node.js, Express 5, TypeScript, Joi, JWT |
| Данные | MongoDB, Mongoose, Redis |
| Взаимодействие | REST, Socket.IO, gRPC |
| Инфраструктура | Docker Compose, nginx, GitHub Actions |

Бэкенд поддерживает монолитный и микросервисный режимы. Микросервисная схема
состоит из API gateway и сервисов авторизации, сотрудников, расписания и статистики.

## Структура

Исходный код находится в каталоге [`simple-coffee`](simple-coffee).

```text
Simple-coffee-calendar-main/   # Angular-приложение
simple-coffee-backend/         # API, модели, интеграции и конфигурации Docker
docs/                         # Документация
.github/workflows/            # CI/CD
```

## Разработка

Требуются Node.js 22, npm, MongoDB в режиме replica set и Redis.
Команды ниже выполняются из корня репозитория.

Бэкенд:

```bash
cd simple-coffee/simple-coffee-backend
npm ci
cp .env.production.example .env
```

В `.env` задайте параметры подключения к MongoDB и Redis, собственные значения
ключей и `CLIENT_URL=http://localhost:4200`, `NODE_ENV=development`.

```bash
npm run dev
```

Интерфейс — в отдельном терминале:

```bash
cd simple-coffee/Simple-coffee-calendar-main
npm ci
npm start
```

Приложение доступно на `http://localhost:4200`. Запросы `/api` проксируются на
бэкенд `http://localhost:5000`. Swagger доступен по адресу `http://localhost:5000/docs`.

## Сборка

В каждом из каталогов приложения:

```bash
npm run build
```

Тесты интерфейса (требуется Chrome / Chromium):

```bash
npm test -- --watch=false --browsers=ChromeHeadlessNoSandbox
```

## Документация

- [Микросервисная архитектура](simple-coffee/simple-coffee-backend/MICROSERVICES.md)
- [Развёртывание](simple-coffee/simple-coffee-backend/DEPLOY.md)
- [Настройка CI/CD](simple-coffee/docs/CI_CD_SETUP_RU.md)
- [Интеграция с Moodle](simple-coffee/simple-coffee-backend/MOODLE_SYNC.md)
