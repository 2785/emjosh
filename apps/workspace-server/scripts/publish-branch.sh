#!/usr/bin/env bash
# Publishes the packaged workspace-server artifacts in dist-artifacts/ to the `workspace-server-dist`
# branch of origin, laid out as the desktop installer expects under a base URL:
#
#   workspace-server/channels/stable/protocol-<major>.json
#   workspace-server/<version>/install.sh
#   workspace-server/<version>/emdash-workspace-server-<version>-<target>.tar.gz[.sha256]
#
# Served through https://raw.githubusercontent.com/<owner>/<repo>/workspace-server-dist/workspace-server
# (Emjosh's default install base URL). The branch is rewritten as a single commit each time, so it
# holds only the current release. Run after `pnpm run package --target <target>... --verify`.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
artifacts="$here/dist-artifacts"
remote="${1:-origin}"

version="$(node -p "require('$here/package.json').version")"
protocol="$(sed -nE "s/.*PROTOCOL_VERSION = '([^']+)'.*/\1/p" "$here/../../packages/core/src/workspace-server/versions/index.ts")"
major="${protocol%%.*}"
[ -n "$protocol" ] || { echo "Could not read PROTOCOL_VERSION" >&2; exit 1; }

shopt -s nullglob
archives=("$artifacts"/emdash-workspace-server-"$version"-*.tar.gz)
[ "${#archives[@]}" -gt 0 ] || { echo "No $version archives in $artifacts" >&2; exit 1; }

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/workspace-server/$version" "$work/workspace-server/channels/stable"
for archive in "${archives[@]}"; do
  cp "$archive" "$archive.sha256" "$work/workspace-server/$version/"
done
cp "$here/install.sh" "$work/workspace-server/$version/install.sh"
printf '{\n  "artifactVersion": "%s",\n  "protocolVersion": "%s"\n}\n' "$version" "$protocol" \
  > "$work/workspace-server/channels/stable/protocol-$major.json"

cd "$work"
git init -q -b workspace-server-dist
git add -A
git -c user.name="$(git -C "$here" config user.name)" -c user.email="$(git -C "$here" config user.email)" \
  commit -q -m "workspace-server $version (protocol $protocol)"
git push -q --force "$(git -C "$here" remote get-url "$remote")" workspace-server-dist
echo "Published workspace-server $version (protocol $protocol) to $remote/workspace-server-dist"
