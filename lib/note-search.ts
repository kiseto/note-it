import {
  NOTE_COLORS,
  NOTE_PRIORITIES,
  NOTE_STATUSES,
  isValidNoteDate,
  type NoteColor,
  type NoteDTO,
  type NotePriority,
  type NoteStatus,
} from "./contracts/notes";

export type NoteStatusFilterValue = NoteStatus | "none";
export type NotePriorityFilterValue = NotePriority | "none";

export type NoteDateFilter =
  | { kind: "none" }
  | { kind: "exact"; date: string }
  | { kind: "range"; from: string; to: string };

export type FilterCategory = "tag" | "status" | "color" | "priority" | "date";

export interface WorkspaceTagSummary {
  tag: string;
  count: number;
}

export interface WorkspaceDateSummary {
  date: string;
  count: number;
}

export type ParsedQueryToken =
  | {
      kind: "keyword";
      raw: string;
      value: string;
      start: number;
      end: number;
    }
  | {
      kind: "phrase";
      raw: string;
      value: string;
      start: number;
      end: number;
    }
  | {
      kind: "tag";
      raw: string;
      value: string;
      canonical: string;
      start: number;
      end: number;
    }
  | {
      kind: "status";
      raw: string;
      value: NoteStatusFilterValue;
      canonical: string;
      start: number;
      end: number;
    }
  | {
      kind: "color";
      raw: string;
      value: NoteColor;
      canonical: string;
      start: number;
      end: number;
    }
  | {
      kind: "priority";
      raw: string;
      value: NotePriorityFilterValue;
      canonical: string;
      start: number;
      end: number;
    }
  | {
      kind: "date";
      raw: string;
      value: NoteDateFilter;
      canonical: string;
      start: number;
      end: number;
    };

export interface ParsedNoteSearchQuery {
  raw: string;
  tokens: ParsedQueryToken[];
  keywords: string[];
  phrases: string[];
  tags: string[];
  statuses: NoteStatusFilterValue[];
  colors: NoteColor[];
  priorities: NotePriorityFilterValue[];
  dates: NoteDateFilter[];
}

export type FilterTokenInput =
  | { category: "tag"; value: string }
  | { category: "status"; value: NoteStatusFilterValue }
  | { category: "color"; value: NoteColor }
  | { category: "priority"; value: NotePriorityFilterValue }
  | { category: "date"; value: string | "none" };

export interface ActiveBodyHashtag {
  start: number;
  end: number;
  query: string;
}

export type SearchSuggestionKind =
  | "tag"
  | "status"
  | "color"
  | "priority"
  | "date"
  | "search";

export interface SearchSuggestion {
  id: string;
  kind: SearchSuggestionKind;
  label: string;
  insertText: string;
  meta: string;
  replaceStart: number;
  replaceEnd: number;
}

export interface SearchSuggestionResult {
  heading: string;
  items: SearchSuggestion[];
}

