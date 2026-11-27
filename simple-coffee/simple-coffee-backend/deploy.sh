#!/usr/bin/env bash
set -Eeuo pipefail

MODE="microservices"
SKIP_BACKUP=0
NO_BUILD=0
SHOW_LOGS=1
DEPLOY_FRONTEND=1
WAIT_TIMEOUT_SECONDS=1200
WAIT_INTERVAL_SECONDS=5
BUILD_TIMEOUT_SECONDS=1200
UP_TIMEOUT_SECONDS=1200
STACK_STOPPED=0

COMPOSE_FILE=""
ENV_FILE=""
ENV_EXAMPLE=""
PRIMARY_SERVICE=""
FRONTEND_COMPOSE_FILE=""
FRONTEND_DIR="../Simple-coffee-calendar-main"
FRONTEND_IMAGE_ARCHIVE="../frontend-image.tar.gz"

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

log() {
  printf '[deploy] %s\n' "$*"
}

die() {
  printf '[deploy] ERROR: %s\n' "$*" >&2
  exit 1
}

cleanup_failed_deploy() {
  local exit_code="$1"
  if [[ "$exit_code" -eq 0 ]]; then
    return 0
  fi

  log "Deployment failed; cleaning up compose project and build cache..."
  if [[ "${STACK_STOPPED:-0}" -eq 1 ]] && declare -p COMPOSE_ARGS >/dev/null 2>&1; then
    docker compose "${COMPOSE_ARGS[@]}" down --remove-orphans --timeout 30 >/dev/null 2>&1 || true
  fi
  docker container prune -f >/dev/null 2>&1 || true
  docker image prune -af >/dev/null 2>&1 || true
  docker buildx prune -af >/dev/null 2>&1 || true
  docker builder prune -af >/dev/null 2>&1 || true
}

usage() {
  cat <<'EOF'
Usage: ./deploy.sh [options]

Options:
  --mode <microservices|monolith>  Deploy target (default: microservices)
  --skip-backup                    Skip backup of current running images
  --skip-frontend                  Deploy backend only
  --no-build                       Recreate stack without image rebuild
  --no-logs                        Skip final log tail
  -h, --help                       Show this help

Examples:
  ./deploy.sh
  ./deploy.sh --mode microservices
  ./deploy.sh --mode microservices --skip-frontend
  ./deploy.sh --mode monolith --no-build
EOF
}

