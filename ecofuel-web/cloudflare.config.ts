import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/worker/index.ts" with { type: "cf-worker" };

export default defineConfig({
  worker: {
    name: "ecofuel-unah",
    compatibilityDate: "2026-11-24",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint,
    workersDev: true,
    assets: {
      htmlHandling: "auto-trailing-slash",
      notFoundHandling: "single-page-application",
    },
    observability: {
      enabled: true,
      logs: { enabled: true, headSamplingRate: 1 },
    },
    env: {
      ASSETS: bindings.assets(),
    },
  },
});
