import type { CoreKit, KitLoader } from "./contracts.js";
import type { CanonicalProjectTransferEntry } from "../public/core-kit/host/project-transfer.js";
import type { WorkerDesignerClient as WorkWorkerClient } from "../public/core-kit/runtime/worker-client.js";
import type { FailureProjection } from "../public/core-kit/runtime/protocol.js";

/**
 * The intact public kit entry served from this origin. It is loaded as a real
 * dynamic module (never bundled or rewritten) so the vendored Worker/WASM pair
 * resolves next to it. Types come from the same intact entry via `contracts`.
 */
export const PUBLIC_CLIENT_ENTRY = "/core-kit/experimental-client.js";
const PUBLIC_WORKER_CLIENT_ENTRY = "/core-kit/runtime/worker-client.js";
const PUBLIC_WORKER_ENTRY = "/core-kit/experimental-client.worker.js";

export function adaptWorkerCapacityReplies(worker: Worker): Worker {
  worker.addEventListener("message", (event: MessageEvent<{ error?: FailureProjection }>) => {
    const { error } = event.data;
    // Work identifies the XML part in collection. The pinned client accepts
    // that field only on row and column limits. The part stays in the message.
    if (error?.code === "capacity_exceeded" && error.limit === "xml_nodes") {
      delete error.collection;
    }
  });
  return worker;
}

export const loadCoreKit: KitLoader = async (): Promise<CoreKit> => {
  const entry = PUBLIC_CLIENT_ENTRY;
  const kit = (await import(/* @vite-ignore */ entry)) as CoreKit;
  if (typeof kit.createExperimentalDesignerClient !== "function") {
    throw new Error("The pinned core kit entry did not expose its public client factory.");
  }
  const { WorkerDesignerClient } = (await import(/* @vite-ignore */ PUBLIC_WORKER_CLIENT_ENTRY)) as {
    WorkerDesignerClient: typeof WorkWorkerClient;
  };
  class SheetDesignerClient extends WorkerDesignerClient {
    async openCanonicalTree(entries: readonly CanonicalProjectTransferEntry[]) {
      return kit.openCanonicalTreeFromEntries(this, entries);
    }
    async openCanonicalTreeWorkingSize(entries: readonly CanonicalProjectTransferEntry[]) {
      kit.preflightCanonicalProjectEntries(entries);
      return this.openProjectWorkingSize(kit.projectTransferFromEntries(entries));
    }
  }
  return {
    ...kit,
    createExperimentalDesignerClient: () => new SheetDesignerClient(() => adaptWorkerCapacityReplies(
      new Worker(PUBLIC_WORKER_ENTRY, { type: "module", name: "tachiko-experimental-designer-runtime" }),
    )),
  };
};
