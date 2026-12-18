/**
 * Functions in this file are injected into the page with
 * chrome.scripting.executeScript({ func }). They must be completely
 * self-contained: no imports, no module-level values, helpers nested inside.
 */

export interface DetectedField {
  fieldId: string;
  tag: "input" | "select" | "textarea" | "contenteditable";
  type: string;
  name: string;
  id: string;
  label: string;
  placeholder: string;
  ariaLabel: string;
  autocomplete: string;
  required: boolean;
  options: Array<{ value: string; label: string }>;
  accept: string;
}

export interface DetectOutcome {
  fields: DetectedField[];
  iframeCount: number;
  unsupportedShadowRoots: number;
}

export interface FillMapping {
  fieldId: string;
  value: string;
  type: string;
  tag: string;
}

export interface FillFilePayload {
  fieldId: string;
  name: string;
  mime: string;
  base64: string;
}

export interface FillOutcome {
  filled: number;
  failed: number;
  fileOk: boolean | null;
  results: Array<{ fieldId: string; ok: boolean; error?: string }>;
}

/** Runs inside the page: finds form fields, including open shadow roots. */
export function detectFormFields(): DetectOutcome {
  const attribute = "data-applypilot-id";
  const found: DetectedField[] = [];
  let iframeCount = 0;
  let unsupportedShadowRoots = 0;
  let counter = 0;
  const seen = new Set<Element>();

  const isVisible = (element: HTMLElement): boolean => {
    if (element.hidden) return false;
    if (element.getAttribute("aria-hidden") === "true") return false;
    return element.getClientRects().length > 0;
  };

  const isField = (element: Element): element is HTMLElement => {
    if (element instanceof HTMLInputElement) {
      return !["hidden", "submit", "button", "reset", "image", "password"].includes(
        element.type,
      );
    }
    if (element instanceof HTMLSelectElement || element instanceof HTMLTextAreaElement) {
      return true;
    }
    const editable = element.getAttribute("contenteditable");
    return editable === "" || editable === "true" || editable === "plaintext-only";
  };

  const clean = (value: string | null | undefined): string =>
    (value ?? "").replace(/\s+/g, " ").trim().slice(0, 200);

  const labelFromAria = (element: HTMLElement, root: ParentNode): string => {
    const ids = (element.getAttribute("aria-labelledby") ?? "").split(/\s+/).filter(Boolean);
    if (ids.length === 0) return "";
    return ids
      .map((id) => clean(root.querySelector(`#${CSS.escape(id)}`)?.textContent))
      .filter(Boolean)
      .join(" ");
  };

  const labelFor = (element: HTMLElement, root: ParentNode): string => {
    const fromAria = labelFromAria(element, root);
    if (fromAria) return fromAria;

    const ariaLabel = clean(element.getAttribute("aria-label"));
    if (ariaLabel) return ariaLabel;

    const id = element.getAttribute("id");
    if (id) {
      const explicit = root.querySelector(`label[for="${CSS.escape(id)}"]`);
      const text = clean(explicit?.textContent);
      if (text) return text;
    }

    const wrapping = element.closest("label");
    const wrapped = clean(wrapping?.textContent);
    if (wrapped) return wrapped;

    const previous = element.previousElementSibling;
    const adjacent = clean(previous?.textContent);
    if (adjacent) return adjacent;

    return clean(element.getAttribute("placeholder"));
  };

  /** Radios and checkboxes are labelled "Yes"/"No"; the question is the legend. */
  const choiceLabel = (element: HTMLElement, root: ParentNode): string => {
    const label = labelFor(element, root);
    if (!(element instanceof HTMLInputElement)) return label;
    if (element.type !== "radio" && element.type !== "checkbox") return label;
    if (!/^(yes|no|true|false|on|off)$/i.test(label)) return label;
    const legend = clean(element.closest("fieldset")?.querySelector("legend")?.textContent);
    return legend ? `${legend} — ${label}` : label;
  };

  const choiceOptions = (
    element: HTMLInputElement,
    root: ParentNode,
  ): Array<{ value: string; label: string }> => {
    if (element.type !== "radio" || !element.name) return [];
    return Array.from(
      root.querySelectorAll<HTMLInputElement>('input[type="radio"]'),
    )
      .filter((radio) => radio.name === element.name)
      .map((radio) => ({
        value: radio.value,
        label: clean(radio.closest("label")?.textContent) || radio.value,
      }));
  };

  const radioGroupsByRoot = new WeakMap<ParentNode, Set<string>>();

  const pushField = (element: HTMLElement, root: ParentNode): void => {
    if (seen.has(element)) return;
    seen.add(element);
    if (!isVisible(element)) return;
    if (
      element instanceof HTMLInputElement ||
      element instanceof HTMLSelectElement ||
      element instanceof HTMLTextAreaElement
    ) {
      if (element.disabled || element.hasAttribute("disabled")) return;
      if (
        element instanceof HTMLInputElement &&
        (element.readOnly || element.hasAttribute("readonly"))
      ) {
        return;
      }
    }

    // One field per radio group: the group's options carry the choices.
    if (element instanceof HTMLInputElement && element.type === "radio" && element.name) {
      const groups = radioGroupsByRoot.get(root) ?? new Set<string>();
      if (groups.has(element.name)) return;
      groups.add(element.name);
      radioGroupsByRoot.set(root, groups);
    }

    let tag: DetectedField["tag"] = "input";
    let type = "text";
    if (element instanceof HTMLSelectElement) {
      tag = "select";
      type = element.multiple ? "select-multiple" : "select-one";
    } else if (element instanceof HTMLTextAreaElement) {
      tag = "textarea";
      type = "textarea";
    } else if (element instanceof HTMLInputElement) {
      tag = "input";
      type = element.type || "text";
    } else {
      tag = "contenteditable";
      type = "contenteditable";
    }

    let fieldId = element.getAttribute(attribute) ?? "";
    if (!fieldId) {
      counter += 1;
      fieldId = `ap-${counter}`;
      element.setAttribute(attribute, fieldId);
    }

    const options =
      element instanceof HTMLSelectElement
        ? Array.from(element.options).map((option) => ({
            value: option.value,
            label: clean(option.textContent) || option.value,
          }))
        : element instanceof HTMLInputElement && element.type === "radio"
          ? choiceOptions(element, root)
          : [];

    found.push({
      fieldId,
      tag,
      type,
      name: element.getAttribute("name") ?? "",
      id: element.getAttribute("id") ?? "",
      label: choiceLabel(element, root),
      placeholder: clean(element.getAttribute("placeholder")),
      ariaLabel: clean(element.getAttribute("aria-label")),
      autocomplete: clean(element.getAttribute("autocomplete")),
      required:
        (element as HTMLInputElement).required === true ||
        element.hasAttribute("required") ||
        element.getAttribute("aria-required") === "true",
      options,
      accept: clean(element.getAttribute("accept")),
    });
  };

  const visit = (root: ParentNode): void => {
    const all = root.querySelectorAll("*");
    for (const element of Array.from(all)) {
      if (element.tagName === "IFRAME") iframeCount += 1;
      const shadow = (element as HTMLElement).shadowRoot;
      if (shadow) {
        visit(shadow);
      }
      if (isField(element)) pushField(element, root);
    }
  };

  visit(document);

  return { fields: found, iframeCount, unsupportedShadowRoots };
}

