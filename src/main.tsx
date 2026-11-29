import { createRoot } from "react-dom/client";
import { Profiler } from "react";
import { App } from "./App.js";
import { loadCoreKit } from "./core-loader.js";
import { createLocalCopies } from "./host/local-copies.js";
import { createSheetRuntime } from "./runtime/session.js";
import { createBrowserAppearancePreferencePort } from "./host/appearance-preference.js";
import { createAppearancePreferenceController } from "./application/appearance-preference.js";
import {
  applyResolvedProfile,
  resolveBuiltInInterfaceProfile,
  resolveInterfaceProfile,
} from "./ui/interface-profile/index.js";
import type { KitLoader } from "./contracts.js";
import { BROWSER_HOST_COPY, DESKTOP_HOST_COPY, HostCopyContext } from "./ui/host-copy.js";
import { BROWSER_HOST_FILES, HostFilesContext } from "./host/host-files.js";

/**
 * Boots the production composition. In the acceptance build only, the test
 * module is loaded statically behind this mode gate, wraps the real kit loader
 * and installs observation/fault hooks before the runtime is created. The
 * production build compiles this branch away and ships no hook module or global.
 */
async function boot(): Promise<void> {
  const root = document.getElementById("root");
  if (!root) throw new Error("The application root element is missing.");

  const appearancePreference = createAppearancePreferenceController(
    createBrowserAppearancePreferencePort(),
    (choice) => {
      const resolvedProfile = choice.kind === "built-in"
        ? resolveBuiltInInterfaceProfile(choice.profileId, choice.density)
        : resolveInterfaceProfile(choice.profile);
      if (!resolvedProfile.ok || !applyResolvedProfile(document.documentElement, resolvedProfile.value)) {
        throw new Error("The selected interface profile could not be applied.");
      }
    },
  );

  let kitLoader: KitLoader = loadCoreKit;
  if (import.meta.env.MODE === "acceptance") {
    const acceptance = await import("./acceptance/sheet-foundation.js");
    kitLoader = acceptance.wrapKitLoader(loadCoreKit);
    const runtime = createSheetRuntime(kitLoader);
    const copies = createLocalCopies();
    acceptance.installAcceptance({ runtime, copies, kitLoader });
    createRoot(root).render(
      <Profiler id="Sheet" onRender={(_id, _phase, actualDuration, _base, startTime, commitTime) => {
        performance.mark(`g1:react:${actualDuration}:${commitTime - startTime}`, { startTime: commitTime });
      }}>
        <App runtime={runtime} copies={copies} appearancePreference={appearancePreference} />
      </Profiler>,
    );
    return;
  }

  let hostCopy = BROWSER_HOST_COPY;
  let hostFiles = BROWSER_HOST_FILES;
  if (import.meta.env.MODE === "desktop") {
    // The desktop app binds the same kit client to the native Rust runtime.
    const { createNativeKitLoader } = await import("./host/native-runtime.js");
    const { tauriRuntimeTransport } = await import("./host/tauri-runtime-transport.js");
    kitLoader = createNativeKitLoader(tauriRuntimeTransport);
    hostCopy = DESKTOP_HOST_COPY;
    hostFiles = (await import("./host/tauri-host-files.js")).tauriHostFiles;
  }

  const runtime = createSheetRuntime(kitLoader);
  // Portable local copies use IndexedDB on both hosts. External desktop .ro
  // Open/Download remains separately gated in App.
  const copies = createLocalCopies();
  createRoot(root).render(
    <HostCopyContext.Provider value={hostCopy}>
      <HostFilesContext.Provider value={hostFiles}>
        <App runtime={runtime} copies={copies} appearancePreference={appearancePreference} />
      </HostFilesContext.Provider>
    </HostCopyContext.Provider>,
  );
}

void boot();
