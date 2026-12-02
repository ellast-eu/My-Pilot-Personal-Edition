#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-or-later
# Régénère android/web/vendor/noble.js (versions figées) : x25519, sha256, hmac, hkdf, gcm.
set -eu
ICI="$(cd "$(dirname "$0")" && pwd)"; T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
cd "$T" && npm init -y >/dev/null
npm install --ignore-scripts --no-audit --no-fund @noble/curves@2.4.0 @noble/hashes@2.4.0 @noble/ciphers@2.4.0 esbuild@0.28.2 >/dev/null
printf '%s\n' "export { x25519 } from '@noble/curves/ed25519.js';" "export { sha256 } from '@noble/hashes/sha2.js';" \
  "export { hmac } from '@noble/hashes/hmac.js';" "export { hkdf } from '@noble/hashes/hkdf.js';" "export { gcm } from '@noble/ciphers/aes.js';" > entree.js
node -e "require('esbuild').buildSync({entryPoints:['entree.js'],bundle:true,format:'esm',platform:'browser',target:'es2020',minify:true,legalComments:'inline',outfile:'noble.js'})"
{ printf '%s\n' "/* @noble/curves, @noble/hashes, @noble/ciphers 2.4.0 — (c) Paul Miller, licence MIT (texte : android/web/vendor/LICENSE-noble)." " * Regroupés par android/web/vendor/regrouper-noble.sh : x25519, sha256, hmac, hkdf, gcm. Rien d'autre. */"; cat noble.js; } > "$ICI/noble.js"
echo "noble.js régénéré"
