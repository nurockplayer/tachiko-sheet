# Tachiko Sheet 1.0.0

## Changelog

Since the v0.1.0-preview.11 release, Sheet has gained editable blank workbooks with positional entry, broader Excel-style editing (including formatting, fill, zoom, frozen columns, and worksheet tab and row/column controls), and more complete save, reopen, and import/export flows. The release also improves large-sheet editing responsiveness and exercises installed desktop builds through save and reopen.

## Install

The GitHub Release includes four installers: the universal macOS DMG, the Windows x64 setup executable, the Linux x64 AppImage, and the Linux x64 `.deb`. Each installer includes `THIRD_PARTY_LICENSES.md`; `SHA256SUMS.txt` lists checksums for the release files.

**macOS 13 or later (Apple Silicon or Intel):** open the DMG and drag Tachiko Sheet to Applications, then open the app. The app is not Developer ID signed or notarized, so Gatekeeper may block the first launch. In System Settings > Privacy & Security, choose **Open Anyway** for Tachiko Sheet and confirm the prompt. With Homebrew, run `brew install --cask nurockplayer/tap/tachiko-sheet`.

**Windows 10 or 11 (x64):** run the setup executable. The installer is unsigned, so Microsoft Defender SmartScreen may show “Windows protected your PC”; choose **More info**, then **Run anyway** to continue.

**Linux (x64, Ubuntu 24.04 or later):** install the `.deb` with `sudo apt install ./Tachiko-Sheet-*.deb`. Or make the AppImage executable with `chmod +x Tachiko-Sheet-*.AppImage` and run it. The AppImage needs FUSE 2; on Ubuntu install it with `sudo apt install libfuse2t64`.

To check downloaded files on macOS or Linux, run `shasum -a 256 -c SHA256SUMS.txt` in the directory containing the files. On Windows, compare each file's SHA-256 from `Get-FileHash <file> -Algorithm SHA256` with its entry in `SHA256SUMS.txt`.

## Accepted limits

- Work's remaining [#668 slices 6–10](https://github.com/nurockplayer/tachiko-work/issues/668#issuecomment-7260226421) are deferred to 1.1; the 1.0 Auto-column boundaries include aggregates and totals, Find and sort, positional range aggregates, partial/future-row A1 binding, mixed or formula XLSX import as Auto, Auto-to-declared retyping, and raw A1 formulas targeting unallocated cells.
- [Work #944](https://github.com/nurockplayer/tachiko-work/issues/944) is planned for 1.1: a blank workbook cannot yet accept formulas at unallocated positions, including formulas entered at A1.
- [Work #1038](https://github.com/nurockplayer/tachiko-work/issues/1038): after deleting a referenced row, some Auto formulas using fixed nonnumeric LOOKUP keys or fixed-cell SUMIF/COUNTIF criteria may be refused instead of remaining as exportable `#REF!` results.
- [Work #1045](https://github.com/nurockplayer/tachiko-work/issues/1045): Cut → Paste Values into unused rows or columns takes separate allocation and edit Undo steps rather than one atomic step.
- [Work #1088](https://github.com/nurockplayer/tachiko-work/issues/1088): XLSX export preflight may fail when a Number formula depends on a cell containing `#REF!`.
- [Sheet #647](https://github.com/nurockplayer/tachiko-sheet/issues/647): another app that keeps a workbook open may write to the old file after Sheet replaces it during in-place Save; Sheet cannot detect that later write.
- [Sheet #661](https://github.com/nurockplayer/tachiko-sheet/issues/661): automated coverage for preserving file ownership is not guaranteed on macOS or unprivileged Linux runners.
- [Sheet #665](https://github.com/nurockplayer/tachiko-sheet/issues/665): an edit made while a workbook is opening may be lost if a later background read fails.
- [Sheet #666](https://github.com/nurockplayer/tachiko-sheet/issues/666): the macOS installer smoke has once hung while reopening an XLSX after Save, although a rerun passed.
- [Work #932](https://github.com/nurockplayer/tachiko-work/issues/932): one WASM XLSX import sample's cold inspect measured 1.58× its median time against a 1.5× budget.