/** Runs inside the page: sets values the way a human would, React included. */
export function fillForm(payload: {
  mappings: FillMapping[];
  file?: FillFilePayload | null;
}): FillOutcome {
  const attribute = "data-applypilot-id";
  const nodes = new Map<string, HTMLElement>();
  let fileOk: boolean | null = null;

  const visit = (root: ParentNode): void => {
    for (const element of Array.from(root.querySelectorAll("*"))) {
      const id = element.getAttribute(attribute);
      if (id && element instanceof HTMLElement) nodes.set(id, element);
      const shadow = (element as HTMLElement).shadowRoot;
      if (shadow) visit(shadow);
    }
  };
  visit(document);

  const clean = (value: string | null | undefined): string =>
    (value ?? "").replace(/\s+/g, " ").trim().toLowerCase();

  const dispatch = (element: HTMLElement): void => {
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
    element.dispatchEvent(new Event("blur", { bubbles: true }));
  };

  const setNativeValue = (element: HTMLElement, value: string): boolean => {
    if (element instanceof HTMLSelectElement) {
      const wanted = clean(value);
      const options = Array.from(element.options);
      const match =
        options.find((candidate) => candidate.value === value) ??
        options.find((candidate) => clean(candidate.value) === wanted) ??
        options.find((candidate) => clean(candidate.textContent) === wanted) ??
        options.find((candidate) => {
          const label = clean(candidate.textContent);
          return label.length > 0 && (label.includes(wanted) || wanted.includes(label));
        });

      if (match) {
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set?.call(
          element,
          match.value,
        );
        if (element.value !== match.value) match.selected = true;
        if (element.value !== match.value) {
          try {
            element.value = match.value;
          } catch {
            // A select with no matching option keeps its current value.
          }
        }
        dispatch(element);
        return element.value === match.value;
      }

      // No matching option. Don't guess; report the failure.
      dispatch(element);
      return false;
    }

    let setter: ((this: HTMLElement, value: string) => void) | undefined;
    if (element instanceof HTMLTextAreaElement) {
      setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
    } else if (element instanceof HTMLInputElement) {
      setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    } else {
      element.textContent = value;
    }

    const apply = (next: string): void => {
      if (setter) {
        setter.call(element, next);
      } else if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) {
        element.textContent = next;
      }
      if (
        (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) &&
        element.value !== next
      ) {
        try {
          element.value = next;
        } catch {
          // The field rejects programmatic values; report the failure instead.
        }
      }
      dispatch(element);
    };

    apply(value);

    // Some masked/controlled inputs (notably phone fields) normalise or reject the
    // exact string. Accept the result when the meaningful content landed.
    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
      const actual = element.value;
      if (actual === value) return true;
      const normalise = (text: string): string => text.replace(/\s+/g, " ").trim();
      if (normalise(actual) === normalise(value)) return true;
      const digits = (text: string): string => text.replace(/\D/g, "");
      const wantedDigits = digits(value);
      const actualDigits = digits(actual);
      const phoneLike =
        element instanceof HTMLInputElement &&
        (element.type === "tel" || /phone|mobile|tel/i.test(`${element.name} ${element.id} ${element.autocomplete}`));
      if (wantedDigits.length >= 7 && actualDigits === wantedDigits) return true;
      if (phoneLike && wantedDigits.length >= 7 && actualDigits.length >= 7 && actualDigits.endsWith(wantedDigits.slice(-10))) {
        return true;
      }
      // Last resort for masked inputs: try the digits-only form.
      if (phoneLike && wantedDigits.length >= 7 && actualDigits !== wantedDigits) {
        apply(wantedDigits);
        const retryDigits = digits(element.value);
        if (retryDigits === wantedDigits || (retryDigits.length >= 7 && retryDigits.endsWith(wantedDigits.slice(-10)))) {
          return true;
        }
      }
      return false;
    }

    return element.textContent === value;
  };

  const setRadio = (element: HTMLInputElement, value: string): boolean => {
    const root = element.getRootNode() as Document | ShadowRoot;
    const group = Array.from(
      root.querySelectorAll<HTMLInputElement>(`input[type="radio"]`),
    ).filter((radio) => radio.name !== "" && radio.name === element.name);
    const wanted = clean(value);
    const match =
      group.find((radio) => clean(radio.value) === wanted) ??
      group.find((radio) => {
        const label =
          radio.closest("label")?.textContent ??
          (radio.id
            ? root.querySelector(`label[for="${CSS.escape(radio.id)}"]`)?.textContent
            : "");
        return clean(label) === wanted;
      });
    if (!match) return false;
    match.click();
    if (!match.checked) {
      match.checked = true;
      dispatch(match);
    }
    return match.checked;
  };

  const setCheckbox = (element: HTMLInputElement, value: string): boolean => {
    const wanted = ["true", "yes", "1", "on", "checked"].includes(clean(value));
    if (element.checked !== wanted) element.click();
    return element.checked === wanted;
  };

  const bytesFromBase64 = (base64: string): Uint8Array => {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
  };

  const results: FillOutcome["results"] = [];

  for (const mapping of payload.mappings) {
    const element = nodes.get(mapping.fieldId);
    if (!element) {
      results.push({ fieldId: mapping.fieldId, ok: false, error: "Field not found on this page" });
      continue;
    }
    try {
      let ok = false;
      if (element instanceof HTMLInputElement) {
        if (element.type === "radio") {
          ok = setRadio(element, mapping.value);
        } else if (element.type === "checkbox") {
          ok = setCheckbox(element, mapping.value);
        } else if (element.type === "file") {
          ok = false;
        } else {
          ok = setNativeValue(element, mapping.value);
        }
      } else {
        ok = setNativeValue(element, mapping.value);
      }
      results.push(
        ok
          ? { fieldId: mapping.fieldId, ok: true }
          : { fieldId: mapping.fieldId, ok: false, error: "Value was not accepted" },
      );
    } catch (error) {
      results.push({
        fieldId: mapping.fieldId,
        ok: false,
        error: error instanceof Error ? error.message : "Could not fill this field",
      });
    }
  }

  if (payload.file) {
    const input = nodes.get(payload.file.fieldId);
    if (!(input instanceof HTMLInputElement) || input.type !== "file") {
      fileOk = false;
    } else {
      try {
        const bytes = bytesFromBase64(payload.file.base64);
        const file = new File([bytes.buffer as ArrayBuffer], payload.file.name, {
          type: payload.file.mime,
        });
        const transfer = new DataTransfer();
        transfer.items.add(file);
        input.files = transfer.files;
        dispatch(input);
        fileOk = (input.files?.length ?? 0) > 0;
      } catch {
        fileOk = false;
      }
    }
  }

  return {
    filled: results.filter((result) => result.ok).length,
    failed: results.filter((result) => !result.ok).length,
    fileOk,
    results,
  };
}
