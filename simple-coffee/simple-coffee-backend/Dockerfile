FROM node:20-alpine AS deps

WORKDIR /app
COPY package*.json ./

# Support projects with and without package-lock.json.
ENV NPM_CONFIG_UPDATE_NOTIFIER=false \
    NPM_CONFIG_FUND=false \
    NPM_CONFIG_AUDIT=false \
    NPM_CONFIG_FETCH_RETRIES=5 \
    NPM_CONFIG_FETCH_RETRY_MINTIMEOUT=20000 \
    NPM_CONFIG_FETCH_RETRY_MAXTIMEOUT=120000 \
    NPM_CONFIG_NETWORK_TIMEOUT=600000

RUN if [ -f package-lock.json ]; then \
      for attempt in 1 2 3; do \
        npm ci --no-audit --no-fund --prefer-offline --progress=false && break; \
        if [ "$attempt" -eq 3 ]; then exit 1; fi; \
        sleep $((attempt * 10)); \
      done; \
    else \
      for attempt in 1 2 3; do \
        npm install --no-audit --no-fund --prefer-offline --progress=false && break; \
        if [ "$attempt" -eq 3 ]; then exit 1; fi; \
        sleep $((attempt * 10)); \
      done; \
    fi

FROM node:20-alpine AS builder

WORKDIR /app
COPY package*.json ./
COPY tsconfig.json ./
COPY --from=deps /app/node_modules ./node_modules
COPY src ./src

RUN npm run build

FROM node:20-alpine AS runner

ENV NODE_ENV=production
WORKDIR /app

COPY package*.json ./
COPY --from=deps /app/node_modules ./node_modules
RUN npm prune --omit=dev

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/src/grpc/proto ./dist/grpc/proto

USER node
EXPOSE 5000

CMD ["node", "dist/server.js"]
