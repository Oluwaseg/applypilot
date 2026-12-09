import {
  ResumeProfileSchema,
  type ResumeEducation,
  type ResumeExperience,
  type ResumeLanguage,
  type ResumeProfile,
  type ResumeSkillGroup,
} from "@applypilot/validators";

export const PARSER_VERSION = "1.2.0";

const MONTHS: Record<string, number> = {
  january: 1,
  jan: 1,
  february: 2,
  feb: 2,
  march: 3,
  mar: 3,
  april: 4,
  apr: 4,
  may: 5,
  june: 6,
  jun: 6,
  july: 7,
  jul: 7,
  august: 8,
  aug: 8,
  september: 9,
  sep: 9,
  sept: 9,
  october: 10,
  oct: 10,
  november: 11,
  nov: 11,
  december: 12,
  dec: 12,
};

const MONTH_PATTERN = Object.keys(MONTHS).join("|");
const DATE_LINE = new RegExp(
  `^((?:(?:${MONTH_PATTERN})\\s+)?\\d{4})\\s*(?:to|–|—|-)\\s*(Present|Current|Now|(?:(?:${MONTH_PATTERN})\\s+)?\\d{4})$`,
  "i",
);

const SECTION_HEADINGS: Record<string, string[]> = {
  summary: ["PROFESSIONAL SUMMARY", "SUMMARY", "PROFILE", "OBJECTIVE", "ABOUT"],
  skills: ["TECHNICAL SKILLS", "SKILLS", "CORE COMPETENCIES", "TECHNOLOGIES", "TECHNICAL PROFICIENCIES"],
  experience: [
    "PROFESSIONAL EXPERIENCE",
    "WORK EXPERIENCE",
    "EXPERIENCE",
    "EMPLOYMENT HISTORY",
    "PROFESSIONAL BACKGROUND",
  ],
  education: ["EDUCATION", "ACADEMIC BACKGROUND", "ACADEMIC QUALIFICATIONS"],
  certifications: ["CERTIFICATIONS", "CERTIFICATES", "LICENSES", "LICENSES & CERTIFICATIONS"],
  languages: ["LANGUAGES"],
  additional: ["ADDITIONAL INFORMATION", "ADDITIONAL", "INTERESTS"],
};

const BULLET_START = /^\s*(?:[•▪◦●○‣∙]|[-–—*])\s+/;

function normalizeHeading(line: string): string {
  return line.trim().replace(/:$/, "").replace(/\s+/g, " ").toUpperCase();
}

function detectSection(line: string): string | null {
  const heading = normalizeHeading(line);
  if (heading.length === 0 || heading.length > 60) return null;
  for (const [section, aliases] of Object.entries(SECTION_HEADINGS)) {
    if (aliases.includes(heading)) return section;
  }
  return null;
}

interface Sections {
  header: string[];
  summary: string[];
  skills: string[];
  experience: string[];
  education: string[];
  certifications: string[];
  languages: string[];
  additional: string[];
}

function splitSections(lines: string[]): Sections {
  const sections: Sections = {
    header: [],
    summary: [],
    skills: [],
    experience: [],
    education: [],
    certifications: [],
    languages: [],
    additional: [],
  };

  let current: keyof Sections = "header";
  for (const line of lines) {
    const section = detectSection(line);
    if (section) {
      current = section as keyof Sections;
      continue;
    }
    sections[current].push(line);
  }
  return sections;
}

function toTitleCase(value: string): string {
  return value
    .toLowerCase()
    .split(/\s+/)
    .map((word) =>
      word.length <= 1 ? word.toUpperCase() : word.charAt(0).toUpperCase() + word.slice(1),
    )
    .join(" ");
}

function cleanLine(line: string): string {
  return line.replace(/\s+/g, " ").trim();
}

