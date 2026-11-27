# Simple Coffee — интерфейс

Angular 19, Taiga UI, SCSS и Angular SSR. Интерфейс для графиков смен, сотрудников,
кофеен, посещаемости и кадровых страниц.

Полная инструкция по запуску, настройке API и архитектуре — в [корневом README](../../README.md).

```bash
npm ci
npm start
```

Dev server доступен на `http://localhost:4200`, запросы `/api` проксируются на
`http://localhost:5000` (см. `proxy.conf.json`).

```bash
npm run build
npm test -- --watch=false --browsers=ChromeHeadlessNoSandbox
```

Тестам требуется Chrome / Chromium. Результат сборки — `dist/my-auth-app`.
Продакшен использует API того же origin через nginx.