strip_quotes() {
  local value="$1"
  if [[ "$value" =~ ^\".*\"$ ]]; then
    value="${value:1:${#value}-2}"
  elif [[ "$value" =~ ^\'.*\'$ ]]; then
    value="${value:1:${#value}-2}"
  fi
  printf '%s' "$value"
}

read_env_var() {
  local key="$1"
  local line
  line="$(grep -E "^[[:space:]]*${key}=" "$ENV_FILE" | tail -n 1 || true)"
  line="${line#*=}"
  line="${line%$'\r'}"
  printf '%s' "$line"
}

set_mode_paths() {
  case "$MODE" in
    microservices)
      COMPOSE_FILE="docker-compose.microservices.prod.yml"
      FRONTEND_COMPOSE_FILE="docker-compose.frontend.microservices.prod.yml"
      ENV_FILE=".env.microservices.production"
      ENV_EXAMPLE=".env.microservices.production.example"
      PRIMARY_SERVICE="api-gateway"
      ;;
    monolith)
      COMPOSE_FILE="docker-compose.monolith.prod.yml"
      FRONTEND_COMPOSE_FILE="docker-compose.frontend.monolith.prod.yml"
      ENV_FILE=".env.production"
      ENV_EXAMPLE=".env.production.example"
      PRIMARY_SERVICE="app"
      ;;
    *)
      die "Unsupported mode: $MODE. Use 'microservices' or 'monolith'."
      ;;
  esac
}

validate_required_env() {
  local required=()
  case "$MODE" in
    microservices)
      required=(MONGO_ROOT_PASSWORD MONGODB_URI INTERNAL_SERVICE_TOKEN JWT_SECRET JWT_REFRESH_SECRET)
      ;;
    monolith)
      required=(MONGO_ROOT_PASSWORD MONGODB_URI JWT_SECRET JWT_REFRESH_SECRET)
      ;;
  esac

  local key value
  for key in "${required[@]}"; do
    value="$(strip_quotes "$(read_env_var "$key")")"
    [[ -n "$value" ]] || die "Env var '$key' is empty or missing in $ENV_FILE"
    if [[ "$value" == *"change-this"* ]]; then
      die "Env var '$key' still contains placeholder value in $ENV_FILE"
    fi
  done

  local mongodb_uri mongo_password
  mongodb_uri="$(strip_quotes "$(read_env_var "MONGODB_URI")")"
  mongo_password="$(strip_quotes "$(read_env_var "MONGO_ROOT_PASSWORD")")"

  if [[ "$mongodb_uri" != *"replicaSet=rs0"* ]]; then
    die "MONGODB_URI must include 'replicaSet=rs0' for Mongo replica set."
  fi

  if [[ "$mongodb_uri" != *"$mongo_password"* ]]; then
    log "Warning: MONGODB_URI does not include current MONGO_ROOT_PASSWORD value."
  fi

  local client_url
  client_url="$(strip_quotes "$(read_env_var "CLIENT_URL")")"
  if [[ -z "$client_url" ]]; then
    log "Warning: CLIENT_URL is not set in $ENV_FILE. Socket.IO CORS will fallback to localhost."
  fi

  local mongo_cache_size
  mongo_cache_size="$(strip_quotes "$(read_env_var "MONGO_WIREDTIGER_CACHE_GB")")"
  if [[ -n "$mongo_cache_size" && ! "$mongo_cache_size" =~ ^[0-9]+([.][0-9]+)?$ ]]; then
    die "MONGO_WIREDTIGER_CACHE_GB must be a positive number in $ENV_FILE"
  fi
  if [[ -n "$mongo_cache_size" ]]; then
    if ! awk "BEGIN { exit !($mongo_cache_size > 0) }"; then
      die "MONGO_WIREDTIGER_CACHE_GB must be greater than 0 in $ENV_FILE"
    fi
  fi

  if [[ "$MODE" == "microservices" ]]; then
    local moodle_sync_enabled moodle_token_encrypted moodle_token_key
    moodle_sync_enabled="$(strip_quotes "$(read_env_var "MOODLE_SYNC_ENABLED")")"
    if [[ "$moodle_sync_enabled" == "true" ]]; then
      moodle_token_encrypted="$(strip_quotes "$(read_env_var "MOODLE_SERVICE_TOKEN_ENCRYPTED")")"
      moodle_token_key="$(strip_quotes "$(read_env_var "MOODLE_SERVICE_TOKEN_KEY")")"

      [[ -n "$moodle_token_encrypted" ]] || \
        die "MOODLE_SYNC_ENABLED=true but MOODLE_SERVICE_TOKEN_ENCRYPTED is empty in $ENV_FILE"
      [[ -n "$moodle_token_key" ]] || \
        die "MOODLE_SYNC_ENABLED=true but MOODLE_SERVICE_TOKEN_KEY is empty in $ENV_FILE"

      if [[ ! "$moodle_token_encrypted" =~ ^[0-9a-fA-F]+:[0-9a-fA-F]+:[0-9a-fA-F]+$ ]]; then
        die "MOODLE_SERVICE_TOKEN_ENCRYPTED must be in format ivHex:authTagHex:cipherHex"
      fi
    fi
  fi
}

backup_current_images() {
  local timestamp backup_dir manifest services service container_id image_ref image_id backup_tag has_entries
  timestamp="$(date -u +'%Y%m%dT%H%M%SZ')"
  backup_dir=".deploy/backups/${MODE}"
  manifest="${backup_dir}/${timestamp}.tsv"
  has_entries=0

  mkdir -p "$backup_dir"
  services="$(docker compose "${COMPOSE_ARGS[@]}" config --services)"

  while IFS= read -r service; do
    [[ -n "$service" ]] || continue
    container_id="$(docker compose "${COMPOSE_ARGS[@]}" ps -q "$service" 2>/dev/null || true)"
    [[ -n "$container_id" ]] || continue

    image_ref="$(docker inspect --format '{{.Config.Image}}' "$container_id" 2>/dev/null || true)"
    image_id="$(docker inspect --format '{{.Image}}' "$container_id" 2>/dev/null || true)"
    [[ -n "$image_ref" && -n "$image_id" ]] || continue

    backup_tag="simple-coffee-backup:${MODE}-${service}-${timestamp}"
    docker image tag "$image_id" "$backup_tag" >/dev/null
    printf '%s\t%s\t%s\t%s\n' "$service" "$image_ref" "$image_id" "$backup_tag" >>"$manifest"
    has_entries=1
  done <<<"$services"

  if [[ "$has_entries" -eq 1 ]]; then
    cp "$manifest" "${backup_dir}/latest.tsv"
    printf '%s\n' "$timestamp" >"${backup_dir}/latest.id"
    log "Backup saved: ${manifest}"
  else
    rm -f "$manifest"
    log "No running containers found for backup."
  fi
}

