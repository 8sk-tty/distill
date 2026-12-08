⏺ Design review: Distill design doc (.devflow/design.html)

  I read the whole document. I did not edit any files. Section numbers refer to the "仕様（完成形）" chapters 1–13.
  Other sections are cited by heading. Where a claim is a guess or I have not verified it, the finding says so.

  ---

  CRITICAL

  C1. No compatibility policy, even though the roadmap's goal is to fix the schema shape in v0.1 and avoid breaking
  changes

  Evidence
  - Roadmap: "スキーマの形…は v0.1
    で確定させる。後のフェーズで足すのはブロックの種類と機能だけにして、破壊的変更を避ける".
  - version stays "1" from v0.1 to v1.0. The $schema URL is fixed at .../schema/v1.json (§1), and that file is
    regenerated on every release.
  - §1 filters: "v0.1 では空配列だけを許可して予約する".
  - §11: "不正なブロックや未知のブロックだけを代替表示にし、ページ全体は壊さない".

  Problems
  - A document that a batch job writes against the v0.2 schema can contain filters: [...], stack, callout, print,
    source, and so on. As written, v0.1's parseDocument will reject the whole document. Allowing only an empty
    filters array guarantees that failure.
  - A plain Zod discriminated union on type cannot deliver the §11 promise. An unknown type fails the parent
    children array, so the whole tree fails, not just one block.
  - The doc never says whether unknown keys are rejected (strict), stripped, or passed through. Strict breaks older
    renderers whenever a field is added. Strip silently hides typos.
  - Nothing tells a v0.1 renderer which features a document needs.

  Fix (write it down as ADR 002 before coding)
  1. Parse in two stages. The envelope parses blocks as { id, type, ...loose }. Each block is then validated on its
     own, and a failure becomes a placeholder plus a warning.
  2. Rule: inside v1, only optional fields and new block types may be added. Renderers ignore unknown keys and
     report them as warnings, not errors. The Playground and CLI can offer a strict mode so authors still catch
     typos.
  3. In v0.1, accept any array for filters (and any future top-level key), ignore it, and warn. Do not require it to
     be empty.
  4. Publish versioned schema files (v1.json as latest, plus immutable v1.0.0.json, v1.1.0.json). Optionally add a
     document field "minRenderer": "0.2" so older renderers can show a clear "this document needs Distill ≥0.2"
     banner.
  5. Add forward-compatibility fixtures: an unknown block type, non-empty filters, an unknown field on a known
     block. They must render with placeholders.

  C2. Several v0.1 field types will have to change type later, and that is a breaking change

  Widening number to number | object keeps old documents parsing. But DistillDocument is an exported TypeScript
  type, so the change still breaks TS consumers: batch code and custom blocks that read the field.

  Field (v0.1): kpi.delta: number (§1 example)
  Planned later feature that conflicts: v0.2 "複数の比較期間（前月比・前年比）". The hero mock already mixes a
    relative +12.4% with an absolute −0.2pt, but the schema cannot say which kind a delta is.
  Fix now: comparisons: [{ label?, value, kind: "relative" | "absolute", format?, sentiment }]. v0.1 renders only
    the first item. If you want to keep delta, make it shorthand that normalises into this structure.
  ────────────────────────────────────────
  Field (v0.1): insight.highlights / concerns (presumably string[]; §4 lists only "summary, highlights, concerns")
  Planned later feature that conflicts: v0.2 refs and v1.0 claims need data attached to each item.
  Fix now: Items become { text: string } objects now. refs and claims are added later as optional fields. Also
    decide whether item text is plain text or inline markdown.
  ────────────────────────────────────────
  Field (v0.1): layout.colSpan: number (§2)
  Planned later feature that conflicts: v0.2 "画面幅ごとの colSpan" plus v0.2 layout.mobile. The v0.1
    container-query tiers are named narrow/medium/wide, not mobile.
  Fix now: Fix the full shape in v0.1: layout: { colSpan, narrow?, medium?, dashboard?, report?, slides? }, where
    each override is a LayoutOverride. Drop the separate layout.mobile name, or define it as an alias of narrow.
  ────────────────────────────────────────
  Field (v0.1): layout.slides "キー名だけ予約" (§2, §8)
  Planned later feature that conflicts: v0.3 gives it { template: enum }. If v0.1 types it as unknown, documents
    that are valid in v0.1 become invalid in v0.3.
  Fix now: Define layout.slides in v0.1 as the final v0.3 object type (all fields optional) and have v0.1 ignore
    it.
  ────────────────────────────────────────
  Field (v0.1): Inline rows (§1: "rows": [...])
  Planned later feature that conflicts: The row shape is never stated: array of objects or array of arrays.
  Fix now: Choose one now (I recommend Record<string, Json> keyed by columns[].key). Specify how dates are encoded
    (C2 links to M7).
  ────────────────────────────────────────
  Field (v0.1): Container children
  Planned later feature that conflicts: §3 says grid nesting comes in v0.2. The doc does not say whether a switch
    may contain a grid or another switch.
  Fix now: Make Block recursive in the v0.1 schema (z.lazy). The renderer rejects unsupported nesting at block
    level. Then v0.2 nesting needs no schema change.
  ────────────────────────────────────────
  Field (v0.1): page_break / divider (§4, one card)
  Planned later feature that conflicts: Unclear whether this is one type or two. The header's count of 14 only
    works if they are one.
  Fix now: Make them two separate types.

  C3. The print and PDF readiness signal will fire before charts and data are complete

  Evidence
  - §7 pipeline step 4: "document.fonts.ready を待ち、さらに2フレーム待ってから描画完了とする".
  - Responsibility section: Playwright waits for data-distill-ready and then calls page.pdf().

  Problems
  - Recharts animates on mount by default (fact: isAnimationActive defaults to true, with an animation of roughly
    1.5 s). Two frames after fonts load, bars and lines are still mid-animation, so they appear partly drawn in the
    PDF.
  - Readiness is tied to frames, not to data. In a headless run that navigates straight to mode="report" without
    calling print(), the ref/resolver fetch has not been awaited.
  - ResizeObserver-based sizing (ResponsiveContainer) can need one extra layout pass after the data arrives.

  Fix
  1. In report, in target="print", and under prefers-reduced-motion: set isAnimationActive={false} and render charts
     with explicit width/height, without ResponsiveContainer.
  2. Define readiness as: every mounted block has reported settled (success, empty or error) and fonts.ready has
     resolved and two frames have passed.
  3. Expose data-distill-errors="<n>" so automated jobs can fail the PDF.
  4. Clear the ready state when document or mode changes.
  5. Write this definition in §7 and test it with a resolver that has a 2 s delay.

  ---

  MAJOR

  M1. Container-query tiers will also apply inside the A4 print tree and conflict with the report rules

  - The A4 portrait content width at 96 dpi is about 680–718 px. That falls in §9's "中（1024px未満）" tier, which
    says "colSpan 6以下を半分の幅にする".
  - §3 grid says "report モードでは colSpan ≥ 6 の子を全幅にする". So two colSpan: 6 charts become half width under
    §9 and full width under §3.
  - §7 says report is "1〜2列". Under "≥ 6 → full width", only blocks with span ≤ 5 can ever sit side by side, which
    is probably not what was meant.

  Fix: Publish one deterministic table that gives the effective span for each (mode × tier × colSpan).
  Container-query rules should apply only to dashboard and to report shown on screen. The print tree sets an
  explicit data-ds-tier="print", or wraps the queries in @media screen. Decide whether the threshold is ≥ 6 or > 6.

  M2. Screen state is not passed to the separate print tree

  §7 step 2 builds a separate tree off-screen. §3 static: "current" says "選択中の候補だけを出し". The switch
  selection and table sort live inside the on-screen tree, so the print tree will show defaultValue and the unsorted
  order.

  Fix: Move interactive state (switch selections, table sort, and v0.2 filters) into a renderer-level store that
  both trees read. Also expose it as state / onStateChange for controlled use. That pays off again in v0.2 for
  filterState.

  M3. The browser's own print path and mobile print are undefined

  - Ctrl+P / the browser menu skips useDistillPrint. The result is the dashboard: a virtualized table that shows
    only the visible rows, plus ResponsiveContainer charts. beforeprint cannot wait for async resolver calls, so
    this cannot simply be redirected.
    - Fix: Add @media print fallbacks for the screen tree, at minimum turning off virtualization for inline data and
      fixing chart widths. Document "use the print button for full output".
  - iOS Safari (mobile is required): window.print() does not block, and I believe afterprint fires unreliably there
    (not verified). The print tree could be torn down early or leak.
    - Fix: Tear down on afterprint, with a fallback on the next focus / visibilitychange. Add iOS Safari and Android
      Chrome to the manual print matrix.

  M4. Print isolation and @page clash with the @layer choice

  - Hiding the host app during print (body > :not(.ds-print-root) { display: none }) is written inside @layer
    distill. Any unlayered host rule beats it, so the app chrome gets printed.
    - Fix: Put the print-hiding rules in the layer with !important (in the cascade, a layered !important beats an
      unlayered !important), or inject them unlayered at print time.
  - @page { size: A4 } is global and leaks into the host app's own printing. The v0.3 landscape slides need a
    different page size.
    - Fix: Use named pages from v0.1: @page distill-a4 { size: A4 portrait; margin: … } with .ds-print-root { page:
      distill-a4 }, and later distill-slide. Also set print-color-adjust: exact (otherwise KPI colours and the
      insight background are dropped) and force the light theme in print.

  M5. CSS layer order and theme fallback against real host apps

  - Layer order follows first declaration. If styles.css is imported before the host's Tailwind v4 CSS, distill
    comes before base, so the host's preflight (button { background: transparent }, * { border: 0 solid }) beats the
    library's utilities. If it is imported after, the user's className overrides lose.
    - Fix: Document an explicit @layer theme, base, components, distill, utilities; and test both import orders.
  - The fallback var(--background) breaks on shadcn v3-era apps. Those apps store bare HSL channels (--background: 0
    0% 100%), so the colour becomes invalid. §10's --distill-* → shadcn → 既定値 chain silently fails there.
    - Fix: Read shadcn variables only behind an opt-in such as .ds-root[data-shadcn="v4"], or document that only v4
      (oklch) is supported.
  - Unverified: Tailwind v4 output registers global @property --tw-* rules, which prefix(ds) may not rename. They
    could clash with the host's Tailwind. Check this in the CSS collision test.
  - container-type: inline-size on the root applies size containment. In a parent that sizes to its content (a flex
    item without a width, inline-block), the renderer collapses to width 0. Set width: 100% and document it.

  M6. Data resolution gaps (§5)

  - A chart on a ref dataset is undefined. A chart needs every row, but the resolver pages. Either allow only inline
    datasets for charts in v0.1 (reject the rest when the block is validated), or define "fetch every page up to
    maxPoints, then show a truncation notice".
  - The cache key is unspecified. Deduplication ("取得は1回にまとめる") is only safe when the key includes sourceKey
    + page + pageSize + sort + filters + purpose.
  - total? is optional, but virtualization with page eviction needs it to size the scroll area. "1–5 / 12,480 件"
    and "他 N 件" also need it. Make total required for page mode, or specify an unknown-total mode (a growing
    scroll area plus "以降省略").
  - Eviction needs fixed row height. Otherwise scroll position jumps when an evicted page is fetched again. State
    "fixed row height; cells do not wrap" for virtualized tables.
  - No retry in v0.1. Retry is v0.2, so a failed page fetch in v0.1 leaves a permanent hole. Add automatic re-fetch
    when the user scrolls back to that page.
  - Sort changes must abort in-flight requests through signal and reset the page window. Write this down.
  - Mobile: a vertical virtual-scroll container inside the page, plus horizontal scroll inside the block (§9), traps
    scrolling on phones. Use useWindowVirtualizer, or cap the height and verify scroll chaining.

  M7. "Same result every time" is broken by time zones

  §1 puts meta.timezone in v0.2, but §10 already formats dates with Intl in v0.1. A date-only value such as
  "2026-11-01" parsed with new Date() is UTC midnight. A viewer west of UTC sees "Oct 31".

  Fix: Move timezone to v0.1 (default "UTC"). Treat type: "date" columns as calendar dates with no time-zone
  conversion, and format datetime values with meta.timezone. Also state the scope of determinism: same document,
  same Distill version, same browser. Intl/ICU output differs between browsers.

  M8. insightSchema must work with LLM structured-output strict modes

  §11 says "LLMの構造化出力にそのまま渡せる". Strict modes (OpenAI strict: true; Anthropic's structured outputs have
  limits of their own) require every property to be listed as required and additionalProperties: false, and they
  reject several keywords. Zod's .optional() and .default() produce schemas that strict mode refuses.

  Fix: Ship insightSchema in an LLM-safe form: nullable instead of optional, generated with io: "input". Add a
  contract test that checks the generated JSON against both providers' documented constraints. State that it
  describes the props only, and that the batch job wraps them in { id, type: "insight", ... }.

  M9. RSC / "use client" boundary

  - resolvers, blocks (defineBlock holds a component and a Zod schema), onReady and onError are functions. A Server
    Component cannot pass them to DistillRenderer. Users always need their own client wrapper. The §13 example ("use
    client" plus resolvers) hides this.
    - Fix: Document the wrapper pattern and build it in example-next with next build as a done-criterion.
  - tsdown's banner puts "use client" on every output chunk. If @8sk-tty/distill ever re-exports a server-safe
    helper (for example parseDocument or format helpers), calling it from a Server Component throws, because it
    becomes a client reference.
    - Fix: The react package exports nothing intended for server use. Server helpers stay in distill-schema, or go
      in a separate @8sk-tty/distill/server entry without the banner.
  - react-markdown (and unified) are ESM-only, but the stack table says "ESM/CJS". require() from CJS fails on older
    Node and in Jest.
    - Fix: Ship ESM only, or document Node ≥ 20.19 / 22.12 (require(esm)).

  M10. x-* extension fields cannot be expressed the same way in Zod and the JSON Schema

  Zod 4 objects have no catch-all keyed by a pattern. Allowing x-* while rejecting other unknown keys takes a loose
  object plus superRefine. z.toJSONSchema does not turn that refine into patternProperties, so editor validation
  (§12) and parseDocument will disagree.

  Fix: Post-process the generated schema (use the override hook of toJSONSchema to add patternProperties: {"^x-":
  {}}). Add a parity test: every fixture gets the same verdict from Zod and from Ajv running v1.json. Also state
  where x-* is allowed: document, block, dataset, column.

  M11. The custom block contract becomes public API in v0.1 but is not specified

  §4 custom: { type: "custom", name, props } plus defineBlock. Not specified:
  - What the component receives (resolved data, status, mode, target, tier, columns, format helpers).
  - How it reports settled for C3.
  - How it sets print/break behaviour.
  - Whether it can have children.
  - How a name collision is handled.

  Changing any of these after v0.1 breaks users. Also, the published v1.json cannot describe custom props.

  Fix: Write a BlockComponentProps interface into §13. Add toJSONSchema({ blocks }) so a project can generate a
  schema that includes its custom blocks. Make the v0.2 "override a core block" feature a renderer-level mapping
  (blocks={{ chart: MyChart }}), not a schema feature.

  M12. Page breaks across print engines

  §7 breaks: break-inside: avoid on blocks laid out by the CSS grid, and on tr. From memory (not verified): Chromium
  fragments grid well, Firefox's handling of grid/flex fragmentation is weaker, and Safari has historically ignored
  break-inside on tr.

  Fix: Lay out the report print tree as block flow (full-width blocks, with pairs of half-width blocks in a simple
  two-cell row), not CSS grid. List Chromium as the supported engine for automated PDF. Add a manual Firefox/Safari
  check to the matrix.

  M13. The doc has no done-criteria for v0.1

  "検証方法" lists test types but no pass bar. See the proposed list at the end.

  ---

  MINOR

  1. Block counts disagree. The roadmap says "grid と6種のブロック、カスタムブロック". The v0.1 leaves are kpi_grid,
     chart, table, insight and markdown, which is 5 plus custom. Make the roadmap, header figures and §4 agree.
  2. PDF example is in two phases. apps/example-next is marked v0.1 with "PDF生成", but §7 "自動PDF生成の手順書" is
     v0.2. Either move the recipe to v0.1 (recommended: it costs almost nothing and is needed for C3 testing) or
     remove PDF from example-next.
  3. Markdown (§4). Tables need remark-gfm, which is missing from the dependency table. In v0.1, leave img out of
     the allowlist (tracking pixels; the image block with its URL allowlist is v0.2). Keep react-markdown's default
     urlTransform (only http, https, mailto) and add rel="noopener noreferrer".
  4. format is passed straight to Intl. Invalid options (for example maximumFractionDigits: 30, or style: "currency"
     without a currency) throw RangeError at render time. Validate an allowlist of Intl keys and ranges in the
     schema.
  5. Precedence is undefined between the locale prop and meta.locale, and between meta.currency and format.currency.
     Write it down.
  6. switch. Require title on switch children (refine) or fall back to id. Define whether children's colSpan is
     ignored. segmented adds little over tabs / select; consider dropping it from v0.1.
  7. mode="slides" in v0.1 is reserved but undefined. Throw a typed error, or fall back to report with a warning.
     Pick one.
  8. The name print means three different things: dataset print.maxRows (§1), block print.breakBefore (§2), and
     switch props.static. Consider moving maxRows to the table block (two tables on one dataset may want different
     caps) and renaming static to printAs. This is about naming only, not the decision itself.
  9. The Playground cannot preview ref tables in v0.1. CSV injection is v0.3. Add an automatic mock resolver that
     generates rows from columns[].type.
  10. Playground "エラーの位置" needs JSON source positions (jsonc-parser or similar). Keep that dependency in the
      app only.
  11. Validation layering is unspecified: unique id, dataset pointing to an existing key, x / series fields existing
      in columns, a resolver being registered for each ref. Decide which checks happen at parse time (schema-level
      superRefine) and which at render time (block error).
  12. No size or performance budget for inline documents. The decision says "数千〜数万行" but there is no test that
      enforces it.

  ---

  v0.1 scope

  - Missing for a usable release:
    - Compatibility behaviour (C1).
    - Readiness semantics (C3).
    - Shared state between the screen and print trees (M2).
    - A Playground mock resolver (minor 9).
    - The Playwright PDF recipe (minor 2).
    - A README-level API and field reference. The generated reference site is v0.2, but $schema completion alone
      does not explain meaning.
    - meta.timezone (M7).
  - Could move out with little cost: the segmented control, and automatic tabs→dropdown (on narrow widths, use
    select always). Everything else in v0.1 relates to decisions you have already made. The riskiest single item is
    ref + eviction. Keep it, but treat M6 as its spec.

  ---

  Proposed v0.1 done-criteria

  1. Schema:
     - Valid and invalid fixtures for every block and field.
     - JSON Schema snapshot.
     - Zod and Ajv give the same verdict on every fixture (M10).
     - Forward-compatibility fixtures render with placeholders (C1).
     - insightSchema passes the strict-mode constraint checks (M8).
  2. Types: tsc passes against React 18.3 and React 19.
  3. Imports: import smoke tests for Vite, Next (App Router, next build) and Node ESM (plus CJS, if CJS is shipped).
  4. Rendering: Playwright screenshots of every sample in both modes at 390, 768 and 1280 px. No horizontal page
     overflow at 390 px.
  5. Ref table: 100k-row mock resolver. DOM row count ≤ N. Pages held ≤ K. Sort aborts in-flight requests. Scrolling
     back re-fetches evicted pages.
  6. PDF (Chromium, page.pdf):
     - A4 page size.
     - Table header repeats on every page.
     - No row split across pages.
     - maxRows truncation text appears.
     - Charts fully drawn (pixel check against a no-animation baseline).
     - No host-app chrome.
     - data-distill-ready is set only after a 2 s delayed resolver settles.
  7. Manual print matrix: Chrome, Safari, Firefox and iOS Safari print previews checked and recorded. Known limits
     listed in the README.
  8. CSS:
     - Host apps: Tailwind v4 + shadcn, Tailwind v3 + shadcn, plain CSS. No visual difference in Distill.
     - The host page screenshot is unchanged after importing styles.css.
     - Both import orders tested.
  9. Accessibility: axe reports no serious or critical violations on the samples. Keyboard operation of switch and
     table sort.
  10. Packaging: pnpm publish --dry-run contents reviewed. Bundle size budget recorded.
  11. Playground: loads every sample and shows the error location for the invalid fixtures.

