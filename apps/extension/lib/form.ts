import { APP_LOGO_DATA_URI } from "./brand";
import { MESSAGES } from "@applypilot/constants";
import { REVIEW_STYLES } from "./reviewStyles";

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
  label?: string;
  source?: string;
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
  modalShown?: boolean;
}

/* ------------------------------------------------------------------ shared */

const OWN_UI_IDS = new Set(["applypilot-assistant-root", "applypilot-review-modal"]);
const FIELD_ID_ATTRIBUTE = "data-applypilot-id";
const FRAME_CHANNEL = "applypilot.frame.v1";
const FRAME_PREFIX = "frame:";

interface OptionChoice {
  value: string;
  label: string;
}

const US_STATES: Record<string, string> = {
  al: "alabama",
  ak: "alaska",
  az: "arizona",
  ar: "arkansas",
  ca: "california",
  co: "colorado",
  ct: "connecticut",
  de: "delaware",
  fl: "florida",
  ga: "georgia",
  hi: "hawaii",
  id: "idaho",
  il: "illinois",
  in: "indiana",
  ia: "iowa",
  ks: "kansas",
  ky: "kentucky",
  la: "louisiana",
  me: "maine",
  md: "maryland",
  ma: "massachusetts",
  mi: "michigan",
  mn: "minnesota",
  ms: "mississippi",
  mo: "missouri",
  mt: "montana",
  ne: "nebraska",
  nv: "nevada",
  nh: "new hampshire",
  nj: "new jersey",
  nm: "new mexico",
  ny: "new york",
  nc: "north carolina",
  nd: "north dakota",
  oh: "ohio",
  ok: "oklahoma",
  or: "oregon",
  pa: "pennsylvania",
  ri: "rhode island",
  sc: "south carolina",
  sd: "south dakota",
  tn: "tennessee",
  tx: "texas",
  ut: "utah",
  vt: "vermont",
  va: "virginia",
  wa: "washington",
  wv: "west virginia",
  wi: "wisconsin",
  wy: "wyoming",
  dc: "district of columbia",
};

const TOKEN_ALIASES: Record<string, string> = {
  ...US_STATES,
  us: "united states",
  usa: "united states",
  uk: "united kingdom",
  uae: "united arab emirates",
};

