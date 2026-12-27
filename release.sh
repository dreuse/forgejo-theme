#!/bin/sh
set -eu
theme=$(cd "$(dirname "$0")" && pwd)
target=${1:?usage: release.sh path/to/deployment}
test -f "$target/forgejo.env" || { echo "$target is not the Forgejo deployment folder" >&2; exit 1; }
rm -rf "$target/theme"
mkdir "$target/theme"
revision=$(git -C "$theme" describe --always --dirty)
cp "$theme"/css/* "$target/theme/"
find "$theme/templates" -name '*.tmpl' -exec cp {} "$target/theme/" ';'
for file in "$theme"/css/theme-*.css; do
  sed "s/\.css\"/.css?v=$revision\"/" "$file" >"$target/theme/${file##*/}"
done
sed "/theme-/s/{{AssetVersion}}/&-$revision/" "$theme/templates/base/head_style.tmpl" >"$target/theme/head_style.tmpl"
cp "$theme/preview/image" "$target/theme/IMAGE"
echo "$revision" >"$target/theme/REVISION"
version=$(docker run --rm --entrypoint forgejo "$(cat "$theme/preview/image")" --version)
echo "THEME_FORGEJO=$(echo "$version" | cut -d' ' -f3)" >"$target/theme/version.env"
cd "$target/theme"
shasum -a 256 ./* >SHA256SUMS
