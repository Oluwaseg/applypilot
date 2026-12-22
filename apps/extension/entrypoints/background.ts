import { MESSAGES } from "@applypilot/constants";
import type {
  CaptureJobInput,
  DetectFormResponseDto,
  FillFormPayloadDto,
  FillFormResponseDto,
  JobExtractResponseDto,
} from "@applypilot/shared-types";
import {
  captureJob,
  fetchDocumentFile,
  getJob,
  getJobMatch,
  getStatus,
  listDocuments,
  matchJob,
  planAutofill,
  selectResume,
  type AutofillPlanRequest,
  mergeDocuments,
  registerWorkspace,
  scanDocuments,
  setFolder,
  pickFolder,
  splitDocument,
  tailorDocument,
  exportDocumentPdf,
  listTailoredDocuments,
  updateDocumentOverride,
  getApplication,
  saveApplication,
  getSavedAnswers,
  saveSavedAnswers as setSavedAnswers,
  type RequestResult,
} from "../lib/api";
import { extractJobSnapshot } from "../lib/extract";

async function extractFromActiveTab(): Promise<JobExtractResponseDto> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const url = tab?.url ?? "";
  if (!tab?.id) {
    return { ok: false, url, error: "No active tab" };
  }
  if (!/^https?:/i.test(url)) {
    return {
      ok: false,
      url,
      error: "This page can't be read. Use manual entry instead.",
    };
  }

  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: extractJobSnapshot,
    });
    const snapshot = results[0]?.result;
    if (!snapshot) {
      return { ok: false, url, error: "This page returned no job details" };
    }
    return { ok: true, url: snapshot.url || url, snapshot };
  } catch (error) {
    return {
      ok: false,
      url,
      error: error instanceof Error ? error.message : "Could not read this page",
    };
  }
}

function tabErrorMessage(error: unknown, fallback: string): string {
  const message = error instanceof Error ? error.message : "";
  if (/receiving end does not exist|could not establish connection/i.test(message)) {
    return "The ApplyPilot assistant is not connected to this page yet. Refresh the page and try again.";
  }
  return message || fallback;
}

async function detectFromActiveTab(): Promise<DetectFormResponseDto> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const url = tab?.url ?? "";
  if (!tab?.id) return { ok: false, url, error: "No active tab" };
  if (!/^https?:/i.test(url)) {
    return { ok: false, url, error: "This page cannot be read. Open the application form." };
  }

  try {
    const response = (await chrome.tabs.sendMessage(tab.id, {
      type: MESSAGES.formDetect,
    })) as DetectFormResponseDto | undefined;
    if (!response) {
      return { ok: false, url, error: "This page returned no form fields" };
    }
    return response;
  } catch (error) {
    return { ok: false, url, error: tabErrorMessage(error, "Could not read this page") };
  }
}

async function fillActiveTab(payload: FillFormPayloadDto): Promise<FillFormResponseDto> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) {
    return { ok: false, filled: 0, failed: 0, fileOk: null, results: [], error: "No active tab" };
  }
  if (!/^https?:/i.test(tab.url ?? "")) {
    return {
      ok: false,
      filled: 0,
      failed: 0,
      fileOk: null,
      results: [],
      error: "This page cannot be filled",
    };
  }

  try {
    const response = (await chrome.tabs.sendMessage(tab.id, {
      type: MESSAGES.formFill,
      payload,
    })) as FillFormResponseDto | undefined;
    if (!response) {
      return {
        ok: false,
        filled: 0,
        failed: 0,
        fileOk: null,
        results: [],
        error: "The page returned no fill result",
      };
    }
    return response;
  } catch (error) {
    return {
      ok: false,
      filled: 0,
      failed: 0,
      fileOk: null,
      results: [],
      error: tabErrorMessage(error, "Could not fill this page"),
    };
  }
}

