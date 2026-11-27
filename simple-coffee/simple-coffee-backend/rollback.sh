#!/usr/bin/env bash
set -Eeuo pipefail

MODE="microservices"
BACKUP_ID=""
SHOW_LOGS=1
LIST_BACKUPS=0

COMPOSE_FILE=""
ENV_FILE=""
PRIMARY_SERVICE=""
BACKUP_DIR=""

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

log() {
  printf '[rollback] %s\n' "$*"
}

die() {
  printf '[rollback] ERROR: %s\n' "$*" >&2
  exit 1
}

usage() {
  cat <<'EOF'
Usage: ./rollback.sh [options]

Options:
  --mode <microservices|monolith>  Rollback target (default: microservices)
  --backup-id <timestamp>          Restore specific backup id
  --list                           Show available backups and exit
  --no-logs                        Skip final log tail
  -h, --help                       Show this help

Examples:
  ./rollback.sh
  ./rollback.sh --mode microservices --list
  ./rollback.sh --mode microservices --backup-id 20260217T180100Z
EOF
}

set_mode_paths() {
  case "$MODE" in
    microservices)
      COMPOSE_FILE="docker-compose.microservices.prod.yml"
      ENV_FILE=".env.microservices.production"
      PRIMARY_SERVICE="api-gateway"
      ;;
    monolith)
      COMPOSE_FILE="docker-compose.monolith.prod.yml"
      ENV_FILE=".env.production"
      PRIMARY_SERVICE="app"
      ;;
    *)
      die "Unsupported mode: $MODE. Use 'microservices' or 'monolith'."
      ;;
  esac
  BACKUP_DIR=".deploy/backups/${MODE}"
}

list_backups() {
  shopt -s nullglob
  local files=("${BACKUP_DIR}"/*.tsv)
  shopt -u nullglob

  if [[ ${#files[@]} -eq 0 ]]; then
    log "No backups found in ${BACKUP_DIR}"
    return
  fi

  log "Available backup ids:"
  local file backup_id
  for file in "${files[@]}"; do
    backup_id="$(basename "$file" .tsv)"
    [[ "$backup_id" == "latest" ]] && continue
    printf '%s\n' "$backup_id"
  done
}

validate_backup_id() {
  local backup_id="$1"
  [[ "$backup_id" =~ ^[0-9]{8}T[0-9]{6}Z$ ]] || die "Invalid backup id format: $backup_id"
}

restore_images_from_manifest() {
  local manifest="$1"
  local service image_ref image_id backup_tag restored
  restored=0

  while IFS=$'\t' read -r service image_ref image_id backup_tag; do
    [[ -n "$service" ]] || continue
    [[ -n "$backup_tag" ]] || continue

    if ! docker image inspect "$backup_tag" >/dev/null 2>&1; then
      die "Backup image not found for service '$service': $backup_tag"
    fi

    docker image tag "$backup_tag" "$image_ref" >/dev/null
    restored=$((restored + 1))
  done <"$manifest"

  [[ "$restored" -gt 0 ]] || die "Backup manifest is empty: $manifest"
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --mode)
      [[ $# -ge 2 ]] || die "Option --mode requires a value."
      MODE="$2"
      shift 2
      ;;
    --backup-id)
      [[ $# -ge 2 ]] || die "Option --backup-id requires a value."
      BACKUP_ID="$2"
      validate_backup_id "$BACKUP_ID"
      shift 2
      ;;
    --list)
      LIST_BACKUPS=1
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

if [[ "$LIST_BACKUPS" -eq 1 ]]; then
  list_backups
  exit 0
fi

[[ -f "$ENV_FILE" ]] || die "Env file not found: $ENV_FILE"

command -v docker >/dev/null 2>&1 || die "Docker CLI is not installed."
docker compose version >/dev/null 2>&1 || die "Docker Compose plugin is not available."

declare -a COMPOSE_ARGS
COMPOSE_ARGS=(-f "$COMPOSE_FILE" --env-file "$ENV_FILE")

log "Validating compose config..."
docker compose "${COMPOSE_ARGS[@]}" config >/dev/null

manifest="${BACKUP_DIR}/latest.tsv"
if [[ -n "$BACKUP_ID" ]]; then
  manifest="${BACKUP_DIR}/${BACKUP_ID}.tsv"
fi

[[ -s "$manifest" ]] || die "Backup manifest not found: $manifest"

log "Restoring images from $(basename "$manifest")..."
restore_images_from_manifest "$manifest"

log "Recreating stack without rebuild..."
docker compose "${COMPOSE_ARGS[@]}" up -d --no-build --force-recreate

log "Current stack status:"
docker compose "${COMPOSE_ARGS[@]}" ps

if [[ "$SHOW_LOGS" -eq 1 ]]; then
  log "Recent logs for $PRIMARY_SERVICE:"
  docker compose "${COMPOSE_ARGS[@]}" logs --tail=80 "$PRIMARY_SERVICE"
fi

log "Rollback finished."
