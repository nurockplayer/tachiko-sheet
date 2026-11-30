import { openedCompanions } from "./import-companion.js";
/** A file the desktop host opened for the page, or why it could not. */
export type OpenedFile = { file: File; xlsxToken?: string; xlsxCopyReason?: string } | { refused: string };
export type XlsxSaveOutcome = "saved" | "cancelled" | { copyReason: string } | { saveNotice: string };
export type XlsxSaveTarget = (exportBytes: () => Promise<ArrayBuffer>) => Promise<XlsxSaveOutcome | "copy">;
export const openedXlsxTargets = new WeakMap<File, XlsxSaveTarget | string>();

const TYPES: Record<string, string> = {
  csv: "text/csv",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

/** `[status][text length: u32 LE][name or message][payload]`; empty when none is waiting. */
export function decodeOpenedFile(frame: Uint8Array): OpenedFile | null {
  if (frame.byteLength === 0) return null;
  if (frame.byteLength < 5) throw new Error("The opened file's reply is malformed.");
  const length = new DataView(frame.buffer, frame.byteOffset, frame.byteLength).getUint32(1, true);
  if (frame.byteLength < 5 + length) throw new Error("The opened file's reply is malformed.");
  const text = new TextDecoder().decode(frame.subarray(5, 5 + length));
  if (frame[0] === 1) return { refused: text };
  const extension = text.split(".").pop()?.toLowerCase() ?? "";
  let offset = 5 + length;
  let attachment: string | undefined;
  if (frame[0] === 2 || frame[0] === 4) {
    if (frame.byteLength < offset + 4) throw new Error("The opened file's reply is malformed.");
    const size = new DataView(frame.buffer, frame.byteOffset + offset, 4).getUint32(0, true);
    offset += 4;
    if (frame.byteLength < offset + size) throw new Error("The opened file's reply is malformed.");
    attachment = new TextDecoder().decode(frame.subarray(offset, offset + size));
    offset += size;
  }
  const xlsxToken = frame[0] === 3
    ? new DataView(frame.buffer, frame.byteOffset, frame.byteLength).getBigUint64(offset, true).toString()
    : undefined;
  if (xlsxToken !== undefined) offset += 8;
  const file = new File([frame.slice(offset)], text, { type: TYPES[extension] ?? "" });
  if (frame[0] === 2 && attachment !== undefined) openedCompanions.set(file, attachment);
  if (frame[0] === 4) return { file, xlsxCopyReason: attachment };
  return { file, ...(xlsxToken !== undefined ? { xlsxToken } : {}) };
}
