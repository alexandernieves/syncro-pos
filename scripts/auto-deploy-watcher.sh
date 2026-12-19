#!/usr/bin/env bash
set -euo pipefail

APP_DIR="${APP_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
BRANCH="${BRANCH:-ebanocontrol}"
LOCK_FILE="/tmp/ebanocontrol-autodeploy.lock"
LOG_FILE="$APP_DIR/deploy.log"

cd "$APP_DIR"

# Evita ejecuciones simultáneas si un build tarda más de 60 segundos
exec 9>"$LOCK_FILE"
if ! flock -n 9; then
  exit 0
fi

# Mantener el log liviano (máx ~2000 líneas cuando pase de 5 MB)
if [[ -f "$LOG_FILE" ]] && (( $(wc -c < "$LOG_FILE") > 5242880 )); then
  tail -n 2000 "$LOG_FILE" > "${LOG_FILE}.tmp" && mv "${LOG_FILE}.tmp" "$LOG_FILE"
fi

log() {
  echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*" | tee -a "$LOG_FILE"
}

if ! git fetch origin "$BRANCH" --quiet; then
  log "ERROR: No se pudo hacer git fetch origin $BRANCH"
  exit 1
fi

LOCAL_SHA="$(git rev-parse HEAD)"
REMOTE_SHA="$(git rev-parse "origin/$BRANCH")"

if [[ "$LOCAL_SHA" == "$REMOTE_SHA" ]]; then
  exit 0
fi

COMMIT_MSGS="$(git log --format=%B "$LOCAL_SHA..$REMOTE_SHA")"
CHANGED_FILES="$(git diff --name-only "$LOCAL_SHA" "$REMOTE_SHA")"

log "=========================================="
log "Cambios detectados ($LOCAL_SHA -> $REMOTE_SHA)"
log "Último commit: $(git log -1 --oneline "$REMOTE_SHA")"

if ! git pull --ff-only origin "$BRANCH" >>"$LOG_FILE" 2>&1; then
  log "ERROR: git pull --ff-only falló. Revisa cambios locales en $APP_DIR."
  exit 1
fi

if grep -qi '\[skip-deploy\]' <<<"$COMMIT_MSGS"; then
  log "Tag [skip-deploy] detectado: código actualizado sin recompilar contenedores."
  exit 0
fi

BUILD_BACK=0
BUILD_FRONT=0
BUILD_SHOP=0

if grep -qi '\[deploy-all\]' <<<"$COMMIT_MSGS"; then
  BUILD_BACK=1
  BUILD_FRONT=1
  BUILD_SHOP=1
elif grep -qi '\[deploy-both\]' <<<"$COMMIT_MSGS"; then
  BUILD_BACK=1
  BUILD_FRONT=1
elif grep -qiE '\[deploy-front\]|\[deploy-back\]|\[deploy-shop\]' <<<"$COMMIT_MSGS"; then
  grep -qi '\[deploy-front\]' <<<"$COMMIT_MSGS" && BUILD_FRONT=1 || true
  grep -qi '\[deploy-back\]' <<<"$COMMIT_MSGS" && BUILD_BACK=1 || true
  grep -qi '\[deploy-shop\]' <<<"$COMMIT_MSGS" && BUILD_SHOP=1 || true
else
  # Detección automática por archivos modificados si no se indicó tag en el commit
  grep -qE '^(backend/|docker-compose\.yml)' <<<"$CHANGED_FILES" && BUILD_BACK=1 || true
  grep -qE '^(frontend/|docker-compose\.yml)' <<<"$CHANGED_FILES" && BUILD_FRONT=1 || true
  grep -qE '^(shop/|docker-compose\.yml)' <<<"$CHANGED_FILES" && BUILD_SHOP=1 || true
fi

SERVICES=()
[[ $BUILD_BACK -eq 1 ]] && SERVICES+=("backend")
[[ $BUILD_FRONT -eq 1 ]] && SERVICES+=("frontend")
[[ $BUILD_SHOP -eq 1 ]] && SERVICES+=("shop")

if [[ ${#SERVICES[@]} -eq 0 ]]; then
  log "Sin cambios en backend/frontend/shop: solo código actualizado."
  exit 0
fi

if [[ $BUILD_BACK -eq 1 || $BUILD_SHOP -eq 1 ]] && grep -q 'backend/prisma/manual-migrations/' <<<"$CHANGED_FILES"; then
  log "Aplicando migraciones SQL idempotentes (>= 2026-12)..."
  for f in backend/prisma/manual-migrations/20*.sql; do
    [[ -e "$f" ]] || continue
    name="$(basename "$f")"
    if [[ "$name" < "2026-12" ]]; then
      continue
    fi
    log "  -> $name"
    docker compose exec -T db psql -U ebano -d ebanocontrol -v ON_ERROR_STOP=1 -q -f - < "$f" >>"$LOG_FILE" 2>&1
  done
fi

log "Compilando servicios: ${SERVICES[*]} ..."
docker compose build "${SERVICES[@]}" >>"$LOG_FILE" 2>&1

log "Levantando servicios: ${SERVICES[*]} ..."
docker compose up -d "${SERVICES[@]}" >>"$LOG_FILE" 2>&1

docker image prune -f >>"$LOG_FILE" 2>&1 || true
docker compose ps >>"$LOG_FILE" 2>&1 || true
log "Deploy completado correctamente."
