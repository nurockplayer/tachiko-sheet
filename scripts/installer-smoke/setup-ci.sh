#!/usr/bin/env bash
set -euo pipefail

case "$RUNNER_OS" in
  macOS) brew install tesseract ;;
  Linux)
    sudo apt-get install -y openbox tesseract-ocr python3-tk python3-venv zenity
    # The smoke replaces HOME while it runs the app under Xvfb.
    /usr/bin/python3 -m venv "$RUNNER_TEMP/installer-smoke-python"
    export PATH="$RUNNER_TEMP/installer-smoke-python/bin:$PATH"
    echo "$RUNNER_TEMP/installer-smoke-python/bin" >> "$GITHUB_PATH"
    ;;
  Windows)
    choco install tesseract --no-progress -y
    '/c/Program Files/Tesseract-OCR/tesseract.exe' --version
    echo 'C:\Program Files\Tesseract-OCR' >> "$GITHUB_PATH"
    ;;
esac
python -m pip install pyautogui==0.9.54 Pillow==12.0.0
