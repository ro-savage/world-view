#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
if [ -d .cargo-cache ]; then export CARGO_HOME="$PWD/.cargo-cache"; fi
npm run check
npm run build
cargo test --locked
cargo build --locked
npm test
