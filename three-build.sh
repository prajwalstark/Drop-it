#!/bin/sh
# Rebuilds public/three.js with only the parts of three.js that the scene uses. Run after using a new THREE.* name.
set -e
cd "$(dirname "$0")"
work=$(mktemp -d)
names=$(cat public/paper.js public/globe.js public/scene.js public/welcome.js | grep -o 'THREE\.[A-Za-z0-9]*' | sort -u | sed 's/THREE\.//' | paste -sd, -)
(cd "$work" && npm init -y >/dev/null && npm install --silent --no-audit --no-fund three@0.186.0 esbuild@0.28.1)
echo "export { $names } from 'three'" > "$work/entry.js"
"$work/node_modules/.bin/esbuild" "$work/entry.js" --bundle --minify --format=esm --legal-comments=inline --outfile=public/three.js
rm -rf "$work"