const TAG_NAME_PATTERN = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/;
const TAG_BODY_CHAR_PATTERN = /[A-Za-z0-9_-]/;
const CSS_HEX_COLOR_PATTERN = /^[0-9a-f]{6}([0-9a-f]{2})?$/i;
const ALLOWED_TAG_PREFIX_PATTERN = /[\s([]/;
const WHITESPACE_CHAR_PATTERN = /\s/;

const COLOR_SET: ReadonlySet<string> = new Set(NOTE_COLORS);
const STATUS_SET: ReadonlySet<string> = new Set([...NOTE_STATUSES, "none"]);
const PRIORITY_SET: ReadonlySet<string> = new Set([...NOTE_PRIORITIES, "none"]);

const STATUS_SUGGESTION_OPTIONS: ReadonlyArray<{
  value: NoteStatusFilterValue;
  meta: string;
}> = [
  { value: "todo", meta: "To do" },
  { value: "in_progress", meta: "In progress" },
  { value: "done", meta: "Done" },
  { value: "none", meta: "No status" },
];

const COLOR_SUGGESTION_OPTIONS: ReadonlyArray<{
  value: NoteColor;
  meta: string;
}> = [
  { value: "yellow", meta: "Yellow note" },
  { value: "peach", meta: "Peach note" },
  { value: "sage", meta: "Sage note" },
  { value: "lavender", meta: "Lavender note" },
];

const PRIORITY_SUGGESTION_OPTIONS: ReadonlyArray<{
  value: NotePriorityFilterValue;
  meta: string;
}> = [
  { value: "high", meta: "High priority" },
  { value: "medium", meta: "Medium priority" },
  { value: "low", meta: "Low priority" },
  { value: "none", meta: "No priority" },
];

/**
 * Compute boolean mask marking character positions inside fenced code blocks
 * (``` or ~~~) or inline code spans (`...`).
 * Fenced code blocks are masked in a dedicated first pass so an unmatched
 * single backtick on an earlier line can never swallow a later fence opener.
 */
function buildCodeMask(content: string): Uint8Array {
  const len = content.length;
  const mask = new Uint8Array(len);

  // Pass 1: Mask fenced code blocks (``` or ~~~ at start of line with up to 3 leading spaces)
  let lineStart = 0;
  while (lineStart < len) {
    let lineEnd = content.indexOf("\n", lineStart);
    if (lineEnd === -1) lineEnd = len;

    let pos = lineStart;
    let spaces = 0;
    while (pos < lineEnd && content[pos] === " " && spaces < 3) {
      pos += 1;
      spaces += 1;
    }

    const fenceChar = content[pos];
    if (fenceChar === "`" || fenceChar === "~") {
      let fenceLen = 0;
      while (pos + fenceLen < lineEnd && content[pos + fenceLen] === fenceChar) {
        fenceLen += 1;
      }
      if (fenceLen >= 3) {
        // For backtick fences, CommonMark forbids backticks in info string
        const info = content.slice(pos + fenceLen, lineEnd);
        if (fenceChar === "~" || !info.includes("`")) {
          let blockEnd = len;
          let cursor = lineEnd < len ? lineEnd + 1 : len;
          while (cursor < len) {
            let nextNewline = content.indexOf("\n", cursor);
            if (nextNewline === -1) nextNewline = len;

            let closePos = cursor;
            let closeSpaces = 0;
            while (closePos < nextNewline && content[closePos] === " " && closeSpaces < 3) {
              closePos += 1;
              closeSpaces += 1;
            }
            let closeLen = 0;
            while (closePos + closeLen < nextNewline && content[closePos + closeLen] === fenceChar) {
              closeLen += 1;
            }
            if (closeLen >= fenceLen) {
              const trailing = content.slice(closePos + closeLen, nextNewline);
              if (/^[ \t\r]*$/.test(trailing)) {
                blockEnd = nextNewline < len ? nextNewline + 1 : len;
                break;
              }
            }
            cursor = nextNewline < len ? nextNewline + 1 : len;
          }
          mask.fill(1, lineStart, blockEnd);
          lineStart = blockEnd;
          continue;
        }
      }
    }

    lineStart = lineEnd < len ? lineEnd + 1 : len;
  }

  // Pass 2: Mask inline code spans (`...` or ``...``) outside fenced code blocks
  let i = 0;
  while (i < len) {
    if (mask[i] === 1) {
      i += 1;
      continue;
    }

    if (content[i] === "`") {
      let tickCount = 0;
      while (i + tickCount < len && mask[i + tickCount] === 0 && content[i + tickCount] === "`") {
        tickCount += 1;
      }
      let search = i + tickCount;
      let closingStart = -1;
      while (search < len && mask[search] === 0) {
        if (content[search] === "`") {
          let run = 0;
          while (
            search + run < len &&
            mask[search + run] === 0 &&
            content[search + run] === "`"
          ) {
            run += 1;
          }
          if (run === tickCount) {
            closingStart = search;
            break;
          }
          search += run;
        } else {
          search += 1;
        }
      }
      if (closingStart !== -1) {
        const spanEnd = closingStart + tickCount;
        mask.fill(1, i, spanEnd);
        i = spanEnd;
        continue;
      }
      // Unclosed backticks: skip past the run as plain text
      i += tickCount;
      continue;
    }

    i += 1;
  }

  return mask;
}

export function normalizeTagName(raw: string): string | null {
  const stripped = raw.startsWith("#") ? raw.slice(1) : raw;
  if (!TAG_NAME_PATTERN.test(stripped)) {
    return null;
  }
  return stripped.toLowerCase();
}

/**
 * Extract canonical lowercase hashtag names (without `#`) from note body text,
 * ignoring fenced code blocks, inline code spans, mid-word `#`, URL fragments,
 * and pure numeric/hex tokens. Deduplicated while preserving first-seen order.
 */
export function extractNoteTags(content: string): string[] {
  if (!content || !content.includes("#")) {
    return [];
  }

  const codeMask = buildCodeMask(content);
  const seen = new Set<string>();
  const result: string[] = [];
  const len = content.length;

  for (let i = 0; i < len; i += 1) {
    if (content[i] !== "#" || codeMask[i] === 1) {
      continue;
    }
    if (i > 0 && !ALLOWED_TAG_PREFIX_PATTERN.test(content[i - 1])) {
      continue;
    }

    let end = i + 1;
    while (end < len && codeMask[end] === 0 && TAG_BODY_CHAR_PATTERN.test(content[end])) {
      end += 1;
    }

    const candidate = content.slice(i + 1, end);
    if (TAG_NAME_PATTERN.test(candidate) && !CSS_HEX_COLOR_PATTERN.test(candidate)) {
      const normalized = candidate.toLowerCase();
      if (!seen.has(normalized)) {
        seen.add(normalized);
        result.push(normalized);
      }
    }

    i = end - 1;
  }

  return result;
}

/**
 * Find an active `#tag` token at the given cursor position in a note body textarea.
 * Returns null if the cursor is inside code or not on a valid hashtag trigger.
 */
export function findActiveBodyHashtag(
  content: string,
  cursorPos: number
): ActiveBodyHashtag | null {
  const clampedCursor = Math.max(0, Math.min(cursorPos, content.length));
  const codeMask = buildCodeMask(content);

  if (clampedCursor > 0 && codeMask[clampedCursor - 1] === 1) {
    return null;
  }

  // Scan backward from cursor over valid tag body chars until `#`
  let scan = clampedCursor;
  while (scan > 0 && TAG_BODY_CHAR_PATTERN.test(content[scan - 1])) {
    scan -= 1;
  }

  if (scan === 0 || content[scan - 1] !== "#") {
    return null;
  }

  const hashIndex = scan - 1;
  if (codeMask[hashIndex] === 1) {
    return null;
  }
  if (hashIndex > 0 && !ALLOWED_TAG_PREFIX_PATTERN.test(content[hashIndex - 1])) {
    return null;
  }

  const queryBeforeCursor = content.slice(hashIndex + 1, clampedCursor);
  if (
    queryBeforeCursor.length > 0 &&
    (!TAG_NAME_PATTERN.test(queryBeforeCursor) ||
      CSS_HEX_COLOR_PATTERN.test(queryBeforeCursor))
  ) {
    return null;
  }

  let end = clampedCursor;
  while (end < content.length && TAG_BODY_CHAR_PATTERN.test(content[end])) {
    end += 1;
  }

  return {
    start: hashIndex,
    end,
    query: queryBeforeCursor.toLowerCase(),
  };
}

/**
 * Collect distinct workspace hashtags with note counts, sorted by count descending
 * then alphabetically ascending.
 */
export function collectWorkspaceTags(
  notes: readonly Pick<NoteDTO, "content">[]
): WorkspaceTagSummary[] {
  const counts = new Map<string, number>();

  for (const note of notes) {
    const tags = extractNoteTags(note.content);
    for (const tag of tags) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }

  return Array.from(counts.entries())
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return a.tag.localeCompare(b.tag);
    });
}

