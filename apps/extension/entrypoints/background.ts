import { MESSAGES } from "@applypilot/constants";
import { getStatus, registerWorkspace } from "../lib/api";

export default defineBackground(() => {
  chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
    const type = (message as { type?: string } | null)?.type;

    if (type === MESSAGES.getStatus) {
      void getStatus()
        .then(sendResponse)
        .catch((error: unknown) =>
          sendResponse({
            status: "offline",
            workspace: null,
            apiOrigin: "",
            error: error instanceof Error ? error.message : "Unknown error",
          }),
        );
      return true;
    }

    if (type === MESSAGES.register) {
      const name = (message as { name?: unknown }).name;
      if (typeof name !== "string" || name.trim().length === 0) {
        sendResponse({ status: "unconfigured", workspace: null, apiOrigin: "", error: "Name required" });
        return false;
      }
      void registerWorkspace(name.trim())
        .then(sendResponse)
        .catch((error: unknown) =>
          sendResponse({
            status: "offline",
            workspace: null,
            apiOrigin: "",
            error: error instanceof Error ? error.message : "Unknown error",
          }),
        );
      return true;
    }

    return false;
  });

  chrome.runtime.onInstalled.addListener(() => {
    void getStatus();
  });
});