print_build_diagnostics() {
  log "Build diagnostics: disk usage"
  df -h || true

  if command -v free >/dev/null 2>&1; then
    log "Build diagnostics: memory"
    free -h || true
  fi

  log "Build diagnostics: docker system df"
  docker system df || true

  log "Build diagnostics: docker stats"
  docker stats --no-stream || true

  if docker buildx version >/dev/null 2>&1; then
    log "Build diagnostics: docker buildx ls"
    docker buildx ls || true
  fi
}

cleanup_docker_artifacts() {
  log "Cleaning unused docker artifacts (volumes will be preserved)..."
  docker container prune -f >/dev/null 2>&1 || true
  docker image prune -af >/dev/null 2>&1 || true
  docker builder prune -af >/dev/null 2>&1 || true
}
remove_known_stale_source_files() {
  local stale_files=(
    "../Simple-coffee-calendar-main/src/app/utils/shift-type.ts"
  )

  local stale_file
  for stale_file in "${stale_files[@]}"; do
    if [[ -f "$stale_file" ]]; then
      rm -f "$stale_file"
      log "Removed stale source file: $stale_file"
    fi
  done
}



build_frontend_image() {
  local frontend_image="simple-coffee-backend-frontend:latest"

  log "Building frontend image via plain docker build (BuildKit disabled)..."
  if ! timeout --foreground --signal=TERM --kill-after=120s "${BUILD_TIMEOUT_SECONDS}s"     env DOCKER_BUILDKIT=0 docker build -t "$frontend_image" -f "${FRONTEND_DIR}/Dockerfile.prod" "$FRONTEND_DIR"; then
    log "Frontend image build failed or timed out. Collecting diagnostics..."
    print_build_diagnostics
    die "docker build for frontend timed out or failed."
  fi
}

load_frontend_image_archive() {
  local frontend_image="simple-coffee-backend-frontend:latest"
  local archive_path="$FRONTEND_IMAGE_ARCHIVE"

  if [[ ! -f "$archive_path" ]]; then
    log "Prebuilt frontend image archive not found at ${archive_path}; falling back to local docker build."
    build_frontend_image
    return 0
  fi

  log "Loading prebuilt frontend image archive..."
  if [[ "$archive_path" == *.gz ]]; then
    if ! timeout --foreground --signal=TERM --kill-after=120s "${BUILD_TIMEOUT_SECONDS}s"       bash -lc 'gzip -dc "$1" | docker load' _ "$archive_path"; then
      log "Loading frontend image archive failed or timed out. Collecting diagnostics..."
      print_build_diagnostics
      die "docker load for frontend image archive timed out or failed."
    fi
  else
    if ! timeout --foreground --signal=TERM --kill-after=120s "${BUILD_TIMEOUT_SECONDS}s"       docker load -i "$archive_path"; then
      log "Loading frontend image archive failed or timed out. Collecting diagnostics..."
      print_build_diagnostics
      die "docker load for frontend image archive timed out or failed."
    fi
  fi

  docker image inspect "$frontend_image" >/dev/null 2>&1 || die "Frontend image '$frontend_image' was not loaded."
  rm -f "$archive_path" || true
}

build_images_sequentially() {
  local build_services=()

  if [[ "$MODE" == "microservices" ]]; then
    if [[ "$DEPLOY_FRONTEND" -eq 1 ]]; then
      build_services+=(frontend)
    fi
    build_services+=(mongo auth-service identity-service scheduling-service stats-service api-gateway)
  else
    if [[ "$DEPLOY_FRONTEND" -eq 1 ]]; then
      build_services+=(frontend)
    fi
    build_services+=(mongo app)
  fi

  local service
  for service in "${build_services[@]}"; do
    if [[ "$service" == "frontend" ]]; then
      load_frontend_image_archive
      continue
    fi

    log "Building image for $service..."
    if ! timeout --foreground --signal=TERM --kill-after=120s "${BUILD_TIMEOUT_SECONDS}s"       docker compose --progress plain "${COMPOSE_ARGS[@]}" build "$service"; then
      log "Image build for '$service' failed or timed out. Collecting diagnostics..."
      print_build_diagnostics
      die "docker compose build for '$service' timed out or failed."
    fi
  done
}