/**
 * Collect distinct valid note calendar dates with note counts, sorted chronologically ascending.
 */
export function collectWorkspaceDates(
  notes: readonly Pick<NoteDTO, "date">[]
): WorkspaceDateSummary[] {
  const counts = new Map<string, number>();

  for (const note of notes) {
    if (note.date && isValidNoteDate(note.date)) {
      counts.set(note.date, (counts.get(note.date) ?? 0) + 1);
    }
  }

  return Array.from(counts.entries())
    .map(([date, count]) => ({ date, count }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

interface RawTokenSpan {
  raw: string;
  quoted: boolean;
  inner: string;
  start: number;
  end: number;
}

function tokenizeSearchQuery(raw: string): RawTokenSpan[] {
  const tokens: RawTokenSpan[] = [];
  const len = raw.length;
  let i = 0;

  while (i < len) {
    while (i < len && WHITESPACE_CHAR_PATTERN.test(raw[i])) {
      i += 1;
    }
    if (i >= len) break;

    if (raw[i] === '"') {
      const start = i;
      i += 1;
      const innerStart = i;
      while (i < len && raw[i] !== '"') {
        i += 1;
      }
      const innerEnd = i;
      if (i < len && raw[i] === '"') {
        i += 1;
      }
      tokens.push({
        raw: raw.slice(start, i),
        quoted: true,
        inner: raw.slice(innerStart, innerEnd),
        start,
        end: i,
      });
      continue;
    }

    const start = i;
    while (i < len && !WHITESPACE_CHAR_PATTERN.test(raw[i])) {
      i += 1;
    }
    const text = raw.slice(start, i);
    tokens.push({
      raw: text,
      quoted: false,
      inner: text,
      start,
      end: i,
    });
  }

  return tokens;
}

function parseDateFilterValue(rawVal: string): { filter: NoteDateFilter; canonical: string } | null {
  const lower = rawVal.toLowerCase();
  if (lower === "none") {
    return { filter: { kind: "none" }, canonical: "date:none" };
  }

  if (lower.includes("..")) {
    const parts = lower.split("..");
    if (parts.length !== 2) return null;
    const [from, to] = parts;
    if (!isValidNoteDate(from) || !isValidNoteDate(to) || from > to) {
      return null;
    }
    return {
      filter: { kind: "range", from, to },
      canonical: `date:${from}..${to}`,
    };
  }

  if (isValidNoteDate(lower)) {
    return {
      filter: { kind: "exact", date: lower },
      canonical: `date:${lower}`,
    };
  }

  return null;
}

function dateFilterKey(filter: NoteDateFilter): string {
  switch (filter.kind) {
    case "none":
      return "none";
    case "exact":
      return `exact:${filter.date}`;
    case "range":
      return `range:${filter.from}..${filter.to}`;
  }
}

export function parseNoteSearchQuery(raw: string): ParsedNoteSearchQuery {
  const spans = tokenizeSearchQuery(raw);
  const tokens: ParsedQueryToken[] = [];
  const keywords: string[] = [];
  const phrases: string[] = [];
  const tags: string[] = [];
  const statuses: NoteStatusFilterValue[] = [];
  const colors: NoteColor[] = [];
  const priorities: NotePriorityFilterValue[] = [];
  const dates: NoteDateFilter[] = [];

  const seenTags = new Set<string>();
  const seenStatuses = new Set<NoteStatusFilterValue>();
  const seenColors = new Set<NoteColor>();
  const seenPriorities = new Set<NotePriorityFilterValue>();
  const seenDates = new Set<string>();

  for (const span of spans) {
    if (span.quoted) {
      const normalizedPhrase = span.inner.trim().toLowerCase();
      if (normalizedPhrase.length > 0) {
        tokens.push({
          kind: "phrase",
          raw: span.raw,
          value: normalizedPhrase,
          start: span.start,
          end: span.end,
        });
        phrases.push(normalizedPhrase);
      }
      continue;
    }

    const colonIndex = span.inner.indexOf(":");
    if (colonIndex > 0) {
      const op = span.inner.slice(0, colonIndex).toLowerCase();
      const val = span.inner.slice(colonIndex + 1);

      if (op === "tag") {
        const normalized = normalizeTagName(val);
        if (normalized) {
          tokens.push({
            kind: "tag",
            raw: span.raw,
            value: normalized,
            canonical: `tag:#${normalized}`,
            start: span.start,
            end: span.end,
          });
          if (!seenTags.has(normalized)) {
            seenTags.add(normalized);
            tags.push(normalized);
          }
          continue;
        }
      } else if (op === "status") {
        const lowerVal = val.toLowerCase();
        if (STATUS_SET.has(lowerVal)) {
          const statusVal = lowerVal as NoteStatusFilterValue;
          tokens.push({
            kind: "status",
            raw: span.raw,
            value: statusVal,
            canonical: `status:${statusVal}`,
            start: span.start,
            end: span.end,
          });
          if (!seenStatuses.has(statusVal)) {
            seenStatuses.add(statusVal);
            statuses.push(statusVal);
          }
          continue;
        }
      } else if (op === "color") {
        const lowerVal = val.toLowerCase();
        if (COLOR_SET.has(lowerVal)) {
          const colorVal = lowerVal as NoteColor;
          tokens.push({
            kind: "color",
            raw: span.raw,
            value: colorVal,
            canonical: `color:${colorVal}`,
            start: span.start,
            end: span.end,
          });
          if (!seenColors.has(colorVal)) {
            seenColors.add(colorVal);
            colors.push(colorVal);
          }
          continue;
        }
      } else if (op === "priority") {
        const lowerVal = val.toLowerCase();
        if (PRIORITY_SET.has(lowerVal)) {
          const priorityVal = lowerVal as NotePriorityFilterValue;
          tokens.push({
            kind: "priority",
            raw: span.raw,
            value: priorityVal,
            canonical: `priority:${priorityVal}`,
            start: span.start,
            end: span.end,
          });
          if (!seenPriorities.has(priorityVal)) {
            seenPriorities.add(priorityVal);
            priorities.push(priorityVal);
          }
          continue;
        }
      } else if (op === "date") {
        const parsedDate = parseDateFilterValue(val);
        if (parsedDate) {
          tokens.push({
            kind: "date",
            raw: span.raw,
            value: parsedDate.filter,
            canonical: parsedDate.canonical,
            start: span.start,
            end: span.end,
          });
          const key = dateFilterKey(parsedDate.filter);
          if (!seenDates.has(key)) {
            seenDates.add(key);
            dates.push(parsedDate.filter);
          }
          continue;
        }
      }
    }

    const keyword = span.inner.toLowerCase();
    if (keyword.length > 0) {
      tokens.push({
        kind: "keyword",
        raw: span.raw,
        value: keyword,
        start: span.start,
        end: span.end,
      });
      keywords.push(keyword);
    }
  }

  return {
    raw,
    tokens,
    keywords,
    phrases,
    tags,
    statuses,
    colors,
    priorities,
    dates,
  };
}

export function hasActiveSearchOrFilters(
  input: string | ParsedNoteSearchQuery
): boolean {
  const parsed = typeof input === "string" ? parseNoteSearchQuery(input) : input;
  return (
    parsed.keywords.length > 0 ||
    parsed.phrases.length > 0 ||
    parsed.tags.length > 0 ||
    parsed.statuses.length > 0 ||
    parsed.colors.length > 0 ||
    parsed.priorities.length > 0 ||
    parsed.dates.length > 0
  );
}

export function countActiveFilterCategories(
  input: string | ParsedNoteSearchQuery
): number {
  const parsed = typeof input === "string" ? parseNoteSearchQuery(input) : input;
  let count = 0;
  if (parsed.tags.length > 0) count += 1;
  if (parsed.statuses.length > 0) count += 1;
  if (parsed.colors.length > 0) count += 1;
  if (parsed.priorities.length > 0) count += 1;
  if (parsed.dates.length > 0) count += 1;
  return count;
}

export function getActiveDateRange(
  input: string | ParsedNoteSearchQuery
): { from: string; to: string } | null {
  const parsed = typeof input === "string" ? parseNoteSearchQuery(input) : input;
  for (let i = parsed.dates.length - 1; i >= 0; i -= 1) {
    const entry = parsed.dates[i];
    if (entry.kind === "range") {
      return { from: entry.from, to: entry.to };
    }
  }
  return null;
}

export function getActiveDateRanges(
  input: string | ParsedNoteSearchQuery
): Array<{ from: string; to: string }> {
  const parsed = typeof input === "string" ? parseNoteSearchQuery(input) : input;
  const ranges: Array<{ from: string; to: string }> = [];
  for (const entry of parsed.dates) {
    if (entry.kind === "range") {
      ranges.push({ from: entry.from, to: entry.to });
    }
  }
  return ranges;
}

/**
 * Pure client-side filtering:
 * - OR within the same operator category (tags, statuses, colors, priorities, dates)
 * - AND across categories and all keywords / exact phrases
 * Never mutates notes or their coordinates.
 */
export function filterNotes<T extends NoteDTO>(
  notes: readonly T[],
  queryInput: string | ParsedNoteSearchQuery
): T[] {
  const parsed =
    typeof queryInput === "string" ? parseNoteSearchQuery(queryInput) : queryInput;

  if (!hasActiveSearchOrFilters(parsed)) {
    return notes.slice();
  }

  return notes.filter((note) => {
    // 1. Status category (OR)
    if (parsed.statuses.length > 0) {
      const matchedStatus = parsed.statuses.some((status) =>
        status === "none" ? note.status === null : note.status === status
      );
      if (!matchedStatus) return false;
    }

    // 2. Color category (OR)
    if (parsed.colors.length > 0) {
      if (!parsed.colors.includes(note.color)) return false;
    }

    // 3. Priority category (OR)
    if (parsed.priorities.length > 0) {
      const matchedPriority = parsed.priorities.some((priority) =>
        priority === "none"
          ? note.status === null || note.priority === null
          : note.status !== null && note.priority === priority
      );
      if (!matchedPriority) return false;
    }

    // 4. Date category (OR across exact dates, date ranges, and none)
    if (parsed.dates.length > 0) {
      const matchedDate = parsed.dates.some((dateFilter) => {
        if (dateFilter.kind === "none") {
          return note.date === null;
        }
        if (note.date === null) {
          return false;
        }
        if (dateFilter.kind === "exact") {
          return note.date === dateFilter.date;
        }
        return note.date >= dateFilter.from && note.date <= dateFilter.to;
      });
      if (!matchedDate) return false;
    }

    // 5. Tags category (OR)
    const noteTags =
      parsed.tags.length > 0 || parsed.keywords.length > 0
        ? extractNoteTags(note.content)
        : [];
    if (parsed.tags.length > 0) {
      const matchedTag = parsed.tags.some((tag) => noteTags.includes(tag));
      if (!matchedTag) return false;
    }

    // 6. Keywords & quoted phrases (AND across every term)
    if (parsed.keywords.length > 0 || parsed.phrases.length > 0) {
      const titleLower = note.title.toLowerCase();
      const contentLower = note.content.toLowerCase();
      const checklistLower = note.checklist.map((item) => item.text.toLowerCase());

      for (const keyword of parsed.keywords) {
        const matchesText =
          titleLower.includes(keyword) ||
          contentLower.includes(keyword) ||
          checklistLower.some((itemText) => itemText.includes(keyword));
        const matchesTag =
          !matchesText &&
          noteTags.some(
            (tag) => tag.includes(keyword) || `#${tag}`.includes(keyword)
          );
        if (!matchesText && !matchesTag) {
          return false;
        }
      }

      for (const phrase of parsed.phrases) {
        const matchesPhrase =
          titleLower.includes(phrase) ||
          contentLower.includes(phrase) ||
          checklistLower.some((itemText) => itemText.includes(phrase));
        if (!matchesPhrase) {
          return false;
        }
      }
    }

    return true;
  });
}

function canonicalTokenForFilter(filter: FilterTokenInput): string | null {
  switch (filter.category) {
    case "tag": {
      const normalized = normalizeTagName(filter.value);
      return normalized ? `tag:#${normalized}` : null;
    }
    case "status":
      return STATUS_SET.has(filter.value) ? `status:${filter.value}` : null;
    case "color":
      return COLOR_SET.has(filter.value) ? `color:${filter.value}` : null;
    case "priority":
      return PRIORITY_SET.has(filter.value) ? `priority:${filter.value}` : null;
    case "date":
      if (filter.value === "none") return "date:none";
      return isValidNoteDate(filter.value) ? `date:${filter.value}` : null;
  }
}

function tokenMatchesFilter(
  token: ParsedQueryToken,
  filter: FilterTokenInput
): boolean {
  if (token.kind !== filter.category) return false;

  switch (filter.category) {
    case "tag": {
      const normalized = normalizeTagName(filter.value);
      return normalized !== null && token.kind === "tag" && token.value === normalized;
    }
    case "status":
      return token.kind === "status" && token.value === filter.value;
    case "color":
      return token.kind === "color" && token.value === filter.value;
    case "priority":
      return token.kind === "priority" && token.value === filter.value;
    case "date":
      if (token.kind !== "date") return false;
      if (filter.value === "none") return token.value.kind === "none";
      return token.value.kind === "exact" && token.value.date === filter.value;
  }
}

function joinTokens(rawTokens: string[]): string {
  return rawTokens.join(" ").trim();
}

function serializeTokenRaw(token: ParsedQueryToken): string {
  if (
    token.kind === "phrase" &&
    token.raw.startsWith('"') &&
    (token.raw.length < 2 || !token.raw.endsWith('"'))
  ) {
    return `${token.raw}"`;
  }
  return token.raw;
}

/**
 * Toggle a structured filter value in the search query string while preserving
 * all unrelated keywords, quoted phrases, and other operators verbatim.
 */
export function toggleFilterToken(
  rawQuery: string,
  filter: FilterTokenInput
): string {
  const canonical = canonicalTokenForFilter(filter);
  if (!canonical) return rawQuery;

  const parsed = parseNoteSearchQuery(rawQuery);
  const hasMatch = parsed.tokens.some((token) =>
    tokenMatchesFilter(token, filter)
  );

  if (hasMatch) {
    const remaining = parsed.tokens
      .filter((token) => !tokenMatchesFilter(token, filter))
      .map(serializeTokenRaw);
    return joinTokens(remaining);
  }

  const existing = parsed.tokens.map(serializeTokenRaw);
  existing.push(canonical);
  return joinTokens(existing);
}

/**
 * Set or clear a `date:YYYY-MM-DD..YYYY-MM-DD` range token while preserving
 * all unrelated tokens (including individual `date:YYYY-MM-DD`, `date:none`,
 * and any other distinct date ranges when `targetRange` is specified).
 */
export function setDateRangeToken(
  rawQuery: string,
  range: { from: string; to: string } | null,
  options?: "replace-all" | "append" | { replace: { from: string; to: string } }
): string {
  const parsed = parseNoteSearchQuery(rawQuery);
  const kept = parsed.tokens
    .filter((token) => {
      if (!(token.kind === "date" && token.value.kind === "range")) {
        return true;
      }
      if (options === "append") {
        return true;
      }
      if (options && typeof options === "object" && "replace" in options) {
        return !(
          token.value.from === options.replace.from &&
          token.value.to === options.replace.to
        );
      }
      return false;
    })
    .map(serializeTokenRaw);

  if (range && isValidNoteDate(range.from) && isValidNoteDate(range.to)) {
    const [start, end] =
      range.from <= range.to ? [range.from, range.to] : [range.to, range.from];
    const canonical = `date:${start}..${end}`;
    if (!kept.includes(canonical)) {
      kept.push(canonical);
    }
  }

  return joinTokens(kept);
}

export function removeDateRangeToken(
  rawQuery: string,
  range: { from: string; to: string }
): string {
  return setDateRangeToken(rawQuery, null, { replace: range });
}

export function clearAllFilters(): string {
  return "";
}

function findActiveTokenSpan(
  rawQuery: string,
  cursorPos: number
): { start: number; end: number; prefix: string; inQuotes: boolean } {
  const clamped = Math.max(0, Math.min(cursorPos, rawQuery.length));

  // Check if cursor is inside or at the start of a quoted span using the same tokenizer rules
  const spans = tokenizeSearchQuery(rawQuery);
  for (const span of spans) {
    if (!span.quoted) continue;
    const isClosed = span.raw.length >= 2 && span.raw.endsWith('"');
    if (clamped === span.start) {
      return { start: clamped, end: clamped, prefix: "", inQuotes: false };
    }
    if (isClosed) {
      if (clamped > span.start && clamped < span.end) {
        return { start: clamped, end: clamped, prefix: "", inQuotes: true };
      }
    } else if (clamped > span.start) {
      return { start: clamped, end: clamped, prefix: "", inQuotes: true };
    }
  }

  let start = clamped;
  while (
    start > 0 &&
    !WHITESPACE_CHAR_PATTERN.test(rawQuery[start - 1]) &&
    rawQuery[start - 1] !== '"'
  ) {
    start -= 1;
  }

  let end = clamped;
  while (
    end < rawQuery.length &&
    !WHITESPACE_CHAR_PATTERN.test(rawQuery[end]) &&
    rawQuery[end] !== '"'
  ) {
    end += 1;
  }

  return {
    start,
    end,
    prefix: rawQuery.slice(start, clamped),
    inQuotes: false,
  };
}

function formatCountMeta(count: number): string {
  return count === 1 ? "1 note" : `${count} notes`;
}

/**
 * Produce context-aware autocomplete suggestions for the token under `cursorPos`.
 */
export function getSearchSuggestions(
  rawQuery: string,
  cursorPos: number,
  notes: readonly NoteDTO[]
): SearchSuggestionResult {
  const span = findActiveTokenSpan(rawQuery, cursorPos);
  if (span.inQuotes) {
    return { heading: "Search suggestions", items: [] };
  }

  const { start, end, prefix } = span;
  const lower = prefix.toLowerCase();
  const workspaceTags = collectWorkspaceTags(notes);
  const workspaceDates = collectWorkspaceDates(notes);

  const buildTagMatches = (partial: string): SearchSuggestion[] => {
    const cleanPartial = partial.startsWith("#") ? partial.slice(1) : partial;
    const matched = workspaceTags
      .filter((entry) => entry.tag.includes(cleanPartial))
      .sort((a, b) => {
        const aStarts = a.tag.startsWith(cleanPartial) ? 0 : 1;
        const bStarts = b.tag.startsWith(cleanPartial) ? 0 : 1;
        if (aStarts !== bStarts) return aStarts - bStarts;
        if (b.count !== a.count) return b.count - a.count;
        return a.tag.localeCompare(b.tag);
      })
      .slice(0, 6);

    const items: SearchSuggestion[] = matched.map((entry) => ({
      id: `tag-${entry.tag}`,
      kind: "tag",
      label: `tag:#${entry.tag}`,
      insertText: `tag:#${entry.tag}`,
      meta: formatCountMeta(entry.count),
      replaceStart: start,
      replaceEnd: end,
    }));

    const hasExact = matched.some((entry) => entry.tag === cleanPartial);
    if (cleanPartial.length > 0 && TAG_NAME_PATTERN.test(cleanPartial) && !hasExact) {
      items.push({
        id: `tag-anyway-${cleanPartial}`,
        kind: "search",
        label: `tag:#${cleanPartial}`,
        insertText: `tag:#${cleanPartial}`,
        meta: "Search anyway",
        replaceStart: start,
        replaceEnd: end,
      });
    }

    return items;
  };

  // 1. Empty token: starter tags + helpful filter operators
  if (lower.length === 0) {
    const items: SearchSuggestion[] = [];
    for (const entry of workspaceTags.slice(0, 3)) {
      items.push({
        id: `starter-tag-${entry.tag}`,
        kind: "tag",
        label: `tag:#${entry.tag}`,
        insertText: `tag:#${entry.tag}`,
        meta: formatCountMeta(entry.count),
        replaceStart: start,
        replaceEnd: end,
      });
    }
    items.push(
      {
        id: "starter-priority-high",
        kind: "priority",
        label: "priority:high",
        insertText: "priority:high",
        meta: "High priority",
        replaceStart: start,
        replaceEnd: end,
      },
      {
        id: "starter-status-in-progress",
        kind: "status",
        label: "status:in_progress",
        insertText: "status:in_progress",
        meta: "In progress",
        replaceStart: start,
        replaceEnd: end,
      },
      {
        id: "starter-color-yellow",
        kind: "color",
        label: "color:yellow",
        insertText: "color:yellow",
        meta: "Yellow note",
        replaceStart: start,
        replaceEnd: end,
      }
    );
    if (workspaceDates.length > 0) {
      const firstDate = workspaceDates[0];
      items.push({
        id: `starter-date-${firstDate.date}`,
        kind: "date",
        label: `date:${firstDate.date}`,
        insertText: `date:${firstDate.date}`,
        meta: "Note date",
        replaceStart: start,
        replaceEnd: end,
      });
    } else {
      items.push({
        id: "starter-date-none",
        kind: "date",
        label: "date:none",
        insertText: "date:none",
        meta: "No date",
        replaceStart: start,
        replaceEnd: end,
      });
    }

    return {
      heading: workspaceTags.length > 0 ? "Tag suggestions" : "Search suggestions",
      items,
    };
  }

  // 2. Typing `#...` or `tag:...`
  if (lower.startsWith("#") || lower.startsWith("tag:")) {
    const partial = lower.startsWith("tag:") ? lower.slice(4) : lower.slice(1);
    return {
      heading: "Tag suggestions",
      items: buildTagMatches(partial),
    };
  }

  // 3. Typing `status:...`
  if (lower.startsWith("status:")) {
    const partial = lower.slice("status:".length);
    const items: SearchSuggestion[] = STATUS_SUGGESTION_OPTIONS.filter(
      (opt) =>
        opt.value.includes(partial) ||
        opt.meta.toLowerCase().includes(partial)
    ).map((opt) => ({
      id: `status-${opt.value}`,
      kind: "status",
      label: `status:${opt.value}`,
      insertText: `status:${opt.value}`,
      meta: opt.meta,
      replaceStart: start,
      replaceEnd: end,
    }));
    return { heading: "Status suggestions", items };
  }

  // 4. Typing `color:...`
  if (lower.startsWith("color:")) {
    const partial = lower.slice("color:".length);
    const items: SearchSuggestion[] = COLOR_SUGGESTION_OPTIONS.filter((opt) =>
      opt.value.includes(partial)
    ).map((opt) => ({
      id: `color-${opt.value}`,
      kind: "color",
      label: `color:${opt.value}`,
      insertText: `color:${opt.value}`,
      meta: opt.meta,
      replaceStart: start,
      replaceEnd: end,
    }));
    return { heading: "Color suggestions", items };
  }

  // 5. Typing `priority:...`
  if (lower.startsWith("priority:")) {
    const partial = lower.slice("priority:".length);
    const items: SearchSuggestion[] = PRIORITY_SUGGESTION_OPTIONS.filter(
      (opt) =>
        opt.value.includes(partial) ||
        opt.meta.toLowerCase().includes(partial)
    ).map((opt) => ({
      id: `priority-${opt.value}`,
      kind: "priority",
      label: `priority:${opt.value}`,
      insertText: `priority:${opt.value}`,
      meta: opt.meta,
      replaceStart: start,
      replaceEnd: end,
    }));
    return { heading: "Priority suggestions", items };
  }

  // 6. Typing `date:...`
  if (lower.startsWith("date:")) {
    const partial = lower.slice("date:".length);
    const items: SearchSuggestion[] = [];
    for (const entry of workspaceDates) {
      if (entry.date.includes(partial)) {
        items.push({
          id: `date-${entry.date}`,
          kind: "date",
          label: `date:${entry.date}`,
          insertText: `date:${entry.date}`,
          meta: formatCountMeta(entry.count),
          replaceStart: start,
          replaceEnd: end,
        });
      }
    }
    if ("none".includes(partial)) {
      items.push({
        id: "date-none",
        kind: "date",
        label: "date:none",
        insertText: "date:none",
        meta: "No date",
        replaceStart: start,
        replaceEnd: end,
      });
    }
    return { heading: "Date suggestions", items: items.slice(0, 6) };
  }

  // 7. General partial word / operator prefix
  const items: SearchSuggestion[] = [];
  const seenIds = new Set<string>();

  const pushUnique = (item: SearchSuggestion) => {
    if (seenIds.has(item.id)) return;
    seenIds.add(item.id);
    items.push(item);
  };

  // Matching tags
  for (const entry of workspaceTags) {
    if (entry.tag.includes(lower)) {
      pushUnique({
        id: `tag-${entry.tag}`,
        kind: "tag",
        label: `tag:#${entry.tag}`,
        insertText: `tag:#${entry.tag}`,
        meta: formatCountMeta(entry.count),
        replaceStart: start,
        replaceEnd: end,
      });
    }
    if (items.length >= 4) break;
  }

  // Matching operator prefixes
  if ("tag:".startsWith(lower)) {
    for (const entry of workspaceTags.slice(0, 2)) {
      pushUnique({
        id: `tag-${entry.tag}`,
        kind: "tag",
        label: `tag:#${entry.tag}`,
        insertText: `tag:#${entry.tag}`,
        meta: formatCountMeta(entry.count),
        replaceStart: start,
        replaceEnd: end,
      });
    }
  }
  if ("status:".startsWith(lower)) {
    for (const opt of STATUS_SUGGESTION_OPTIONS.slice(0, 3)) {
      pushUnique({
        id: `status-${opt.value}`,
        kind: "status",
        label: `status:${opt.value}`,
        insertText: `status:${opt.value}`,
        meta: opt.meta,
        replaceStart: start,
        replaceEnd: end,
      });
    }
  }
  if ("color:".startsWith(lower)) {
    for (const opt of COLOR_SUGGESTION_OPTIONS) {
      pushUnique({
        id: `color-${opt.value}`,
        kind: "color",
        label: `color:${opt.value}`,
        insertText: `color:${opt.value}`,
        meta: opt.meta,
        replaceStart: start,
        replaceEnd: end,
      });
    }
  }
  if ("priority:".startsWith(lower)) {
    for (const opt of PRIORITY_SUGGESTION_OPTIONS.slice(0, 3)) {
      pushUnique({
        id: `priority-${opt.value}`,
        kind: "priority",
        label: `priority:${opt.value}`,
        insertText: `priority:${opt.value}`,
        meta: opt.meta,
        replaceStart: start,
        replaceEnd: end,
      });
    }
  }
  if ("date:".startsWith(lower)) {
    for (const entry of workspaceDates.slice(0, 2)) {
      pushUnique({
        id: `date-${entry.date}`,
        kind: "date",
        label: `date:${entry.date}`,
        insertText: `date:${entry.date}`,
        meta: "Note date",
        replaceStart: start,
        replaceEnd: end,
      });
    }
    pushUnique({
      id: "date-none",
      kind: "date",
      label: "date:none",
      insertText: "date:none",
      meta: "No date",
      replaceStart: start,
      replaceEnd: end,
    });
  }

  return {
    heading: "Search suggestions",
    items: items.slice(0, 6),
  };
}

/**
 * Apply an autocomplete suggestion by replacing only the active token range
 * `[replaceStart, replaceEnd]` while preserving all surrounding query tokens.
 */
export function applySearchSuggestion(
  rawQuery: string,
  suggestion: Pick<SearchSuggestion, "insertText" | "replaceStart" | "replaceEnd">
): { nextQuery: string; nextCursor: number } {
  const before = rawQuery.slice(0, suggestion.replaceStart);
  const after = rawQuery.slice(suggestion.replaceEnd);
  const needsSpaceBefore =
    before.length > 0 && !WHITESPACE_CHAR_PATTERN.test(before[before.length - 1]);
  const needsSpaceAfter =
    after.length > 0 && !WHITESPACE_CHAR_PATTERN.test(after[0]);
  const prefix = needsSpaceBefore ? `${before} ` : before;
  const suffix = needsSpaceAfter ? ` ${after}` : after;
  const nextQuery = `${prefix}${suggestion.insertText}${suffix}`;
  const nextCursor = prefix.length + suggestion.insertText.length;
  return { nextQuery, nextCursor };
}
