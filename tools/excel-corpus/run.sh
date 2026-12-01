#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

if ! command -v cargo >/dev/null; then
  export PATH="$HOME/.cargo/bin:$PATH"
fi

work_rev=$(uv run --python 3.12 -- python - <<'PY'
import json
import tomllib
from pathlib import Path

with Path('../../src-tauri/Cargo.toml').open('rb') as manifest:
    runtime = tomllib.load(manifest)['dependencies']['tachiko-designer-runtime']
native = Path('out/native')
native.mkdir(parents=True, exist_ok=True)
git, rev = (json.dumps(runtime[key]) for key in ('git', 'rev'))
(native / 'Cargo.toml').write_text(
    Path('native/Cargo.toml.in').read_text()
    + f'tachiko-designer-runtime = {{ git = {git}, rev = {rev} }}\n'
)
print(runtime['rev'])
PY
)
cp ../../src-tauri/Cargo.lock out/native/Cargo.lock
export CARGO_TARGET_DIR="$PWD/out/native/target"
export CARGO_PROFILE_DEV_DEBUG=0
cargo build --jobs 1 --manifest-path out/native/Cargo.toml --example frame_harness

uv run --with openpyxl==3.1.5 --with xlsxwriter==3.3.5 corpus.py "$@"
node --import 'data:text/javascript,import{register}from"node:module";import{pathToFileURL}from"node:url";register("./resolve.mjs",pathToFileURL("./"));' roundtrip.mjs "$@"
uv run --with openpyxl==3.1.5 results.py "$(git rev-parse --short HEAD)" "$work_rev"