async function reviewFromActiveTab(payload: FillFormPayloadDto): Promise<FillFormResponseDto> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) {
    return { ok: false, filled: 0, failed: 0, fileOk: null, results: [], error: "No active tab" };
  }
  if (!/^https?:/i.test(tab.url ?? "")) {
    return {
      ok: false,
      filled: 0,
      failed: 0,
      fileOk: null,
      results: [],
      error: "This page cannot be filled",
    };
  }
  try {
    const response = (await chrome.tabs.sendMessage(tab.id, {
      type: MESSAGES.formReview,
      payload,
    })) as FillFormResponseDto | undefined;
    if (!response) {
      return {
        ok: false,
        filled: 0,
        failed: 0,
        fileOk: null,
        results: [],
        error: "Review panel did not open",
      };
    }
    return response;
  } catch (error) {
    return {
      ok: false,
      filled: 0,
      failed: 0,
      fileOk: null,
      results: [],
      error: tabErrorMessage(error, "Could not open review panel"),
    };
  }
}

async function getReviewResultFromActiveTab(): Promise<{ ok: boolean; outcome?: FillFormResponseDto; error?: string }> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) {
    return { ok: false, error: "No active tab" };
  }
  try {
    const response = (await chrome.tabs.sendMessage(tab.id, {
      type: MESSAGES.getReviewResult,
    })) as { ok: boolean; outcome?: FillFormResponseDto; error?: string } | undefined;
    return response ?? { ok: false, error: "no result yet" };
  } catch (error) {
    return { ok: false, error: tabErrorMessage(error, "Could not read review result") };
  }
}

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

function extractReply(
  promise: Promise<JobExtractResponseDto>,
  sendResponse: (response: unknown) => void,
): true {
  void promise
    .then(sendResponse)
    .catch((error: unknown) =>
      sendResponse({
        ok: false,
        url: "",
        error: error instanceof Error ? error.message : "Unknown error",
      }),
    );
  return true;
}

