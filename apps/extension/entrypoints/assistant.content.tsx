import { MESSAGES } from "@applypilot/constants";
import { createRoot } from "react-dom/client";
import AssistantApp from "../components/AssistantApp";
import {
  detectFormFields,
  fillForm,
  getReviewResult,
  installFrameBridge,
  reviewAndFillForm,
  watchNeedsYouFields,
  type FillFilePayload,
  type FillMapping,
} from "../lib/form";

const HOST_ID = "applypilot-assistant-root";

function installRuntimeBridge(): void {
  chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
    const data = (message ?? {}) as Record<string, unknown>;
    const type = data.type;

    if (type === MESSAGES.formDetect) {
      void detectFormFields()
        .then((outcome) =>
          sendResponse({
            ok: true,
            url: location.href,
            title: document.title,
            fields: outcome.fields,
            iframeCount: outcome.iframeCount,
            unsupportedShadowRoots: outcome.unsupportedShadowRoots,
          }),
        )
        .catch((error: unknown) =>
          sendResponse({
            ok: false,
            url: location.href,
            error: error instanceof Error ? error.message : "Could not read this page",
          }),
        );
      return true;
    }

    if (type === MESSAGES.formFill) {
      const payload = (data.payload ?? { mappings: [] }) as {
        mappings: FillMapping[];
        file?: FillFilePayload | null;
      };
      void fillForm(payload)
        .then((outcome) => sendResponse({ ok: true, ...outcome }))
        .catch((error: unknown) =>
          sendResponse({
            ok: false,
            filled: 0,
            failed: 0,
            fileOk: null,
            results: [],
            error: error instanceof Error ? error.message : "Could not fill this page",
          }),
        );
      return true;
    }

    if (type === MESSAGES.formReview) {
      const payload = (data.payload ?? { mappings: [] }) as {
        mappings: FillMapping[];
        file?: FillFilePayload | null;
      };
      void reviewAndFillForm(payload)
        .then((outcome) => sendResponse({ ok: true, modalShown: true, ...outcome }))
        .catch((error: unknown) =>
          sendResponse({
            ok: false,
            filled: 0,
            failed: 0,
            fileOk: null,
            results: [],
            error: error instanceof Error ? error.message : "Could not open the review panel",
          }),
        );
      return true;
    }

    if (type === MESSAGES.formWatchNeedsYou) {
      const fields = Array.isArray(data.fields) ? data.fields : [];
      watchNeedsYouFields(fields as Array<{ fieldId: string; label: string }>);
      sendResponse({ ok: true });
      return false;
    }

    if (type === MESSAGES.panelOpen) {
      window.dispatchEvent(new CustomEvent("applypilot:open"));
      sendResponse({ ok: true });
      return false;
    }

    if (type === MESSAGES.getReviewResult) {
      const stored = getReviewResult();
      if (stored.error && !stored.outcome) {
        sendResponse({ ok: false, error: stored.error });
        return false;
      }
      const outcome = stored.outcome;
      if (!outcome) {
        sendResponse({ ok: false, error: "no outcome stored" });
        return false;
      }
      sendResponse({
        ok: true,
        outcome: {
          ok: true,
          filled: outcome.filled ?? 0,
          failed: outcome.failed ?? 0,
          fileOk: outcome.fileOk ?? null,
          results: outcome.results ?? [],
          modalShown: outcome.modalShown,
        },
      });
      return false;
    }

    return false;
  });
}

export default defineContentScript({
  matches: ["<all_urls>"],
  allFrames: true,
  runAt: "document_idle",
  main() {
    if (window.top !== window) {
      installFrameBridge();
      return;
    }

    installRuntimeBridge();

    if (document.getElementById(HOST_ID)) return;

    const host = document.createElement("div");
    host.id = HOST_ID;
    host.setAttribute("data-applypilot-ui", "true");
    // Inline styles so page CSS (for example `div { ... }`) cannot hide the host.
    host.style.cssText = [
      "all: initial",
      "position: fixed",
      "inset: 0",
      "width: 0",
      "height: 0",
      "z-index: 2147483646",
      "pointer-events: none",
    ].join("; ");

    const shadow = host.attachShadow({ mode: "open" });
    const container = document.createElement("div");
    shadow.appendChild(container);

    let root = createRoot(container);

    const mount = () => {
      if (!host.isConnected) {
        document.documentElement.appendChild(host);
        if (!root) {
          root = createRoot(container);
        }
        root.render(<AssistantApp />);
      }
    };

    mount();

    // Some single-page apps rewrite the DOM. Put the host back if it is removed.
    // Greenhouse in particular may replace document.documentElement innerHTML.
    // Use multiple observer targets and a fallback check.
    const observer1 = new MutationObserver(() => {
      if (!host.isConnected) mount();
    });
    observer1.observe(document.documentElement, { childList: true, subtree: true });

    const observer2 = new MutationObserver(() => {
      if (!host.isConnected) mount();
    });
    observer2.observe(document.body, { childList: true, subtree: true });

    // Fallback: re-mount if host is detached (SPA navigation without childList)
    let fallbackId = setInterval(() => {
      if (!host.isConnected) {
        mount();
        // Stop after first successful re-mount
        clearInterval(fallbackId);
      }
    }, 500);
  },
});
