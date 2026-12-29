import assert from "node:assert/strict";
import test from "node:test";
import type { NoteDTO } from "./contracts/notes";
import {
  applySearchSuggestion,
  clearAllFilters,
  collectWorkspaceDates,
  collectWorkspaceTags,
  countActiveFilterCategories,
  extractNoteTags,
  filterNotes,
  findActiveBodyHashtag,
  getActiveDateRange,
  getActiveDateRanges,
  getSearchSuggestions,
  hasActiveSearchOrFilters,
  parseNoteSearchQuery,
  removeDateRangeToken,
  setDateRangeToken,
  toggleFilterToken,
} from "./note-search";

function makeNote(overrides: Partial<NoteDTO> & { id: string }): NoteDTO {
  return {
    title: "",
    content: "",
    color: "yellow",
    status: null,
    priority: null,
    date: null,
    checklist: [],
    width: null,
    height: null,
    isMinimized: false,
    x: 100,
    y: 200,
    zIndex: 1,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

const SAMPLE_NOTES: NoteDTO[] = [
  makeNote({
    id: "n1",
    title: "Website refresh",
    content: "Tidy up the landing page before sharing it with the team.\n#website #Launch-2026",
    color: "yellow",
    status: "in_progress",
    priority: "high",
    date: "2026-12-06",
    checklist: [
      {
        id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
        text: "Review mobile layout",
        checked: true,
      },
      {
        id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2",
        text: "Share preview link",
        checked: false,
      },
    ],
    x: 420,
    y: 310,
  }),
  makeNote({
    id: "n2",
    title: "Backend cleanup",
    content: "Review SQL query latency.\n#dev",
    color: "lavender",
    status: "todo",
    priority: "medium",
    date: "2026-12-12",
    x: 900,
    y: 300,
  }),
  makeNote({
    id: "n3",
    title: "Reference links",
    content: "Save a few examples of friendly onboarding.\n#research #design",
    color: "lavender",
    status: null,
    priority: null,
    date: null,
    x: 1400,
    y: 260,
  }),
  makeNote({
    id: "n4",
    title: "Weekend reading",
    content: "Pick up the essay collection from the library.\n#reading #ideas",
    color: "peach",
    status: null,
    priority: null,
    date: null,
    x: 780,
    y: 720,
  }),
  makeNote({
    id: "n5",
    title: "Homepage ideas",
    content: "Lead with one strong example. Put the longer walkthrough in the guide.\n#website",
    color: "sage",
    status: "done",
    priority: "low",
    date: "2026-12-09",
    x: 1220,
    y: 680,
  }),
];

test("extractNoteTags extracts valid normalized hashtags and ignores code, URLs, mid-word #, and numeric/hex tokens", () => {
  const content = [
    "#Website refresh for #dev_ops and #launch-2026!",
    "Duplicate #website should only appear once.",
    "Mid-word foo#bar and URL https://example.com/docs#section must be ignored.",
    "Pure numeric #123 and 6/8-digit CSS hex #151619 #aabbcc #ABCDEF #ff00aa88 ignored, while short #abc works.",
    "Inline `#inline_code` and ``#double_code`` ignored.",
    "```ts",
    "const x = '#fenced_tag';",
    "// #also_fenced",
    "```",
    "~~~",
    "#tilde_fenced",
    "~~~",
    "After fence #Valid_Tag_1, opening punctuation (#paren_tag) and [#bracket_tag]?",
    "#this_tag_name_is_far_longer_than_thirty_two_characters_total",
  ].join("\n");

  assert.deepEqual(extractNoteTags(content), [
    "website",
    "dev_ops",
    "launch-2026",
    "abc",
    "valid_tag_1",
    "paren_tag",
    "bracket_tag",
  ]);

  // Verify safe opening punctuation before `#` works while URLs/mid-word `#` stay rejected
  assert.deepEqual(
    extractNoteTags("(#website) [#dev] https://example.com#anchor foo#bar #valid_tag"),
    ["website", "dev", "valid_tag"]
  );
  // Verify pure numeric and 6/8-digit CSS hex color literals are excluded
  assert.deepEqual(
    extractNoteTags("#000 #123456 #9abc #151619 #aabbcc #AABBCC #ff00aa88 #abc #dev #website"),
    ["abc", "dev", "website"]
  );
  // Verify an unmatched single backtick on an earlier line cannot swallow a later fenced code block
  const unmatchedBeforeFence = [
    "Unmatched `tick before #visible_tag",
    "```ts",
    "const s = `#inside_fence`;",
    "// #also_inside_fence",
    "```",
    "After fence #after_fence",
  ].join("\n");
  assert.deepEqual(extractNoteTags(unmatchedBeforeFence), [
    "visible_tag",
    "after_fence",
  ]);
  // Verify 32-char boundary (1 leading letter + 31 chars = 32 chars)
  const exact32 = "a" + "b".repeat(31);
  const tooLong33 = "a" + "b".repeat(32);
  assert.deepEqual(extractNoteTags(`#${exact32} #${tooLong33}`), [exact32]);
  // Verify unclosed fenced code block masks until EOF
  assert.deepEqual(extractNoteTags("#before\n```\n#inside_unclosed"), ["before"]);
});

test("findActiveBodyHashtag detects # triggers and ignores code spans/blocks and mid-word #", () => {
  assert.deepEqual(findActiveBodyHashtag("Hello #we", 9), {
    start: 6,
    end: 9,
    query: "we",
  });
  assert.deepEqual(findActiveBodyHashtag("#", 1), {
    start: 0,
    end: 1,
    query: "",
  });
  assert.deepEqual(findActiveBodyHashtag("(#web", 5), {
    start: 1,
    end: 5,
    query: "web",
  });
  assert.deepEqual(findActiveBodyHashtag("[#dev", 5), {
    start: 1,
    end: 5,
    query: "dev",
  });
  assert.deepEqual(findActiveBodyHashtag("Check #we_bsite now", 9), {
    start: 6,
    end: 15,
    query: "we",
  });
  assert.equal(findActiveBodyHashtag("https://example.com#sec", 23), null);
  assert.equal(findActiveBodyHashtag("foo#bar", 7), null);
  assert.equal(findActiveBodyHashtag("`#code`", 5), null);
  assert.equal(findActiveBodyHashtag("```\n#fenced", 11), null);
  assert.equal(findActiveBodyHashtag("#123", 4), null);
  assert.equal(findActiveBodyHashtag("#aabbcc", 7), null);
});

test("collectWorkspaceTags and collectWorkspaceDates aggregate and sort deterministically", () => {
  const tags = collectWorkspaceTags(SAMPLE_NOTES);
  assert.deepEqual(tags, [
    { tag: "website", count: 2 },
    { tag: "design", count: 1 },
    { tag: "dev", count: 1 },
    { tag: "ideas", count: 1 },
    { tag: "launch-2026", count: 1 },
    { tag: "reading", count: 1 },
    { tag: "research", count: 1 },
  ]);

  const dates = collectWorkspaceDates(SAMPLE_NOTES);
  assert.deepEqual(dates, [
    { date: "2026-12-06", count: 1 },
    { date: "2026-12-09", count: 1 },
    { date: "2026-12-12", count: 1 },
  ]);
});

test("parseNoteSearchQuery parses keywords, exact phrases, all 5 operators, none values, ranges, and invalid fallbacks", () => {
  const parsed = parseNoteSearchQuery(
    '  "landing page" team tag:#Website tag:dev STATUS:in_progress status:none color:Sage priority:HIGH priority:none date:2026-12-06 date:2026-12-01..2026-12-15 date:none foo:bar status:invalid date:2026-02-30 "unclosed phrase'
  );

  assert.deepEqual(parsed.phrases, ["landing page", "unclosed phrase"]);
  assert.deepEqual(parsed.keywords, [
    "team",
    "foo:bar",
    "status:invalid",
    "date:2026-02-30",
  ]);
  assert.deepEqual(parsed.tags, ["website", "dev"]);
  assert.deepEqual(parsed.statuses, ["in_progress", "none"]);
  assert.deepEqual(parsed.colors, ["sage"]);
  assert.deepEqual(parsed.priorities, ["high", "none"]);
  assert.deepEqual(parsed.dates, [
    { kind: "exact", date: "2026-12-06" },
    { kind: "range", from: "2026-12-01", to: "2026-12-15" },
    { kind: "none" },
  ]);
  assert.equal(countActiveFilterCategories(parsed), 5);
  assert.equal(hasActiveSearchOrFilters(parsed), true);
  assert.deepEqual(getActiveDateRange(parsed), {
    from: "2026-12-01",
    to: "2026-12-15",
  });

  // Reversed date range falls back cleanly to keyword
  const reversed = parseNoteSearchQuery("date:2026-12-20..2026-12-01");
  assert.deepEqual(reversed.dates, []);
  assert.deepEqual(reversed.keywords, ["date:2026-12-20..2026-12-01"]);

  // Empty & whitespace-only queries
  assert.equal(hasActiveSearchOrFilters(""), false);
  assert.equal(hasActiveSearchOrFilters("   "), false);
  assert.equal(hasActiveSearchOrFilters('""'), false);
  assert.equal(countActiveFilterCategories("landing page"), 0);
});

test("filterNotes applies OR within categories, AND across categories and terms, and never mutates notes", () => {
  const beforeSnapshot = JSON.stringify(SAMPLE_NOTES);

  // Single tag -> 2 of 5 notes
  assert.deepEqual(
    filterNotes(SAMPLE_NOTES, "tag:#website").map((n) => n.id),
    ["n1", "n5"]
  );

  // OR within tags -> 3 of 5 notes (matches Figma)
  assert.deepEqual(
    filterNotes(SAMPLE_NOTES, "tag:#website tag:#dev").map((n) => n.id),
    ["n1", "n2", "n5"]
  );

  // AND across tag + priority + quoted exact phrase
  assert.deepEqual(
    filterNotes(SAMPLE_NOTES, 'tag:#website priority:high "landing page"').map((n) => n.id),
    ["n1"]
  );

  // Status:none matches plain notes only
  assert.deepEqual(
    filterNotes(SAMPLE_NOTES, "status:none").map((n) => n.id),
    ["n3", "n4"]
  );

  // OR within status (done OR none)
  assert.deepEqual(
    filterNotes(SAMPLE_NOTES, "status:done status:none").map((n) => n.id),
    ["n3", "n4", "n5"]
  );

  // Priority:none matches plain notes (priority null) + task notes without priority
  assert.deepEqual(
    filterNotes(SAMPLE_NOTES, "priority:none").map((n) => n.id),
    ["n3", "n4"]
  );

  // Color OR filter
  assert.deepEqual(
    filterNotes(SAMPLE_NOTES, "color:peach color:sage").map((n) => n.id),
    ["n4", "n5"]
  );

  // Exact date + range + date:none OR union
  assert.deepEqual(
    filterNotes(SAMPLE_NOTES, "date:2026-12-06..2026-12-09").map((n) => n.id),
    ["n1", "n5"]
  );
  assert.deepEqual(
    filterNotes(SAMPLE_NOTES, "date:2026-12-12 date:none").map((n) => n.id),
    ["n2", "n3", "n4"]
  );

  // Non-matching tag -> 0 results
  assert.deepEqual(filterNotes(SAMPLE_NOTES, "tag:#garden"), []);

  // Plain keyword matches title, content, checklist items, and tags
  assert.deepEqual(
    filterNotes(SAMPLE_NOTES, "library").map((n) => n.id),
    ["n4"]
  );
  assert.deepEqual(
    filterNotes(SAMPLE_NOTES, "research").map((n) => n.id),
    ["n3"]
  );
  assert.deepEqual(
    filterNotes(SAMPLE_NOTES, "preview").map((n) => n.id),
    ["n1"]
  );
  assert.deepEqual(
    filterNotes(SAMPLE_NOTES, '"mobile layout"').map((n) => n.id),
    ["n1"]
  );
  // Hashtags inside checklist item text are NOT extracted as #tag chips or tag filters
  const withHashInChecklist = [
    makeNote({
      id: "n-hash",
      title: "Plain",
      content: "Body without tags",
      checklist: [
        {
          id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1",
          text: "Ship #release-notes item",
          checked: false,
        },
      ],
    }),
  ];
  assert.deepEqual(collectWorkspaceTags(withHashInChecklist), []);
  assert.deepEqual(filterNotes(withHashInChecklist, "tag:#release-notes"), []);
  assert.deepEqual(
    filterNotes(withHashInChecklist, '"#release-notes item"').map((n) => n.id),
    ["n-hash"]
  );

  // Immutability check
  assert.equal(JSON.stringify(SAMPLE_NOTES), beforeSnapshot);
});

test("minimized and resized notes still match search keywords, tags, and metadata filters", () => {
  const minimizedNotes = [
    makeNote({
      id: "min-1",
      title: "Website refresh",
      content: "Hidden body while collapsed.\n#website",
      color: "yellow",
      status: "in_progress",
      priority: "high",
      date: "2026-12-06",
      width: 420,
      height: 360,
      isMinimized: true,
    }),
    makeNote({
      id: "min-2",
      title: "Other note",
      content: "Unrelated text",
      color: "sage",
      isMinimized: true,
    }),
  ];

  assert.deepEqual(
    filterNotes(minimizedNotes, "Hidden body").map((n) => n.id),
    ["min-1"]
  );
  assert.deepEqual(
    filterNotes(minimizedNotes, "tag:#website priority:high").map((n) => n.id),
    ["min-1"]
  );
  assert.deepEqual(
    filterNotes(minimizedNotes, "color:sage").map((n) => n.id),
    ["min-2"]
  );
});

test("toggleFilterToken, setDateRangeToken, and clearAllFilters preserve unrelated user keywords and phrases", () => {
  const base = '"landing page" urgent priority:high';

  const withTag = toggleFilterToken(base, { category: "tag", value: "website" });
  assert.equal(withTag, '"landing page" urgent priority:high tag:#website');

  const withSecondTag = toggleFilterToken(withTag, { category: "tag", value: "#dev" });
  assert.equal(withSecondTag, '"landing page" urgent priority:high tag:#website tag:#dev');

  // Toggling off removes tag regardless of # or casing while preserving phrases & keywords
  const withoutWebsite = toggleFilterToken(
    '"landing page" urgent TAG:Website tag:#dev',
    { category: "tag", value: "website" }
  );
  assert.equal(withoutWebsite, '"landing page" urgent tag:#dev');

  // Date range sets/replaces only range tokens while keeping exact dates and keywords
  const withExactDate = toggleFilterToken(base, { category: "date", value: "2026-12-06" });
  const withRange = setDateRangeToken(withExactDate, {
    from: "2026-12-01",
    to: "2026-12-31",
  });
  assert.equal(
    withRange,
    '"landing page" urgent priority:high date:2026-12-06 date:2026-12-01..2026-12-31'
  );

  const replacedRange = setDateRangeToken(withRange, {
    from: "2026-12-10",
    to: "2026-12-02",
  });
  assert.equal(
    replacedRange,
    '"landing page" urgent priority:high date:2026-12-06 date:2026-12-02..2026-12-10'
  );

  const clearedRange = setDateRangeToken(replacedRange, null);
  assert.equal(clearedRange, '"landing page" urgent priority:high date:2026-12-06');

  assert.equal(clearAllFilters(), "");

  // Unclosed quote must be closed before appending filter tokens so operators parse outside the quote
  const unclosed = '"status:todo #website';
  const withNoDate = toggleFilterToken(unclosed, { category: "date", value: "none" });
  assert.equal(withNoDate, '"status:todo #website" date:none');
  const parsedNoDate = parseNoteSearchQuery(withNoDate);
  assert.deepEqual(parsedNoDate.phrases, ["status:todo #website"]);
  assert.deepEqual(parsedNoDate.dates, [{ kind: "none" }]);

  const withTagAfterUnclosed = toggleFilterToken(unclosed, {
    category: "tag",
    value: "website",
  });
  assert.equal(withTagAfterUnclosed, '"status:todo #website" tag:#website');
  assert.deepEqual(parseNoteSearchQuery(withTagAfterUnclosed).tags, ["website"]);

  const withRangeAfterUnclosed = setDateRangeToken(unclosed, {
    from: "2026-12-01",
    to: "2026-12-10",
  });
  assert.equal(
    withRangeAfterUnclosed,
    '"status:todo #website" date:2026-12-01..2026-12-10'
  );
  assert.deepEqual(getActiveDateRange(withRangeAfterUnclosed), {
    from: "2026-12-01",
    to: "2026-12-10",
  });
});

test("getSearchSuggestions and applySearchSuggestion provide context-aware suggestions and surgical token replacement", () => {
  // Fresh empty focus
  const emptySug = getSearchSuggestions("", 0, SAMPLE_NOTES);
  assert.ok(emptySug.items.length >= 4);
  assert.equal(emptySug.items[0].insertText, "tag:#website");
  assert.equal(emptySug.items[0].meta, "2 notes");

  // Typing tag:#we -> suggests tag:#website + Search anyway for tag:#we
  const tagSug = getSearchSuggestions("priority:high tag:#we", 21, SAMPLE_NOTES);
  assert.equal(tagSug.heading, "Tag suggestions");
  assert.equal(tagSug.items[0].insertText, "tag:#website");
  assert.equal(tagSug.items[0].meta, "2 notes");
  assert.equal(tagSug.items[1].insertText, "tag:#we");
  assert.equal(tagSug.items[1].meta, "Search anyway");

  // Applying suggestion preserves earlier tokens
  const applied = applySearchSuggestion("priority:high tag:#we", tagSug.items[0]);
  assert.equal(applied.nextQuery, "priority:high tag:#website");
  assert.equal(applied.nextCursor, "priority:high tag:#website".length);

  // Typing #gar -> suggests Search anyway for tag:#gar
  const unknownTagSug = getSearchSuggestions("#garden", 7, SAMPLE_NOTES);
  assert.equal(unknownTagSug.items.length, 1);
  assert.equal(unknownTagSug.items[0].insertText, "tag:#garden");
  assert.equal(unknownTagSug.items[0].meta, "Search anyway");

  // Operator-specific completions
  const statusSug = getSearchSuggestions("status:in", 9, SAMPLE_NOTES);
  assert.equal(statusSug.items[0].insertText, "status:in_progress");

  const colorSug = getSearchSuggestions("color:la", 8, SAMPLE_NOTES);
  assert.equal(colorSug.items[0].insertText, "color:lavender");

  const prioritySug = getSearchSuggestions("priority:no", 11, SAMPLE_NOTES);
  assert.equal(prioritySug.items[0].insertText, "priority:none");

  const dateSug = getSearchSuggestions("date:2026-12-0", 14, SAMPLE_NOTES);
  assert.deepEqual(
    dateSug.items.map((s) => s.insertText),
    ["date:2026-12-06", "date:2026-12-09"]
  );

  // Mid-token caret matches only the prefix up to cursorPos while replacing the full token
  const midTokenQuery = 'alpha status:inBROKEN "label: #website"';
  const caretAfterIn = "alpha status:in".length;
  const midTokenSug = getSearchSuggestions(midTokenQuery, caretAfterIn, SAMPLE_NOTES);
  assert.equal(midTokenSug.heading, "Status suggestions");
  assert.equal(midTokenSug.items.length, 1);
  assert.equal(midTokenSug.items[0].insertText, "status:in_progress");
  const appliedMidToken = applySearchSuggestion(midTokenQuery, midTokenSug.items[0]);
  assert.equal(
    appliedMidToken.nextQuery,
    'alpha status:in_progress "label: #website"'
  );
  assert.equal(appliedMidToken.nextCursor, "alpha status:in_progress".length);

  // Inside quotes -> no intrusive suggestions
  const quotedSug = getSearchSuggestions('"landing', 8, SAMPLE_NOTES);
  assert.deepEqual(quotedSug.items, []);

  // Caret immediately before an opening quote must NOT truncate the quoted phrase
  const beforeQuoteQuery = 'foo "landing page"';
  const caretBeforeQuote = "foo ".length;
  const beforeQuoteSug = getSearchSuggestions(beforeQuoteQuery, caretBeforeQuote, SAMPLE_NOTES);
  const prioItem = beforeQuoteSug.items.find((item) => item.insertText === "priority:high");
  assert.ok(prioItem, "Expected priority:high suggestion before opening quote");
  const appliedBeforeQuote = applySearchSuggestion(beforeQuoteQuery, prioItem);
  assert.equal(appliedBeforeQuote.nextQuery, 'foo priority:high "landing page"');

  // Multiple date ranges: getActiveDateRanges & removeDateRangeToken preserve the other range
  const twoRanges = "date:2026-12-01..2026-12-05 date:2026-12-10..2026-12-15";
  assert.deepEqual(getActiveDateRanges(twoRanges), [
    { from: "2026-12-01", to: "2026-12-05" },
    { from: "2026-12-10", to: "2026-12-15" },
  ]);
  assert.equal(
    removeDateRangeToken(twoRanges, { from: "2026-12-01", to: "2026-12-05" }),
    "date:2026-12-10..2026-12-15"
  );
  assert.equal(
    setDateRangeToken(twoRanges, { from: "2026-12-20", to: "2026-12-22" }, "append"),
    "date:2026-12-01..2026-12-05 date:2026-12-10..2026-12-15 date:2026-12-20..2026-12-22"
  );
});
