import type { ImportCompanion } from "../contracts.js";
import { fileCompanion, retainCompanion } from "./import-companion.js";
import { openedXlsxTargets, type OpenedFile } from "./opened-file.js";
import { createContext, useContext } from "react";

/**
 * - `saved`: the host wrote the file where the person chose.
 * - `cancelled`: the person dismissed the Save panel, or leaving was decided;
 *   nothing was written.
 * - `requested`: a browser download was requested; the browser does not
 *   report whether it was saved.
 */
export type SaveOutcome = "saved" | "cancelled" | "requested" | "requested-without-companion";

/**
 * Where exports go. The composition root supplies the host's implementation;
 * the UI never inspects which host it is in.
 */
export interface HostFiles {
  /** True when saveFile reports a completed write or cancellation. */
  confirmsFileSaves?: true;
  /**
   * Save `content` under a name the person can change. Rejects with a
   * readable message when nothing was saved because of a failure.
   */
  saveFile(suggestedName: string, content: Blob | Promise<Blob>, companion?: ImportCompanion): Promise<SaveOutcome>;
  readImportCompanion?(file: File, bytes: ArrayBuffer): Promise<ImportCompanion | undefined>;
  /** The file the OS or File > Open gave the desktop host, once; the browser has none. */
  takeOpenedFile?(): Promise<OpenedFile | null>;
  /** Desktop Home picker, including the same attachments as OS/File > Open. */
  pickWorkFile?(): Promise<OpenedFile | null>;
  pickSpreadsheet?(): Promise<OpenedFile | null>;
}

type PickerHandle = FileSystemFileHandle & {
  requestPermission(options: { mode: "readwrite" }): Promise<PermissionState>;
};
type PickerWindow = Window & {
  showOpenFilePicker?(options: { types: { accept: Record<string, string[]> }[] }): Promise<PickerHandle[]>;
};

async function pickBrowserSpreadsheet(): Promise<OpenedFile | null> {
  try {
    const [handle] = await (window as PickerWindow).showOpenFilePicker!({ types: [
      { accept: { "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": [".xlsx"], "text/plain": [".csv", ".tsv", ".txt"] } },
    ] });
    if (!handle) return null;
    const file = await handle.getFile();
    if (/\.xlsx$/i.test(file.name) && handle.createWritable && handle.requestPermission) {
      let previous = file;
      const requireUnchanged = async () => {
        const current = await handle.getFile();
        if (current.size !== previous.size || current.lastModified !== previous.lastModified) {
          throw new Error("The original file changed since it was opened or last saved.");
        }
      };
      openedXlsxTargets.set(file, async (exportBytes) => {
        if (await handle.requestPermission({ mode: "readwrite" }) !== "granted") return "copy";
        const bytes = await exportBytes();
        await requireUnchanged();
        const writer = await handle.createWritable();
        try {
          await writer.write(bytes);
          await requireUnchanged();
        } catch (error) {
          await writer.abort().catch(() => undefined);
          throw error;
        }
        await writer.close();
        previous = await handle.getFile();
        return "saved";
      });
    }
    return { file };
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return null;
    throw error;
  }
}

/** The browser downloads exports and can retain a picked XLSX's write handle. */
export const BROWSER_HOST_FILES: HostFiles = {
  readImportCompanion: fileCompanion,
  get pickSpreadsheet() {
    return (window as PickerWindow).showOpenFilePicker ? pickBrowserSpreadsheet : undefined;
  },
  async saveFile(suggestedName, content, companion) {
    let companionFailed = false;
    if (companion) {
      try { await retainCompanion(companion); }
      catch { companionFailed = true; }
    }
    const blob = await content;
    const href = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = href;
    anchor.download = suggestedName;
    anchor.hidden = true;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(href), 60_000);
    return companionFailed ? "requested-without-companion" : "requested";
  },
};

export const HostFilesContext = createContext<HostFiles>(BROWSER_HOST_FILES);

export function useHostFiles(): HostFiles {
  return useContext(HostFilesContext);
}

/** The anchor-style download surface the profile export is written against. */
interface AnchorDownloadHost {
  createObjectURL(blob: Blob): string;
  revokeObjectURL(url: string): void;
  createAnchor(): { href: string; download: string; click(): void; remove(): void };
  appendAnchor(anchor: { href: string; download: string; click(): void; remove(): void }): void;
}

/** How a save requested through an anchor-style surface ended. */
export type AnchorSaveSettled = Readonly<{ outcome: SaveOutcome; filename: string }> | Readonly<{ error: string }>;

/**
 * Present `hostFiles` through an anchor-style download surface, for callers
 * written against one. A click hands the blob to the host; how the save ended
 * is reported through `onSettled`, since such callers cannot await it.
 */
export function anchorDownloadHost(hostFiles: HostFiles, onSettled: (settled: AnchorSaveSettled) => void): AnchorDownloadHost {
  const blobs = new Map<string, Blob>();
  let next = 0;
  return {
    createObjectURL: (blob) => {
      const url = `host-file:${next++}`;
      blobs.set(url, blob);
      return url;
    },
    revokeObjectURL: (url) => {
      blobs.delete(url);
    },
    createAnchor: () => {
      const anchor = {
        href: "",
        download: "",
        click() {
          const blob = blobs.get(anchor.href);
          if (!blob) throw new Error("The file to save is no longer available.");
          const filename = anchor.download;
          hostFiles.saveFile(filename, blob).then(
            (outcome) => onSettled({ outcome, filename }),
            (error: unknown) => onSettled({ error: error instanceof Error && error.message ? error.message : "The file was not saved." }),
          );
        },
        remove() {},
      };
      return anchor;
    },
    appendAnchor: () => {},
  };
}
