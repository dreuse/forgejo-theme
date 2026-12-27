#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
name=forgejo-theme-preview
port=${PORT:-3300}
case $port in *[!0-9]*) echo "PORT must be a number, not $port" >&2; exit 1 ;; esac
image=$(cat preview/image)
docker rm -fv "$name" >/dev/null 2>&1 || true
docker run -d --name "$name" -p "127.0.0.1:$port:3000" \
  -v "$PWD:/theme:ro" --entrypoint /theme/preview/entrypoint.sh \
  ${BRAND:+-v "$BRAND:/brand:ro"} \
  -e "APP_NAME=${APP_NAME:-Forgejo: Beyond coding. We forge.}" \
  -e GITEA__database__DB_TYPE=sqlite3 \
  -e "GITEA__server__ROOT_URL=http://127.0.0.1:$port/" \
  -e GITEA__server__LANDING_PAGE=login \
  -e GITEA__server__DISABLE_SSH=true \
  -e GITEA__server__LFS_START_SERVER=true \
  -e GITEA__security__INSTALL_LOCK=true \
  -e GITEA__service__REQUIRE_SIGNIN_VIEW=true \
  -e GITEA__service__DISABLE_REGISTRATION=true \
  -e "GITEA__service__ENABLE_INTERNAL_SIGNIN=${PASSWORD_LOGIN:-true}" \
  -e GITEA__openid__ENABLE_OPENID_SIGNIN=false \
  -e GITEA__actions__ZOMBIE_TASK_TIMEOUT=720h \
  -e GITEA__actions__ENDLESS_TASK_TIMEOUT=720h \
  -e GITEA__actions__ABANDONED_JOB_TIMEOUT=720h \
  -e GITEA__other__SHOW_FOOTER_VERSION=true \
  -e GITEA__other__SHOW_FOOTER_TEMPLATE_LOAD_TIME=false \
  -e "GITEA__ui__THEMES=anvil-auto,anvil-light,anvil-dark,github-auto,forgejo-auto,forgejo-light,forgejo-dark" \
  -e "GITEA__ui__DEFAULT_THEME=${THEME:-anvil-auto}" \
  -e "THEME_ORGANIZATION=${THEME_ORGANIZATION-acme}" \
  -e "THEME_LOGIN_IMAGE=${THEME_LOGIN_IMAGE-}" \
  -e "THEME_TOOLS=${THEME_TOOLS-Argo CD=https://argo.example.com,Grafana=https://grafana.example.com/d/home?orgId=1,Docs=https://docs.example.com,Reviewer=https://reviewer.example.com}" \
  "$image" >/dev/null
curl -fsS --retry 60 --retry-delay 1 --retry-all-errors --retry-max-time 60 -o /dev/null "http://127.0.0.1:$port/api/healthz" 2>/dev/null || { docker logs --tail 20 "$name" >&2; exit 1; }
python3 -I preview/seed.py "$name" "http://127.0.0.1:$port"
echo "http://127.0.0.1:$port"
