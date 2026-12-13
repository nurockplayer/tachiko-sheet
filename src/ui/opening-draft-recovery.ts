import { NATIVE_RUNTIME_STOPPED_MESSAGE } from "../host/native-runtime-stopped.js";

/** The native channel stays stopped once it reports it, so a retry on it can never succeed (#744). */
export function nativeRuntimeStopped(error: unknown): boolean {
  let cause = error;
  while (cause instanceof Error) {
    if (cause.message.startsWith(NATIVE_RUNTIME_STOPPED_MESSAGE)) return true;
    cause = cause.cause;
  }
  return false;
}

/** Offer Enter only while a refresh can still apply the opening draft. */
export function openingDraftNote(stopped: boolean | undefined, restart: string): string {
  return stopped
    ? `Tachiko Sheet stopped working in the background, so your draft can’t be applied. Copy it if you need it. ${restart}`
    : "Press Enter to refresh and apply your draft, or Escape to cancel it.";
}