function splitTopLevel(value: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";

  for (const char of value) {
    if (char === "(" || char === "[") depth++;
    else if (char === ")" || char === "]") depth = Math.max(0, depth - 1);

    if ((char === "," || char === ";") && depth === 0) {
      if (current.trim()) parts.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function parseDateValue(value: string): string | null {
  const trimmed = value.trim();
  if (/^(present|current|now)$/i.test(trimmed)) return null;

  const match = trimmed.match(new RegExp(`^(?:(${MONTH_PATTERN})\\s+)?(\\d{4})$`, "i"));
  if (!match) return null;

  const monthName = match[1]?.toLowerCase();
  const year = match[2];
  if (!year) return null;
  const month = monthName ? MONTHS[monthName] : null;
  return month ? `${year}-${String(month).padStart(2, "0")}` : year;
}

function parseDateRange(line: string): { start: string | null; end: string | null; isCurrent: boolean } | null {
  const match = cleanLine(line).match(DATE_LINE);
  if (!match) return null;

  const start = parseDateValue(match[1] ?? "");
  const endRaw = match[2] ?? "";
  const isCurrent = /^(present|current|now)$/i.test(endRaw);
  return { start, end: isCurrent ? null : parseDateValue(endRaw), isCurrent };
}

function monthIndex(value: string | null): number | null {
  if (!value) return null;
  const match = value.match(/^(\d{4})(?:-(\d{2}))?$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = match[2] ? Number(match[2]) : 1;
  if (!Number.isFinite(year)) return null;
  return year * 12 + (month - 1);
}

function computeTotalYears(experience: ResumeExperience[]): number {
  const now = new Date();
  const currentIndex = now.getFullYear() * 12 + now.getMonth();

  const ranges: Array<[number, number]> = [];
  for (const entry of experience) {
    const start = monthIndex(entry.start);
    const end = entry.isCurrent ? currentIndex : monthIndex(entry.end);
    if (start === null || end === null || end < start) continue;
    ranges.push([start, end]);
  }
  if (ranges.length === 0) return 0;

  ranges.sort((a, b) => a[0] - b[0]);
  let totalMonths = 0;
  let [rangeStart, rangeEnd] = ranges[0]!;

  for (let i = 1; i < ranges.length; i++) {
    const [start, end] = ranges[i]!;
    if (start <= rangeEnd + 1) {
      rangeEnd = Math.max(rangeEnd, end);
    } else {
      totalMonths += rangeEnd - rangeStart;
      rangeStart = start;
      rangeEnd = end;
    }
  }
  totalMonths += rangeEnd - rangeStart;

  return Math.round((totalMonths / 12) * 10) / 10;
}

function rolesFromFilename(baseName: string): string[] {
  const parts = baseName.split(/[_\s]+/).filter(Boolean);
  const resumeIndex = parts.findIndex((part) => /^(resume|cv)$/i.test(part));
  if (resumeIndex < 0) return [];

  const role = parts
    .slice(resumeIndex + 1)
    .filter((part) => !/^\d{6,8}$/.test(part))
    .join(" ")
    .trim();
  return role ? [role] : [];
}

function parseHeader(header: string[], baseName: string): ResumeProfile["identity"] & {
  headline: string | null;
} {
  const lines = header.map(cleanLine).filter(Boolean);
  const text = lines.join("\n");

  const email = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0] ?? "";
  const phoneMatch = text.match(/(\+?\d[\d\s().-]{7,}\d)/);
  const phone = phoneMatch?.[1]?.trim() ?? null;

  const rawName = lines[0] ?? "";
  const fullName = /^[A-Z0-9 .'-]+$/.test(rawName) ? toTitleCase(rawName) : rawName;
  const nameParts = fullName.split(/\s+/).filter(Boolean);
  const firstName = nameParts[0] ?? "";
  const lastName = nameParts.length > 1 ? nameParts[nameParts.length - 1]! : "";

  const headline =
    lines
      .slice(1)
      .find(
        (line) =>
          !line.includes("@") &&
          !/\d{3}/.test(line) &&
          !/linkedin\.com|github\.com/i.test(line) &&
          !/authorized to work|work authori[sz]ation/i.test(line),
      ) ?? null;

  const links: Array<{ label: string; url: string }> = [];
  for (const token of text.split(/[\s|,]+/)) {
    if (!/linkedin\.com|github\.com|gitlab\.com/i.test(token)) continue;
    const url = token.startsWith("http") ? token : `https://${token}`;
    const label = /linkedin\.com/i.test(token)
      ? "linkedin"
      : /github\.com/i.test(token)
        ? "github"
        : "website";
    if (!links.some((link) => link.url === url)) links.push({ label, url });
  }

  let workAuthorization: string | null = null;
  let remotePreference: string | null = null;
  for (const line of lines) {
    if (/authorized to work|work authori[sz]ation|eligible to work/i.test(line)) {
      const parts = line.split("|").map((part) => part.trim());
      const authPart = parts.find((part) => /authorized to work|work authori[sz]ation|eligible/i.test(part));
      workAuthorization = authPart ?? line;
      const remotePart = parts.find((part) => /remote|hybrid|on-?site/i.test(part));
      if (remotePart) remotePreference = remotePart;
    } else if (/open to (remote|hybrid|on-?site)|remote and/i.test(line)) {
      remotePreference = line.split("|").map((part) => part.trim()).find((part) => /remote|hybrid|on-?site/i.test(part)) ?? line;
    }
  }

  let location: string | null = null;
  for (const line of lines) {
    for (const part of line.split("|").map((value) => value.trim())) {
      if (!part || part.includes("@") || /\d{3}/.test(part)) continue;
      if (/^[A-Za-z .'-]+,\s*[A-Z]{2}(?:,|$)/.test(part)) {
        location = part;
        break;
      }
    }
    if (location) break;
  }

  return {
    fullName,
    firstName,
    lastName,
    email,
    phone,
    location,
    links,
    workAuthorization,
    remotePreference,
    headline,
  };
}

function parseSkills(lines: string[]): ResumeSkillGroup[] {
  const merged: string[] = [];

  for (const raw of lines) {
    const line = cleanLine(raw).replace(BULLET_START, "");
    if (!line) continue;

    const match = line.match(/^([A-Za-z][A-Za-z0-9 &/+().,'-]{1,64}?):\s*(.+)$/);
    if (match && match[1] && match[2]) {
      const prefixWords = match[1].trim().split(/\s+/).length;
      if (prefixWords <= 8) {
        merged.push(`${match[1].trim()}: ${match[2].trim()}`);
        continue;
      }
    }

    if (merged.length > 0) merged[merged.length - 1] += ` ${line}`;
    else merged.push(line);
  }

  const groups: ResumeSkillGroup[] = [];
  for (const entry of merged) {
    const separator = entry.indexOf(":");
    if (separator < 0) continue;
    const category = entry.slice(0, separator).trim();
    const items = splitTopLevel(entry.slice(separator + 1)).filter(Boolean);
    if (category && items.length > 0) groups.push({ category, items });
  }
  return groups;
}

function stripBullet(line: string): string {
  return cleanLine(line.replace(BULLET_START, ""));
}

const INLINE_DATE =
  /^(.*?)\s+((?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\s+)?\d{4}\s*(?:to|–|—|-)\s*(?:Present|Current|Now|(?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\s+)?\d{4}))$/i;

const ROLE_WORDS =
  /^(engineer|engineering|developer|manager|analyst|architect|scientist|consultant|specialist|lead|director|administrator|admin)$/i;

function splitTitleAndLocation(line: string): { title: string; location: string | null } {
  const cleaned = cleanLine(line);
  const remote = /\(([^)]*)\)\s*$/.exec(cleaned);
  const suffix = remote ? remote[0].trim() : "";
  const core = remote ? cleaned.slice(0, remote.index).trim() : cleaned;

  const lastComma = core.lastIndexOf(",");
  if (lastComma <= 0) return { title: cleaned, location: null };

  const before = core.slice(0, lastComma);
  const words = before.split(/\s+/).filter(Boolean);
  if (words.length === 0) return { title: cleaned, location: null };

  let start = words.length - 1;
  if (/^[A-Z]{2}$/.test(words[start] ?? "")) {
    start -= 1;
    while (start > 0) {
      const word = words[start] ?? "";
      const bare = word.replace(/[.,]+$/, "");
      if (!/^[A-Z][A-Za-z.'-]*$/.test(bare) || ROLE_WORDS.test(bare)) break;
      start -= 1;
    }
    start += 1;
  }

  const title = words.slice(0, start).join(" ").trim();
  if (title.length === 0) return { title: cleaned, location: null };

  const place = `${words.slice(start).join(" ")}, ${core.slice(lastComma + 1).trim()}`;
  return { title, location: suffix ? `${place} ${suffix}` : place };
}

interface ExperienceEvent {
  index: number;
  style: "standalone" | "inline";
  start: string | null;
  end: string | null;
  isCurrent: boolean;
  company: string | null;
}

function stripEmploymentType(title: string): string {
  return cleanLine(title.replace(/\((?:contract|full[- ]time|part[- ]time|remote)\)/gi, ""));
}

function collectBullets(lines: string[]): string[] {
  const hasMarkers = lines.some((line) => BULLET_START.test(line));
  const bullets: string[] = [];

  if (hasMarkers) {
    for (const raw of lines) {
      if (BULLET_START.test(raw)) {
        bullets.push(stripBullet(raw));
      } else if (bullets.length > 0) {
        bullets[bullets.length - 1] += ` ${cleanLine(raw)}`;
      }
    }
  } else {
    for (const raw of lines) {
      const line = cleanLine(raw);
      if (line) bullets.push(line);
    }
  }
  return bullets;
}

function parseExperience(lines: string[]): ResumeExperience[] {
  const cleaned = lines.map(cleanLine).filter(Boolean);
  const events: ExperienceEvent[] = [];

  for (let index = 0; index < cleaned.length; index++) {
    const line = cleaned[index]!;
    const standalone = parseDateRange(line);
    if (standalone) {
      events.push({ index, style: "standalone", ...standalone, company: null });
      continue;
    }

    const inline = line.match(INLINE_DATE);
    if (inline && inline[1] && inline[2]) {
      const range = parseDateRange(inline[2]);
      if (range) {
        events.push({
          index,
          style: "inline",
          ...range,
          company: cleanLine(inline[1]),
        });
      }
    }
  }

  const experience: ResumeExperience[] = [];

  for (let position = 0; position < events.length; position++) {
    const event = events[position]!;
    const next = events[position + 1];
    const entryEnd = next ? (next.style === "standalone" ? next.index - 2 : next.index) : cleaned.length;

    let title = "";
    let company = "";
    let location: string | null = null;
    let bullets: string[];

    if (event.style === "standalone") {
      let titleLine = cleaned[event.index - 2] ?? "";
      let companyLine = cleaned[event.index - 1] ?? "";

      // Some resumes put the company first; swap when only one side has a location.
      if (companyLine && titleLine && !companyLine.includes(",") && titleLine.includes(",")) {
        [titleLine, companyLine] = [companyLine, titleLine];
      }

      const companyParts = splitTopLevel(companyLine);
      company = companyParts[0] ?? companyLine;
      location = companyParts.length > 1 ? companyParts.slice(1).join(", ").trim() : null;
      title = titleLine;
      bullets = collectBullets(cleaned.slice(event.index + 1, Math.max(event.index + 1, entryEnd)));
    } else {
      // Inline style: "Company Jul 2024 - Present", then "Title City, Country (Remote)".
      company = event.company ?? "";
      const titleLine = cleaned[event.index + 1] ?? "";
      const split = splitTitleAndLocation(titleLine);
      title = split.title;
      location = split.location;
      bullets = collectBullets(
        cleaned.slice(event.index + 2, Math.max(event.index + 2, entryEnd)),
      );
    }

    experience.push({
      title: stripEmploymentType(title),
      company: cleanLine(company),
      location,
      start: event.start,
      end: event.end,
      isCurrent: event.isCurrent,
      bullets,
    });
  }

  return experience;
}

function parseEducation(lines: string[]): ResumeEducation[] {
  const cleaned = lines.map(cleanLine).filter(Boolean);
  const education: ResumeEducation[] = [];

  for (const line of cleaned) {
    if (/(university|college|institute|school|polytechnic)/i.test(line)) {
      const parts = splitTopLevel(line);
      education.push({
        institution: parts[0] ?? line,
        location: parts.length > 1 ? parts.slice(1).join(", ") : null,
        degree: null,
        field: null,
        notes: [],
      });
      continue;
    }

    const current = education[education.length - 1];
    if (!current) continue;

    if (/(bachelor|master|b\.?sc|m\.?sc|b\.?eng|m\.?eng|phd|doctor|associate|diploma|degree)/i.test(line) && !current.degree) {
      let text = line;

      // Pull a trailing "City, Country" off the degree line.
      const locationMatch = text.match(/^(.*\S)\s+([A-Z][A-Za-z .'-]*(?:,\s*[A-Za-z .'-]+)+)$/);
      if (locationMatch && locationMatch[1] && locationMatch[2]) {
        text = locationMatch[1].trim();
        if (!current.location) current.location = locationMatch[2].trim();
      }

      const commaIndex = text.indexOf(",");
      if (commaIndex > 0) {
        current.degree = text.slice(0, commaIndex).trim();
        current.field = text.slice(commaIndex + 1).trim() || null;
      } else {
        const [degreePart, fieldPart] = text.split(/\s+in\s+/i);
        current.degree = degreePart?.trim() ?? text;
        current.field = fieldPart?.trim() ?? null;
      }
    } else {
      current.notes.push(line);
    }
  }

  return education;
}

function parseLanguages(lines: string[], additionalLines: string[]): ResumeLanguage[] {
  const languages: ResumeLanguage[] = [];
  const seen = new Set<string>();

  function add(raw: string): void {
    const item = stripBullet(cleanLine(raw));
    if (!item || item.length > 80) return;

    const pair = item.match(/^(.+?)\s*\(([^)]+)\)$/);
    const language = pair?.[1]?.trim() ?? item;
    const level = pair?.[2]?.trim() ?? null;
    if (!language) return;

    const key = `${language.toLowerCase()}|${(level ?? "").toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    languages.push({ language, level });
  }

  // Inline form: "Languages: English (Native), French (Fluent)".
  for (const line of [...lines, ...additionalLines]) {
    const match = cleanLine(line).match(/^Languages?\s*:\s*(.+)$/i);
    if (!match || !match[1]) continue;
    for (const item of splitTopLevel(match[1])) add(item);
  }

  // Section form: one entry per line, often bulleted: "• English(Native)".
  for (const line of lines) {
    if (/^Languages?\s*:/i.test(cleanLine(line))) continue;
    const item = stripBullet(line);
    if (!item) continue;

    if (!/\([^)]+\)/.test(item) && item.includes(",")) {
      for (const part of splitTopLevel(item)) add(part);
    } else {
      add(item);
    }
  }

  return languages;
}

function parseCertifications(lines: string[]): string[] {
  return lines
    .map((line) => stripBullet(line))
    .filter((line) => line.length > 0 && !/^(certifications?|licenses?)$/i.test(line));
}

export interface ParseSummary {
  profile: ResumeProfile;
  parserVersion: string;
}

export function parseResume(text: string, baseName: string): ParseSummary {
  const lines = text.split("\n").map((line) => line.replace(/\s+$/, "")).filter((line) => line.trim().length > 0);
  const sections = splitSections(lines);

  const header = parseHeader(sections.header, baseName);
  const summary = sections.summary.map(cleanLine).join(" ").trim();

  const skills = parseSkills(sections.skills);
  const experience = parseExperience(sections.experience);
  const education = parseEducation(sections.education);
  const languages = parseLanguages(sections.languages, sections.additional);
  const certifications = parseCertifications(sections.certifications);

  const headlineRoles = (header.headline ?? "")
    .split("|")
    .map((part) => part.trim())
    .filter(Boolean);
  const targetRoles = Array.from(new Set([...headlineRoles, ...rolesFromFilename(baseName)]));

  const titlesHeld = Array.from(
    new Set(
      experience.flatMap((entry) =>
        entry.title
          .split(/\s*\/\s*/)
          .map((part) => part.trim())
          .filter(Boolean),
      ),
    ),
  );
  const companies = Array.from(new Set(experience.map((entry) => entry.company).filter(Boolean)));

  const skillVocabulary = Array.from(
    new Set(
      skills.flatMap((group) =>
        group.items.map((item) =>
          item
            .toLowerCase()
            .replace(/\([^)]*\)/g, " ")
            .replace(/[^a-z0-9+#. ]+/g, " ")
            .replace(/\s+/g, " ")
            .trim(),
        ),
      ),
    ),
  ).filter(Boolean);

  const profile: ResumeProfile = {
    identity: {
      fullName: header.fullName,
      firstName: header.firstName,
      lastName: header.lastName,
      email: header.email,
      phone: header.phone,
      location: header.location,
      links: header.links,
      workAuthorization: header.workAuthorization,
      remotePreference: header.remotePreference,
    },
    targeting: {
      headline: header.headline,
      targetRoles,
    },
    summary,
    skills,
    experience,
    education,
    languages,
    certifications,
    derived: {
      totalYears: computeTotalYears(experience),
      titlesHeld,
      companies,
      skillVocabulary,
    },
  };

  return { profile: ResumeProfileSchema.parse(profile), parserVersion: PARSER_VERSION };
}
