#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
collector=../herdr-desktop/tools/tokscale-history
out="${HOME}/.local/share/pa-cafe/usage"
mkdir -p "$out/bin"
cargo build --release --locked --manifest-path "$collector/Cargo.toml" --target-dir "$collector/target"
npm ci --prefix "$collector/sidecar" --ignore-scripts --no-audit --no-fund
node "$collector/sidecar/prepare.mjs" "$out/bin"
binary="$collector/target/release/pacafe-tokscale-history"
if [[ -f "$binary.exe" ]]; then binary="$binary.exe"; fi
cp "$binary" "$out/bin/"
cp link.mjs usage.mjs ../herdr-desktop/pacafe-desktop/{tokscale,usage-policy}.mjs "$out/"
