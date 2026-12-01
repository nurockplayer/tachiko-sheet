import type { ImportCompanion } from "../contracts.js";
import { openedFileCompanion } from "./import-companion.js";
import { decodeOpenedFile, openedXlsxTargets, type OpenedFile, type XlsxSaveOutcome } from "./opened-file.js";
import { invoke } from "@tauri-apps/api/core";
import type { HostFiles, SaveOutcome } from "./host-files.js";
import { pageIdentity } from "./tauri-page.js";

const encoder = new TextEncoder();

/** Saves still in progress, counted from the moment one is requested. */
let pending = 0;
/** Saves run one after another, in the order they were requested. */
let queue: Promise<unknown> = Promise.resolve();

/**
 * A save in progress is work the person asked for: leaving now would lose
 * it, so it counts in the Sheet's own unsaved-work guard, which the desktop
 * host consults before closing, quitting or reloading.
 */
window.addEventListener("beforeunload", (event) => {
  if (pending === 0) return;
  event.preventDefault();
  event.returnValue = "";
});

/** `[u64 epoch][u32 name length][name][bytes]`, little-endian. */
export function encodeSaveFrame(saveEpoch: number, name: string, bytes: Uint8Array): Uint8Array {
  const nameBytes = encoder.encode(name);
  const frame = new Uint8Array(12 + nameBytes.byteLength + bytes.byteLength);
  const view = new DataView(frame.buffer);
  view.setBigUint64(0, BigInt(saveEpoch), true);
  view.setUint32(8, nameBytes.byteLength, true);
  frame.set(nameBytes, 12);
  frame.set(bytes, 12 + nameBytes.byteLength);
  return frame;
}

function save(suggestedName: string, content: Blob | Promise<Blob>, companion?: ImportCompanion): Promise<"saved" | "cancelled">;
function save(suggestedName: string, content: Blob, companion: undefined, xlsxToken: string): Promise<XlsxSaveOutcome>;
async function save(suggestedName: string, content: Blob | Promise<Blob>, companion?: ImportCompanion, xlsxToken?: string): Promise<XlsxSaveOutcome> {
  const bytes = new Uint8Array(await (await content).arrayBuffer());
  const metadata = companion ? encoder.encode(JSON.stringify(companion)) : new Uint8Array(0);
  const payload = new Uint8Array(metadata.byteLength + bytes.byteLength);
  payload.set(metadata); payload.set(bytes, metadata.byteLength);
  const frame = encodeSaveFrame(await pageIdentity, suggestedName, payload);
  let outcome: string;
  try {
    // The id lets a transport retry of this save return its original receipt.
    outcome = await invoke<string>("save_export", frame, { headers: {
      "tachiko-save-id": crypto.randomUUID(),
      "tachiko-companion-length": String(metadata.byteLength),
      ...(xlsxToken !== undefined ? { "tachiko-opened-xlsx": xlsxToken } : {}),
    } });
  } catch (error) {
    // The host answers a failure with its own message; anything else means
    // the reply was lost and the file may or may not have been written.
    if (typeof error === "string") throw new Error(error);
    throw new Error(`“${suggestedName}” may not have been saved. Check the file before relying on it.`);
  }
  if (xlsxToken !== undefined && outcome.startsWith("copy:")) return { copyReason: outcome.slice(5) };
  if (xlsxToken !== undefined && outcome.startsWith("notice:")) return { saveNotice: outcome.slice(7) };
  if (outcome !== "saved" && outcome !== "cancelled") {
    throw new Error(`“${suggestedName}” may not have been saved. Check the file before relying on it.`);
  }
  return outcome;
}

async function takeFile(options?: { pick?: boolean; spreadsheet?: boolean }): Promise<OpenedFile | null> {
  const opened = decodeOpenedFile(new Uint8Array(await invoke<ArrayBuffer>("take_opened_file", options)));
  if (opened && "file" in opened) {
    const { file, xlsxToken, xlsxCopyReason } = opened;
    if (xlsxToken !== undefined) {
      openedXlsxTargets.set(file, (exportBytes) => enqueueSave(async () =>
        save(file.name, new Blob([await exportBytes()]), undefined, xlsxToken)));
    } else if (xlsxCopyReason !== undefined) {
      openedXlsxTargets.set(file, xlsxCopyReason);
    }
  }
  return opened;
}

function enqueueSave<T>(write: () => Promise<T>): Promise<T> {
  // Count and order the save before awaits, so leaving sees the pending write.
  pending += 1;
  const run = queue.then(write);
  queue = run.catch(() => undefined);
  return run.finally(() => { pending -= 1; });
}

/** The desktop host writes picked XLSX files and asks where to save exports. */
export const tauriHostFiles: HostFiles = {
  confirmsFileSaves: true,
  pickWorkFile: () => takeFile({ pick: true }),
  pickSpreadsheet: () => takeFile({ spreadsheet: true }),
  takeOpenedFile: () => takeFile(),
  async readImportCompanion(file) { return openedFileCompanion(file); },
  saveFile(suggestedName, content, companion): Promise<SaveOutcome> {
    return enqueueSave(() => save(suggestedName, content, companion));
  },
};
