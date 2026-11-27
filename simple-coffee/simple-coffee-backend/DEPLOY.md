# Deployment Guide

## Prerequisites

- Docker Engine
- Docker Compose plugin (`docker compose`)

## Domain and SSL for `app.example.com`

For the production site on `app.example.com`, use the following setup:

- Replace `app.example.com` with your own domain and configure its DNS records.
- In `.env.microservices.production` and `.env.production`, set:
  - `CLIENT_URL=https://app.example.com`
  - `WEB_EXTERNAL_PORT=8080`
- In the frontend production environment, use:
  - `apiUrl: '/api'`

Recommended host nginx layout:

- nginx on the server listens on `80` and `443`
- nginx terminates SSL with Let's Encrypt
- nginx proxies traffic to Docker web on `http://127.0.0.1:8080`
- Docker web keeps routing `/api/`, `/socket.io/`, and `/` to the app containers

## Automation scripts

The backend directory contains:

- `deploy.sh` - deploy with compose validation and image backup (backend + frontend by default)
- `rollback.sh` - rollback to the latest (or selected) backup without rebuild

Make scripts executable once:

```bash
chmod +x deploy.sh rollback.sh
```

Microservices deploy:

```bash
./deploy.sh --mode microservices
```

Microservices deploy (backend only):

```bash
./deploy.sh --mode microservices --skip-frontend
```

Personal data migration for existing MongoDB documents:

```bash
npm run migrate:personal-data:dry -- --env-file .env.microservices.production
npm run migrate:personal-data -- --env-file .env.microservices.production
```

Use the dry-run first, review the summary, and only then apply the migration. The encryption key in `PERSONAL_DATA_ENCRYPTION_KEY` must stay stable for the lifetime of the database.

The trainee creator now lives inside the frontend SPA route `/checklists/moodle-trainee-creator`. No separate `/admin` proxy is needed anymore.

VK vacancy delivery:

```bash
VK_VACANCY_POSTING_ENABLED=true
VK_VACANCY_ACCESS_TOKEN=<vk community token>
VK_VACANCY_CHAT_PEER_ID=2000000001
VK_VACANCY_GROUP_ID=123456789
VK_VACANCY_DELIVERY_MODE=subscribers
```

The chat peer id can be taken from the VK conversation link. `VK_VACANCY_GROUP_ID` is the numeric community id used for the community-messages bot.
`VK_VACANCY_DELIVERY_MODE=chat` sends vacancy posts to the chat, and `subscribers` sends them to users who pressed subscribe in the community messages. For `subscribers`, make sure community messages and Long Poll API are enabled in VK community settings.

Rollback to latest backup:

```bash
./rollback.sh --mode microservices
```

List available backup ids:

```bash
./rollback.sh --mode microservices --list
```

Rollback to a specific backup id:

```bash
./rollback.sh --mode microservices --backup-id <timestamp>
```

Backups are stored in:

```text
.deploy/backups/<mode>/
```

## Option 1: Monolith

1. Create production env file:

```bash
cp .env.production.example .env.production
```

2. Edit `.env.production`, set strong secrets and configure administrator bootstrap as described in the root README.
3. For deployment by domain, set:
   - `CLIENT_URL=https://app.example.com`
   - `WEB_EXTERNAL_PORT=8080`
4. If you are still deploying only by IP, the old values will work, but the domain + SSL setup is recommended.

5. Build and run (backend + frontend + nginx):

```bash
docker compose --env-file .env.production -f docker-compose.monolith.prod.yml -f docker-compose.frontend.monolith.prod.yml up -d --build
```

6. Check status:

```bash
docker compose -f docker-compose.monolith.prod.yml -f docker-compose.frontend.monolith.prod.yml ps
docker compose -f docker-compose.monolith.prod.yml -f docker-compose.frontend.monolith.prod.yml logs -f app
docker compose -f docker-compose.monolith.prod.yml -f docker-compose.frontend.monolith.prod.yml logs -f web
```

7. Endpoints:

```text
Site: https://app.example.com
API health (via nginx): https://app.example.com/api/health
API direct (optional): http://<server-ip>:5000/health
```

### Host nginx + Let's Encrypt

Do this in two phases so nginx can start before the certificate exists.

#### Phase 1. Create the HTTP config only

Create `/etc/nginx/sites-available/app.example.com` on the server with:

```nginx
server {
    listen 80;
    server_name app.example.com www.app.example.com;

    location /.well-known/acme-challenge/ {
        root /var/www/certbot;
    }

    return 301 https://app.example.com$request_uri;
}
```

Enable it and make sure nginx starts:

```bash
sudo ln -s /etc/nginx/sites-available/app.example.com /etc/nginx/sites-enabled/app.example.com
sudo nginx -t
sudo systemctl reload nginx
```

Issue the certificate:

```bash
sudo certbot certonly --webroot -w /var/www/certbot -d app.example.com -d www.app.example.com
```

#### Phase 2. Add HTTPS proxying

After the certificate exists, extend the same file with:

```nginx
server {
    listen 443 ssl http2;
    server_name www.app.example.com;

    ssl_certificate /etc/letsencrypt/live/app.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/app.example.com/privkey.pem;

    return 301 https://app.example.com$request_uri;
}

server {
    listen 443 ssl http2;
    server_name app.example.com;

    ssl_certificate /etc/letsencrypt/live/app.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/app.example.com/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
    }
}
```

Then reload nginx:

```bash
sudo nginx -t
sudo systemctl reload nginx
```

## Option 2: Microservices

1. Create production env file:

```bash
cp .env.microservices.production.example .env.microservices.production
```

2. Edit `.env.microservices.production`, set strong secrets and configure administrator bootstrap as described in the root README.
3. For deployment by domain, set:
   - `CLIENT_URL=https://app.example.com`
   - `WEB_EXTERNAL_PORT=8080`
4. If you are still deploying only by IP, the old values will work, but the domain + SSL setup is recommended.

5. Build and run (backend + frontend + nginx):

```bash
docker compose --env-file .env.microservices.production -f docker-compose.microservices.prod.yml -f docker-compose.frontend.microservices.prod.yml up -d --build
```

6. Check status:

```bash
docker compose -f docker-compose.microservices.prod.yml -f docker-compose.frontend.microservices.prod.yml ps
docker compose -f docker-compose.microservices.prod.yml -f docker-compose.frontend.microservices.prod.yml logs -f api-gateway
docker compose -f docker-compose.microservices.prod.yml -f docker-compose.frontend.microservices.prod.yml logs -f web
```

7. Endpoints:

```text
Site: https://app.example.com
API health (via nginx): https://app.example.com/api/health
API direct (optional): http://<server-ip>:5000/health
```

## Stop / Restart

Monolith:

```bash
docker compose -f docker-compose.monolith.prod.yml -f docker-compose.frontend.monolith.prod.yml down
docker compose --env-file .env.production -f docker-compose.monolith.prod.yml -f docker-compose.frontend.monolith.prod.yml up -d --build
```

Microservices:

```bash
docker compose -f docker-compose.microservices.prod.yml -f docker-compose.frontend.microservices.prod.yml down
docker compose --env-file .env.microservices.production -f docker-compose.microservices.prod.yml -f docker-compose.frontend.microservices.prod.yml up -d --build
```
