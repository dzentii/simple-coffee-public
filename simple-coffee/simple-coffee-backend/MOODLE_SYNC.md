# Moodle Users Sync

## What is implemented

- Periodic sync is started in `identity-service`.
- Scheduler is controlled by env variables.
- Manual sync trigger endpoint is available for testing:
  - `POST /internal/identity/moodle/sync`
  - `GET /internal/identity/moodle/raw-users`
  - `GET /internal/identity/moodle/raw-users-by-field`
  - header: `x-service-token`
- Admin endpoint via API gateway:
  - `POST /api/admin/moodle/sync`
  - `GET /api/admin/moodle/raw-users`
  - `GET /api/admin/moodle/raw-users-by-field`
  - requires JWT with `admin` role
- Trainee account creation (legacy Telegram bot parity):
  - `GET /api/admin/moodle/trainee/coffee-shops` (roles: `admin`, `supervisor`)
  - `POST /api/admin/moodle/trainees` (roles: `admin`, `supervisor`)
  - one-page UI in frontend SPA: `GET /checklists/moodle-trainee-creator`

Sync logic:

- Uses `core_user_get_users` with service token.
- Upsert behavior:
  - create user if not found by `moodleId`/`email`
  - update existing `fullName` and `email`
- Service accounts are skipped:
  - if Moodle custom field `isserviceuser` has checkbox value `1`, user is not synchronized
- Email strategy:
  - use valid email from Moodle payload (`email`/`username`)
  - if Moodle does not return valid email, fallback to `moodle-<userid>@<MOODLE_EMAIL_FALLBACK_DOMAIN>`
- Coffee shop strategy from Moodle customfields:
  - custom field `branch` (configurable) is used as coffee shop name
  - branch value is normalized (trim + collapse spaces + lowercase key)
  - if shop with this normalized name does not exist, it is created automatically
  - creation is idempotent (upsert + unique normalized key), so duplicates are not created on concurrent sync/login
  - if branch value is `Филиал не указан` (configurable), user coffeeShop is set to `null`
  - if branch field is absent, sync uses `MOODLE_SYNC_DEFAULT_COFFEE_SHOP_ID` for new users, and does not change coffeeShop for existing users
- Defaults for created users when Moodle data is missing:
  - `role`, `hourlyRate`, optional `coffeeShop` from env

Login behavior:

- `POST /api/auth/login` authenticates in Moodle and auto-creates local user if needed.
- Moodle auth uses `login` (username) + `password` as the primary flow.
- `email` in login request is kept as temporary legacy fallback for old local email/password auth.
- During login, backend enriches user profile using:
  - `core_webservice_get_site_info`
  - `core_user_get_users_by_field` by `id` (best-effort, for extra `email`/`customfields`)
- Branch mapping rules are applied on login too (same as sync).

## Required env vars

- `MOODLE_SYNC_ENABLED=true`
- `MOODLE_SERVICE_TOKEN_ENCRYPTED=<ivHex:authTagHex:cipherHex>`
- `MOODLE_SERVICE_TOKEN_KEY=<your secret key>`

Optional:

