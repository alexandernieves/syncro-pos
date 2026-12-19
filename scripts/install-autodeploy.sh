#!/usr/bin/env bash
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SERVICE_NAME="ebanocontrol-autodeploy"
RUN_USER="${SUDO_USER:-$(id -un)}"
RUN_GROUP="$(id -gn "$RUN_USER")"

chmod +x "$APP_DIR/scripts/auto-deploy-watcher.sh"

echo "Instalando $SERVICE_NAME para $APP_DIR (usuario: $RUN_USER)..."

sudo tee "/etc/systemd/system/${SERVICE_NAME}.service" >/dev/null <<EOF
[Unit]
Description=Auto-deploy de EbanoControl / Syncro POS (git pull + docker compose)
After=network-online.target docker.service
Wants=network-online.target

[Service]
Type=oneshot
User=${RUN_USER}
Group=${RUN_GROUP}
SupplementaryGroups=docker
WorkingDirectory=${APP_DIR}
Environment=APP_DIR=${APP_DIR}
Environment=BRANCH=ebanocontrol
ExecStart=/bin/bash ${APP_DIR}/scripts/auto-deploy-watcher.sh
EOF

sudo tee "/etc/systemd/system/${SERVICE_NAME}.timer" >/dev/null <<EOF
[Unit]
Description=Ejecuta ${SERVICE_NAME} cada 60 segundos

[Timer]
OnBootSec=45s
OnUnitActiveSec=60s
AccuracySec=5s
Unit=${SERVICE_NAME}.service

[Install]
WantedBy=timers.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable --now "${SERVICE_NAME}.timer"

echo "Verificando estado del timer:"
sudo systemctl status "${SERVICE_NAME}.timer" --no-pager

echo ""
echo "Listo. Puedes ver el deploy en vivo con:"
echo "  tail -f ${APP_DIR}/deploy.log"
