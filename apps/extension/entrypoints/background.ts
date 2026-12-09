import { MESSAGES } from "@applypilot/constants";
import {
  getStatus,
  listDocuments,
  mergeDocuments,
  registerWorkspace,
  scanDocuments,
  setFolder,
  splitDocument,
  updateDocumentOverride,
  type RequestResult,
} from "../lib/api";

function reply<T>(
  promise: Promise<RequestResult<T>>,
  sendResponse: (response: unknown) => void,
): true {
  void promise
    .then(sendResponse)
    .catch((error: unknown) =>
      sendResponse({
        ok: false,
        status: 0,
        error: error instanceof Error ? error.message : "Unknown error",
      }),
    );
  return true;
}

function statusReply(
  promise: Promise<unknown>,
  sendResponse: (response: unknown) => void,
): true {
  void promise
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

export default defineBackground(() => {
  chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
    const payload = (message ?? {}) as Record<string, unknown>;
    const type = payload.type;

    if (type === MESSAGES.getStatus) {
      return statusReply(getStatus(), sendResponse);
    }

    if (type === MESSAGES.register) {
      const name = payload.name;
      if (typeof name !== "string" || name.trim().length === 0) {
        sendResponse({ status: "unconfigured", workspace: null, apiOrigin: "", error: "Name required" });
        return false;
      }
      return statusReply(registerWorkspace(name.trim()), sendResponse);
    }

    if (type === MESSAGES.documentsList) {
      return reply(listDocuments(), sendResponse);
    }

    if (type === MESSAGES.documentsScan) {
      return reply(scanDocuments(), sendResponse);
    }

    if (type === MESSAGES.folderSet) {
      const rootPath = payload.rootPath;
      if (typeof rootPath !== "string" || rootPath.trim().length === 0) {
        sendResponse({ ok: false, status: 400, error: "Folder path is required" });
        return false;
      }
      return reply(setFolder(rootPath.trim()), sendResponse);
    }

    if (type === MESSAGES.documentOverride) {
      const id = payload.id;
      const override = payload.override;
      if (typeof id !== "string" || typeof override !== "object" || override === null) {
        sendResponse({ ok: false, status: 400, error: "Document id and override are required" });
        return false;
      }
      return reply(updateDocumentOverride(id, override as Record<string, unknown>), sendResponse);
    }

    if (type === MESSAGES.documentsMerge) {
      const keepId = payload.keepId;
      const otherId = payload.otherId;
      if (typeof keepId !== "string" || typeof otherId !== "string") {
        sendResponse({ ok: false, status: 400, error: "Both document ids are required" });
        return false;
      }
      return reply(mergeDocuments(keepId, otherId), sendResponse);
    }

    if (type === MESSAGES.documentSplit) {
      const id = payload.id;
      const format = payload.format;
      if (typeof id !== "string" || (format !== "PDF" && format !== "DOCX")) {
        sendResponse({ ok: false, status: 400, error: "Document id and format are required" });
        return false;
      }
      return reply(splitDocument(id, format), sendResponse);
    }

    return false;
  });

  chrome.runtime.onInstalled.addListener(() => {
    void getStatus();
  });
});
