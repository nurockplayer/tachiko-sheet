import { flushSync } from "react-dom";
import type { GridNavigationPosition } from "./grid-navigation.js";

interface TableTabEntry {
  text: string;
  commit?: "Tab" | "Enter";
}

interface PendingTableTab {
  generation: number;
  entries: TableTabEntry[];
  collecting: boolean;
}

type EditorInput = HTMLInputElement | HTMLTextAreaElement;
export type CarriedTableTab = ReturnType<ReturnType<typeof createPendingTableTab>["begin"]>;

export function createPendingTableTab() {
  let pending: PendingTableTab | null = null;
  let resumeEntry: (entry: TableTabEntry) => void = () => {};
  // Work can confirm an allocation before the render that unlocks editing; a
  // replay that waits for that render is not silently refused.
  let replayReady = true;
  let deferredResume: (() => void) | null = null;

  return {
    connectReplay(
      clipboardPosition: (target: EventTarget | null, includeUnallocated: boolean) => GridNavigationPosition | null,
      beginEdit: (entity: string, field: string, text: string) => void,
      editorInputRef: { current: EditorInput | null },
      ready: boolean,
    ): void {
      replayReady = ready;
      if (ready && deferredResume) queueMicrotask(deferredResume);
      if (ready) deferredResume = null;
      resumeEntry = ({ text, commit }) => {
        const destination = clipboardPosition(document.activeElement, true);
        if (!destination) return;
        flushSync(() => beginEdit(destination.entity, destination.field, text));
        if (commit) editorInputRef.current?.dispatchEvent(new KeyboardEvent("keydown", { key: commit, bubbles: true, cancelable: true }));
      };
    },

    captureKey(
      event: Event,
      editorInput: EditorInput | null,
      generation: number,
      isComposing: () => boolean,
    ): "handled" | "cancel" | undefined {
      const tab = pending;
      if (!tab?.collecting || tab.generation !== generation || !(event instanceof KeyboardEvent) ||
          (event.target !== editorInput && event.target !== document.body)) return;
      if (["Shift", "Control", "Alt", "Meta", "AltGraph", "CapsLock"].includes(event.key)) return "handled";
      if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing || event.keyCode === 229 || isComposing()) return;

      const last = tab.entries.at(-1);
      if (event.key.length === 1 && (event.key !== " " || (last && !last.commit))) {
        if (last && !last.commit) last.text += event.key;
        else tab.entries.push({ text: event.key });
      } else if (event.key === "Backspace" && !last?.commit) {
        if (last) {
          last.text = last.text.slice(0, -1);
          if (!last.text) tab.entries.pop();
        }
      } else if (last && !last.commit && !event.shiftKey && !event.repeat && (event.key === "Enter" || event.key === "Tab")) {
        last.commit = event.key;
      } else {
        return "cancel";
      }
      event.preventDefault();
      event.stopPropagation();
      return "handled";
    },

    begin(generation: number | null) {
      // The adjacent cell cannot receive input until Work confirms allocation.
      // A replayed commit that allocates nothing still carries the keys queued behind it.
      const queued = pending?.collecting === false ? pending : null;
      const tab = generation === null && !queued?.entries.length ? null : {
        generation: generation ?? queued!.generation,
        entries: queued?.entries ?? [],
        collecting: true,
      };
      if (tab) pending = tab;
      const release = () => {
        if (tab && pending === tab) pending = null;
      };
      const resume = (isCurrent: () => boolean) => {
        if (!tab || pending !== tab) return;
        if (!isCurrent()) return release();
        if (!replayReady) {
          deferredResume = () => resume(isCurrent);
          return;
        }
        tab.collecting = false;
        const entry = tab.entries.shift();
        if (entry) resumeEntry(entry);
        release();
      };

      return {
        release,
        continueCarried(isCurrent: () => boolean): void {
          if (generation === null && tab) requestAnimationFrame(() => resume(isCurrent));
        },
        focusAfterCommit(
          isCurrent: () => boolean,
          withAppFocus: (move: () => void) => void,
          start: GridNavigationPosition | null,
          startRef: { current: GridNavigationPosition | null },
          focusWrittenCell: () => GridNavigationPosition | null,
        ): void {
          requestAnimationFrame(() => {
            let movedAcross = false;
            if (isCurrent()) withAppFocus(() => {
              const writtenPosition = focusWrittenCell();
              startRef.current = writtenPosition && start?.entity === writtenPosition.entity ? start : writtenPosition;
              movedAcross = writtenPosition !== null;
            });
            if (generation === null) return;
            if (movedAcross) resume(isCurrent);
            else release();
          });
        },
      };
    },
  };
}
