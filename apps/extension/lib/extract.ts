import type { JobSnapshotInput } from "@applypilot/shared-types";

/**
 * Runs inside the active tab through chrome.scripting.executeScript, so it must
 * stay fully self-contained: no imports, no references to module scope.
 *
 * Precedence: JSON-LD JobPosting → meta tags → visible DOM, with a
 * Greenhouse-specific pass for its markup. Missing fields are returned empty;
 * the popup decides whether that becomes a manual entry form.
 */
export function extractJobSnapshot(): JobSnapshotInput {
  const pageUrl = location.href;
  const host = location.hostname.toLowerCase();
  const params = new URL(pageUrl).searchParams;

  const clean = (value: string | null | undefined): string =>
    (value ?? "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();

  const textOf = (element: Element | null): string => clean(element?.textContent ?? "");

  const htmlToText = (html: string): string => {
    if (!html) return "";
    const withBreaks = html
      .replace(/<\/(p|div|li|h[1-6]|tr|section|article)>/gi, "\n")
      .replace(/<br\s*\/?>/gi, "\n");
    const doc = new DOMParser().parseFromString(withBreaks, "text/html");
    doc.querySelectorAll("script, style, noscript, template").forEach((node) => node.remove());
    return (doc.body.textContent ?? "")
      .replace(/\u00a0/g, " ")
      .replace(/[ \t]+/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  };

  const meta = (key: string): string => {
    const element = document.querySelector<HTMLMetaElement>(
      `meta[property="${key}"], meta[name="${key}"]`,
    );
    return clean(element?.content);
  };

  const firstText = (selectors: string[]): string => {
    for (const selector of selectors) {
      const text = textOf(document.querySelector(selector));
      if (text) return text;
    }
    return "";
  };

  const longestText = (selectors: string[]): string => {
    let best = "";
    for (const selector of selectors) {
      for (const node of Array.from(document.querySelectorAll(selector))) {
        const text = htmlToText(node.innerHTML);
        if (text.length > best.length) best = text;
      }
    }
    return best;
  };

  // First matching container that has text, in the order given. Used when a
  // site has a specific description element that should win over <main>.
  const firstRichText = (selectors: string[]): string => {
    for (const selector of selectors) {
      for (const node of Array.from(document.querySelectorAll(selector))) {
        const text = htmlToText(node.innerHTML);
        if (text) return text;
      }
    }
    return "";
  };

  const pick = (...values: string[]): string => {
    for (const value of values) {
      const text = clean(value);
      if (text) return text;
    }
    return "";
  };

  // Descriptions keep their paragraph breaks: matching and the detail view
  // both read better with line structure than with one collapsed line.
  const pickDescription = (...values: string[]): string => {
    for (const value of values) {
      const text = value.trim();
      if (text) return text;
    }
    return "";
  };

  const cap = (value: string, max: number): string =>
    value.length > max ? value.slice(0, max) : value;

  const stringValue = (value: unknown): string => {
    if (typeof value === "string") return clean(value);
    if (typeof value === "number") return String(value);
    if (Array.isArray(value)) {
      for (const entry of value) {
        const text = stringValue(entry);
        if (text) return text;
      }
      return "";
    }
    if (value && typeof value === "object") {
      const record = value as Record<string, unknown>;
      return stringValue(record.name ?? record.value ?? record["@id"] ?? "");
    }
    return "";
  };

  const identifierValue = (value: unknown): string => {
    if (typeof value === "string" || typeof value === "number") return clean(String(value));
    if (Array.isArray(value)) {
      for (const entry of value) {
        const text = identifierValue(entry);
        if (text) return text;
      }
      return "";
    }
    if (value && typeof value === "object") {
      const record = value as Record<string, unknown>;
      if (record.value !== undefined && record.value !== null) {
        return identifierValue(record.value);
      }
      if (record.name !== undefined) return identifierValue(record.name);
    }
    return "";
  };

  const locationValue = (value: unknown): string => {
    if (!value) return "";
    if (typeof value === "string") return clean(value);
    if (Array.isArray(value)) {
      for (const entry of value) {
        const text = locationValue(entry);
        if (text) return text;
      }
      return "";
    }
    if (typeof value === "object") {
      const record = value as Record<string, unknown>;
      const address = record.address ?? record;
      if (typeof address === "string") return clean(address);
      if (address && typeof address === "object") {
        const addr = address as Record<string, unknown>;
        const parts = [addr.addressLocality, addr.addressRegion, addr.addressCountry]
          .map((part) => clean(typeof part === "string" ? part : ""))
          .filter(Boolean);
        if (parts.length > 0) return parts.join(", ");
      }
      return stringValue(record.name);
    }
    return "";
  };

  const findJobPosting = (): Record<string, unknown> | null => {
    const scripts = Array.from(
      document.querySelectorAll('script[type="application/ld+json"]'),
    );
    for (const script of scripts) {
      let data: unknown;
      try {
        data = JSON.parse(script.textContent ?? "");
      } catch {
        continue;
      }
      const queue: unknown[] = Array.isArray(data) ? [...data] : [data];
      while (queue.length > 0) {
        const item = queue.shift();
        if (!item || typeof item !== "object") continue;
        const record = item as Record<string, unknown>;
        if (Array.isArray(record["@graph"])) queue.push(...record["@graph"]);
        if (record.mainEntity) queue.push(record.mainEntity);
        const rawType = record["@type"];
        const types = Array.isArray(rawType) ? rawType : [rawType];
        const isPosting = types.some(
          (entry) =>
            typeof entry === "string" && entry.toLowerCase().includes("jobposting"),
        );
        if (isPosting) return record;
      }
    }
    return null;
  };

  const posting = findJobPosting();
  const ldTitle = posting ? stringValue(posting.title ?? posting.name) : "";
  const ldCompany = posting ? stringValue(posting.hiringOrganization) : "";
  let ldLocation = posting ? locationValue(posting.jobLocation) : "";
  if (!ldLocation && posting && posting.jobLocationType === "TELECOMMUTE") {
    ldLocation = "Remote";
  }
  const ldEmployment = posting ? stringValue(posting.employmentType) : "";
  const ldDescription =
    posting && typeof posting.description === "string"
      ? htmlToText(posting.description)
      : "";
  const ldExternalId = posting ? identifierValue(posting.identifier) : "";

  const isGreenhouseHost = host === "greenhouse.io" || host.endsWith(".greenhouse.io");
  const isGreenhouseEmbed = Boolean(
    document.querySelector("#grnhse_iframe, [id^='grnhse'], .grnhse"),
  );
  const isGreenhouse = isGreenhouseHost || isGreenhouseEmbed;

  const segments = location.pathname.split("/").filter(Boolean);
  const greenhousePathCompany =
    isGreenhouse && segments.length >= 2 && segments[1] === "jobs"
      ? (segments[0] ?? "")
      : "";
  const greenhouseEmbedCompany = isGreenhouse ? (params.get("for") ?? "") : "";
  const titleize = (value: string): string =>
    clean(value.replace(/[-_]+/g, " ")).replace(
      /\b\w/g,
      (letter) => letter.toUpperCase(),
    );

  const externalFromPath = location.pathname.match(/\/jobs\/(\d+)/)?.[1] ?? "";
  const externalFromGhJid = params.get("gh_jid") ?? "";
  const embedToken = location.pathname.includes("/embed/job_app")
    ? (params.get("token") ?? "")
    : "";
  const ghJidInput = document.querySelector<HTMLInputElement>('input[name="gh_jid"]');
  const externalJobId = clean(
    externalFromGhJid ||
      externalFromPath ||
      embedToken ||
      ghJidInput?.value ||
      ldExternalId ||
      "",
  );

  const ghTitle = isGreenhouse
    ? firstText(["h1.app-title", "h1", "[class*='job-title']", ".job__title"])
    : "";
  const ghCompany = isGreenhouse
    ? firstText([".company-name", "[class*='company-name']"]) ||
      titleize(greenhousePathCompany || greenhouseEmbedCompany)
    : "";
  const ghLocation = isGreenhouse
    ? firstText([
        ".job__location",
        ".location",
        "[class*='job-location']",
        "[class*='location']",
      ])
    : "";
  const ghDescription = isGreenhouse
    ? firstRichText([
        ".job__description",
        "[class*='job-description']",
        "#content",
        "#app_body",
        "main",
      ])
    : "";

  const metaTitle = pick(meta("og:title"), meta("twitter:title"));
  const metaCompany = pick(meta("og:site_name"), meta("application-name"));
  const metaLocation = pick(
    meta("job-location"),
    meta("location"),
    meta("og:locality"),
  );
  const metaDescription = pick(meta("og:description"), meta("description"));

  const domTitle = firstText(["h1", "[itemprop='title']", "[class*='job-title']"]);
  const domCompany = firstText([
    "[itemprop='hiringOrganization']",
    "[class*='company-name']",
    "[class*='company']",
  ]);
  const domLocation = firstText([
    "[itemprop='jobLocation']",
    "[class*='job-location']",
    "[data-testid*='location']",
    "[class*='location']",
  ]);
  const domDescription = longestText([
    "[itemprop='description']",
    "[class*='job-description']",
    "[id*='job-description']",
    "[class*='description']",
    "article",
    "main",
  ]);

  const title = pick(
    ghTitle,
    ldTitle,
    metaTitle,
    domTitle,
    clean(document.title),
  );
  const company = pick(ghCompany, ldCompany, metaCompany, domCompany);
  const jobLocation = pick(ghLocation, ldLocation, metaLocation, domLocation);
  // The adapter's own description container wins when present; otherwise the
  // richest generic source is used.
  let descriptionText = ghDescription
    ? ghDescription
    : pickDescription(
        ...[ldDescription, domDescription, metaDescription]
          .filter(Boolean)
          .sort((left, right) => right.length - left.length),
        htmlToText(document.body.innerHTML),
      );

  // Some postings render their text inside a same-origin iframe. Read it when
  // the main document has little useful text.
  if (descriptionText.trim().length < 100) {
    let iframeText = "";
    for (const frame of Array.from(document.querySelectorAll("iframe"))) {
      try {
        const doc = frame.contentDocument || frame.contentWindow?.document;
        if (!doc?.body) continue;
        const text = htmlToText(doc.body.innerHTML);
        if (text.length > iframeText.length) iframeText = text;
      } catch {
        // Cross-origin frames cannot be read; leave them for manual entry.
      }
    }
    if (iframeText.trim().length > descriptionText.trim().length) {
      descriptionText = iframeText;
    }
  }

  return {
    url: pageUrl,
    title: cap(title, 300),
    company: cap(company, 200),
    location: jobLocation ? cap(jobLocation, 200) : null,
    employmentType: ldEmployment ? cap(ldEmployment, 120) : null,
    descriptionText: cap(descriptionText, 60_000),
    externalJobId: externalJobId ? cap(externalJobId, 200) : null,
    source: isGreenhouse ? "greenhouse" : "generic",
  };
}
