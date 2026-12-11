import { configDefaults, defineConfig, mergeConfig } from "vitest/config";
import viteConfig from "./vite.config.js";

export default defineConfig(env => mergeConfig(viteConfig(env), {
  test: {
    exclude: [
      ...configDefaults.exclude,
      "src/host/local-copies.test.mjs", // Run by test:unit.
      // Executed through Node by tests/scripts/node-suites.test.mjs.
      "scripts/clean-code.test.mjs",
      "scripts/core-kit-fetch.test.mjs",
      "tests/scripts/product-acceptance-shards.test.mjs",
      "tests/scripts/product-acceptance-step.test.mjs",
    ],
  },
}));