function rawReply<T>(
  promise: Promise<T>,
  sendResponse: (response: unknown) => void,
): true {
  void promise
    .then(sendResponse)
    .catch((error: unknown) =>
      sendResponse({
        ok: false,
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

    if (type === MESSAGES.folderPick) {
      return reply(pickFolder(), sendResponse);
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

    if (type === MESSAGES.jobExtract) {
      return extractReply(extractFromActiveTab(), sendResponse);
    }

    if (type === MESSAGES.jobCapture) {
      const snapshot = payload.snapshot;
      if (typeof snapshot !== "object" || snapshot === null) {
        sendResponse({ ok: false, status: 400, error: "Job details are required" });
        return false;
      }
      return reply(captureJob(snapshot as CaptureJobInput), sendResponse);
    }

    if (type === MESSAGES.formDetect) {
      return rawReply(detectFromActiveTab(), sendResponse);
    }

    if (type === MESSAGES.formReview) {
      const formPayload = (payload.payload ?? { mappings: [] }) as FillFormPayloadDto;
      return rawReply(reviewFromActiveTab(formPayload), sendResponse);
    }

    if (type === MESSAGES.formFill) {
      const payloadFields = payload.payload;
      if (typeof payloadFields !== "object" || payloadFields === null) {
        sendResponse({
          ok: false,
          filled: 0,
          failed: 0,
          fileOk: null,
          results: [],
          error: "Fill payload is required",
        });
        return false;
      }
      return rawReply(fillActiveTab(payloadFields as FillFormPayloadDto), sendResponse);
    }

    if (type === MESSAGES.getReviewResult) {
      return rawReply(getReviewResultFromActiveTab(), sendResponse);
    }

    if (type === MESSAGES.jobGet) {
      const jobId = payload.jobId;
      if (typeof jobId !== "string" || jobId.length === 0) {
        sendResponse({ ok: false, status: 400, error: "Job id is required" });
        return false;
      }
      return reply(getJob(jobId), sendResponse);
    }

    if (type === MESSAGES.jobMatchGet) {
      const jobId = payload.jobId;
      if (typeof jobId !== "string" || jobId.length === 0) {
        sendResponse({ ok: false, status: 400, error: "Job id is required" });
        return false;
      }
      return reply(getJobMatch(jobId), sendResponse);
    }

    if (type === MESSAGES.jobMatch) {
      const jobId = payload.jobId;
      if (typeof jobId !== "string" || jobId.length === 0) {
        sendResponse({ ok: false, status: 400, error: "Job id is required" });
        return false;
      }
      return reply(matchJob(jobId), sendResponse);
    }

    if (type === MESSAGES.jobSelect) {
      const jobId = payload.jobId;
      const documentId = payload.documentId;
      if (typeof jobId !== "string" || typeof documentId !== "string") {
        sendResponse({ ok: false, status: 400, error: "Job and document ids are required" });
        return false;
      }
      return reply(selectResume(jobId, documentId), sendResponse);
    }

    if (type === MESSAGES.autofillPlan) {
      const input = payload.input;
      if (typeof input !== "object" || input === null) {
        sendResponse({ ok: false, status: 400, error: "Plan input is required" });
        return false;
      }
      return reply(planAutofill(input as AutofillPlanRequest), sendResponse);
    }

    if (type === MESSAGES.documentFile) {
      const downloadPath = payload.downloadPath;
      if (typeof downloadPath !== "string" || downloadPath.length === 0) {
        sendResponse({ ok: false, error: "Download path is required" });
        return false;
      }
      return rawReply(fetchDocumentFile(downloadPath), sendResponse);
    }

    if (type === MESSAGES.applicationGet) {
      const jobId = payload.jobId;
      if (typeof jobId !== "string" || jobId.length === 0) {
        sendResponse({ ok: false, status: 400, error: "Job id is required" });
        return false;
      }
      return reply(getApplication(jobId), sendResponse);
    }

    if (type === MESSAGES.openSettings) {
      const hash = typeof payload.hash === "string" ? payload.hash : "";
      void chrome.tabs.create({ url: chrome.runtime.getURL(`options.html${hash}`) });
      sendResponse({ ok: true });
      return false;
    }

    if (type === MESSAGES.applicationSave) {
      const jobId = payload.jobId;
      const input = payload.input;
      if (typeof jobId !== "string" || typeof input !== "object" || input === null) {
        sendResponse({ ok: false, status: 400, error: "Job id and application data are required" });
        return false;
      }
      return reply(saveApplication(jobId, input as Record<string, unknown>), sendResponse);
    }

    if (type === MESSAGES.savedAnswersGet) {
      return reply(getSavedAnswers(), sendResponse);
    }

    if (type === MESSAGES.savedAnswersSet) {
      const answers = payload.answers;
      if (typeof answers !== "object" || answers === null) {
        sendResponse({ ok: false, status: 400, error: "Saved answers are required" });
        return false;
      }
      return reply(setSavedAnswers(answers as never), sendResponse);
    }

    if (type === MESSAGES.documentTailored) {
      const documentId = payload.documentId;
      if (typeof documentId !== "string" || documentId.length === 0) {
        sendResponse({ ok: false, status: 400, error: "Document id is required" });
        return false;
      }
      void listTailoredDocuments(documentId)
        .then((response) => {
          sendResponse({
            ok: response.ok,
            status: response.status,
            data: { items: response.data ?? [] },
            error: response.error,
          });
        })
        .catch((error: unknown) => {
          sendResponse({
            ok: false,
            status: 0,
            data: { items: [] },
            error: error instanceof Error ? error.message : "Unknown error",
          });
        });
      return true;
    }

    if (type === MESSAGES.documentExportPdf) {
      const documentId = payload.documentId;
      if (typeof documentId !== "string" || documentId.length === 0) {
        sendResponse({ ok: false, status: 400, error: "Document id is required" });
        return false;
      }
      return reply(exportDocumentPdf(documentId), sendResponse);
    }

    if (type === MESSAGES.documentTailor) {
      const documentId = payload.documentId;
      const jobId = payload.jobId;
      if (typeof documentId !== "string" || typeof jobId !== "string") {
        sendResponse({ ok: false, status: 400, error: "Document and job ids are required" });
        return false;
      }
      return reply(tailorDocument(documentId, jobId), sendResponse);
    }

    sendResponse({ ok: false, status: 400, error: `Unknown message type: ${String(type)}` });
    return false;
  });

  chrome.commands?.onCommand.addListener((command) => {
    if (command !== "open-assistant") return;
    void chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
      if (!tab?.id) return;
      void chrome.tabs.sendMessage(tab.id, { type: MESSAGES.panelOpen });
    });
  });

  chrome.runtime.onInstalled.addListener(() => {
    void getStatus();
  });
});
