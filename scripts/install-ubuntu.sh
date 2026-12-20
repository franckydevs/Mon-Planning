#!/usr/bin/env bash
# One-time transition from legacy RC6 to a release-capable Ubuntu AppImage.
# Does not touch application profiles, IndexedDB or exported JSON backups.
set -euo pipefail
repo='franckydevs/Mon-Planning'
tag="${1:-v1.0.0-rc.7}"
if [[ ! "$tag" =~ ^v1\.0\.0(-rc\.[0-9]+)?$ ]]; then
  echo 'Tag de version refuse.' >&2
  exit 2
fi
if [[ "$(uname -s)" != 'Linux' || "$(uname -m)" != 'x86_64' ]]; then
  echo 'Ce programme est destine a Ubuntu Linux x86_64.' >&2
  exit 2
fi
if pgrep -f '[M]on-Planning.AppImage' >/dev/null; then
  echo 'Fermez Mon Planning Ubuntu avant de lancer son installation.' >&2
  exit 1
fi
version="${tag#v}"
filename="Mon-Planning-${version}-x86_64.AppImage"
url="https://github.com/${repo}/releases/download/${tag}"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
for name in "$filename" SHA256SUMS.txt; do
  echo "Telechargement : ${name}"
  curl -fL --retry 3 --connect-timeout 15 --proto '=https' --tlsv1.2 \
    "${url}/${name}" -o "${tmp}/${name}"
done
(
  cd "$tmp"
  sha256sum --check SHA256SUMS.txt
)
appdir="$HOME/Applications"
icons="$HOME/.local/share/icons"
menus="$HOME/.local/share/applications"
mkdir -p "$appdir" "$icons" "$menus"
installed="$appdir/Mon-Planning.AppImage"
if [[ -f "$installed" ]]; then
  cp -p -- "$installed" "$installed.previous"
fi
# Stage the new executable on the same filesystem before replacement.
staged="$(mktemp "$appdir/.mon-planning-update.XXXXXX")"
trap 'rm -rf "$tmp"; rm -f -- "$staged"' EXIT
install -m 755 -- "$tmp/$filename" "$staged"
cmp -s -- "$tmp/$filename" "$staged"
mv -fT -- "$staged" "$installed"
# The official icon is non-critical. The application remains usable if the
# image CDN is temporarily unavailable.
curl -fL --retry 2 --connect-timeout 10 --proto '=https' --tlsv1.2 \
  "https://raw.githubusercontent.com/${repo}/${tag}/public/icons/icon-512.png" \
  -o "$icons/mon-planning.png" || true
icon="$icons/mon-planning.png"
if [[ ! -s "$icon" ]]; then icon='org.gnome.Calendar'; fi
cat > "$menus/mon-planning.desktop" <<DESKTOP
[Desktop Entry]
Type=Application
Name=Mon Planning
Comment=Mon temps, simplement.
Exec="$installed"
Icon=$icon
Terminal=false
Categories=Office;
StartupNotify=true
DESKTOP
chmod 644 "$menus/mon-planning.desktop"
echo "SUCCES : Mon Planning ${version} installe dans $installed"
echo 'Les donnees personnelles ont ete laissees intactes.'
echo 'Ouvrez Mon Planning depuis le menu Ubuntu.'
echo 'Les futures versions seront telechargees et installees a la fermeture normale.'