- `MOODLE_SYNC_RUN_ON_START=true`
- `MOODLE_SYNC_INTERVAL_MS=300000`
- `MOODLE_SYNC_CRITERIA_KEY=email`
- `MOODLE_SYNC_CRITERIA_VALUE=%`
- `MOODLE_SYNC_DEFAULT_ROLE=barista`
- `MOODLE_SYNC_DEFAULT_HOURLY_RATE=0`
- `MOODLE_SYNC_DEFAULT_COFFEE_SHOP_ID=<mongoObjectId>`
- `MOODLE_SERVICE_USER_FIELD_SHORTNAME=isserviceuser`
- `MOODLE_EMAIL_FALLBACK_DOMAIN=moodle.local`
- `MOODLE_BRANCH_FIELD_SHORTNAME=branch`
- `MOODLE_BRANCH_NULL_VALUE=Филиал не указан`
- `MOODLE_SYNC_NEW_SHOP_ADDRESS=Адрес не указан`
- `MOODLE_SYNC_NEW_SHOP_PHONE=+7 000 000-00-00`
- `MOODLE_TRAINEE_ROLE_ID=9`
- `MOODLE_TRAINEE_COURSE_IDS=14,15,17,30,26,31,18`
- `MOODLE_TRAINEE_COHORT_ID=8`
- `MOODLE_TRAINEE_LANG=ru`
- `MOODLE_TRAINEE_TIMEZONE=Asia/Yekaterinburg`
- `GOOGLE_TRAINEE_SHEET_ENABLED=false`
- `GOOGLE_TRAINEE_SHEET_WEBAPP_URL=<apps_script_web_app_url>`
- `GOOGLE_TRAINEE_SHEET_TIMEOUT_MS=8000`

Google sheet export is best-effort:

- it runs only when `GOOGLE_TRAINEE_SHEET_ENABLED=true`
- it does not block trainee creation if Apps Script fails
- payload format matches the legacy bot: coffee shop, last name, first name, patronymic

You can override sync criteria per request:

- `criteriaKey=<...>`
- `criteriaValue=<...>`

## Encrypting service token

Do not store raw Moodle token in `.env`.

```bash
npm run encrypt:moodle-token -- --token "<raw_moodle_service_token>" --key "<long_random_secret>"
```

Copy output into `.env`:

- `MOODLE_SERVICE_TOKEN_ENCRYPTED=...`
- `MOODLE_SERVICE_TOKEN_KEY=...`

## Manual test

1. Start services:

```bash
docker compose -f docker-compose.microservices.yml up -d --build
```

2. Trigger sync:

```bash
curl -X POST 'http://localhost:5002/internal/identity/moodle/sync' \
  -H 'x-service-token: internal-dev-token'
```

Sync with custom criteria:

```bash
curl -X POST 'http://localhost:5002/internal/identity/moodle/sync?criteriaKey=department&criteriaValue=Managers' \
  -H 'x-service-token: internal-dev-token'
```

Alternative through API gateway (recommended):

```bash
curl -X POST 'http://localhost:5000/api/admin/moodle/sync' \
  -H 'Authorization: Bearer <admin_access_token>'
```

Get raw Moodle `core_user_get_users` payload (no mapping):

```bash
curl -X GET 'http://localhost:5000/api/admin/moodle/raw-users?criteriaKey=email&criteriaValue=%40company.ru' \
  -H 'Authorization: Bearer <admin_access_token>'
```

Get raw Moodle `core_user_get_users_by_field` payload:

```bash
curl -X GET 'http://localhost:5000/api/admin/moodle/raw-users-by-field?field=email&values=manager%40company.ru,admin%40company.ru' \
  -H 'Authorization: Bearer <admin_access_token>'
```

3. Expected response:

```json
{
  "success": true,
  "data": {
    "totalFetched": 100,
    "created": 20,
    "updated": 3,
    "skipped": 1,
    "skippedServiceUsers": 1
  }
}
```

4. Check logs in `identity-service` for:

- `moodle_sync_scheduler_started`
- `moodle_sync_scheduler_completed`
- `moodle_sync_scheduler_failed`

## Security notes

- Never log raw Moodle service token.
- Rotate token if it is exposed.
- Keep `MOODLE_SERVICE_TOKEN_KEY` only in secret storage / CI secret vault.
- Restrict access to `x-service-token`.

## Notes about Moodle roles

- `core_user_get_users` usually returns user profile fields, not role assignments in Moodle contexts.
- If Moodle does not expose a field that marks `admin/manager`, sync will use your default role (`MOODLE_SYNC_DEFAULT_ROLE`).
- For accurate role mapping, ask Moodle admin to provide one of:
  - custom profile field with role marker
  - separate WebService function that returns role assignments for a user
