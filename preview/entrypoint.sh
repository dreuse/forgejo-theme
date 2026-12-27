#!/bin/sh
set -eu
custom=/var/lib/gitea/custom
stamp=$(date +%s)
rm -rf "$custom/public/assets/css" "$custom/public/assets/img" "$custom/templates"
mkdir -p "$custom/public/assets/img" "$custom/public/assets/css"
ln -s /theme/css/* "$custom/public/assets/css/"
for file in /theme/css/theme-*.css; do
  rm "$custom/public/assets/css/${file##*/}"
  sed "s/\.css\"/.css?v=$stamp\"/" "$file" >"$custom/public/assets/css/${file##*/}"
done
cp -r /theme/templates "$custom/templates"
sed "/theme-/s/{{AssetVersion}}/&-$stamp/" /theme/templates/base/head_style.tmpl >"$custom/templates/base/head_style.tmpl"
envsubst '$THEME_TOOLS $THEME_ORGANIZATION $THEME_LOGIN_IMAGE' </theme/templates/custom/extra_links.tmpl >"$custom/templates/custom/extra_links.tmpl"
cp /theme/preview/header.tmpl "$custom/templates/custom/header.tmpl"
[ ! -d /brand ] || cp /brand/* "$custom/public/assets/img/"
exec /usr/bin/dumb-init -- /usr/local/bin/docker-entrypoint.sh
