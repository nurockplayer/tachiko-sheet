#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

export CARGO_TARGET_DIR="$PWD/out/native/target"
export CARGO_PROFILE_DEV_DEBUG=0
cargo build --jobs 1 --manifest-path native/Cargo.toml --example frame_harness

uv run --with openpyxl==3.1.5 --with xlsxwriter==3.3.5 corpus.py "$@"
node --import 'data:text/javascript,import{register}from"node:module";import{pathToFileURL}from"node:url";register("./resolve.mjs",pathToFileURL("./"));' roundtrip.mjs "$@"
uv run --with openpyxl==3.1.5 results.py