function cleanText(value: string | null | undefined, max = 500): string {
  return (value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function normalizeText(value: string | null | undefined): string {
  return (value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function canonicalPhrase(value: string | null | undefined): string {
  const normalized = normalizeText(value);
  if (!normalized) return "";
  return normalized
    .split(" ")
    .map((token) => TOKEN_ALIASES[token] ?? token)
    .join(" ");
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function isOwnUiHost(element: Element): boolean {
  if (OWN_UI_IDS.has(element.id)) return true;
  return element.hasAttribute("data-applypilot-ui");
}

function isInsideOwnUi(element: Element): boolean {
  let current: Element | null = element;
  while (current) {
    if (isOwnUiHost(current)) return true;
    current = current.parentElement;
  }
  return false;
}

/* ------------------------------------------------------------- DOM helpers */

function isComboboxElement(element: Element): boolean {
  if (isOwnUiHost(element)) return false;
  const role = (element.getAttribute("role") ?? "").toLowerCase();
  if (role === "combobox") return true;
  const popup = (element.getAttribute("aria-haspopup") ?? "").toLowerCase();
  if (popup === "listbox" && (element instanceof HTMLInputElement || element instanceof HTMLElement)) {
    // Button-style menus in the page header (language, currency) are not
    // application fields. Real inputs are never excluded this way.
    if (
      !(element instanceof HTMLInputElement) &&
      element.closest(
        'header, nav, footer, [role="banner"], [role="navigation"], [role="contentinfo"], [data-automation-id="header"]',
      )
    ) {
      return false;
    }
    return true;
  }
  return element instanceof HTMLInputElement && element.classList.contains("select__input");
}

/** Button-style dropdown triggers (Workday and similar) open on click on
 *  the button itself, not on its wrapper. */
function isButtonCombobox(element: HTMLElement): boolean {
  return (
    element instanceof HTMLButtonElement ||
    (element.getAttribute("role") ?? "").toLowerCase() === "combobox"
  );
}

function isMultiCombobox(element: Element): boolean {
  if ((element.getAttribute("aria-multiselectable") ?? "") === "true") return true;
  const shell = element.closest(".select-shell, .select__container, .select");
  if (shell?.querySelector(".select__value-container--is-multi, .select__multi-value")) return true;
  const control = element.closest(".select__control");
  if (control?.querySelector(".select__multi-value")) return true;
  return false;
}

function comboboxShell(element: Element): ParentNode {
  return (
    element.closest(".select-shell, .select__container") ??
    element.closest(".select") ??
    element.parentElement ??
    document
  );
}

function isVisible(element: HTMLElement): boolean {
  if (element.hidden) return false;
  if (element.getAttribute("aria-hidden") === "true") return false;
  // Custom dropdowns (Paylocity and similar) keep a hidden native <select>
  // next to the visible text box. Treat anything that is not actually shown
  // as hidden so it is not detected as a second field.
  let current: HTMLElement | null = element;
  for (let depth = 0; depth < 4 && current; depth += 1) {
    if (current.getAttribute("aria-hidden") === "true") return false;
    try {
      const style = window.getComputedStyle(current);
      if (
        style.display === "none" ||
        style.visibility === "hidden" ||
        style.visibility === "collapse" ||
        Number.parseFloat(style.opacity || "1") === 0
      ) {
        return false;
      }
    } catch {
      // getComputedStyle can throw on detached nodes; fall through to rect check.
    }
    const rect = current.getBoundingClientRect();
    if (depth === 0 && (rect.width === 0 || rect.height === 0)) return false;
    current = current.parentElement;
  }
  return element.getClientRects().length > 0;
}

/**
 * Cheap check for a job application form. The launcher stays hidden on pages
 * without one, so an ordinary page is never covered by the ApplyPilot button.
 */
export function pageHasApplicationForm(): boolean {
  const controls = document.querySelectorAll<HTMLElement>(
    'input, select, textarea, [role="combobox"], [contenteditable="true"]',
  );
  let count = 0;
  let hasEmail = false;
  let hasFile = false;
  let hasLongText = false;
  for (const element of Array.from(controls)) {
    if (isInsideOwnUi(element)) continue;
    if (element instanceof HTMLInputElement) {
      const type = (element.type || "text").toLowerCase();
      if (["hidden", "submit", "button", "reset", "image", "search", "password"].includes(type)) {
        continue;
      }
      if (!isVisible(element)) continue;
      if (type === "file") {
        hasFile = true;
        count += 1;
        continue;
      }
      if (type === "email") hasEmail = true;
      count += 1;
      continue;
    }
    if (!isVisible(element)) continue;
    if (element instanceof HTMLTextAreaElement) hasLongText = true;
    count += 1;
    if (count >= 6 && (hasEmail || hasFile)) return true;
  }
  if (count < 3) return false;
  const sample = (document.body?.innerText ?? "").slice(0, 30000);
  if (hasFile) return true;
  if (hasEmail && /(apply|application|resume|cover letter|candidate|job)/i.test(sample)) return true;
  if (hasLongText && /(first name|last name|email address|resume|cover letter|work authorization)/i.test(sample)) {
    return true;
  }
  return /(first name|last name|resume\/cv|cover letter|work authorization|veteran status)/i.test(sample);
}

/** True when an embedded frame reports that it holds the application form. */
export function isFrameFormSignal(event: MessageEvent): boolean {
  const data = event.data as Record<string, unknown> | null;
  return Boolean(data && data.channel === FRAME_CHANNEL && data.kind === "formSignal");
}

function isFieldElement(element: Element): element is HTMLElement {
  if (isComboboxElement(element)) return true;
  if (element instanceof HTMLInputElement) {
    return !["hidden", "submit", "button", "reset", "image", "password"].includes(element.type);
  }
  if (element instanceof HTMLSelectElement || element instanceof HTMLTextAreaElement) return true;
  const editable = element.getAttribute("contenteditable");
  return editable === "" || editable === "true" || editable === "plaintext-only";
}

function labelFromAria(element: HTMLElement, root: ParentNode): string {
  const ids = (element.getAttribute("aria-labelledby") ?? "").split(/\s+/).filter(Boolean);
  if (ids.length === 0) return "";
  return ids
    .map((id) => cleanText(root.querySelector(`#${CSS.escape(id)}`)?.textContent))
    .filter(Boolean)
    .join(" ");
}

const FIELD_CONTROL_QUERY =
  "input, select, textarea, [role='combobox'], [role='radiogroup'], [contenteditable='true']";

/** Placeholder text that repeats the widget kind instead of naming the field
 *  ("Select", "Search", "Drop or select ..."). It must not win over a real
 *  question heading next to the field. */
const GENERIC_LABEL_PATTERN =
  /^(select|select one|select an option|select a value|choose|choose one|please select|search|start typing|type to search|type here|upload|upload file|upload a file|attach|attach file|drop or select.*|drop file here|drag and drop.*|browse.*|enter manually)$/i;

function isGenericLabel(text: string): boolean {
  const key = cleanText(text)
    .toLowerCase()
    .replace(/[.:*]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return key.length === 0 || GENERIC_LABEL_PATTERN.test(key);
}

function headingLabelText(node: Element): string {
  if (node.matches("button, a, [role='button'], script, style")) return "";
  const text = cleanText(node.textContent, 400)
    .replace(/^\s*\*+\s*/, "")
    .replace(/\s*\*+\s*$/, "")
    .trim();
  if (!text || text.length > 300) return "";
  return text;
}

function visibleControlCount(container: Element): number {
  let count = 0;
  for (const control of Array.from(container.querySelectorAll(FIELD_CONTROL_QUERY))) {
    if (isInsideOwnUi(control)) continue;
    if (control instanceof HTMLInputElement) {
      const type = (control.type || "text").toLowerCase();
      if (["hidden", "submit", "button", "reset", "image"].includes(type)) continue;
      if (control.disabled || control.hasAttribute("disabled")) continue;
      if (!isVisible(control) && type !== "file") continue;
      count += 1;
      continue;
    }
    if (control instanceof HTMLElement && isVisible(control)) count += 1;
  }
  return count;
}

/** Form builders such as Rippling put each custom question in its own block:
 *  the question text sits above the field wrapper (often as a plain <p> that
 *  is not linked by aria-labelledby or for/id). Look at headings that come
 *  just before this field while the enclosing block still holds only this
 *  one control. */
function nearbyBlockHeading(element: HTMLElement): string {
  if (
    element instanceof HTMLInputElement &&
    (element.type === "radio" || element.type === "checkbox")
  ) {
    return "";
  }
  let branch: HTMLElement = element;
  let container: HTMLElement | null = element.parentElement;
  for (let depth = 0; depth < 10 && container; depth += 1) {
    if (container.tagName === "FORM" || container.tagName === "BODY") break;
    if (visibleControlCount(container) > 1) break;
    for (const child of Array.from(container.children)) {
      if (child === branch || child.contains(element)) break;
      if (child.getAttribute("aria-hidden") === "true") continue;
      if (child.querySelector(FIELD_CONTROL_QUERY)) continue;
      const text = headingLabelText(child);
      if (text && !isGenericLabel(text)) return text;
    }
    branch = container;
    container = container.parentElement;
  }
  return "";
}

function labelFor(element: HTMLElement, root: ParentNode): string {
  const fromAria = labelFromAria(element, root);
  if (fromAria && !isGenericLabel(fromAria)) return fromAria;

  const ariaLabel = cleanText(element.getAttribute("aria-label"));
  if (ariaLabel && !isGenericLabel(ariaLabel)) return ariaLabel;

  const id = element.getAttribute("id");
  if (id) {
    const explicit = root.querySelector(`label[for="${CSS.escape(id)}"]`);
    const text = cleanText(explicit?.textContent);
    if (text && !isGenericLabel(text)) return text;
  }

  // Rippling-style field blocks: the label or custom question is a heading
  // just above the field (for uploads the real name is "Résumé", not the
  // "Drop or select ..." text inside the button).
  const heading = nearbyBlockHeading(element);
  if (heading) return heading;

  const wrapping = element.closest("label");
  if (wrapping) {
    // Use the label's own heading when it also wraps help text or a widget
    // (for example Lever wraps the location dropdown inside its label).
    const wrappedHeading = cleanText(
      wrapping.querySelector(".application-label, [class*='field-label'], [class*='question-label']")
        ?.textContent,
    );
    const wrapped = wrappedHeading || cleanText(wrapping.textContent);
    if (wrapped && !isGenericLabel(wrapped)) return wrapped;
  }

  // File dropzones (Workday) hide the real input and put the name in a
  // heading above it. Prefer that heading over "Drop file here" text.
  if (element instanceof HTMLInputElement && element.type === "file") {
    const uploadHeading = uploadHeadingLabel(element);
    if (uploadHeading) return uploadHeading;
  }

  const previous = element.previousElementSibling;
  const adjacent = cleanText(previous?.textContent);
  if (
    adjacent &&
    !isGenericLabel(adjacent) &&
    !(element instanceof HTMLInputElement && element.type === "file" && /drop|select file|choose file|browse/i.test(adjacent))
  ) {
    return adjacent;
  }

  // Some React forms (Ashby included) render the question in a label next to
  // the input without a for/id link. Use it before falling back to a placeholder
  // such as "Start typing...".
  const nearby = nearbyQuestionLabel(element);
  if (nearby && !isGenericLabel(nearby)) return nearby;

  if (element instanceof HTMLInputElement && element.type === "file") {
    const uploadHeading = uploadHeadingLabel(element);
    if (uploadHeading) return uploadHeading;
  }

  const placeholder = cleanText(element.getAttribute("placeholder"));
  if (placeholder && !isGenericLabel(placeholder)) return placeholder;
  return fromAria || ariaLabel || placeholder;
}

/** A file dropzone often has its name in a heading inside the block
 *  (Ashby: "Autofill from resume") instead of a label element. */
function uploadHeadingLabel(element: HTMLElement): string {
  let container: HTMLElement | null = element.parentElement;
  for (let depth = 0; depth < 5 && container; depth += 1) {
    if (container.tagName === "FORM" || container.tagName === "BODY") break;
    if (container.querySelectorAll("input, textarea, select").length > 3) break;
    const heading = container.querySelector(
      "h1, h2, h3, h4, legend, strong, [class*='title'], [class*='heading']",
    );
    const text = cleanText(heading?.textContent, 80);
    if (text && !/^(upload|drop|attach|choose|select|add) (file|here|a file|files)\b/i.test(text)) {
      return text;
    }
    container = container.parentElement;
  }
  return "";
}

function nearbyQuestionLabel(element: HTMLElement): string {
  let container: HTMLElement | null = element.parentElement;
  for (let depth = 0; depth < 6 && container; depth += 1) {
    if (container.tagName === "FORM" || container.tagName === "BODY") break;
    // Only trust a label that belongs to this single control; otherwise the
    // search would climb into a parent and borrow another field's label.
    if (visibleControlCount(container) > 1) break;
    for (const label of Array.from(container.querySelectorAll("label"))) {
      if (label.contains(element)) continue;
      const forId = label.getAttribute("for");
      if (forId) {
        const target = container.querySelector(`#${CSS.escape(forId)}`);
        if (target === element) continue;
        if (
          target instanceof HTMLInputElement &&
          (target.type === "radio" || target.type === "checkbox")
        ) {
          continue;
        }
      }
      const text = cleanText(label.textContent, 300);
      if (text) return text;
    }
    container = container.parentElement;
  }
  return "";
}

/** Question text shared by a radio or checkbox group. Ashby puts it in a
 *  label inside the fieldset that is not linked to any option, and other
 *  forms use a legend or a heading just above the options. */
function groupQuestion(element: HTMLElement): string {
  const fieldset = element.closest("fieldset");
  if (fieldset) {
    const legend = cleanText(fieldset.querySelector(":scope > legend")?.textContent);
    if (legend) return legend;
    for (const label of Array.from(fieldset.querySelectorAll("label"))) {
      const forId = label.getAttribute("for");
      const target = forId ? fieldset.querySelector(`#${CSS.escape(forId)}`) : null;
      if (
        target instanceof HTMLInputElement &&
        (target.type === "radio" || target.type === "checkbox")
      ) {
        continue;
      }
      const text = cleanText(label.textContent);
      if (text) return text;
    }
  }
  let container: HTMLElement | null = element.parentElement;
  for (let depth = 0; depth < 8 && container; depth += 1) {
    if (container.tagName === "FORM" || container.tagName === "BODY") break;
    const peers = container.querySelectorAll('input[type="radio"], input[type="checkbox"]');
    if (peers.length >= 2) {
      const heading = container.querySelector(
        ":scope > label, :scope > legend, :scope > .application-label, :scope > [class*='question-title'], :scope > [class*='title'], :scope > [class*='label'], :scope > h1, :scope > h2, :scope > h3, :scope > h4",
      );
      const text = cleanText(heading?.textContent, 300);
      if (text) {
        // A heading that is just one of the option labels is not the question.
        const optionLabels = Array.from(peers)
          .map((peer) => labelKey(labelFor(peer as HTMLElement, document)))
          .filter(Boolean);
        if (!optionLabels.includes(labelKey(text))) return text;
      }
    }
    container = container.parentElement;
  }
  return "";
}

function choiceLabel(element: HTMLElement, root: ParentNode): string {
  const label = labelFor(element, root);
  if (!(element instanceof HTMLInputElement)) {
    if (label) return label;
    // Group containers (fieldset, div) hold the question label inside.
    return cleanText(element.querySelector("label, legend")?.textContent, 300);
  }
  if (element.type === "radio") {
    const question = groupQuestion(element);
    if (question) return question;
    return label;
  }
  if (element.type !== "checkbox") return label;
  if (!/^(yes|no|true|false|on|off)$/i.test(label)) return label;
  const legend = groupQuestion(element);
  return legend ? `${legend} — ${label}` : label;
}

function radioChoiceOptions(element: HTMLInputElement, root: ParentNode): OptionChoice[] {
  if (element.type !== "radio" || !element.name) return [];
  return Array.from(root.querySelectorAll<HTMLInputElement>('input[type="radio"]'))
    .filter((radio) => radio.name === element.name)
    .map((radio) => {
      const label = labelFor(radio, root) || radio.value;
      // Unvalued radios report "on" for every option; use the label so the
      // chosen option can be told apart.
      const value = radio.value && radio.value.toLowerCase() !== "on" ? radio.value : label;
      return { value, label };
    });
}

function optionText(box: HTMLInputElement): string {
  return cleanText(labelFor(box, document), 300);
}

/** Custom radio groups (Rippling and similar) use role="radiogroup" with
 *  clickable role="radio" cards and a hidden native radio inside each. */
function isRoleRadioGroup(element: Element): boolean {
  return (
    element instanceof HTMLElement &&
    (element.getAttribute("role") ?? "").toLowerCase() === "radiogroup" &&
    element.querySelectorAll('[role="radio"]').length >= 2
  );
}

function roleRadioOptionLabel(node: HTMLElement, root: ParentNode): string {
  return cleanText(
    labelFromAria(node, root) ||
      node.querySelector("p, span")?.textContent ||
      node.textContent,
    300,
  );
}

/** The dial-code dropdown inside a phone field is a widget of the phone
 *  field, not a separate question. */
function isPhoneDialCodeCombobox(element: HTMLElement): boolean {
  if (element.closest('[data-testid*="phone"][data-testid*="code"]')) return true;
  let container: HTMLElement | null = element.parentElement;
  for (let depth = 0; depth < 10 && container; depth += 1) {
    if (container.tagName === "FORM" || container.tagName === "BODY") break;
    const tel = container.querySelector(
      'input[type="tel"], input[inputmode="tel"], [data-testid*="phone_number"] input',
    );
    if (tel && tel !== element) {
      const heading = cleanText(
        container.querySelector('label, span[id$="-label"], [class*="label"]')?.textContent,
        120,
      );
      return !/country|dial/i.test(heading);
    }
    container = container.parentElement;
  }
  return false;
}

interface CheckboxGroup {
  root: HTMLElement;
  question: string;
  boxes: HTMLInputElement[];
}

/** Several checkboxes under one question ("select all that apply") are one
 *  field, not one field per box. */
function checkboxGroupFor(checkbox: HTMLInputElement, root: ParentNode): CheckboxGroup | null {
  const question = groupQuestion(checkbox);
  if (!question) return null;
  let container: HTMLElement | null = checkbox.parentElement;
  for (let depth = 0; depth < 8 && container; depth += 1) {
    if (container.tagName === "FORM" || container.tagName === "BODY") break;
    const boxes = Array.from(root.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')).filter(
      (box) => container?.contains(box),
    );
    if (boxes.length >= 2) {
      if (boxes.length > 15) return null;
      // Only real groups: boxes that share a name (Lever pronouns) or live in
      // one fieldset block (Ashby checkbox cards).
      const sameName = boxes.every((box) => box.name !== "" && box.name === boxes[0]!.name);
      const enclosing = checkbox.closest("fieldset");
      const inFieldset = Boolean(enclosing && boxes.every((box) => enclosing.contains(box)));
      if (!sameName && !inFieldset) {
        container = container.parentElement;
        continue;
      }
      if (boxes.some((box) => labelKey(optionText(box)) === labelKey(question))) return null;
      if (sameName) {
        // Grow to the whole question block: Lever splits pronouns into a grid
        // of small rows that all belong to one question.
        const groupName = boxes[0]!.name;
        let root = container;
        let probe = root.parentElement;
        for (let depth = 0; depth < 8 && probe; depth += 1) {
          if (probe.tagName === "FORM" || probe.tagName === "BODY") break;
          const all = Array.from(probe.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'));
          if (all.length > 15 || all.some((box) => box.name !== groupName)) break;
          if (all.length >= boxes.length) root = probe;
          probe = probe.parentElement;
        }
        const groupBoxes = Array.from(
          root.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'),
        ).filter((box) => box.name === groupName);
        return { root, question, boxes: groupBoxes };
      }
      return { root: container, question, boxes };
    }
    container = container.parentElement;
  }
  return null;
}

interface ButtonGroup {
  root: HTMLElement;
  question: string;
  buttons: HTMLButtonElement[];
}

/** Segmented Yes/No buttons (Ashby and similar forms) act like one radio. */
function buttonGroupFor(element: HTMLElement): ButtonGroup | null {
  const children = Array.from(element.children);
  const buttons = children.filter(
    (child): child is HTMLButtonElement => child instanceof HTMLButtonElement,
  );
  if (buttons.length < 2 || buttons.length > 6) return null;
  const others = children.filter((child) => !(child instanceof HTMLButtonElement));
  // Ashby keeps a hidden checkbox next to the Yes/No buttons.
  if (others.some((child) => !(child instanceof HTMLInputElement && !isVisible(child)))) {
    return null;
  }
  const everyChoice = buttons.every((button) => {
    const text = cleanText(button.textContent, 80);
    return (
      text.length > 0 &&
      text.length <= 40 &&
      (button.hasAttribute("aria-pressed") ||
        button.getAttribute("role") === "radio" ||
        button.getAttribute("role") === "checkbox")
    );
  });
  if (!everyChoice) return null;
  const question = nearbyQuestionLabel(element) || groupQuestion(element);
  if (!question) return null;
  return { root: element, question, buttons };
}

function fireMouseSequence(element: Element): void {
  if (!(element instanceof HTMLElement)) return;
  const init = { bubbles: true, cancelable: true, view: window, button: 0 };
  if (typeof PointerEvent === "function") {
    try {
      element.dispatchEvent(
        new PointerEvent("pointerdown", { ...init, pointerId: 1, isPrimary: true }),
      );
    } catch {
      // Older engines cannot construct PointerEvent; mouse events still work.
    }
  }
  element.dispatchEvent(new MouseEvent("mousedown", init));
  if (typeof PointerEvent === "function") {
    try {
      element.dispatchEvent(
        new PointerEvent("pointerup", { ...init, pointerId: 1, isPrimary: true }),
      );
    } catch {
      // Ignore unsupported pointer events.
    }
  }
  element.dispatchEvent(new MouseEvent("mouseup", init));
  element.dispatchEvent(new MouseEvent("click", init));
}

async function openCombobox(element: HTMLElement): Promise<void> {
  const input =
    element instanceof HTMLInputElement ? element : element.querySelector("input");
  const target = input ?? element;
  target.focus?.();
  await sleep(30);
  if ((element.getAttribute("aria-expanded") ?? "") !== "true") {
    fireMouseSequence(target);
    await sleep(100);
  }
  if ((element.getAttribute("aria-expanded") ?? "") !== "true") {
    const control = isButtonCombobox(element)
      ? element
      : ((element.closest(".select__control") ?? element.parentElement) as HTMLElement | null);
    // A button trigger was already clicked above as `target`; clicking it
    // twice would open and then close the list.
    if (control && control !== target) {
      fireMouseSequence(control);
      await sleep(120);
    }
  }
}

async function closeCombobox(element: HTMLElement): Promise<void> {
  const input =
    element instanceof HTMLInputElement ? element : element.querySelector("input");
  const target = input ?? element;
  target.blur?.();
  target.dispatchEvent(
    new KeyboardEvent("keydown", {
      key: "Escape",
      code: "Escape",
      keyCode: 27,
      which: 27,
      bubbles: true,
      cancelable: true,
    }),
  );
  await sleep(40);
  if ((element.getAttribute("aria-expanded") ?? "") === "true") {
    const control = isButtonCombobox(element)
      ? element
      : ((element.closest(".select__control") ?? element.parentElement) as HTMLElement | null);
    if (control) fireMouseSequence(control);
    await sleep(50);
  }
}

function isVisibleOption(option: Element): boolean {
  if (isInsideOwnUi(option)) return false;
  if (option.closest(".iti__country-list") || option.classList.contains("iti__country")) return false;
  return option.getClientRects().length > 0;
}

function optionElementsFor(element: HTMLElement): Element[] {
  const shell = comboboxShell(element);
  const local = Array.from(shell.querySelectorAll('[role="option"], .select__option')).filter(
    isVisibleOption,
  );
  if (local.length > 0) return local;
  // Portaled lists render outside the widget shell.
  const global = Array.from(
    document.querySelectorAll(
      '[role="listbox"] [role="option"], .select__menu [role="option"], .select__menu .select__option',
    ),
  ).filter(isVisibleOption);
  return global;
}

function readOptionChoices(element: HTMLElement): OptionChoice[] {
  const seen = new Set<string>();
  const choices: OptionChoice[] = [];
  for (const option of optionElementsFor(element)) {
    if (choices.length >= 500) break;
    const label = cleanText(option.textContent, 300);
    if (!label || seen.has(label.toLowerCase())) continue;
    seen.add(label.toLowerCase());
    // Some widgets (Workday) store an opaque id in data-value; the label is
    // what a person picks and what the planner and fill can resolve later.
    choices.push({ value: label, label });
  }
  return choices;
}

async function readComboboxOptions(element: HTMLElement): Promise<OptionChoice[]> {
  await openCombobox(element);
  const start = Date.now();
  let choices: OptionChoice[] = [];
  while (Date.now() - start < 1200) {
    choices = readOptionChoices(element);
    if (choices.length > 0) break;
    const shell = comboboxShell(element) as Element;
    const menuText = cleanText(shell.querySelector(".select__menu")?.textContent);
    if (menuText && !/loading/i.test(menuText)) break;
    await sleep(80);
  }
  await closeCombobox(element);
  return choices;
}

function optionMatchScore(option: OptionChoice, wanted: string): number {
  const w = canonicalPhrase(wanted);
  if (!w) return 0;
  const label = canonicalPhrase(option.label);
  const value = canonicalPhrase(option.value);
  if (label === w || value === w) return 100;

  if (/^(true|yes|1|on|checked)$/.test(normalizeText(wanted))) {
    if (/^(yes|true)$/.test(normalizeText(option.label))) return 98;
  }
  if (/^(false|no|0|off)$/.test(normalizeText(wanted))) {
    if (/^(no|false)$/.test(normalizeText(option.label))) return 98;
  }

  if (label && w) {
    if (label.includes(w) || w.includes(label)) {
      return 80 + Math.max(0, 15 - Math.abs(label.length - w.length));
    }
  }
  if (value && w && (value.includes(w) || w.includes(value))) {
    return 78 + Math.max(0, 15 - Math.abs(value.length - w.length));
  }

  const wantedTokens = w.split(" ").filter(Boolean);
  const optionTokens = new Set(label.split(" ").filter(Boolean));
  if (wantedTokens.length > 0 && wantedTokens.every((token) => optionTokens.has(token))) {
    return 70 + Math.round((wantedTokens.length / Math.max(optionTokens.size, 1)) * 10);
  }

  const hits = wantedTokens.filter((token) => optionTokens.has(token)).length;
  if (hits > 0 && wantedTokens.length > 0) {
    return 20 + Math.round((hits / wantedTokens.length) * 30);
  }
  return 0;
}

function bestOptionMatch(
  options: OptionChoice[],
  wanted: string,
): { option: OptionChoice; score: number } | null {
  let best: { option: OptionChoice; score: number } | null = null;
  for (const option of options) {
    const score = optionMatchScore(option, wanted);
    if (score <= 0) continue;
    if (
      !best ||
      score > best.score ||
      (score === best.score && option.label.length < best.option.label.length)
    ) {
      best = { option, score };
    }
  }
  return best;
}

function typeIntoComboboxInput(element: HTMLElement, text: string): void {
  const input =
    element instanceof HTMLInputElement ? element : element.querySelector("input");
  if (!(input instanceof HTMLInputElement)) return;
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  input.focus?.();
  if (setter) setter.call(input, text);
  else input.value = text;
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

async function waitForComboboxMatch(
  element: HTMLElement,
  wanted: string,
  timeoutMs: number,
): Promise<{ option: OptionChoice; score: number } | null> {
  const deadline = Date.now() + timeoutMs;
  let best: { option: OptionChoice; score: number } | null = null;
  let lastSignature = "";
  let stableReads = 0;
  let emptyReads = 0;
  while (Date.now() < deadline) {
    const options = readOptionChoices(element);
    const shell = comboboxShell(element) as Element;
    const menuEl = shell.querySelector(".select__menu");
    const menuText = cleanText(menuEl?.textContent);
    const loading = /loading/i.test(menuText);
    if (options.length > 0) {
      emptyReads = 0;
      const match = bestOptionMatch(options, wanted);
      if (match) {
        if (!best || match.score > best.score) best = match;
        if (match.score >= 80) return match;
      }
      const signature = options
        .slice(0, 12)
        .map((option) => `${option.value}\u0000${option.label}`)
        .join("\u0001");
      if (!loading && signature === lastSignature) stableReads += 1;
      else {
        stableReads = 0;
        lastSignature = signature;
      }
      // Wait one extra tick for async option loading, then stop polling a
      // menu whose options have clearly settled without an exact match.
      if (!loading && stableReads >= 2) {
        return best && best.score >= 60 ? best : null;
      }
    } else if (!loading && menuEl) {
      // The widget explicitly rendered "No options" (not "Loading...").
      emptyReads += 1;
      if (emptyReads >= 2) return null;
    } else {
      emptyReads = 0;
    }
    await sleep(80);
  }
  return best && best.score >= 60 ? best : null;
}

function selectedTextForCombobox(element: HTMLElement): string {
  const shell = comboboxShell(element) as Element;
  return cleanText(
    Array.from(
      shell.querySelectorAll(
        ".select__single-value, .select__multi-value__label, [class*='singleValue'], [class*='multiValue']",
      ),
    )
      .map((node) => node.textContent)
      .join(" "),
  );
}

async function setComboboxValue(
  element: HTMLElement,
  value: string,
  multiple: boolean,
): Promise<boolean> {
  const shell = comboboxShell(element) as HTMLElement;
  const input =
    element instanceof HTMLInputElement ? element : element.querySelector("input");
  const hadSelection =
    Boolean(shell.querySelector(".select__single-value, .select__multi-value")) ||
    Boolean(input instanceof HTMLInputElement && input.value.trim());
  const trimmed = cleanText(value);
  const queries: string[] = [];
  if (trimmed) queries.push(trimmed);
  if (trimmed.includes(",")) {
    const first = cleanText(trimmed.split(",")[0]);
    if (first && first !== trimmed) queries.unshift(first);
  }

  // Location/company lookups fetch options over the network and can time out
  // once; retry the search before giving up.
  let match: { option: OptionChoice; score: number } | null = null;
  for (let round = 0; round < 2 && !match; round += 1) {
    if (round > 0) {
      await closeCombobox(element);
      await sleep(250);
    }
    await openCombobox(element);
    for (const [index, query] of queries.entries()) {
      if (input instanceof HTMLInputElement) typeIntoComboboxInput(element, query);
      match = await waitForComboboxMatch(element, trimmed, index === 0 ? (round === 0 ? 5000 : 3000) : 3000);
      if (match && match.score >= 60) break;
    }
  }

  if (!match) {
    await closeCombobox(element);
    return false;
  }

  const targetLabel = match.option.label;
  const targetValue = match.option.value;
  const optionElement =
    optionElementsFor(element).find((option) => {
      const label = cleanText(option.textContent, 300);
      return label === targetLabel || (option.getAttribute("data-value") ?? "") === targetValue;
    }) ??
    optionElementsFor(element).find(
      (option) => canonicalPhrase(option.textContent) === canonicalPhrase(targetLabel),
    );
  if (!optionElement) {
    await closeCombobox(element);
    return false;
  }

  fireMouseSequence(optionElement);
  await sleep(120);

  // Button-style comboboxes (Workday) show the choice as their own text and
  // can keep the list open for a moment after the click. Give them time to
  // settle before judging the result.
  const buttonLike =
    element instanceof HTMLButtonElement || element.getAttribute("role") === "combobox";
  const readState = () => {
    const buttonText = buttonLike ? cleanText(element.textContent, 300) : "";
    const afterSelection = selectedTextForCombobox(element) || buttonText;
    const inputValue = input instanceof HTMLInputElement ? cleanText(input.value) : "";
    const selectedMatches =
      canonicalPhrase(afterSelection).includes(canonicalPhrase(targetLabel)) ||
      canonicalPhrase(targetLabel).includes(canonicalPhrase(afterSelection)) ||
      canonicalPhrase(inputValue) === canonicalPhrase(targetLabel) ||
      Boolean(shell.querySelector(".select__single-value, .select__multi-value"));
    const hasSomething =
      Boolean(afterSelection) ||
      Boolean(inputValue) ||
      Boolean(shell.querySelector(".select__single-value, .select__multi-value"));
    const expanded = (element.getAttribute("aria-expanded") ?? "") === "true";
    return { expanded, selectedMatches, hasSomething };
  };
  let state = readState();
  for (let attempt = 0; attempt < 10 && (state.expanded || !state.hasSomething); attempt += 1) {
    await sleep(150);
    state = readState();
  }
  const ok = multiple
    ? state.hasSomething && (state.selectedMatches || selectedTextForCombobox(element).length > 0)
    : state.hasSomething &&
      !state.expanded &&
      (state.selectedMatches || hadSelection || Boolean(shell.querySelector(".select__single-value")));

  if (state.expanded) await closeCombobox(element);
  return ok;
}

const SUGGESTION_SELECTOR = [
  '[role="listbox"] [role="option"]',
  '[role="option"]',
  ".dropdown-location",
  ".dropdown-results > *",
  '[class*="suggestions"] li',
  '[class*="suggestions"] > *',
  '[class*="typeahead"] li',
  ".pac-item",
].join(", ");

/** True when the input has a suggestion list next to it (Lever location box,
 *  Google Places, address lookups). */
function hasAutocompleteWidget(element: HTMLElement): boolean {
  if (!(element instanceof HTMLInputElement)) return false;
  if (
    element.getAttribute("role") === "combobox" ||
    element.hasAttribute("aria-autocomplete") ||
    element.hasAttribute("list")
  ) {
    return true;
  }
  const scope =
    element.closest("label, .application-field, [class*='field'], [class*='form-group']") ??
    element.parentElement;
  if (!scope) return false;
  return Boolean(
    scope.querySelector(
      '[class*="dropdown"], [class*="suggest"], [class*="autocomplete"], [class*="typeahead"], [role="listbox"]',
    ),
  );
}

/** Waits briefly for the suggestion list, then clicks the best match so the
 *  page can store its own resolved value (Lever keeps a hidden location). */
async function pickAutocompleteSuggestion(element: HTMLInputElement, value: string): Promise<boolean> {
  const shell =
    element.closest("label, .application-field, [class*='field'], [class*='form-group']") ??
    element.parentElement ??
    document.body;
  const visibleOptions = (): HTMLElement[] =>
    Array.from(shell.querySelectorAll<HTMLElement>(SUGGESTION_SELECTOR)).filter(
      (option) =>
        !isInsideOwnUi(option) &&
        option !== element &&
        isVisible(option) &&
        cleanText(option.textContent).length > 0,
    );
  let found: HTMLElement[] = [];
  for (let elapsed = 0; elapsed < 3000; elapsed += 150) {
    found = visibleOptions();
    if (found.length > 0) break;
    await sleep(150);
  }
  if (found.length === 0) return false;
  let best: { node: HTMLElement; score: number } | null = null;
  for (const node of found) {
    const text = cleanText(node.textContent, 300);
    const score = optionMatchScore({ value: text, label: text }, value);
    if (score >= 60 && (!best || score > best.score)) best = { node, score };
  }
  if (!best) return false;
  fireMouseSequence(best.node);
  await sleep(200);
  return true;
}

/* --------------------------------------------------------------- detection */

async function waitForGreenhouseFields(): Promise<void> {
  const host = location.hostname.toLowerCase();
  const isGreenhouseHost = host === "greenhouse.io" || host.endsWith(".greenhouse.io");
  if (!isGreenhouseHost) return;
  // Direct Greenhouse pages hydrate their form client-side. Parent pages that
  // only embed Greenhouse are handled by the frame bridge below.
  const maxWaitMs = 7000;
  let elapsed = 0;
  while (elapsed < maxWaitMs) {
    if (
      document.querySelector(
        "form#application-form input, form#application-form select, form#application-form textarea, input, select, textarea, [contenteditable='true'], [role='combobox']",
      )
    ) {
      return;
    }
    await sleep(200);
    elapsed += 200;
  }
}

async function detectLocal(): Promise<DetectOutcome> {
  await waitForGreenhouseFields();

  const found: DetectedField[] = [];
  const comboboxElements = new Map<string, HTMLElement>();
  let unsupportedShadowRoots = 0;
  let counter = 0;
  const seen = new Set<Element>();
  const radioGroupsByRoot = new WeakMap<ParentNode, Set<string>>();
  const checkboxGroups = new Map<HTMLElement, CheckboxGroup>();
  const groupedBoxes = new Set<HTMLInputElement>();
  for (const box of Array.from(document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'))) {
    if (isOwnUiHost(box) || !isVisible(box)) continue;
    const group = checkboxGroupFor(box, document);
    if (!group || checkboxGroups.has(group.root)) continue;
    checkboxGroups.set(group.root, group);
    for (const member of group.boxes) groupedBoxes.add(member);
  }

  const pushGroup = (
    root: HTMLElement,
    label: string,
    type: string,
    options: OptionChoice[],
    required: boolean,
  ): void => {
    if (seen.has(root)) return;
    seen.add(root);
    let fieldId = root.getAttribute(FIELD_ID_ATTRIBUTE) ?? "";
    if (!fieldId) {
      counter += 1;
      fieldId = `ap-${counter}`;
      root.setAttribute(FIELD_ID_ATTRIBUTE, fieldId);
    }
    found.push({
      fieldId,
      tag: "input",
      type,
      name: "",
      id: root.getAttribute("id") ?? "",
      label: cleanText(label),
      placeholder: "",
      ariaLabel: cleanText(root.getAttribute("aria-label")),
      autocomplete: "",
      required,
      options,
      accept: "",
    });
  };

  const pushField = (element: HTMLElement, root: ParentNode): void => {
    if (element instanceof HTMLInputElement && groupedBoxes.has(element)) return;
    if (seen.has(element)) return;
    seen.add(element);
    const hiddenFile =
      element instanceof HTMLInputElement &&
      element.type === "file" &&
      !element.disabled &&
      !element.hidden &&
      element.getAttribute("aria-hidden") !== "true" &&
      Boolean(element.parentElement && element.parentElement.getClientRects().length > 0);
    if (!isVisible(element) && !hiddenFile) return;
    const combobox = isComboboxElement(element);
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
    } else if (element.getAttribute("aria-disabled") === "true") {
      return;
    }

    if (element instanceof HTMLInputElement && element.type === "radio" && element.name) {
      const groups = radioGroupsByRoot.get(root) ?? new Set<string>();
      if (groups.has(element.name)) return;
      groups.add(element.name);
      radioGroupsByRoot.set(root, groups);
    }

    let tag: DetectedField["tag"] = "input";
    let type = "text";
    let options: OptionChoice[] = [];
    if (combobox) {
      // The phone field's country dial-code selector has only "Search" as a
      // label and must not be filled with the phone number or listed as a gap.
      if (isGenericLabel(choiceLabel(element, root)) && isPhoneDialCodeCombobox(element)) return;
      tag = "select";
      type = isMultiCombobox(element) ? "select-multiple" : "select-one";
    } else if (element instanceof HTMLSelectElement) {
      tag = "select";
      type = element.multiple ? "select-multiple" : "select-one";
      options = Array.from(element.options)
        .slice(0, 500)
        .map((option) => ({
          value: option.value,
          label: cleanText(option.textContent) || option.value,
        }));
    } else if (element instanceof HTMLTextAreaElement) {
      tag = "textarea";
      type = "textarea";
    } else if (element instanceof HTMLInputElement) {
      tag = "input";
      type = element.type || "text";
      if (element.type === "radio") options = radioChoiceOptions(element, root);
    } else {
      tag = "contenteditable";
      type = "contenteditable";
    }

    let fieldId = element.getAttribute(FIELD_ID_ATTRIBUTE) ?? "";
    if (!fieldId) {
      counter += 1;
      fieldId = `ap-${counter}`;
      element.setAttribute(FIELD_ID_ATTRIBUTE, fieldId);
    }

    if (combobox) comboboxElements.set(fieldId, element);

    found.push({
      fieldId,
      tag,
      type,
      name: element.getAttribute("name") ?? "",
      id: element.getAttribute("id") ?? "",
      label: choiceLabel(element, root),
      placeholder: cleanText(element.getAttribute("placeholder")),
      ariaLabel: cleanText(element.getAttribute("aria-label")),
      autocomplete: cleanText(element.getAttribute("autocomplete")),
      required:
        (element as HTMLInputElement).required === true ||
        element.hasAttribute("required") ||
        element.getAttribute("aria-required") === "true",
      options,
      // Keep the server validator's limit; some ATS lists (Ashby) are longer.
      accept: cleanText(element.getAttribute("accept"), 200),
    });
  };

  const visit = (root: ParentNode): void => {
    for (const element of Array.from(root.querySelectorAll("*"))) {
      if (isOwnUiHost(element)) continue;
      if (element.hasAttribute("data-applypilot-ui")) continue;
      const shadow = (element as HTMLElement).shadowRoot;
      if (shadow) visit(shadow);
      if (element instanceof HTMLElement) {
        const group = checkboxGroups.get(element);
        if (group) {
          pushGroup(
            element,
            group.question,
            "checkbox-group",
            group.boxes.map((box) => {
              const text = optionText(box);
              return { value: text, label: text };
            }),
            group.boxes.some((box) => box.required || box.hasAttribute("aria-required")),
          );
          continue;
        }
        const buttons = buttonGroupFor(element);
        if (buttons) {
          pushGroup(
            element,
            buttons.question,
            "button-group",
            buttons.buttons.map((button) => {
              const text = cleanText(button.textContent, 80);
              return { value: text, label: text };
            }),
            false,
          );
          continue;
        }
        if (isRoleRadioGroup(element)) {
          const radios = Array.from(element.querySelectorAll<HTMLElement>('[role="radio"]'));
          const options = radios.map((radio) => {
            const label = roleRadioOptionLabel(radio, root);
            const value = cleanText(radio.getAttribute("data-value"), 300) || label;
            return { value: value || label, label: label || value };
          });
          const question =
            nearbyBlockHeading(element) ||
            nearbyQuestionLabel(element) ||
            groupQuestion(element) ||
            cleanText(element.getAttribute("aria-label"));
          pushGroup(
            element,
            question,
            "radio",
            options,
            element.getAttribute("aria-required") === "true" ||
              radios.some(
                (radio) =>
                  radio.getAttribute("aria-required") === "true" || radio.hasAttribute("required"),
              ),
          );
          continue;
        }
      }
      if (isFieldElement(element)) pushField(element, root);
    }
  };

  visit(document);

  // Paylocity-style custom dropdowns render a hidden native <select> next to
  // the visible text box. Its label is the question plus the selected value
  // (for example "CountryUnited States"), so it shows up as a duplicate.
  // Drop a field whose label is just another field's label followed by one of
  // their option values.
  const normalizedLabel = (value: string): string =>
    normalizeText(value).replace(/\s+/g, "");
  const optionValues = (field: DetectedField): string[] =>
    (field.options ?? []).map((option) => normalizeText(option.label || option.value).replace(/\s+/g, ""));
  const deduped: DetectedField[] = [];
  for (let i = 0; i < found.length; i += 1) {
    const current = found[i]!;
    const currentLabel = normalizedLabel(current.label);
    let duplicate = false;
    for (let j = 0; j < found.length; j += 1) {
      if (i === j) continue;
      const other = found[j]!;
      const otherLabel = normalizedLabel(other.label);
      if (!otherLabel || currentLabel === otherLabel) continue;
      if (!currentLabel.startsWith(otherLabel)) continue;
      const suffix = currentLabel.slice(otherLabel.length);
      if (!suffix) continue;
      const values = [...optionValues(current), ...optionValues(other)];
      if (values.some((value) => value && (value === suffix || value.includes(suffix) || suffix.includes(value)))) {
        duplicate = true;
        break;
      }
    }
    if (!duplicate) deduped.push(current);
  }
  found.splice(0, found.length, ...deduped);

  // Custom combobox options only exist while the menu is open. Open each one
  // briefly to read its choices, then close it again without changing state.
  for (const field of found) {
    if (field.tag !== "select" || field.options.length > 0) continue;
    const element = comboboxElements.get(field.fieldId);
    if (!element) continue;
    const options = await readComboboxOptions(element);
    if (options.length > 0) field.options = options;
  }

  return { fields: found, iframeCount: 0, unsupportedShadowRoots };
}

/* -------------------------------------------------------- cross-frame bridge */

interface FrameDetectNode {
  frameIndex?: number;
  local: DetectOutcome;
  children: FrameDetectNode[];
  uninspected: number;
}

interface FillRequestPayload {
  mappings: FillMapping[];
  file: FillFilePayload | null;
}

const pendingFrameRequests = new Map<string, (data: unknown) => void>();
let frameResponseListenerInstalled = false;
let frameRequestCounter = 0;

function ensureFrameResponseListener(): void {
  if (frameResponseListenerInstalled) return;
  frameResponseListenerInstalled = true;
  window.addEventListener("message", (event) => {
    const data = event.data as Record<string, unknown> | null;
    if (!data || data.channel !== FRAME_CHANNEL || data.kind !== "response") return;
    const requestId = typeof data.requestId === "string" ? data.requestId : "";
    const resolve = pendingFrameRequests.get(requestId);
    if (!resolve) return;
    pendingFrameRequests.delete(requestId);
    resolve(data);
  });
}

function nextRequestId(): string {
  frameRequestCounter += 1;
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${frameRequestCounter}`;
}

function sendFrameRequest(
  target: Window | null,
  body: { kind: string; targetPath?: string; payload?: unknown },
  timeoutMs: number,
): Promise<Record<string, unknown>> {
  if (!target) return Promise.resolve({ ok: false, error: "Embedded frame was not found" });
  ensureFrameResponseListener();
  const requestId = nextRequestId();
  return new Promise((resolve) => {
    let timer: number | undefined;
    const finish = (data: Record<string, unknown>): void => {
      if (timer !== undefined) window.clearTimeout(timer);
      pendingFrameRequests.delete(requestId);
      resolve(data);
    };
    timer = window.setTimeout(() => finish({ ok: false, error: "Embedded frame did not respond" }), timeoutMs);
    pendingFrameRequests.set(requestId, (data) => finish((data ?? {}) as Record<string, unknown>));
    try {
      target.postMessage({ channel: FRAME_CHANNEL, requestId, ...body }, "*");
    } catch (error) {
      finish({ ok: false, error: error instanceof Error ? error.message : "Could not reach frame" });
    }
  });
}

function listIframes(): HTMLIFrameElement[] {
  return Array.from(document.querySelectorAll("iframe")).filter((iframe) => !isInsideOwnUi(iframe));
}

// Captcha, analytics and API proxy frames are never application forms and
// frequently refuse extension injection. Counting them would show a scary
// "embedded frames were not inspected" warning on ordinary Greenhouse pages.
const NON_FORM_FRAME_SRC =
  /(recaptcha|gstatic\.com\/recaptcha|google\.com\/recaptcha|content\.googleapis\.com\/static\/proxy|doubleclick\.net|googletagmanager\.com|google-analytics\.com|facebook\.com\/tr|connect\.facebook\.net|hsforms\.com|hubspot|intercom|zendesk|youtube\.com\/embed|player\.vimeo\.com|wistia\.|adobedtm\.com|demdex\.net|omtrdc\.net|onetrust|cookiebot|cookiepro|cookielaw)/i;

function isFrameCandidate(iframe: HTMLIFrameElement): boolean {
  if (!iframe.isConnected) return false;
  if (iframe.hidden || iframe.getAttribute("aria-hidden") === "true") return false;
  const rects = iframe.getClientRects();
  if (rects.length === 0) return false;
  const rect = iframe.getBoundingClientRect();
  if (rect.width <= 1 || rect.height <= 1) return false;
  const src = (iframe.src || iframe.getAttribute("src") || "").trim();
  if (iframe.hasAttribute("srcdoc")) return true;
  if (!src) return false;
  if (!/^https?:\/\//i.test(src)) return false;
  if (NON_FORM_FRAME_SRC.test(src)) return false;
  return true;
}

const FRAME_PING_DEADLINE_MS = 10000;
const FRAME_MAX_FAILED_PINGS = 12;

async function detectChildNodes(): Promise<{ nodes: FrameDetectNode[]; uninspected: number }> {
  const deadline = Date.now() + FRAME_PING_DEADLINE_MS;
  const inspected = new Set<HTMLIFrameElement>();
  const resolved = new Set<HTMLIFrameElement>();
  const failures = new Map<HTMLIFrameElement, number>();
  const nodes: FrameDetectNode[] = [];
  let sawCandidate = false;
  let idleRounds = 0;

  while (Date.now() < deadline) {
    const candidates = listIframes()
      .map((iframe, frameIndex) => ({ iframe, frameIndex }))
      .filter((entry) => isFrameCandidate(entry.iframe));

    if (candidates.length === 0) {
      // No form-like iframe yet. Wait a short time in case the page adds one
      // late, then stop early so pages without forms stay fast.
      if (sawCandidate) break;
      idleRounds += 1;
      if (idleRounds >= 8) break;
      await sleep(250);
      continue;
    }
    sawCandidate = true;

    const pending = candidates.filter((entry) => !resolved.has(entry.iframe));
    if (pending.length === 0) break;

    await Promise.all(
      pending.map(async ({ iframe, frameIndex }) => {
        const response = await sendFrameRequest(iframe.contentWindow, { kind: "ping" }, 500);
        if (response.pong === true) {
          const detected = await sendFrameRequest(iframe.contentWindow, { kind: "detect" }, 20000);
          const node = detected.node as FrameDetectNode | undefined;
          if (detected.ok === true && node) {
            nodes.push({ ...node, frameIndex });
            inspected.add(iframe);
          }
          resolved.add(iframe);
          return;
        }
        const count = (failures.get(iframe) ?? 0) + 1;
        failures.set(iframe, count);
        if (count >= FRAME_MAX_FAILED_PINGS) resolved.add(iframe);
      }),
    );
    await sleep(250);
  }

  const uninspected = listIframes().filter(
    (iframe) => isFrameCandidate(iframe) && !inspected.has(iframe),
  ).length;
  nodes.sort((left, right) => (left.frameIndex ?? 0) - (right.frameIndex ?? 0));
  return { nodes, uninspected };
}

function appendFrameNode(
  node: FrameDetectNode,
  path: string,
  fields: DetectedField[],
): number {
  const prefix = `${FRAME_PREFIX}${path}:`;
  for (const field of node.local?.fields ?? []) {
    fields.push({ ...field, fieldId: `${prefix}${field.fieldId}` });
  }
  let uninspected = typeof node.uninspected === "number" ? node.uninspected : 0;
  for (const child of node.children ?? []) {
    if (typeof child.frameIndex !== "number") continue;
    uninspected += appendFrameNode(child, `${path}.${child.frameIndex}`, fields);
  }
  return uninspected;
}

async function handleFrameDetectRequest(): Promise<Record<string, unknown>> {
  const local = await detectLocal();
  const children = await detectChildNodes();
  return {
    ok: true,
    node: {
      local,
      children: children.nodes.map((node) => ({
        ...node,
        frameIndex: node.frameIndex,
      })),
      uninspected: children.uninspected,
    },
  };
}

async function handleFrameFillRequest(body: {
  targetPath?: unknown;
  payload?: unknown;
}): Promise<Record<string, unknown>> {
  const targetPath = typeof body.targetPath === "string" ? body.targetPath : "";
  const payload = (body.payload ?? { mappings: [], file: null }) as FillRequestPayload;
  if (targetPath) {
    const segments = targetPath.split(".").filter(Boolean);
    const first = Number(segments[0]);
    const child = Number.isInteger(first) ? listIframes()[first] : null;
    if (!child?.contentWindow) {
      return {
        ok: false,
        error: "Embedded frame was not found",
        outcome: failedOutcome(payload, "Embedded frame was not found"),
      };
    }
    const response = await sendFrameRequest(
      child.contentWindow,
      { kind: "fill", targetPath: segments.slice(1).join("."), payload },
      25000,
    );
    if (response.ok === true && response.outcome) {
      return { ok: true, outcome: response.outcome };
    }
    const error = typeof response.error === "string" ? response.error : "Embedded frame did not respond";
    return { ok: false, error, outcome: failedOutcome(payload, error) };
  }
  const outcome = await fillLocal({ mappings: payload.mappings ?? [], file: payload.file ?? null });
  return { ok: true, outcome };
}

/** Installs the message receiver in every embedded frame. The top frame does
 *  not need it; it talks to child frames and renders the review panel. */
export function installFrameBridge(): void {
  if (window.top === window) return;
  const marker = "__applypilotFrameBridgeInstalled";
  if ((window as unknown as Record<string, unknown>)[marker]) return;
  (window as unknown as Record<string, unknown>)[marker] = true;

  // Tell the top frame when this embedded frame holds an application form, so
  // the launcher can appear on pages that embed their form (for example
  // SolarWinds uses a Greenhouse iframe).
  const signalForm = (): void => {
    if (!pageHasApplicationForm()) return;
    try {
      window.top?.postMessage({ channel: FRAME_CHANNEL, kind: "formSignal" }, "*");
    } catch {
      // Top frame is not reachable.
    }
  };
  signalForm();
  let signalTimer = 0;
  const signalObserver = new MutationObserver(() => {
    window.clearTimeout(signalTimer);
    signalTimer = window.setTimeout(signalForm, 700);
  });
  if (document.documentElement) {
    signalObserver.observe(document.documentElement, { childList: true, subtree: true });
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window.parent) return;
    const data = event.data as Record<string, unknown> | null;
    if (!data || data.channel !== FRAME_CHANNEL) return;
    const requestId = typeof data.requestId === "string" ? data.requestId : "";
    const source = event.source as Window | null;
    if (!source || !requestId) return;

    const respond = (body: Record<string, unknown>): void => {
      try {
        source.postMessage(
          { channel: FRAME_CHANNEL, kind: "response", requestId, ...body },
          "*",
        );
      } catch {
        // Parent frame went away.
      }
    };

    const kind = data.kind;
    if (kind === "ping") {
      respond({ ok: true, pong: true });
      return;
    }
    if (kind === "detect") {
      void handleFrameDetectRequest()
        .then(respond)
        .catch((error: unknown) =>
          respond({ ok: false, error: error instanceof Error ? error.message : "Could not inspect frame" }),
        );
      return;
    }
    if (kind === "fill") {
      void handleFrameFillRequest(data as { targetPath?: unknown; payload?: unknown })
        .then(respond)
        .catch((error: unknown) =>
          respond({
            ok: false,
            error: error instanceof Error ? error.message : "Could not fill frame",
          }),
        );
    }
  });
}

/** Top frame: detects fields in this document and every embedded frame. */
export async function detectFormFields(): Promise<DetectOutcome> {
  const local = await detectLocal();
  const children = await detectChildNodes();
  const fields = [...local.fields];
  let uninspected = children.uninspected;
  for (const node of children.nodes) {
    if (typeof node.frameIndex !== "number") continue;
    uninspected += appendFrameNode(node, String(node.frameIndex), fields);
  }
  return {
    fields,
    iframeCount: uninspected,
    unsupportedShadowRoots: local.unsupportedShadowRoots,
  };
}

/* --------------------------------------------------------------------- fill */

function dispatchValueEvents(element: HTMLElement): void {
  element.dispatchEvent(new Event("input", { bubbles: true }));
  element.dispatchEvent(new Event("change", { bubbles: true }));
  // No blur event: widgets such as Lever's location box clear themselves on
  // blur when no suggestion was picked.
}

function selectEditableContents(element: HTMLElement): void {
  element.focus?.();
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
    try {
      element.select();
    } catch {
      // Selection is a best-effort helper for the insert command below.
    }
    return;
  }
  const selection = window.getSelection();
  if (!selection) return;
  const range = document.createRange();
  range.selectNodeContents(element);
  selection.removeAllRanges();
  selection.addRange(range);
}

/** Real text insertion fires the native input path that rich editors and
 *  controlled React inputs listen to. */
function insertTextViaCommand(element: HTMLElement, value: string): boolean {
  try {
    selectEditableContents(element);
    // execCommand fires the trusted input event that page editors listen to.
    return document.execCommand("insertText", false, value);
  } catch {
    return false;
  }
}

function editableText(element: HTMLElement): string {
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
    return element.value;
  }
  return element.innerText ?? element.textContent ?? "";
}

function editableMatches(element: HTMLElement, value: string): boolean {
  const shrink = (text: string): string => text.replace(/\s+/g, " ").trim().toLowerCase();
  const actual = shrink(editableText(element));
  const wanted = shrink(value);
  if (!actual) return false;
  if (actual === wanted) return true;
  if (wanted.length < 3 || actual.length < 3) return false;
  return actual.startsWith(wanted) || wanted.startsWith(actual) || actual.includes(wanted);
}

async function setNativeValue(element: HTMLElement, value: string): Promise<boolean> {
  const isTextControl =
    element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement;
  if (!isTextControl && element.isContentEditable) {
    if (!setNativeValueNow(element, value) || !editableMatches(element, value)) {
      insertTextViaCommand(element, value);
    }
    // Rich-text editors update their own state (and DOM) asynchronously.
    for (let attempt = 0; attempt < 8; attempt += 1) {
      if (editableMatches(element, value)) return true;
      await sleep(250);
    }
    return editableMatches(element, value);
  }
  if (!isTextControl) return false;
  if (setNativeValueNow(element, value)) return true;
  // A controlled input can refuse the value setter but accept a real text
  // insertion command.
  insertTextViaCommand(element, value);
  if (editableMatches(element, value)) return true;
  // Some widgets (Lever's location box) clear the field while they resolve
  // the address, then fill it in with a longer form. Poll briefly before
  // reporting a failure.
  const shrink = (text: string): string => text.replace(/\s+/g, " ").trim().toLowerCase();
  const wanted = shrink(value);
  let mismatches = 0;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    await sleep(250);
    const actual = shrink(element.value);
    if (!actual) continue;
    if (actual === wanted) return true;
    if (
      wanted.length >= 3 &&
      actual.length >= 3 &&
      (actual.startsWith(wanted) || wanted.startsWith(actual))
    ) {
      return true;
    }
    mismatches += 1;
    if (mismatches >= 3) break;
  }
  return false;
}

function normalizeInputValue(element: HTMLElement, value: string): string {
  if (!(element instanceof HTMLInputElement)) return value;
  const wanted = (value ?? "").trim();
  if (element.type === "date" || element.type === "month" || element.type === "week") {
    const match = wanted.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
    if (match && match[1] && match[2] && match[3]) {
      return `${match[1]}-${match[2].padStart(2, "0")}-${match[3].padStart(2, "0")}`;
    }
    const parsed = Date.parse(wanted);
    if (!Number.isNaN(parsed)) {
      const date = new Date(parsed);
      return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    }
    return wanted;
  }
  if (element.type === "number" || element.type === "range") {
    const numeric = wanted.replace(/[^0-9.+-]/g, "");
    return numeric || wanted;
  }
  if (element.type === "email") {
    return wanted;
  }
  return wanted;
}

function setNativeValueNow(element: HTMLElement, value: string): boolean {
  value = normalizeInputValue(element, value);
  const clean = (input: string | null | undefined): string =>
    (input ?? "").replace(/\s+/g, " ").trim().toLowerCase();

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
    if (!match) {
      dispatchValueEvents(element);
      return false;
    }
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set?.call(
      element,
      match.value,
    );
    if (element.value !== match.value) match.selected = true;
    if (element.value !== match.value) {
      try {
        element.value = match.value;
      } catch {
        // Keep the current value and report failure.
      }
    }
    dispatchValueEvents(element);
    return element.value === match.value;
  }

  let setter: ((this: HTMLElement, value: string) => void) | undefined;
  if (element instanceof HTMLTextAreaElement) {
    setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
  } else if (element instanceof HTMLInputElement) {
    setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  }

  const apply = (next: string): void => {
    if (setter) setter.call(element, next);
    else if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) {
      element.textContent = next;
    }
    if (
      (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) &&
      element.value !== next
    ) {
      try {
        element.value = next;
      } catch {
        // Field rejects programmatic values; report failure below.
      }
    }
    dispatchValueEvents(element);
  };

  apply(value);

  if (element instanceof HTMLInputElement && hasAutocompleteWidget(element)) {
    // Search widgets such as Lever's location box listen for key events, not
    // only for input events.
    const last = value.slice(-1) || " ";
    const keyInit = { key: last, bubbles: true, cancelable: true };
    element.dispatchEvent(new KeyboardEvent("keydown", keyInit));
    element.dispatchEvent(new KeyboardEvent("keyup", keyInit));
  }

  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
    const actual = element.value;
    if (actual === value) return true;
    const normalise = (text: string): string => text.replace(/\s+/g, " ").trim();
    const actualText = normalise(actual).toLowerCase();
    const wantedText = normalise(value).toLowerCase();
    if (actualText === wantedText) return true;
    // Some address/location boxes expand the typed text (Lever turns
    // "Tampa, FL" into "Tampa, FL, USA"). Treat that as accepted.
    if (
      wantedText.length >= 3 &&
      actualText.length >= 3 &&
      (actualText.startsWith(wantedText) || wantedText.startsWith(actualText))
    ) {
      return true;
    }
    const digits = (text: string): string => text.replace(/\D/g, "");
    const wantedDigits = digits(value);
    const actualDigits = digits(actual);
    const phoneLike =
      element instanceof HTMLInputElement &&
      (element.type === "tel" ||
        /phone|mobile|tel/i.test(`${element.name} ${element.id} ${element.autocomplete}`));
    if (wantedDigits.length >= 7 && actualDigits === wantedDigits) return true;
    if (
      phoneLike &&
      wantedDigits.length >= 7 &&
      actualDigits.length >= 7 &&
      actualDigits.endsWith(wantedDigits.slice(-10))
    ) {
      return true;
    }
    if (phoneLike && wantedDigits.length >= 7 && actualDigits !== wantedDigits) {
      apply(wantedDigits);
      const retryDigits = digits(element.value);
      if (
        retryDigits === wantedDigits ||
        (retryDigits.length >= 7 && retryDigits.endsWith(wantedDigits.slice(-10)))
      ) {
        return true;
      }
    }
    return false;
  }

  return element.textContent === value;
}

function setRadio(element: HTMLInputElement, value: string): boolean {
  const root = element.getRootNode() as Document | ShadowRoot;
  const group = Array.from(root.querySelectorAll<HTMLInputElement>('input[type="radio"]')).filter(
    (radio) => radio.name !== "" && radio.name === element.name,
  );
  const wanted = (value ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  const match =
    group.find((radio) => radio.value.trim().toLowerCase() === wanted) ??
    group.find((radio) => {
      const label =
        radio.closest("label")?.textContent ??
        (radio.id ? root.querySelector(`label[for="${CSS.escape(radio.id)}"]`)?.textContent : "");
      return (label ?? "").replace(/\s+/g, " ").trim().toLowerCase() === wanted;
    });
  if (!match) return false;
  match.click();
  if (!match.checked) {
    match.checked = true;
    dispatchValueEvents(match);
  }
  return match.checked;
}

function setCheckbox(element: HTMLInputElement, value: string): boolean {
  const wanted = ["true", "yes", "1", "on", "checked"].includes(
    (value ?? "").replace(/\s+/g, " ").trim().toLowerCase(),
  );
  if (element.checked !== wanted) element.click();
  return element.checked === wanted;
}

async function setRoleRadioGroup(element: HTMLElement, value: string): Promise<boolean> {
  const radios = Array.from(element.querySelectorAll<HTMLElement>('[role="radio"]'));
  const wanted = labelKey(value);
  if (!wanted) return false;
  const choices = radios.map((radio) => ({
    radio,
    label: labelKey(labelFromAria(radio, document) || cleanText(radio.textContent)),
    value: labelKey(radio.getAttribute("data-value") ?? ""),
  }));
  const match =
    choices.find((choice) => choice.label === wanted || choice.value === wanted) ??
    choices.find(
      (choice) =>
        (choice.label && (choice.label.includes(wanted) || wanted.includes(choice.label))) ||
        (choice.value && (choice.value.includes(wanted) || wanted.includes(choice.value))),
    );
  if (!match) return false;
  match.radio.click();
  await sleep(120);
  if (match.radio.getAttribute("aria-checked") !== "true") fireMouseSequence(match.radio);
  await sleep(120);
  return (
    match.radio.getAttribute("aria-checked") === "true" ||
    choices.some((choice) => choice.radio.getAttribute("aria-checked") === "true")
  );
}

function setCheckboxGroup(element: HTMLElement, value: string): boolean {
  const boxes = Array.from(element.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'));
  const wanted = value
    .split(/[,;|]/)
    .map((part) => labelKey(part))
    .filter(Boolean);
  const whole = labelKey(value);
  if (whole && !wanted.includes(whole)) wanted.push(whole);
  if (wanted.length === 0) return false;
  const matches = boxes.filter((box) => {
    const text = labelKey(optionText(box));
    if (!text) return false;
    return wanted.some((want) => want === text || text.includes(want) || want.includes(text));
  });
  if (matches.length === 0) return false;
  for (const box of matches) {
    if (!box.checked) box.click();
    if (!box.checked) {
      box.checked = true;
      dispatchValueEvents(box);
    }
  }
  return matches.every((box) => box.checked);
}

async function setButtonGroup(element: HTMLElement, value: string): Promise<boolean> {
  const buttons = Array.from(element.querySelectorAll<HTMLButtonElement>("button"));
  const wanted = labelKey(value);
  if (!wanted) return false;
  const match =
    buttons.find((button) => labelKey(button.textContent) === wanted) ??
    buttons.find((button) => {
      const text = labelKey(button.textContent);
      return Boolean(text) && (text.includes(wanted) || wanted.includes(text));
    });
  if (!match) return false;
  match.click();
  await sleep(120);
  if (match.hasAttribute("aria-pressed")) return match.getAttribute("aria-pressed") === "true";
  if (match.hasAttribute("aria-checked")) return match.getAttribute("aria-checked") === "true";
  return match.className.includes("selected") || match.className.includes("active") || true;
}

function bytesFromBase64(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

async function applyFileInput(input: HTMLElement, file: FillFilePayload): Promise<boolean> {
  if (!(input instanceof HTMLInputElement) || input.type !== "file") return false;
  try {
    const bytes = bytesFromBase64(file.base64);
    const nextFile = new File([bytes.buffer as ArrayBuffer], file.name, { type: file.mime });
    const transfer = new DataTransfer();
    transfer.items.add(nextFile);
    input.files = transfer.files;
    // Check before firing events: many upload widgets (Greenhouse included)
    // re-render and remove or replace the input when they accept the file.
    if ((input.files?.length ?? 0) === 0) return false;
    dispatchValueEvents(input);
    return true;
  } catch {
    return false;
  }
}

/**
 * Re-stamps field ids in DOM order. React forms such as Greenhouse can
 * re-render after the scan (opening dropdowns does it) and replace every
 * input, which drops the ids stamped during detection.
 */
function restampFields(): void {
  let counter = 0;
  const seen = new Set<Element>();
  const radioGroups = new Set<string>();
  const groupRoots = new Set<HTMLElement>();
  const groupedBoxes = new Set<HTMLInputElement>();
  for (const box of Array.from(document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'))) {
    if (isOwnUiHost(box) || !isVisible(box)) continue;
    const group = checkboxGroupFor(box, document);
    if (!group) continue;
    groupRoots.add(group.root);
    for (const member of group.boxes) groupedBoxes.add(member);
  }
  const visit = (root: ParentNode): void => {
    for (const element of Array.from(root.querySelectorAll("*"))) {
      if (isOwnUiHost(element)) continue;
      if (element.hasAttribute("data-applypilot-ui")) continue;
      const shadow = (element as HTMLElement).shadowRoot;
      if (shadow) visit(shadow);
      if (element instanceof HTMLElement && (groupRoots.has(element) || buttonGroupFor(element) || isRoleRadioGroup(element))) {
        counter += 1;
        element.setAttribute(FIELD_ID_ATTRIBUTE, `ap-${counter}`);
        continue;
      }
      if (element instanceof HTMLInputElement && groupedBoxes.has(element)) continue;
      if (!isFieldElement(element) || !(element instanceof HTMLElement)) continue;
      if (seen.has(element)) continue;
      seen.add(element);
      if (!isVisible(element)) continue;
      if (
        element instanceof HTMLInputElement ||
        element instanceof HTMLSelectElement ||
        element instanceof HTMLTextAreaElement
      ) {
        if (element.disabled || element.hasAttribute("disabled")) continue;
        if (
          element instanceof HTMLInputElement &&
          (element.readOnly || element.hasAttribute("readonly"))
        ) {
          continue;
        }
      } else if (element.getAttribute("aria-disabled") === "true") {
        continue;
      }
      if (element instanceof HTMLInputElement && element.type === "radio" && element.name) {
        if (radioGroups.has(element.name)) continue;
        radioGroups.add(element.name);
      }
      counter += 1;
      element.setAttribute(FIELD_ID_ATTRIBUTE, `ap-${counter}`);
    }
  };
  visit(document);
}

function collectStampedNodes(): Map<string, HTMLElement> {
  const nodes = new Map<string, HTMLElement>();
  const visit = (root: ParentNode): void => {
    for (const element of Array.from(root.querySelectorAll("*"))) {
      if (isOwnUiHost(element)) continue;
      if (element.hasAttribute("data-applypilot-ui")) continue;
      const id = element.getAttribute(FIELD_ID_ATTRIBUTE);
      if (id && element instanceof HTMLElement) nodes.set(id, element);
      const shadow = (element as HTMLElement).shadowRoot;
      if (shadow) visit(shadow);
    }
  };
  visit(document);
  return nodes;
}

function labelKey(text: string): string {
  return cleanText(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** 0..100 similarity between a field label on the page and the plan label. */
function labelScore(live: string, expected: string): number {
  const left = labelKey(live);
  const right = labelKey(expected);
  if (!left || !right) return 0;
  if (left === right) return 100;
  if (left.includes(right) || right.includes(left)) return 85;
  const leftTokens = new Set(left.split(" "));
  const rightTokens = right.split(" ").filter(Boolean);
  if (rightTokens.length === 0) return 0;
  const hits = rightTokens.filter((token) => leftTokens.has(token)).length;
  const ratio = hits / Math.max(leftTokens.size, rightTokens.length);
  return ratio >= 0.8 ? Math.round(ratio * 80) : 0;
}

function mappingWantsChoice(mapping: FillMapping): boolean {
  const type = mapping.type.toLowerCase();
  return type.startsWith("select") || type === "radio" || mapping.tag === "select";
}

function isChoiceElement(element: HTMLElement): boolean {
  return (
    isComboboxElement(element) ||
    element instanceof HTMLSelectElement ||
    (element instanceof HTMLInputElement && element.type === "radio") ||
    isRoleRadioGroup(element)
  );
}

function liveFieldCandidates(): HTMLElement[] {
  const result: HTMLElement[] = [];
  const visit = (root: ParentNode): void => {
    for (const element of Array.from(root.querySelectorAll("*"))) {
      if (isOwnUiHost(element) || element.hasAttribute("data-applypilot-ui")) continue;
      const shadow = (element as HTMLElement).shadowRoot;
      if (shadow) visit(shadow);
      if (!(element instanceof HTMLElement) || (!isFieldElement(element) && !isRoleRadioGroup(element))) continue;
      if (!isVisible(element)) continue;
      result.push(element);
    }
  };
  visit(document);
  return result;
}

/** Finds the live field whose label matches the plan label. */
function findFieldByLabel(mapping: FillMapping): HTMLElement | null {
  const expected = cleanText(mapping.label ?? "");
  if (!expected) return null;
  const wantsChoice = mappingWantsChoice(mapping);
  let best: { element: HTMLElement; score: number } | null = null;
  for (const element of liveFieldCandidates()) {
    let score = labelScore(choiceLabel(element, document), expected);
    if (score === 0) {
      const alt = [
        element.getAttribute("aria-label") ?? "",
        element.getAttribute("placeholder") ?? "",
        element.getAttribute("name") ?? "",
      ].join(" ");
      score = Math.min(labelScore(alt, expected), 70);
    }
    if (score === 0) continue;
    if (isChoiceElement(element) === wantsChoice) score += 10;
    if (!best || score > best.score) best = { element, score };
  }
  return best && best.score >= 80 ? best.element : null;
}

/**
 * Resolves a mapping to the element that is on the page right now. A stamped
 * id is trusted only when the live label still matches; otherwise the field
 * is found by its label. This survives React replacing inputs mid-fill.
 */
function resolveLiveField(
  mapping: FillMapping,
  nodes: Map<string, HTMLElement>,
): HTMLElement | null {
  const expected = cleanText(mapping.label ?? "");
  const stamped = nodes.get(mapping.fieldId);
  let stampedScore = 0;
  if (stamped && stamped.isConnected && isVisible(stamped)) {
    if (!expected) return stamped;
    stampedScore = labelScore(choiceLabel(stamped, document), expected);
    const alt = [
      stamped.getAttribute("aria-label") ?? "",
      stamped.getAttribute("placeholder") ?? "",
      stamped.getAttribute("name") ?? "",
    ].join(" ");
    stampedScore = Math.max(stampedScore, Math.min(labelScore(alt, expected), 70));
    if (stampedScore >= 80) return stamped;
  }
  const byLabel = findFieldByLabel(mapping);
  if (byLabel) return byLabel;
  if (stamped && stamped.isConnected && (!expected || stampedScore > 0)) return stamped;
  return null;
}

async function fillLocal(payload: FillRequestPayload): Promise<FillOutcome> {
  await waitForGreenhouseFields();

  let nodes = collectStampedNodes();

  // Attach the file before filling other fields. Selecting dropdowns makes
  // React forms (Greenhouse included) re-render, which can replace the file
  // input and drop the id we stamped during the scan.
  let fileOk: boolean | null = null;
  if (payload.file) {
    const mapped = nodes.get(payload.file.fieldId);
    let input: HTMLElement | null =
      mapped && mapped.isConnected && mapped instanceof HTMLInputElement && mapped.type === "file"
        ? mapped
        : null;
    if (!input) input = findFileInput(payload.file.fieldId);
    if (!input) {
      fileOk = false;
    } else {
      fileOk = await applyFileInput(input, payload.file);
      if (!fileOk) {
        const fallback = findFileInput(null);
        if (fallback && fallback !== input) fileOk = await applyFileInput(fallback, payload.file);
      }
    }
  }

  const results: FillOutcome["results"] = [];
  const verifyLater: Array<{
    result: FillOutcome["results"][number];
    element: HTMLInputElement | HTMLTextAreaElement;
    value: string;
  }> = [];
  for (const mapping of payload.mappings ?? []) {
    // Each field is resolved live: the page may re-render after the previous
    // dropdown selection and replace the remaining inputs.
    let element = resolveLiveField(mapping, nodes);
    if (!element) {
      restampFields();
      nodes = collectStampedNodes();
      element = resolveLiveField(mapping, nodes);
    }
    if (!element) {
      results.push({ fieldId: mapping.fieldId, ok: false, error: "Field not found on this page" });
      continue;
    }
    try {
      let ok = false;
      if (mapping.type === "checkbox-group") {
        ok = setCheckboxGroup(element, mapping.value);
      } else if (mapping.type === "button-group") {
        ok = await setButtonGroup(element, mapping.value);
      } else if (isRoleRadioGroup(element)) {
        ok = await setRoleRadioGroup(element, mapping.value);
      } else if (isComboboxElement(element) && !(element instanceof HTMLSelectElement)) {
        ok = await setComboboxValue(
          element,
          mapping.value,
          mapping.type.startsWith("select-multi") || isMultiCombobox(element),
        );
      } else if (element instanceof HTMLInputElement) {
        if (element.type === "radio") ok = setRadio(element, mapping.value);
        else if (element.type === "checkbox") ok = setCheckbox(element, mapping.value);
        else if (element.type === "file") ok = false;
        else {
          ok = await setNativeValue(element, mapping.value);
          if (
            ok &&
            ["text", "search", "email", "tel", "url"].includes(element.type) &&
            hasAutocompleteWidget(element)
          ) {
            await pickAutocompleteSuggestion(element, mapping.value);
          }
        }
      } else {
        ok = await setNativeValue(element, mapping.value);
      }
      results.push(
        ok
          ? { fieldId: mapping.fieldId, ok: true }
          : { fieldId: mapping.fieldId, ok: false, error: "Value was not accepted" },
      );
      if (
        !ok &&
        (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)
      ) {
        verifyLater.push({
          result: results[results.length - 1]!,
          element,
          value: mapping.value,
        });
      }
    } catch (error) {
      results.push({
        fieldId: mapping.fieldId,
        ok: false,
        error: error instanceof Error ? error.message : "Could not fill this field",
      });
    }
  }

  // Address/location widgets can resolve their value after the rest of the
  // form is filled. Give those fields one last check before failing them.
  const sameText = (left: string, right: string): boolean => {
    const a = left.replace(/\s+/g, " ").trim().toLowerCase();
    const b = right.replace(/\s+/g, " ").trim().toLowerCase();
    if (!a || !b) return false;
    if (a === b) return true;
    return b.length >= 3 && a.length >= 3 && (a.startsWith(b) || b.startsWith(a));
  };
  for (const item of verifyLater) {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      if (sameText(item.element.value, item.value)) {
        item.result.ok = true;
        delete item.result.error;
        break;
      }
      await sleep(250);
    }
  }

  return {
    filled: results.filter((result) => result.ok).length,
    failed: results.filter((result) => !result.ok).length,
    fileOk,
    results,
  };
}

/**
 * Finds the live resume file input. Falls back to the page itself when the
 * stamped element was replaced by a re-render after the scan.
 */
function findFileInput(preferredId: string | null): HTMLInputElement | null {
  if (preferredId) {
    const stamped = document.querySelector<HTMLInputElement>(
      `input[type="file"][${FIELD_ID_ATTRIBUTE}="${CSS.escape(preferredId)}"]`,
    );
    if (stamped && stamped.isConnected && !isOwnUiHost(stamped)) return stamped;
    const direct = document.getElementById(preferredId);
    if (
      direct instanceof HTMLInputElement &&
      direct.type === "file" &&
      direct.isConnected &&
      !isOwnUiHost(direct)
    ) {
      return direct;
    }
  }
  const candidates = Array.from(document.querySelectorAll<HTMLInputElement>('input[type="file"]'))
    .filter((input) => input.isConnected && !isOwnUiHost(input));
  if (candidates.length === 0) return null;
  const score = (input: HTMLInputElement): number => {
    let value = 0;
    const hints = [
      input.id,
      input.name,
      input.getAttribute("aria-label") ?? "",
      labelFor(input, document),
    ].join(" ");
    if (/resume|curriculum|\bcv\b/i.test(hints)) value += 10;
    if (/cover/i.test(hints)) value -= 10;
    if (/pdf|doc/i.test(input.accept)) value += 2;
    if (input.disabled || input.getAttribute("aria-hidden") === "true") value -= 5;
    if (isVisible(input)) value += 1;
    return value;
  };
  candidates.sort((left, right) => score(right) - score(left));
  return candidates[0] ?? null;
}

function splitFieldId(fieldId: string): { path: string; localId: string } {
  if (!fieldId.startsWith(FRAME_PREFIX)) return { path: "", localId: fieldId };
  const rest = fieldId.slice(FRAME_PREFIX.length);
  const separator = rest.indexOf(":");
  if (separator < 0) return { path: "", localId: fieldId };
  return { path: rest.slice(0, separator), localId: rest.slice(separator + 1) };
}

function failedOutcome(payload: FillRequestPayload, error: string): FillOutcome {
  const results = (payload.mappings ?? []).map((mapping) => ({
    fieldId: mapping.fieldId,
    ok: false,
    error,
  }));
  return {
    filled: 0,
    failed: results.length,
    fileOk: payload.file ? false : null,
    results,
  };
}

async function fillFramePath(path: string, payload: FillRequestPayload): Promise<FillOutcome> {
  const segments = path.split(".").filter(Boolean);
  const first = Number(segments[0]);
  const iframe = Number.isInteger(first) ? listIframes()[first] : null;
  if (!iframe?.contentWindow) return failedOutcome(payload, "Embedded frame was not found");
  const response = await sendFrameRequest(
    iframe.contentWindow,
    { kind: "fill", targetPath: segments.slice(1).join("."), payload },
    25000,
  );
  if (response.ok === true && response.outcome) return response.outcome as FillOutcome;
  const error = typeof response.error === "string" ? response.error : "Embedded frame did not respond";
  return failedOutcome(payload, error);
}

async function executeFill(
  allMappings: FillMapping[],
  file: FillFilePayload | null,
): Promise<FillOutcome> {
  interface Group {
    mappings: FillMapping[];
    localIds: Map<string, string>;
    file: FillFilePayload | null;
  }
  const groups = new Map<string, Group>();
  const ensureGroup = (path: string): Group => {
    let group = groups.get(path);
    if (!group) {
      group = { mappings: [], localIds: new Map(), file: null };
      groups.set(path, group);
    }
    return group;
  };

  for (const mapping of allMappings) {
    const { path, localId } = splitFieldId(mapping.fieldId);
    const group = ensureGroup(path);
    group.mappings.push({ ...mapping, fieldId: localId });
    group.localIds.set(localId, mapping.fieldId);
  }
  if (file) {
    const { path, localId } = splitFieldId(file.fieldId);
    ensureGroup(path).file = { ...file, fieldId: localId };
  }

  const resultByFullId = new Map<string, { fieldId: string; ok: boolean; error?: string }>();
  let fileOk: boolean | null = file ? false : null;

  const applyGroupOutcome = (group: Group, outcome: FillOutcome): void => {
    for (const result of outcome.results ?? []) {
      const fullId = group.localIds.get(result.fieldId) ?? result.fieldId;
      resultByFullId.set(fullId, { ...result, fieldId: fullId });
    }
    if (group.file && outcome.fileOk !== null && outcome.fileOk !== undefined) {
      fileOk = outcome.fileOk;
    }
  };

  const localGroup = groups.get("");
  if (localGroup) {
    const localOutcome = await fillLocal({
      mappings: localGroup.mappings,
      file: localGroup.file,
    });
    applyGroupOutcome(localGroup, localOutcome);
    groups.delete("");
  }

  const remotePaths = [...groups.keys()];
  const remoteOutcomes = await Promise.all(
    remotePaths.map(async (path) => {
      const group = groups.get(path)!;
      const outcome = await fillFramePath(path, {
        mappings: group.mappings,
        file: group.file,
      });
      return { group, outcome };
    }),
  );
  for (const { group, outcome } of remoteOutcomes) applyGroupOutcome(group, outcome);

  const results = allMappings.map((mapping) =>
    resultByFullId.get(mapping.fieldId) ?? {
      fieldId: mapping.fieldId,
      ok: false,
      error: "No fill result returned",
    },
  );
  return {
    filled: results.filter((result) => result.ok).length,
    failed: results.filter((result) => !result.ok).length,
    fileOk,
    results,
  };
}

/** Top frame: fills local fields and embedded-frame fields. */
export async function fillForm(payload: {
  mappings: FillMapping[];
  file?: FillFilePayload | null;
}): Promise<FillOutcome> {
  return executeFill(payload.mappings ?? [], payload.file ?? null);
}

/* ------------------------------------------------------------ review modal */

/** Top frame: shows the review drawer, then fills local and embedded fields. */
export async function reviewAndFillForm(payload: {
  mappings: FillMapping[];
  file?: FillFilePayload | null;
}): Promise<FillOutcome> {
  const existing = document.getElementById("applypilot-review-modal");
  if (existing) existing.remove();

  const modalHost = document.createElement("div");
  modalHost.id = "applypilot-review-modal";
  modalHost.setAttribute("data-applypilot-ui", "true");
  modalHost.style.cssText =
    "position:fixed;inset:0;width:100vw;height:100vh;z-index:2147483647;pointer-events:auto;";
  const shadow = modalHost.attachShadow({ mode: "open" });

  const style = document.createElement("style");
  style.textContent = REVIEW_STYLES;
  shadow.appendChild(style);

  const overlay = document.createElement("div");
  overlay.className = "overlay";
  overlay.innerHTML = `
    <div class="drawer" role="dialog" aria-modal="true" aria-label="Review before filling">
      <div class="head">
        <div class="brand">
          <div class="logo" aria-hidden="true">
            <img src="${APP_LOGO_DATA_URI}" alt="" />
          </div>
          <div>
            <h2 class="title">Review &amp; fill</h2>
            <p class="sub">Check each value before it goes onto the page</p>
          </div>
        </div>
        <button type="button" class="icon-btn close" aria-label="Close review">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>
        </button>
      </div>
      <div class="body">
        <div class="note">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg>
          <span>Review each value below. AI drafts are marked — edit anything you want, then confirm.</span>
        </div>
        <div class="fields"></div>
      </div>
      <div class="foot">
        <div class="error" role="alert"></div>
        <div class="actions">
          <button type="button" class="btn btn-ghost cancel">Close without filling</button>
          <button type="button" class="btn btn-primary confirm">Confirm &amp; fill page</button>
        </div>
        <p class="foot-note">Nothing is submitted to the employer until you submit the form yourself.</p>
      </div>
    </div>
  `;
  shadow.appendChild(overlay);
  document.body.appendChild(modalHost);

  const fieldsEl = overlay.querySelector(".fields") as HTMLElement;
  const errorBox = overlay.querySelector(".error") as HTMLElement;
  const closeBtn = overlay.querySelector(".close") as HTMLButtonElement;
  const cancelBtn = overlay.querySelector(".cancel") as HTMLButtonElement;
  const confirmBtn = overlay.querySelector(".confirm") as HTMLButtonElement;

  const controls: Array<{
    mapping: FillMapping;
    label: string;
    card: HTMLElement;
    getValue: () => string;
  }> = [];

  const sourceLabel: Record<string, string> = {
    rules: "Profile",
    template: "Saved answer",
    ai: "AI draft",
  };

  for (const mapping of payload.mappings) {
    const source = mapping.source ?? "rules";
    const card = document.createElement("div");
    card.className = `field-card${source === "ai" ? " ai" : ""}`;

    const top = document.createElement("div");
    top.className = "field-top";

    const labelEl = document.createElement("label");
    labelEl.className = "field-label";
    const labelText = mapping.label || mapping.fieldId;
    labelEl.textContent = labelText;

    const badges = document.createElement("div");
    badges.className = "badges";
    const sourceBadge = document.createElement("span");
    sourceBadge.className = `badge ${source}`;
    sourceBadge.textContent = sourceLabel[source] ?? source;
    badges.appendChild(sourceBadge);
    if (mapping.source === "ai") {
      const reviewBadge = document.createElement("span");
      reviewBadge.className = "badge review";
      reviewBadge.textContent = "Check";
      badges.appendChild(reviewBadge);
    }

    top.appendChild(labelEl);
    top.appendChild(badges);
    card.appendChild(top);

    const currentValue = mapping.value ?? "";
    const isLong =
      currentValue.length > 70 ||
      mapping.tag === "textarea" ||
      mapping.source === "ai" ||
      /(describe|explain|clarify|why|cover|tell us|experience)/i.test(labelText);

    let control: HTMLInputElement | HTMLTextAreaElement;
    if (isLong) {
      const textarea = document.createElement("textarea");
      textarea.rows = 3;
      control = textarea;
    } else {
      const input = document.createElement("input");
      input.type = "text";
      control = input;
    }
    control.className = "control";
    control.value = currentValue;
    control.placeholder = "(empty)";
    control.spellcheck = false;
    const controlId = `ap-review-${mapping.fieldId.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
    control.id = controlId;
    labelEl.htmlFor = controlId;
    control.addEventListener("input", () => card.classList.remove("has-error"));

    card.appendChild(control);
    const fieldError = document.createElement("span");
    fieldError.className = "field-error";
    fieldError.textContent = "This field was not accepted by the page. Edit it or fill it manually.";
    card.appendChild(fieldError);
    fieldsEl.appendChild(card);

    controls.push({
      mapping,
      label: labelText,
      card,
      getValue: () => control.value.trim(),
    });
  }

  if (payload.file) {
    const fileCard = document.createElement("div");
    fileCard.className = "resume-card";
    fileCard.innerHTML = `
      <div class="resume-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6M9 15h6M9 11h2"/></svg>
      </div>
      <div class="resume-info">
        <div class="resume-name"></div>
        <div class="resume-meta"></div>
      </div>
      <span class="badge rules">Attached</span>
    `;
    (fileCard.querySelector(".resume-name") as HTMLElement).textContent = payload.file.name;
    (fileCard.querySelector(".resume-meta") as HTMLElement).textContent = payload.file.mime;
    fieldsEl.appendChild(fileCard);
  }

  const subEl = overlay.querySelector(".sub") as HTMLElement | null;
  if (subEl && payload.mappings.length > 0) {
    const aiCount = payload.mappings.filter((mapping) => mapping.source === "ai").length;
    const parts = [`${payload.mappings.length} value${payload.mappings.length === 1 ? "" : "s"}`];
    if (aiCount > 0) parts.push(`${aiCount} AI draft${aiCount === 1 ? "" : "s"}`);
    subEl.textContent = `${parts.join(" · ")} to check`;
  }

  let filling = false;
  let lastOutcome: FillOutcome | null = null;

  function closeModal(): void {
    document.removeEventListener("keydown", onKey);
    modalHost.remove();
  }

  function cancel(): void {
    if (filling) return;
    if (lastOutcome) {
      (window as unknown as Record<string, unknown>).__applypilotReviewResult = {
        outcome: lastOutcome,
      };
    } else {
      (window as unknown as Record<string, unknown>).__applypilotReviewResult = {
        error: "Review cancelled. No fields were filled.",
      };
    }
    closeModal();
  }

  function onKey(event: KeyboardEvent): void {
    if (event.key === "Escape") {
      event.preventDefault();
      cancel();
    }
  }

  closeBtn.addEventListener("click", cancel);
  cancelBtn.addEventListener("click", cancel);
  document.addEventListener("keydown", onKey);

  confirmBtn.addEventListener("click", () => {
    if (filling) return;
    filling = true;
    confirmBtn.disabled = true;
    cancelBtn.disabled = true;
    closeBtn.disabled = true;
    confirmBtn.textContent = "Filling page…";
    errorBox.classList.remove("show");
    errorBox.textContent = "";
    for (const control of controls) control.card.classList.remove("has-error");

    const mappings: FillMapping[] = controls.map((control) => ({
      ...control.mapping,
      value: control.getValue(),
    }));

    void executeFill(mappings, payload.file ?? null)
      .then((outcome) => {
        lastOutcome = outcome;
        if (outcome.failed > 0 || outcome.fileOk === false) {
          const failedResults = outcome.results.filter((result) => !result.ok);
          for (const failed of failedResults) {
            controls
              .find((control) => control.mapping.fieldId === failed.fieldId)
              ?.card.classList.add("has-error");
          }
          const failedLabels = failedResults.map(
            (result) =>
              controls.find((control) => control.mapping.fieldId === result.fieldId)?.label ??
              result.fieldId,
          );
          const messages: string[] = [];
          if (failedLabels.length > 0) {
            messages.push(
              `${failedLabels.length} field${failedLabels.length === 1 ? "" : "s"} could not be filled: ${failedLabels.join(", ")}. Edit the value here or fill it directly on the page, then retry or close.`,
            );
          }
          if (outcome.fileOk === false) {
            messages.push(
              "Resume upload failed — attach the resume manually on the page before submitting.",
            );
          }
          errorBox.textContent = messages.join(" ");
          errorBox.classList.add("show");
          confirmBtn.disabled = false;
          cancelBtn.disabled = false;
          closeBtn.disabled = false;
          confirmBtn.textContent = "Retry fill";
          cancelBtn.textContent = "Close";
          filling = false;
          return;
        }

        (window as unknown as Record<string, unknown>).__applypilotReviewResult = { outcome };
        closeModal();
      })
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : "Could not fill this page";
        errorBox.textContent = message;
        errorBox.classList.add("show");
        confirmBtn.disabled = false;
        cancelBtn.disabled = false;
        closeBtn.disabled = false;
        confirmBtn.textContent = "Retry fill";
        cancelBtn.textContent = "Close";
        filling = false;
      });
  });

  return {
    filled: 0,
    failed: 0,
    fileOk: null,
    modalShown: true,
    results: payload.mappings.map((mapping) => ({ fieldId: mapping.fieldId, ok: false })),
  };
}

/** Reads the review modal result stored by reviewAndFillForm on confirm/cancel. */
export function getReviewResult(): { ok: boolean; outcome?: FillOutcome; error?: string } {
  const holder = window as unknown as Record<string, unknown>;
  const stored = holder.__applypilotReviewResult as
    | { outcome?: FillOutcome; error?: string }
    | undefined;
  if (!stored) return { ok: false, error: "no result yet" };
  delete holder.__applypilotReviewResult;
  return { ok: true, outcome: stored.outcome, error: stored.error };
}

const SAVED_ANSWER_KEYS = new Set([
  "salaryExpectation",
  "gender",
  "hispanicLatino",
  "raceEthnicity",
  "veteranStatus",
  "sexualOrientation",
  "transgender",
  "disability",
  "website",
  "coverLetter",
]);

function savedAnswerKeyForLabel(label: string): string | null {
  const text = label.toLowerCase();
  if (/salary|compensation|pay/.test(text)) return "salaryExpectation";
  if (/gender/.test(text)) return "gender";
  if (/hispanic|latino/.test(text)) return "hispanicLatino";
  if (/race|ethnic/.test(text)) return "raceEthnicity";
  if (/veteran/.test(text)) return "veteranStatus";
  if (/sexual orientation/.test(text)) return "sexualOrientation";
  if (/transgender/.test(text)) return "transgender";
  if (/disability/.test(text)) return "disability";
  if (/website|portfolio/.test(text)) return "website";
  if (/cover letter/.test(text)) return "coverLetter";
  return null;
}

function fieldValue(element: HTMLElement): string {
  if (
    element instanceof HTMLInputElement ||
    element instanceof HTMLTextAreaElement ||
    element instanceof HTMLSelectElement
  ) {
    return element.value;
  }
  return element.textContent ?? "";
}

function showSaveAnswerPrompt(element: HTMLElement, key: string, value: string, label: string): void {
  const existing = document.getElementById("applypilot-save-answer");
  if (existing) existing.remove();

  const host = document.createElement("div");
  host.id = "applypilot-save-answer";
  host.setAttribute("data-applypilot-ui", "true");
  const rect = element.getBoundingClientRect();
  host.style.cssText = `position:fixed;left:${Math.max(8, rect.left)}px;top:${Math.max(8, rect.bottom + 6)}px;z-index:2147483646;font-family:Inter,system-ui,sans-serif;`;
  const shadow = host.attachShadow({ mode: "open" });
  const box = document.createElement("div");
  box.style.cssText = "background:#fff;border:1px solid #e4e7ec;border-radius:10px;padding:10px 12px;box-shadow:0 8px 24px rgba(0,0,0,.12);max-width:280px;";
  box.innerHTML = `
    <p style="margin:0 0 8px;font-size:12px;color:#111827;">Save this answer for future forms?</p>
    <p style="margin:0 0 8px;font-size:11px;color:#6b7280;">${label} → saved answers</p>
    <div style="display:flex;gap:6px;">
      <button type="button" data-action="save" style="background:#2563eb;color:#fff;border:none;border-radius:6px;padding:5px 10px;font-size:12px;cursor:pointer;">Save</button>
      <button type="button" data-action="dismiss" style="background:#f3f4f6;color:#111827;border:none;border-radius:6px;padding:5px 10px;font-size:12px;cursor:pointer;">Not now</button>
    </div>
  `;
  shadow.appendChild(box);
  document.body.appendChild(host);

  const close = (): void => {
    element.dataset.applypilotPromptOpen = "0";
    host.remove();
  };
  element.dataset.applypilotPromptOpen = "1";
  box.querySelector('[data-action="dismiss"]')?.addEventListener("click", close);
  box.querySelector('[data-action="save"]')?.addEventListener("click", () => {
    const saveButton = box.querySelector('[data-action="save"]') as HTMLButtonElement | null;
    if (saveButton) saveButton.disabled = true;
    chrome.runtime.sendMessage({ type: MESSAGES.savedAnswersGet }, (getResponse: any) => {
      if (chrome.runtime.lastError || !getResponse?.ok) {
        if (saveButton) saveButton.disabled = false;
        const note = document.createElement("p");
        note.style.cssText = "margin:8px 0 0;font-size:11px;color:#b91c1c;";
        note.textContent = "Could not load saved answers. Try again.";
        box.appendChild(note);
        return;
      }
      const answers = (getResponse.data ?? {}) as Record<string, string>;
      answers[key] = value;
      chrome.runtime.sendMessage({ type: MESSAGES.savedAnswersSet, answers }, (setResponse: any) => {
        if (chrome.runtime.lastError || !setResponse?.ok) {
          if (saveButton) saveButton.disabled = false;
          const note = document.createElement("p");
          note.style.cssText = "margin:8px 0 0;font-size:11px;color:#b91c1c;";
          note.textContent = "Could not save this answer. Try again.";
          box.appendChild(note);
          return;
        }
        close();
      });
    });
  });
  window.setTimeout(close, 12000);
}

export function watchNeedsYouFields(fields: Array<{ fieldId: string; label: string }>): void {
  for (const field of fields) {
    const key = savedAnswerKeyForLabel(field.label);
    if (!key || !SAVED_ANSWER_KEYS.has(key)) continue;
    const element = document.querySelector(`[${CSS.escape("data-applypilot-id")}="${CSS.escape(field.fieldId)}"]`) as HTMLElement | null;
    if (!element || element.dataset.applypilotWatched === "1") continue;
    element.dataset.applypilotWatched = "1";
    let promptedValue = "";
    const maybePrompt = (): void => {
      if (element.dataset.applypilotPromptOpen === "1") return;
      const value = fieldValue(element).trim();
      if (!value || value === promptedValue) return;
      promptedValue = value;
      showSaveAnswerPrompt(element, key, value, field.label);
    };
    element.addEventListener("change", maybePrompt);
    element.addEventListener("blur", () => {
      // Avoid prompting again while the user is still interacting with the field.
      window.setTimeout(maybePrompt, 0);
    });
  }
}
