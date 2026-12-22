import { defineConfig } from "wxt";
import { APP_NAME, APP_VERSION, API_PORT } from "@applypilot/constants";

export default defineConfig({
  modules: ["@wxt-dev/module-react"],
  manifest: {
    name: APP_NAME,
    description: "Local-first job application assistant",
    version: APP_VERSION,
    permissions: ["storage", "activeTab", "scripting"],
    host_permissions: [`http://127.0.0.1:${API_PORT}/*`],
    commands: {
      "open-assistant": {
        suggested_key: { default: "Alt+Shift+A" },
        description: "Open the ApplyPilot assistant on this page",
      },
    },
  },
});
