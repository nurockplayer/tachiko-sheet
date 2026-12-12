"""Drive the installed release app with OS input and read its visible UI."""

import csv
import faulthandler
import io
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import time
import xml.etree.ElementTree as ET
from zipfile import BadZipFile, ZipFile

import pyautogui as ui
from PIL import Image, ImageGrab


ROOT = Path(__file__).resolve().parents[2]
MAC = sys.platform == "darwin"
if MAC:
    import Quartz

MOD = "command" if MAC else "ctrl"
QUIT = ("alt", "f4") if sys.platform == "win32" else (MOD, "q")
BEFORE = "Before"
EDITED = "Canary"
IMPORT_REVIEW = ("Review import preview", "Check each column's type before importing", "Review column types")
N24 = ROOT / "tests/fixtures/excel/n24-original.xlsx"
NS = {"s": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}


def tokens(text):
    return re.findall(r"[a-z0-9]+", text.lower())


def screen_words(app):
    if MAC:
        last_screen = Path(app.args[-1]).parent / "last-screen.png"
        pending = last_screen.with_suffix(".pending.png")
        subprocess.run(["screencapture", "-x", str(pending)], check=True, timeout=10)
        pending.replace(last_screen)
        with Image.open(last_screen) as source:
            screen = source.copy()
    else:
        screen = ImageGrab.grab()
    width, height = ui.size()
    # The grid font needs the extra pixels. Mouse coordinates use logical
    # display units even when the screenshot is captured on a Retina screen.
    image = screen.resize((2 * width, 2 * height))
    data = io.BytesIO()
    image.save(data, format="PNG")
    result = subprocess.run(
        ["tesseract", "stdin", "stdout", "--psm", "11", "tsv"],
        input=data.getvalue(), capture_output=True, check=True, timeout=15,
        env={**os.environ, "OMP_THREAD_LIMIT": "1"},
    )
    words = []
    for row in csv.DictReader(io.StringIO(result.stdout.decode("utf-8")), delimiter="\t"):
        x = (int(row["left"]) + int(row["width"]) // 2) // 2
        y = (int(row["top"]) + int(row["height"]) // 2) // 2
        words.extend((token, x, y) for token in re.findall(r"[A-Za-z0-9]+", row["text"]))
    return words


def grid_a2_matches(words, text, value):
    draft_y = min(
        (y for i, (_, _, y) in enumerate(words)
         if text[i] == "discard" or text[i:i + 2] == ["add", "row"]),
        default=None,
    )
    if draft_y is None:
        return []

    # The column headings sit below the formula bar and can mark the top of
    # the grid when OCR misses its small "fx" label.
    grid_top = max(
        (y for word, _, y in words
         if y < draft_y and (word.lower() == "fx" or word in ("Name", "Column"))),
        default=None,
    )
    if grid_top is None:
        return []
    return [(word, x, y) for word, x, y in words if word == value and grid_top + 8 < y < draft_y]


def wait_text(app, *phrases, absent=(), grid_a2=False, cell=None):
    wanted = [tokens(phrase) for phrase in phrases]
    hidden = [tokens(phrase) for phrase in absent]
    deadline = time.monotonic() + 60
    while True:
        if app.poll() is not None:
            raise RuntimeError(f"App exited with code {app.returncode} while looking for {phrases!r}")
        words = screen_words(app)
        text = [word.lower() for word, _, _ in words]
        if grid_a2:
            matches = grid_a2_matches(words, text, phrases[0])
            if cell is not None:
                x, y = cell
                matches = [word for word in matches if abs(word[1] - x) <= 24 and abs(word[2] - y) <= 8]
        else:
            matches = [words[i] for i in range(len(words)) if any(text[i:i + len(marker)] == marker for marker in wanted)]
        hidden_present = any(text[i:i + len(marker)] == marker for i in range(len(words)) for marker in hidden)
        if matches and not hidden_present:
            select = min if grid_a2 else max
            return select(matches, key=lambda item: item[2])[1:]
        if time.monotonic() >= deadline:
            location = " in grid cell A2" if grid_a2 else " on screen"
            ocr = " ".join(word for word, _, _ in words)
            raise RuntimeError(f"Timed out waiting for {phrases!r}{location}. Last OCR: {ocr[:1200]}")
        time.sleep(0.5)


def start(program, document):
    print(f"Open {document.name} with {program}", flush=True)
    if MAC:
        close_log = document.with_suffix(document.suffix + ".close.log")
        stderr_log = document.with_suffix(document.suffix + ".stderr.log")
        stderr_log.touch()
        return subprocess.Popen([
            "open", "-n", "-W", "-a", program,
            "--env", f"TACHIKO_CLOSE_DIAGNOSTICS={close_log}",
            "--stderr", stderr_log, document,
        ])
    return subprocess.Popen([program, document])


def macos_front_app():
    front = subprocess.check_output(["lsappinfo", "front"], text=True, timeout=5).strip()
    return subprocess.check_output(
        ["lsappinfo", "info", "-only", "bundleID", front], text=True, timeout=5,
    ).strip()


def diagnose_macos_quit(app):
    bundle_id = json.loads((ROOT / "src-tauri/tauri.conf.json").read_text())["identifier"]

    def log_screen(stage):
        screen = " ".join(word for word, _, _ in screen_words(app))
        prompts = (
            "close tachiko sheet", "will be lost", "discard and close",
            "unsaved work", "close without saving",
        )
        visible = [prompt for prompt in prompts if prompt in screen.lower()]
        print(f"{stage} OCR: {screen}", flush=True)
        print(f"{stage} close dialog/sheet (OCR): {', '.join(visible) or 'none detected'}", flush=True)

    try:
        print(f"After failed Cmd+Q. Frontmost app: {macos_front_app()}", flush=True)
        log_screen("After Cmd+Q")
    except (OSError, subprocess.SubprocessError) as error:
        print(f"Could not inspect the screen after Cmd+Q: {error}", flush=True)

    document = Path(app.args[-1])
    close_log = document.with_suffix(document.suffix + ".close.log")
    if close_log.exists():
        print("Native close trace before AppleScript:\n" + "\n".join(close_log.read_text().splitlines()[-20:]), flush=True)

    try:
        result = subprocess.run(
            ["osascript", "-e", f'tell application id "{bundle_id}" to quit'],
            capture_output=True, text=True, timeout=10,
        )
        print(f"AppleScript quit exit {result.returncode}: {result.stderr.strip()}", flush=True)
    except subprocess.TimeoutExpired:
        print("AppleScript quit command timed out", flush=True)

    try:
        code = app.wait(timeout=10)
        print(f"After AppleScript quit: app exited (open -W exit {code})", flush=True)
    except subprocess.TimeoutExpired:
        running = subprocess.run(
            ["lsappinfo", "find", f"bundleid={bundle_id}"],
            capture_output=True, text=True, timeout=5,
        )
        print(f"After AppleScript quit: open -W is still waiting; app lookup: {running.stdout.strip()!r}", flush=True)
        log_screen("After AppleScript quit")


def quit_app(app, *, discard=False):
    if MAC:
        flags = Quartz.CGEventSourceFlagsState(Quartz.kCGEventSourceStateCombinedSessionState)
        shift_down = bool(flags & Quartz.kCGEventFlagMaskShift)
        fn_down = bool(flags & Quartz.kCGEventFlagMaskSecondaryFn)
        print(f"Before Cmd+Q: modifier flags={flags:#x}, Shift={shift_down}, Fn={fn_down}", flush=True)
        if shift_down:
            raise RuntimeError("Shift is still set before Cmd+Q")
        if fn_down:
            raise RuntimeError("Fn (SecondaryFn) is still set before Cmd+Q")
    ui.hotkey(*QUIT)
    try:
        if discard:
            # The native dialog defaults to Discard and Close. The sheet behind
            # it also has a Discard button for row drafts.
            wait_text(app, "they will be lost")
            ui.press("enter")
        code = app.wait(timeout=30)
    except (RuntimeError, subprocess.TimeoutExpired):
        if MAC:
            diagnose_macos_quit(app)
        raise
    if code != 0:
        raise RuntimeError(f"Quit returned exit code {code}")


def open_xlsx(app, value):
    wait_text(app, *IMPORT_REVIEW)
    # The fixture's fidelity findings put focus on the heading. Shift+Tab
    # wraps to Import file, whose light-on-accent label OCR can miss.
    ui.hotkey("shift", "tab")
    ui.press("enter")
    wait_text(app, "Save a copy", absent=IMPORT_REVIEW)
    return wait_text(app, value, absent=IMPORT_REVIEW, grid_a2=True)


def edit_cell(app, cell, value, *, verify_grid=False):
    ui.doubleClick(*cell, interval=0.1)
    ui.hotkey(MOD, "a")
    ui.write(value, interval=0.07)
    ui.press("enter")
    wait_text(app, value, grid_a2=verify_grid, cell=cell if verify_grid else None)


def a2(path):
    with ZipFile(path) as workbook:
        return read_a2(workbook)


def read_a2(workbook):
    sheet = ET.fromstring(workbook.read("xl/worksheets/sheet1.xml"))
    cell = sheet.find(".//s:c[@r='A2']", NS)
    if cell is None:
        return None
    if cell.get("t") == "s":
        strings = ET.fromstring(workbook.read("xl/sharedStrings.xml"))
        cell = strings.findall("s:si", NS)[int(cell.findtext("s:v", namespaces=NS))]
    return "".join(cell.itertext()).strip()


def smoke(program, directory, apps):
    work = directory / "smoke.ro"
    shutil.copyfile(ROOT / "public/templates/budget.ro", work)
    workbook = directory / "smoke.xlsx"
    shutil.copyfile(N24, workbook)
    original = workbook.read_bytes()
    assert a2(workbook) == BEFORE

    app = start(program, work)
    apps.append(app)
    wait_text(app, "Groceries")
    quit_app(app)
    print(".ro contents opened: PASS", flush=True)

    app = start(program, workbook)
    apps.append(app)
    edit_cell(app, open_xlsx(app, BEFORE), EDITED)
    ui.hotkey(MOD, "s")
    deadline = time.monotonic() + 60
    while workbook.read_bytes() == original and time.monotonic() < deadline:
        if app.poll() is not None:
            raise RuntimeError(f"App exited with code {app.returncode} before saving the original XLSX")
        time.sleep(0.5)
    assert workbook.read_bytes() != original, "Save did not change the original path"
    assert a2(workbook) == EDITED, "Save did not write the new A2 at the original path"
    wait_text(app, "Unchanged", "Saved on this device")
    quit_app(app)
    print("Edit, Save to the original XLSX, and quit: PASS", flush=True)

    app = start(program, workbook)
    apps.append(app)
    open_xlsx(app, EDITED)
    quit_app(app, discard=True)
    print("Relaunch and reopen shows the saved edit: PASS", flush=True)

    custom_workbook = directory / "custom-part.xlsx"
    custom_part = "docProps/custom.xml"
    custom_bytes = b"<Properties/>"
    with ZipFile(N24) as seed, ZipFile(custom_workbook, "w") as target:
        for name in seed.namelist():
            target.writestr(name, seed.read(name))
        target.writestr(custom_part, custom_bytes)
    refused = directory / "structural-refusal.xlsx"
    shutil.copyfile(custom_workbook, refused)
    refused_bytes = refused.read_bytes()

    app = start(program, custom_workbook)
    apps.append(app)
    cell = open_xlsx(app, BEFORE)
    edit_cell(app, cell, EDITED, verify_grid=True)
    print(f"Before Save: grid A2 shows {EDITED!r}", flush=True)
    ui.hotkey(MOD, "s")
    deadline = time.monotonic() + 60
    last_a2 = None
    entries = []
    read_error = None
    ever_changed = False
    while True:
        snapshot = custom_workbook.read_bytes()
        changed = snapshot != refused_bytes
        ever_changed = ever_changed or changed
        try:
            with ZipFile(io.BytesIO(snapshot)) as saved:
                entries = saved.namelist()
                last_a2 = read_a2(saved)
                if last_a2 == EDITED:
                    assert changed, "Save did not change the original path"
                    assert custom_part in entries and saved.read(custom_part) == custom_bytes, "Save changed the unknown custom part"
                    break
            read_error = None
        except (BadZipFile, ET.ParseError, KeyError) as error:
            read_error = repr(error)
        exit_code = app.poll()
        if exit_code is not None or time.monotonic() >= deadline:
            reason = "Timed out" if exit_code is None else f"App exited with code {exit_code}"
            raise AssertionError(
                f"{reason} waiting for {EDITED!r} in A2 at the original path. "
                f"Last A2: {last_a2!r}, ZIP entries: {entries!r}, bytes changed: {ever_changed}, "
                f"last snapshot differs from seed: {changed}, read error: {read_error}"
            )
        time.sleep(0.5)
    print(f"After Save: original XLSX A2 is {last_a2!r}", flush=True)
    wait_text(app, "Unchanged", "Saved on this device")
    quit_app(app)
    print("Plain edit saved in place and preserved the unknown part: PASS", flush=True)

    # Adding a sheet saves in place (Work #1152, #1381; lead-decision on #735
    # c7630654637). Every part the new sheet does not need comes back byte for
    # byte, including the unknown custom part and xl/styles.xml.
    app = start(program, refused)
    apps.append(app)
    ui.click(*open_xlsx(app, BEFORE))
    ui.hotkey("shift", "f11")
    if MAC:
        ui.keyUp("shift")
        ui.keyUp("fn")
    wait_text(app, "Sheet 2")
    ui.hotkey(MOD, "s")
    deadline = time.monotonic() + 60
    while refused.read_bytes() == refused_bytes:
        if app.poll() is not None or time.monotonic() >= deadline:
            raise AssertionError("Save with an added sheet did not update the original XLSX")
        time.sleep(0.5)
    wait_text(app, "Unchanged", "Saved on this device")
    quit_app(app)
    touched = {"[Content_Types].xml", "xl/workbook.xml", "xl/_rels/workbook.xml.rels", "docProps/app.xml", "docProps/core.xml", "xl/worksheets/sheet1.xml"}
    with ZipFile(io.BytesIO(refused_bytes)) as before, ZipFile(refused) as after:
        names = set(after.namelist())
        changed = sorted(n for n in before.namelist() if n not in touched and (n not in names or after.read(n) != before.read(n)))
        sheets = sum(1 for n in names if n.startswith("xl/worksheets/sheet"))
    assert changed == [], f"Save in place dropped or rewrote untouched parts: {changed}"
    assert sheets >= 2, f"the added sheet was not written (worksheets: {sheets})"
    print("Added sheet saved in place and kept every untouched part: PASS", flush=True)


def run(program, directory):
    apps = []
    try:
        smoke(program, directory, apps)
    finally:
        for app in apps:
            if app.poll() is None:
                app.kill()
                app.wait(timeout=10)


if __name__ == "__main__":
    program = Path(sys.argv[1]).resolve(strict=True)
    if MAC:
        # Log the blocking Python frame before macos.sh kills a stuck journey.
        faulthandler.dump_traceback_later(165)
        run(program, Path(sys.argv[2]))
    else:
        with tempfile.TemporaryDirectory(prefix="sheet-installer-smoke-") as directory:
            run(program, Path(directory))