inspect_service_state() {
  local service="$1"
  local container_id status exit_code health_status

  container_id="$(docker compose "${COMPOSE_ARGS[@]}" ps -q "$service" 2>/dev/null || true)"
  if [[ -z "$container_id" ]]; then
    printf 'missing:::\n'
    return 0
  fi

  status="$(docker inspect --format '{{.State.Status}}' "$container_id" 2>/dev/null || true)"
  exit_code="$(docker inspect --format '{{.State.ExitCode}}' "$container_id" 2>/dev/null || true)"
  health_status="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{end}}' "$container_id" 2>/dev/null || true)"

  printf '%s:%s:%s:%s\n' "$container_id" "$status" "$exit_code" "$health_status"
}

wait_for_service_state() {
  local service="$1"
  local expected="$2"
  local timeout_seconds="${3:-$WAIT_TIMEOUT_SECONDS}"
  local deadline=$((SECONDS + timeout_seconds))
  local state container_id status exit_code health_status

  while true; do
    state="$(inspect_service_state "$service")"
    container_id="${state%%:*}"
    state="${state#*:}"
    status="${state%%:*}"
    state="${state#*:}"
    exit_code="${state%%:*}"
    health_status="${state##*:}"

    case "$expected" in
      healthy)
        if [[ -n "$container_id" && "$health_status" == "healthy" ]]; then
          return 0
        fi
        ;;
      completed)
        if [[ -n "$container_id" && "$status" == "exited" && "$exit_code" == "0" ]]; then
          return 0
        fi
        ;;
      running)
        if [[ -n "$container_id" && "$status" == "running" ]]; then
          return 0
        fi
        ;;
      *)
        die "Unsupported expected state '$expected' for service '$service'."
        ;;
    esac

    if (( SECONDS >= deadline )); then
      log "Timeout waiting for service '$service' to become '$expected'."
      docker compose "${COMPOSE_ARGS[@]}" ps || true
      docker compose "${COMPOSE_ARGS[@]}" logs --tail=120 "$service" || true
      die "Service '$service' did not become '$expected' in time."
    fi

    sleep "$WAIT_INTERVAL_SECONDS"
  done
}

wait_for_deployed_stack() {
  local services_to_wait=()

  if [[ "$MODE" == "microservices" ]]; then
    services_to_wait+=(mongo redis auth-service identity-service scheduling-service stats-service api-gateway)
    if [[ "$DEPLOY_FRONTEND" -eq 1 ]]; then
      services_to_wait+=(frontend)
    fi
  else
    services_to_wait+=(mongo redis app)
  fi

  local service
  for service in "${services_to_wait[@]}"; do
    wait_for_service_state "$service" healthy
  done
}

http_get_ok() {
  local url="$1"

  if command -v curl >/dev/null 2>&1; then
    curl -fsS --max-time 5 "$url" >/dev/null
    return $?
  fi

  if command -v wget >/dev/null 2>&1; then
    wget -qO- --timeout=5 --tries=1 "$url" >/dev/null
    return $?
  fi

  return 1
}

wait_for_web_smoke_test() {
  local timeout_seconds="${1:-180}"
  local deadline=$((SECONDS + timeout_seconds))

  while true; do
    if http_get_ok "http://127.0.0.1:8080/" && http_get_ok "http://127.0.0.1:5000/health"; then
      return 0
    fi

    if (( SECONDS >= deadline )); then
      log "Timeout waiting for web smoke test to pass."
      docker compose "${COMPOSE_ARGS[@]}" ps || true
      docker compose "${COMPOSE_ARGS[@]}" logs --tail=120 web || true
      die "Web smoke test did not pass in time."
    fi

    sleep "$WAIT_INTERVAL_SECONDS"
  done
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --mode)
      [[ $# -ge 2 ]] || die "Option --mode requires a value."
      MODE="$2"
      shift 2
      ;;
    --skip-backup)
      SKIP_BACKUP=1
      shift
      ;;
    --skip-frontend)
      DEPLOY_FRONTEND=0
      shift
      ;;
    --no-build)
      NO_BUILD=1
      shift
      ;;
    --no-logs)
      SHOW_LOGS=0
      shift
      ;;
    -h | --help)
      usage
      exit 0
      ;;
    *)
      die "Unknown option: $1"
      ;;
  esac
done

set_mode_paths
[[ -f "$COMPOSE_FILE" ]] || die "Compose file not found: $COMPOSE_FILE"
[[ -f "$ENV_FILE" ]] || die "Env file not found: $ENV_FILE. Create it from $ENV_EXAMPLE"
if [[ "$DEPLOY_FRONTEND" -eq 1 ]]; then
  [[ -f "$FRONTEND_COMPOSE_FILE" ]] || die "Frontend compose file not found: $FRONTEND_COMPOSE_FILE"
  [[ -f "${FRONTEND_DIR}/package.json" ]] || die "Frontend project not found at ${FRONTEND_DIR}"
  [[ -f "${FRONTEND_DIR}/Dockerfile.prod" ]] || \
    die "Frontend Dockerfile not found at ${FRONTEND_DIR}/Dockerfile.prod"
fi

remove_known_stale_source_files
command -v docker >/dev/null 2>&1 || die "Docker CLI is not installed."
docker compose version >/dev/null 2>&1 || die "Docker Compose plugin is not available."
command -v timeout >/dev/null 2>&1 || die "timeout command is not installed."

docker_context="$(docker context show 2>/dev/null || true)"
if [[ -n "$docker_context" && "$docker_context" != "default" ]]; then
  log "Warning: active docker context is '$docker_context' (expected 'default')."
fi

validate_required_env

declare -a COMPOSE_ARGS
COMPOSE_ARGS=(-f "$COMPOSE_FILE")
if [[ "$DEPLOY_FRONTEND" -eq 1 ]]; then
  COMPOSE_ARGS+=(-f "$FRONTEND_COMPOSE_FILE")
fi
COMPOSE_ARGS+=(--env-file "$ENV_FILE")

export COMPOSE_PARALLEL_LIMIT="${COMPOSE_PARALLEL_LIMIT:-1}"
export COMPOSE_BAKE="${COMPOSE_BAKE:-false}"
export BUILDKIT_PROGRESS="${BUILDKIT_PROGRESS:-plain}"
trap 'cleanup_failed_deploy $?' EXIT HUP INT TERM

log "Validating compose config..."
docker compose "${COMPOSE_ARGS[@]}" config >/dev/null

if [[ "$SKIP_BACKUP" -eq 0 ]]; then
  log "Creating backup of current images..."
  backup_current_images
fi

cleanup_docker_artifacts

if [[ "$NO_BUILD" -eq 0 ]]; then
  log "Building service images..."
  build_images_sequentially
fi

declare -a UP_ARGS
UP_ARGS=(up -d --no-build)
UP_ARGS+=(--force-recreate --remove-orphans)

if [[ "$DEPLOY_FRONTEND" -eq 1 ]]; then
  log "Starting deployment (${MODE}, frontend enabled)..."
else
  log "Starting deployment (${MODE}, frontend skipped)..."
fi
log "Stopping current compose project before redeploy..."
STACK_STOPPED=1
docker compose "${COMPOSE_ARGS[@]}" down --remove-orphans --timeout 30

if ! timeout --foreground --signal=TERM --kill-after=120s "${UP_TIMEOUT_SECONDS}s" docker compose "${COMPOSE_ARGS[@]}" "${UP_ARGS[@]}"; then
  die "docker compose up timed out or failed."
fi

log "Current stack status:"
docker compose "${COMPOSE_ARGS[@]}" ps

log "Waiting for stack to become healthy..."
wait_for_deployed_stack

if [[ "$MODE" == "microservices" && "$DEPLOY_FRONTEND" -eq 1 ]]; then
  log "Waiting for web smoke test..."
  wait_for_web_smoke_test
fi

log "Stack is healthy."

cleanup_docker_artifacts

if [[ "$SHOW_LOGS" -eq 1 ]]; then
  log "Recent logs for $PRIMARY_SERVICE:"
  docker compose "${COMPOSE_ARGS[@]}" logs --tail=80 "$PRIMARY_SERVICE"
  if [[ "$DEPLOY_FRONTEND" -eq 1 ]]; then
    log "Recent logs for web:"
    docker compose "${COMPOSE_ARGS[@]}" logs --tail=80 web
  fi
fi

log "Deployment finished."
